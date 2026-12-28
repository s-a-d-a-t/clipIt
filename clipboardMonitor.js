import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

const IMAGE_MIME_TYPES = [
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/bmp',
    'image/gif',
];

const DEFAULT_MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MiB safety cap
const SUPPRESS_TIMEOUT_MS = 400;

/**
 * Isolates all GNOME Shell clipboard APIs (Meta.Selection and St.Clipboard).
 * Handles async reads, self-write suppression, and clean teardown.
 */
export class ClipboardMonitor {
    constructor({onText, onImage, onError} = {}) {
        this._onText = onText ?? (() => {});
        this._onImage = onImage ?? (() => {});
        this._onError = onError ?? (() => {});

        this._enabled = false;
        this._paused = false;
        this._captureImages = true;
        this._maxImageBytes = DEFAULT_MAX_IMAGE_BYTES;
        this._readGeneration = 0;

        this._suppressNext = false;
        this._suppressTimeoutId = 0;

        this._clipboard = null;
        this._selection = null;
        this._ownerChangedId = 0;
    }

    enable() {
        if (this._enabled) {
            return;
        }

        this._enabled = true;
        this._clipboard = St.Clipboard.get_default();
        this._selection = global.display.get_selection();
        this._ownerChangedId = this._selection.connect(
            'owner-changed',
            this._onOwnerChanged.bind(this)
        );
    }

    disable() {
        this._enabled = false;
        this._readGeneration++;
        this._clearSuppressTimeout();
        this._suppressNext = false;

        if (this._selection && this._ownerChangedId) {
            this._selection.disconnect(this._ownerChangedId);
        }
        this._ownerChangedId = 0;
        this._selection = null;
        this._clipboard = null;
    }

    setPaused(paused) {
        this._paused = Boolean(paused);
    }

    isPaused() {
        return this._paused;
    }

    setCaptureImages(enabled) {
        this._captureImages = Boolean(enabled);
    }

    setMaxImageBytes(bytes) {
        this._maxImageBytes = Math.max(1024 * 1024, bytes);
    }

    /**
     * Writes text to the system clipboard without triggering a self-capture.
     */
    setText(text) {
        if (!this._enabled || !this._clipboard || typeof text !== 'string') {
            return false;
        }

        this._armSelfWriteSuppression();
        this._clipboard.set_text(St.ClipboardType.CLIPBOARD, text);
        return true;
    }

    /**
     * Writes image bytes with the given MIME type to the system clipboard
     * without triggering a self-capture.
     */
    setImage(mimetype, bytes) {
        if (!this._enabled || !this._clipboard || !mimetype || !bytes) {
            return false;
        }

        const glibBytes = bytes instanceof GLib.Bytes
            ? bytes
            : new GLib.Bytes(bytes);

        if (glibBytes.get_size() === 0) {
            return false;
        }

        this._armSelfWriteSuppression();
        this._clipboard.set_content(St.ClipboardType.CLIPBOARD, mimetype, glibBytes);
        return true;
    }

    _armSelfWriteSuppression() {
        this._clearSuppressTimeout();
        this._suppressNext = true;
        this._suppressTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            SUPPRESS_TIMEOUT_MS,
            () => {
                this._suppressNext = false;
                this._suppressTimeoutId = 0;
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _clearSuppressTimeout() {
        if (this._suppressTimeoutId) {
            GLib.source_remove(this._suppressTimeoutId);
            this._suppressTimeoutId = 0;
        }
    }

    _onOwnerChanged(_selection, selectionType, _selectionSource) {
        if (!this._enabled || selectionType !== Meta.SelectionType.SELECTION_CLIPBOARD) {
            return;
        }

        if (this._suppressNext) {
            this._suppressNext = false;
            this._clearSuppressTimeout();
            return;
        }

        if (this._paused) {
            return;
        }

        let mimetypes;
        try {
            mimetypes = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD);
        } catch (err) {
            this._onError(err);
            return;
        }

        if (!mimetypes || mimetypes.length === 0) {
            return;
        }

        const gen = ++this._readGeneration;

        const imageMime = this._captureImages
            ? IMAGE_MIME_TYPES.find(mime => mimetypes.includes(mime))
            : null;
        if (imageMime) {
            this._readImage(imageMime, gen);
            return;
        }

        const hasText = mimetypes.some(
            mime => mime.startsWith('text/plain') || mime === 'UTF8_STRING' || mime === 'STRING'
        );
        if (hasText) {
            this._readText(gen);
        }
    }

    _readImage(imageMime, gen) {
        this._clipboard.get_content(St.ClipboardType.CLIPBOARD, imageMime, (_cb, bytes) => {
            if (!this._enabled || gen !== this._readGeneration) {
                return;
            }
            if (!bytes) {
                return;
            }
            const size = bytes.get_size();
            if (size === 0 || size > this._maxImageBytes) {
                return;
            }
            this._onImage(imageMime, bytes);
        });
    }

    _readText(gen) {
        this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_cb, text) => {
            if (!this._enabled || gen !== this._readGeneration) {
                return;
            }
            if (!text || text.length === 0) {
                return;
            }
            this._onText(text);
        });
    }
}
