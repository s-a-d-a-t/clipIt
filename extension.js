import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {ClipboardMonitor} from './clipboardMonitor.js';
import {HistoryManager} from './historyManager.js';
import {ClipItPopup} from './popup.js';
import {Storage} from './storage.js';

export default class ClipItExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._storage = new Storage();
        this._signalIds = [];
        this._restoreTimeoutId = 0;
        this._pasteTimeoutId = 0;
        this._virtualKeyboard = null;

        this._history = new HistoryManager(this._storage, {
            limit: this._settings.get_int('history-limit'),
            onChanged: () => {
                this._popup?.refresh();
            },
        });

        this._monitor = new ClipboardMonitor({
            onText: text => {
                if (this._settings?.get_boolean('ignore-whitespace-only') && text.trim().length === 0) {
                    return;
                }
                const entry = this._history?.addText(text);
                if (entry && this._settings?.get_boolean('notify-on-copy')) {
                    Main.notify('ClipIt', `Captured text (${text.length} chars)`);
                }
            },
            onImage: async (mimeType, bytes) => {
                try {
                    const entry = await this._history?.addImage(mimeType, bytes);
                    if (entry && this._settings?.get_boolean('notify-on-copy')) {
                        const kb = (bytes.get_size() / 1024).toFixed(1);
                        Main.notify('ClipIt', `Captured image (${mimeType}, ${kb} KB)`);
                    }
                } catch (err) {
                    console.error(`[ClipIt] Failed to save image: ${err.message}`);
                }
            },
            onError: err => {
                console.error(`[ClipIt] Clipboard error: ${err.message}`);
            },
        });

        this._syncSettings();

        this._popup = new ClipItPopup({
            historyManager: this._history,
            onSelect: entry => this._restoreEntry(entry),
            onTogglePrivate: () => {
                const next = !this._settings.get_boolean('private-mode');
                this._settings.set_boolean('private-mode', next);
            },
            isPrivateMode: () => this._settings?.get_boolean('private-mode') ?? false,
            onClearUnpinned: () => {
                this._history?.clearUnpinned();
            },
            showEmojiTab: this._settings?.get_boolean('show-emoji-tab') ?? true,
            popupWidth: this._settings?.get_int('popup-width') ?? 560,
            popupHeight: this._settings?.get_int('popup-height') ?? 640,
        });

        this._createIndicator();

        this._connectSetting('changed::history-limit', () => {
            this._history?.setLimit(this._settings.get_int('history-limit'));
        });
        this._connectSetting('changed::private-mode', () => {
            const paused = this._settings.get_boolean('private-mode');
            this._monitor?.setPaused(paused);
            this._privateSwitch?.setToggleState(paused);
            this._updateIndicatorStyle(paused);
        });
        this._connectSetting('changed::capture-images', () => {
            this._monitor?.setCaptureImages(this._settings.get_boolean('capture-images'));
        });
        this._connectSetting('changed::max-image-size-mb', () => {
            this._monitor?.setMaxImageBytes(this._settings.get_int('max-image-size-mb') * 1024 * 1024);
        });
        this._connectSetting('changed::show-emoji-tab', () => {
            this._popup?.setShowEmojiTab(this._settings.get_boolean('show-emoji-tab'));
        });
        this._connectSetting('changed::popup-width', () => {
            this._popup?.setSize(
                this._settings.get_int('popup-width'),
                this._settings.get_int('popup-height')
            );
        });
        this._connectSetting('changed::popup-height', () => {
            this._popup?.setSize(
                this._settings.get_int('popup-width'),
                this._settings.get_int('popup-height')
            );
        });

        Main.wm.addKeybinding(
            'toggle-shortcut',
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => {
                this._popup?.toggle();
            }
        );

        this._history.load().catch(err => {
            console.error(`[ClipIt] Failed to load history: ${err.message}`);
        });

        this._monitor.enable();
        console.log('[ClipIt] Enabled');
    }

    disable() {
        Main.wm.removeKeybinding('toggle-shortcut');

        if (this._settings && this._signalIds) {
            for (const id of this._signalIds) {
                this._settings.disconnect(id);
            }
        }
        this._signalIds = [];

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
            this._indicatorIcon = null;
            this._privateSwitch = null;
        }

        if (this._restoreTimeoutId) {
            GLib.source_remove(this._restoreTimeoutId);
            this._restoreTimeoutId = 0;
        }
        if (this._pasteTimeoutId) {
            GLib.source_remove(this._pasteTimeoutId);
            this._pasteTimeoutId = 0;
        }
        this._virtualKeyboard = null;

        if (this._popup) {
            this._popup.destroy();
            this._popup = null;
        }

        if (this._monitor) {
            this._monitor.disable();
            this._monitor = null;
        }

        this._history = null;
        this._storage = null;
        this._settings = null;
        console.log('[ClipIt] Disabled');
    }

    _createIndicator() {
        this._indicator = new PanelMenu.Button(0.0, 'ClipIt', false);
        this._indicatorIcon = new St.Icon({
            icon_name: 'edit-paste-symbolic',
            style_class: 'system-status-icon',
        });
        this._indicator.add_child(this._indicatorIcon);

        const openItem = new PopupMenu.PopupMenuItem('Open Clipboard History');
        openItem.connect('activate', () => {
            this._popup?.open();
        });
        this._indicator.menu.addMenuItem(openItem);

        const paused = this._settings.get_boolean('private-mode');
        this._privateSwitch = new PopupMenu.PopupSwitchMenuItem('Private Mode', paused);
        this._privateSwitch.connect('toggled', (_item, state) => {
            this._settings.set_boolean('private-mode', state);
        });
        this._indicator.menu.addMenuItem(this._privateSwitch);

        const clearItem = new PopupMenu.PopupMenuItem('Clear Unpinned');
        clearItem.connect('activate', () => {
            this._history?.clearUnpinned();
        });
        this._indicator.menu.addMenuItem(clearItem);

        this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const prefsItem = new PopupMenu.PopupMenuItem('Preferences');
        prefsItem.connect('activate', () => {
            this.openPreferences();
        });
        this._indicator.menu.addMenuItem(prefsItem);

        this._updateIndicatorStyle(paused);
        Main.panel.addToStatusArea('clipit-indicator', this._indicator);
    }

    _updateIndicatorStyle(paused) {
        if (!this._indicatorIcon) {
            return;
        }
        this._indicatorIcon.opacity = paused ? 110 : 255;
    }

    _connectSetting(signal, handler) {
        const id = this._settings.connect(signal, handler);
        this._signalIds.push(id);
    }

    _syncSettings() {
        this._monitor.setPaused(this._settings.get_boolean('private-mode'));
        this._monitor.setCaptureImages(this._settings.get_boolean('capture-images'));
        this._monitor.setMaxImageBytes(this._settings.get_int('max-image-size-mb') * 1024 * 1024);
    }

    _restoreEntry(entry) {
        if (!entry || !this._monitor) {
            return;
        }

        if (this._restoreTimeoutId) {
            GLib.source_remove(this._restoreTimeoutId);
            this._restoreTimeoutId = 0;
        }
        if (this._pasteTimeoutId) {
            GLib.source_remove(this._pasteTimeoutId);
            this._pasteTimeoutId = 0;
        }
        this._virtualKeyboard = null;

        // Defer slightly so Main.popModal() returns Wayland focus before setting clipboard owner
        this._restoreTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            this._restoreTimeoutId = 0;
            this._applyRestore(entry);
            return GLib.SOURCE_REMOVE;
        });
    }

    async _applyRestore(entry) {
        if (!entry || !this._monitor) {
            return;
        }

        if (entry.type === 'text') {
            const ok = this._monitor.setText(entry.text);
            console.log(`[ClipIt] Restored text: ok=${ok}, length=${entry.text.length}`);
            if (ok) {
                if (this._settings?.get_boolean('notify-on-restore')) {
                    Main.notify('ClipIt', 'Restored text to clipboard');
                }
                this._scheduleAutoPaste();
            }
            return;
        }

        if (entry.type === 'image') {
            try {
                const bytes = await this._history.loadImageBytes(entry);
                if (bytes) {
                    const ok = this._monitor.setImage(entry.mimeType, bytes);
                    console.log(`[ClipIt] Restored image: ok=${ok}, mime=${entry.mimeType}, bytes=${bytes.get_size()}`);
                    if (ok) {
                        if (this._settings?.get_boolean('notify-on-restore')) {
                            Main.notify('ClipIt', 'Restored image to clipboard');
                        }
                        this._scheduleAutoPaste();
                    }
                }
            } catch (err) {
                console.error(`[ClipIt] Failed to restore image: ${err.message}`);
            }
        }
    }

    _scheduleAutoPaste() {
        if (!this._settings?.get_boolean('auto-paste')) {
            return;
        }
        if (this._pasteTimeoutId) {
            GLib.source_remove(this._pasteTimeoutId);
            this._pasteTimeoutId = 0;
        }
        this._pasteTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => {
            this._pasteTimeoutId = 0;
            this._triggerPaste();
            return GLib.SOURCE_REMOVE;
        });
    }

    _triggerPaste() {
        try {
            if (!this._virtualKeyboard) {
                const seat = Clutter.get_default_backend().get_default_seat();
                this._virtualKeyboard = seat.create_virtual_device(
                    Clutter.InputDeviceType.KEYBOARD_DEVICE
                );
            }
            const now = GLib.get_monotonic_time();
            this._virtualKeyboard.notify_keyval(now, Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
            this._virtualKeyboard.notify_keyval(now, Clutter.KEY_v, Clutter.KeyState.PRESSED);
            this._virtualKeyboard.notify_keyval(now, Clutter.KEY_v, Clutter.KeyState.RELEASED);
            this._virtualKeyboard.notify_keyval(now, Clutter.KEY_Control_L, Clutter.KeyState.RELEASED);
        } catch (err) {
            console.error(`[ClipIt] Auto-paste failed: ${err.message}`);
        }
    }
}
