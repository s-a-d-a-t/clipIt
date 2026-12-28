import GLib from 'gi://GLib';

const DEFAULT_LIMIT = 50;

function computeSha256(data) {
    return GLib.compute_checksum_for_data(GLib.ChecksumType.SHA256, data);
}

/**
 * Manages clipboard history entries, deduplication, pinning, search,
 * history limits, and persistence via Storage.
 */
export class HistoryManager {
    constructor(storage, {limit = DEFAULT_LIMIT, onChanged} = {}) {
        this._storage = storage;
        this._limit = Math.max(1, limit);
        this._onChanged = onChanged ?? (() => {});
        this._entries = [];
        this._saveChain = Promise.resolve();
    }

    async load() {
        this._entries = await this._storage.loadHistory();
        await this._enforceLimit();
        this._onChanged();
    }

    getEntries() {
        return [...this._entries];
    }

    getPinnedEntries() {
        return this._entries.filter(entry => entry.pinned);
    }

    getRecentEntries() {
        return this._entries.filter(entry => !entry.pinned);
    }

    setLimit(limit) {
        this._limit = Math.max(1, limit);
        this._queueSave(async () => {
            await this._enforceLimit();
            await this._storage.saveHistory(this._entries);
            this._onChanged();
        });
    }

    addText(text) {
        if (typeof text !== 'string' || text.length === 0) {
            return null;
        }

        const hash = computeSha256(new TextEncoder().encode(text));
        const existingIndex = this._entries.findIndex(
            entry => entry.type === 'text' && entry.hash === hash
        );

        if (existingIndex !== -1) {
            const existing = this._entries[existingIndex];
            existing.createdAt = Date.now();
            this._entries.splice(existingIndex, 1);
            this._entries.unshift(existing);
            this._persistAndNotify();
            return existing;
        }

        const entry = {
            id: GLib.uuid_string_random(),
            type: 'text',
            createdAt: Date.now(),
            pinned: false,
            text,
            hash,
        };

        this._entries.unshift(entry);
        this._queueSave(async () => {
            await this._enforceLimit();
            await this._storage.saveHistory(this._entries);
            this._onChanged();
        });
        return entry;
    }

    async addImage(mimeType, bytes) {
        if (!mimeType || !bytes || bytes.get_size() === 0) {
            return null;
        }

        const hash = computeSha256(bytes.toArray());
        const existingIndex = this._entries.findIndex(
            entry => entry.type === 'image' && entry.hash === hash
        );

        if (existingIndex !== -1) {
            const existing = this._entries[existingIndex];
            existing.createdAt = Date.now();
            this._entries.splice(existingIndex, 1);
            this._entries.unshift(existing);
            this._persistAndNotify();
            return existing;
        }

        const id = GLib.uuid_string_random();
        const {imageFile, thumbnailFile} = await this._storage.saveImage(id, mimeType, bytes);

        const entry = {
            id,
            type: 'image',
            createdAt: Date.now(),
            pinned: false,
            mimeType,
            imageFile,
            thumbnailFile,
            byteLength: bytes.get_size(),
            hash,
        };

        this._entries.unshift(entry);
        this._queueSave(async () => {
            await this._enforceLimit();
            await this._storage.saveHistory(this._entries);
            this._onChanged();
        });
        return entry;
    }

    togglePin(id) {
        const entry = this._entries.find(item => item.id === id);
        if (!entry) {
            return false;
        }
        entry.pinned = !entry.pinned;
        this._queueSave(async () => {
            await this._enforceLimit();
            await this._storage.saveHistory(this._entries);
            this._onChanged();
        });
        return true;
    }

    deleteEntry(id) {
        const index = this._entries.findIndex(item => item.id === id);
        if (index === -1) {
            return false;
        }

        const [removed] = this._entries.splice(index, 1);
        this._queueSave(async () => {
            if (removed.type === 'image') {
                await this._storage.deleteImageFiles(removed.imageFile, removed.thumbnailFile);
            }
            await this._storage.saveHistory(this._entries);
            this._onChanged();
        });
        return true;
    }

    clearUnpinned() {
        const removed = this._entries.filter(entry => !entry.pinned);
        if (removed.length === 0) {
            return 0;
        }

        this._entries = this._entries.filter(entry => entry.pinned);
        this._queueSave(async () => {
            for (const entry of removed) {
                if (entry.type === 'image') {
                    await this._storage.deleteImageFiles(entry.imageFile, entry.thumbnailFile);
                }
            }
            await this._storage.saveHistory(this._entries);
            this._onChanged();
        });
        return removed.length;
    }

    search(query) {
        const trimmed = (query ?? '').trim().toLowerCase();
        if (!trimmed) {
            return this.getEntries();
        }

        return this._entries.filter(entry => {
            if (entry.type === 'text') {
                return entry.text.toLowerCase().includes(trimmed);
            }
            if (entry.type === 'image') {
                return `image ${entry.mimeType}`.toLowerCase().includes(trimmed);
            }
            return false;
        });
    }

    async loadImageBytes(entry) {
        if (!entry || entry.type !== 'image') {
            return null;
        }
        return this._storage.loadImageBytes(entry.imageFile);
    }

    getThumbnailPath(entry) {
        if (!entry || entry.type !== 'image') {
            return null;
        }
        return this._storage.getThumbnailPath(entry.thumbnailFile);
    }

    flush() {
        return this._saveChain;
    }

    _persistAndNotify() {
        this._queueSave(async () => {
            await this._storage.saveHistory(this._entries);
            this._onChanged();
        });
    }

    _queueSave(fn) {
        this._saveChain = this._saveChain.then(fn).catch(err => {
            console.error(`[ClipIt] History persistence error: ${err.message}`);
        });
    }

    async _enforceLimit() {
        const unpinned = this._entries.filter(entry => !entry.pinned);
        if (unpinned.length <= this._limit) {
            return;
        }

        const toRemove = new Set(unpinned.slice(this._limit));
        this._entries = this._entries.filter(entry => !toRemove.has(entry));

        for (const entry of toRemove) {
            if (entry.type === 'image') {
                await this._storage.deleteImageFiles(entry.imageFile, entry.thumbnailFile);
            }
        }
    }
}
