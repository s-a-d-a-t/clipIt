import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClipboardMonitor} from './clipboardMonitor.js';
import {HistoryManager} from './historyManager.js';
import {ClipItPopup} from './popup.js';
import {Storage} from './storage.js';

export default class ClipItExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._storage = new Storage();

        this._history = new HistoryManager(this._storage, {
            limit: this._settings.get_int('history-limit'),
            onChanged: () => {
                this._popup?.refresh();
            },
        });

        this._monitor = new ClipboardMonitor({
            onText: text => {
                this._history?.addText(text);
            },
            onImage: async (mimeType, bytes) => {
                try {
                    await this._history?.addImage(mimeType, bytes);
                } catch (err) {
                    console.error(`[ClipIt] Failed to save image: ${err.message}`);
                }
            },
            onError: err => {
                console.error(`[ClipIt] Clipboard error: ${err.message}`);
            },
        });

        this._monitor.setPaused(this._settings.get_boolean('private-mode'));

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
        });

        this._limitChangedId = this._settings.connect('changed::history-limit', () => {
            this._history?.setLimit(this._settings.get_int('history-limit'));
        });

        this._privateChangedId = this._settings.connect('changed::private-mode', () => {
            const paused = this._settings.get_boolean('private-mode');
            this._monitor?.setPaused(paused);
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

        if (this._settings && this._limitChangedId) {
            this._settings.disconnect(this._limitChangedId);
            this._limitChangedId = 0;
        }
        if (this._settings && this._privateChangedId) {
            this._settings.disconnect(this._privateChangedId);
            this._privateChangedId = 0;
        }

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

    async _restoreEntry(entry) {
        if (!entry || !this._monitor) {
            return;
        }

        if (entry.type === 'text') {
            this._monitor.setText(entry.text);
            return;
        }

        if (entry.type === 'image') {
            try {
                const bytes = await this._history.loadImageBytes(entry);
                if (bytes) {
                    this._monitor.setImage(entry.mimeType, bytes);
                }
            } catch (err) {
                console.error(`[ClipIt] Failed to restore image: ${err.message}`);
            }
        }
    }
}
