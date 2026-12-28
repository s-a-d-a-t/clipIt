import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ClipboardMonitor} from './clipboardMonitor.js';

export default class ClipItExtension extends Extension {
    enable() {
        this._monitor = new ClipboardMonitor({
            onText: text => {
                console.log(`[ClipIt] Text captured: length=${text.length}`);
            },
            onImage: (mime, bytes) => {
                console.log(`[ClipIt] Image captured: mime=${mime}, bytes=${bytes.get_size()}`);
            },
            onError: err => {
                console.error(`[ClipIt] Clipboard error: ${err.message}`);
            },
        });
        this._monitor.enable();
        console.log('[ClipIt] Enabled');
    }

    disable() {
        if (this._monitor) {
            this._monitor.disable();
            this._monitor = null;
        }
        console.log('[ClipIt] Disabled');
    }
}
