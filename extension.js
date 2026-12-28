import Meta from 'gi://Meta';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const IMAGE_MIME_TYPES = [
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/bmp',
    'image/gif',
];

export default class ClipItExtension extends Extension {
    enable() {
        this._enabled = true;
        this._clipboard = St.Clipboard.get_default();
        this._selection = global.display.get_selection();
        this._ownerChangedId = this._selection.connect(
            'owner-changed',
            this._onOwnerChanged.bind(this)
        );
        console.log('[ClipIt PoC] Enabled');
    }

    disable() {
        this._enabled = false;
        if (this._selection && this._ownerChangedId) {
            this._selection.disconnect(this._ownerChangedId);
        }
        this._ownerChangedId = null;
        this._selection = null;
        this._clipboard = null;
        console.log('[ClipIt PoC] Disabled');
    }

    _onOwnerChanged(_selection, selectionType, _selectionSource) {
        if (!this._enabled || selectionType !== Meta.SelectionType.SELECTION_CLIPBOARD) {
            return;
        }

        const mimetypes = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD);
        if (!mimetypes || mimetypes.length === 0) {
            return;
        }

        const imageMime = IMAGE_MIME_TYPES.find(mime => mimetypes.includes(mime));
        if (imageMime) {
            this._clipboard.get_content(St.ClipboardType.CLIPBOARD, imageMime, (_cb, bytes) => {
                if (!this._enabled) {
                    return;
                }
                if (!bytes) {
                    console.log(`[ClipIt PoC] Image detected (${imageMime}), empty content`);
                    return;
                }
                console.log(`[ClipIt PoC] Image detected: mime=${imageMime}, bytes=${bytes.get_size()}`);
            });
            return;
        }

        const hasText = mimetypes.some(
            mime => mime.startsWith('text/plain') || mime === 'UTF8_STRING' || mime === 'STRING'
        );
        if (hasText) {
            this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_cb, text) => {
                if (!this._enabled || !text) {
                    return;
                }
                console.log(`[ClipIt PoC] Text detected: length=${text.length}`);
            });
        }
    }
}
