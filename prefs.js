import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class ClipItPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'edit-paste-symbolic',
        });
        window.add(page);

        // History section
        const historyGroup = new Adw.PreferencesGroup({
            title: 'Clipboard History',
            description: 'Configure how ClipIt stores and monitors clipboard items.',
        });
        page.add(historyGroup);

        const limitRow = new Adw.SpinRow({
            title: 'History Limit',
            subtitle: 'Maximum number of unpinned items to keep (10–500)',
            adjustment: new Gtk.Adjustment({
                lower: 10,
                upper: 500,
                step_increment: 5,
                page_increment: 25,
                value: settings.get_int('history-limit'),
            }),
        });
        settings.bind('history-limit', limitRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        historyGroup.add(limitRow);

        const privateRow = new Adw.SwitchRow({
            title: 'Private Mode',
            subtitle: 'Pause clipboard monitoring temporarily',
        });
        settings.bind('private-mode', privateRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        historyGroup.add(privateRow);

        const autoPasteRow = new Adw.SwitchRow({
            title: 'Auto-Paste on Select',
            subtitle: 'Automatically paste into the active app when you press Enter or click an item',
        });
        settings.bind('auto-paste', autoPasteRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        historyGroup.add(autoPasteRow);

        const emojiTabRow = new Adw.SwitchRow({
            title: 'Show Emoji Tab',
            subtitle: 'Show an Emoji tab in the popup for quick emoji insertion',
        });
        settings.bind('show-emoji-tab', emojiTabRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        historyGroup.add(emojiTabRow);

        // Capture rules section
        const captureGroup = new Adw.PreferencesGroup({
            title: 'Capture Rules',
            description: 'Control what clipboard content is saved.',
        });
        page.add(captureGroup);

        const captureImagesRow = new Adw.SwitchRow({
            title: 'Capture Images',
            subtitle: 'Save copied images and screenshots',
        });
        settings.bind('capture-images', captureImagesRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        captureGroup.add(captureImagesRow);

        const maxImageRow = new Adw.SpinRow({
            title: 'Max Image Size (MB)',
            subtitle: 'Skip images larger than this limit (1–50 MB)',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 50,
                step_increment: 1,
                page_increment: 5,
                value: settings.get_int('max-image-size-mb'),
            }),
        });
        settings.bind('max-image-size-mb', maxImageRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        captureGroup.add(maxImageRow);

        const ignoreWhitespaceRow = new Adw.SwitchRow({
            title: 'Ignore Whitespace-Only Text',
            subtitle: 'Do not save copies containing only spaces or blank lines',
        });
        settings.bind('ignore-whitespace-only', ignoreWhitespaceRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        captureGroup.add(ignoreWhitespaceRow);

        // Notifications section
        const notifyGroup = new Adw.PreferencesGroup({
            title: 'Notifications',
            description: 'Optional desktop notifications for clipboard activity.',
        });
        page.add(notifyGroup);

        const notifyCopyRow = new Adw.SwitchRow({
            title: 'Notify on Copy Capture',
            subtitle: 'Show a message notification when a new copy is saved',
        });
        settings.bind('notify-on-copy', notifyCopyRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        notifyGroup.add(notifyCopyRow);

        const notifyRestoreRow = new Adw.SwitchRow({
            title: 'Notify on Restore',
            subtitle: 'Show a message notification when restoring an item',
        });
        settings.bind('notify-on-restore', notifyRestoreRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        notifyGroup.add(notifyRestoreRow);

        // Shortcut section
        const shortcutGroup = new Adw.PreferencesGroup({
            title: 'Shortcut',
        });
        page.add(shortcutGroup);

        const shortcuts = settings.get_strv('toggle-shortcut');
        const shortcutRow = new Adw.ActionRow({
            title: 'Open Clipboard History',
            subtitle: shortcuts[0] ?? '<Super>v',
        });
        shortcutGroup.add(shortcutRow);

        // Popup size section
        const sizeGroup = new Adw.PreferencesGroup({
            title: 'Popup Size',
            description: 'Adjust the dimensions of the Super + V clipboard popup.',
        });
        page.add(sizeGroup);

        const widthRow = new Adw.SpinRow({
            title: 'Popup Width (px)',
            subtitle: 'Width in pixels (360–1200)',
            adjustment: new Gtk.Adjustment({
                lower: 360,
                upper: 1200,
                step_increment: 20,
                page_increment: 100,
                value: settings.get_int('popup-width'),
            }),
        });
        settings.bind('popup-width', widthRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        sizeGroup.add(widthRow);

        const heightRow = new Adw.SpinRow({
            title: 'Popup Height (px)',
            subtitle: 'Height in pixels (360–1000)',
            adjustment: new Gtk.Adjustment({
                lower: 360,
                upper: 1000,
                step_increment: 20,
                page_increment: 100,
                value: settings.get_int('popup-height'),
            }),
        });
        settings.bind('popup-height', heightRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        sizeGroup.add(heightRow);
    }
}
