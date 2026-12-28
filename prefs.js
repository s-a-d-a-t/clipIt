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
    }
}
