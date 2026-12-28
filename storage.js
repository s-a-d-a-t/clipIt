import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'replace_contents_async', 'replace_contents_finish');
Gio._promisify(Gio.File.prototype, 'delete_async', 'delete_finish');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_async', 'new_from_stream_finish');

const MIME_TO_EXT = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/bmp': 'bmp',
    'image/gif': 'gif',
};

const THUMB_MAX_WIDTH = 160;
const THUMB_MAX_HEIGHT = 120;

/**
 * Handles persistent local storage for ClipIt under ~/.local/share/clipit/.
 * Uses Gio async file operations and atomic replace_contents_async writes.
 */
export class Storage {
    constructor(baseDir = null) {
        this._baseDir = baseDir ?? GLib.build_filenamev([GLib.get_user_data_dir(), 'clipit']);
        this._imagesDir = GLib.build_filenamev([this._baseDir, 'images']);
        this._thumbnailsDir = GLib.build_filenamev([this._baseDir, 'thumbnails']);
        this._historyPath = GLib.build_filenamev([this._baseDir, 'history.json']);
    }

    get baseDir() {
        return this._baseDir;
    }

    get imagesDir() {
        return this._imagesDir;
    }

    get thumbnailsDir() {
        return this._thumbnailsDir;
    }

    ensureDirs() {
        for (const dirPath of [this._baseDir, this._imagesDir, this._thumbnailsDir]) {
            const dir = Gio.File.new_for_path(dirPath);
            try {
                dir.make_directory_with_parents(null);
            } catch (err) {
                if (!err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) {
                    throw err;
                }
            }
        }
    }

    async loadHistory() {
        this.ensureDirs();
        const file = Gio.File.new_for_path(this._historyPath);

        let contents;
        try {
            const [raw] = await file.load_contents_async(null);
            contents = raw;
        } catch (err) {
            if (err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) {
                return [];
            }
            throw err;
        }

        try {
            const json = new TextDecoder('utf-8').decode(contents);
            const parsed = JSON.parse(json);
            if (!parsed || !Array.isArray(parsed.entries)) {
                throw new Error('Invalid history format');
            }
            return parsed.entries.filter(
                entry => entry && typeof entry.id === 'string' && typeof entry.type === 'string'
            );
        } catch (err) {
            // Preserve corrupted file for inspection instead of silently discarding
            const backupPath = `${this._historyPath}.corrupt.${Date.now()}`;
            try {
                const backupFile = Gio.File.new_for_path(backupPath);
                file.move(backupFile, Gio.FileCopyFlags.OVERWRITE, null, null);
            } catch (_moveErr) {
                // Best-effort backup
            }
            console.error(`[ClipIt] Corrupted history.json backed up: ${err.message}`);
            return [];
        }
    }

    async saveHistory(entries) {
        this.ensureDirs();
        const file = Gio.File.new_for_path(this._historyPath);
        const payload = JSON.stringify({version: 1, entries}, null, 2);
        const bytes = new GLib.Bytes(new TextEncoder().encode(payload));

        await file.replace_contents_async(
            bytes.toArray(),
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null
        );
    }

    async saveImage(id, mimeType, bytes) {
        if (!bytes || bytes.get_size() === 0) {
            throw new Error('Cannot save empty image bytes');
        }

        this.ensureDirs();
        const ext = MIME_TO_EXT[mimeType] ?? 'bin';
        const imageFile = `${id}.${ext}`;
        const imagePath = GLib.build_filenamev([this._imagesDir, imageFile]);
        const file = Gio.File.new_for_path(imagePath);

        await file.replace_contents_async(
            bytes.toArray(),
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null
        );

        const thumbnailFile = await this._generateThumbnail(id, bytes);
        return {imageFile, thumbnailFile};
    }

    async _generateThumbnail(id, bytes) {
        try {
            const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
            const pixbuf = await GdkPixbuf.Pixbuf.new_from_stream_async(stream, null);
            if (!pixbuf) {
                return null;
            }

            const srcW = pixbuf.get_width();
            const srcH = pixbuf.get_height();
            if (srcW <= 0 || srcH <= 0) {
                return null;
            }

            const scale = Math.min(1, THUMB_MAX_WIDTH / srcW, THUMB_MAX_HEIGHT / srcH);
            const dstW = Math.max(1, Math.round(srcW * scale));
            const dstH = Math.max(1, Math.round(srcH * scale));

            const scaled = (dstW === srcW && dstH === srcH)
                ? pixbuf
                : pixbuf.scale_simple(dstW, dstH, GdkPixbuf.InterpType.BILINEAR);

            if (!scaled) {
                return null;
            }

            const [ok, buf] = scaled.save_to_bufferv('png', [], []);
            if (!ok || !buf || buf.length === 0) {
                return null;
            }

            const thumbnailFile = `${id}.png`;
            const thumbPath = GLib.build_filenamev([this._thumbnailsDir, thumbnailFile]);
            const thumbGio = Gio.File.new_for_path(thumbPath);

            await thumbGio.replace_contents_async(
                buf,
                null,
                false,
                Gio.FileCreateFlags.REPLACE_DESTINATION,
                null
            );

            return thumbnailFile;
        } catch (_err) {
            return null;
        }
    }

    async loadImageBytes(imageFile) {
        if (!imageFile) {
            return null;
        }
        const imagePath = GLib.build_filenamev([this._imagesDir, imageFile]);
        const file = Gio.File.new_for_path(imagePath);

        try {
            const [contents] = await file.load_contents_async(null);
            if (!contents || contents.length === 0) {
                return null;
            }
            return new GLib.Bytes(contents);
        } catch (err) {
            if (err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) {
                return null;
            }
            throw err;
        }
    }

    getThumbnailPath(thumbnailFile) {
        if (!thumbnailFile) {
            return null;
        }
        return GLib.build_filenamev([this._thumbnailsDir, thumbnailFile]);
    }

    async deleteImageFiles(imageFile, thumbnailFile) {
        const targets = [];
        if (imageFile) {
            targets.push(GLib.build_filenamev([this._imagesDir, imageFile]));
        }
        if (thumbnailFile) {
            targets.push(GLib.build_filenamev([this._thumbnailsDir, thumbnailFile]));
        }

        for (const path of targets) {
            const file = Gio.File.new_for_path(path);
            try {
                await file.delete_async(GLib.PRIORITY_DEFAULT, null);
            } catch (err) {
                if (!err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) {
                    console.error(`[ClipIt] Failed to delete file ${path}: ${err.message}`);
                }
            }
        }
    }
}
