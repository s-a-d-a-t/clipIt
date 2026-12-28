import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Storage} from '../storage.js';
import {HistoryManager} from '../historyManager.js';

function assert(cond, msg) {
    if (!cond) {
        throw new Error(`Assertion failed: ${msg}`);
    }
}

function makeTestPngBytes(width = 320, height = 240) {
    const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, width, height);
    pixbuf.fill(0x336699ff);
    const [ok, buf] = pixbuf.save_to_bufferv('png', [], []);
    assert(ok && buf.length > 0, 'create test PNG');
    return new GLib.Bytes(buf);
}

function rmRf(path) {
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null)) {
        return;
    }
    const info = file.query_info('standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    if (info.get_file_type() === Gio.FileType.DIRECTORY) {
        const iter = file.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        let child;
        while ((child = iter.next_file(null)) !== null) {
            rmRf(GLib.build_filenamev([path, child.get_name()]));
        }
    }
    file.delete(null);
}

const loop = new GLib.MainLoop(null, false);

async function runTests() {
    const tmpDir = GLib.dir_make_tmp('clipit-test-XXXXXX');
    print(`Using temp dir: ${tmpDir}`);

    try {
        // 1. Text add, dedupe, pin, limit enforcement
        const storage = new Storage(tmpDir);
        const hm = new HistoryManager(storage, {limit: 2});
        await hm.load();

        const e1 = hm.addText('first');
        hm.togglePin(e1.id);
        hm.addText('second');
        hm.addText('third');
        hm.addText('fourth'); // should evict 'second', keep 'first' (pinned), 'third', 'fourth'
        await hm.flush();

        const entries = hm.getEntries();
        assert(entries.length === 3, `expected 3 entries (1 pinned + 2 recent), got ${entries.length}`);
        assert(entries.some(e => e.text === 'first' && e.pinned), 'pinned entry survived eviction');
        assert(!entries.some(e => e.text === 'second'), 'oldest unpinned entry evicted');

        // Dedupe moves existing entry to top
        hm.addText('third');
        await hm.flush();
        assert(hm.getEntries()[0].text === 'third', 'dedupe moved third to top');
        assert(hm.getEntries().length === 3, 'dedupe did not increase count');

        // Search
        assert(hm.search('fou').length === 1, 'search matched fourth');

        // 2. Image add, thumbnail generation, loadImageBytes, delete cleanup
        const pngBytes = makeTestPngBytes(320, 240);
        const imgEntry = await hm.addImage('image/png', pngBytes);
        await hm.flush();

        assert(imgEntry && imgEntry.type === 'image', 'image entry created');
        assert(imgEntry.thumbnailFile !== null, 'thumbnail generated');

        const thumbPath = hm.getThumbnailPath(imgEntry);
        assert(Gio.File.new_for_path(thumbPath).query_exists(null), 'thumbnail file exists on disk');

        const loadedBytes = await hm.loadImageBytes(imgEntry);
        assert(loadedBytes && loadedBytes.get_size() === pngBytes.get_size(), 'loaded image bytes match');

        // Delete image entry and verify files removed
        const imgPath = GLib.build_filenamev([storage.imagesDir, imgEntry.imageFile]);
        hm.deleteEntry(imgEntry.id);
        await hm.flush();
        assert(!Gio.File.new_for_path(imgPath).query_exists(null), 'image file deleted');
        assert(!Gio.File.new_for_path(thumbPath).query_exists(null), 'thumbnail file deleted');

        // 3. Persistence across reload
        const hm2 = new HistoryManager(new Storage(tmpDir), {limit: 2});
        await hm2.load();
        assert(hm2.getEntries().length === 2, 'reloaded 2 entries from disk');

        // 4. Corrupted history.json recovery
        const histFile = Gio.File.new_for_path(GLib.build_filenamev([tmpDir, 'history.json']));
        histFile.replace_contents(new TextEncoder().encode('{broken json'), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        const hm3 = new HistoryManager(new Storage(tmpDir));
        await hm3.load();
        assert(hm3.getEntries().length === 0, 'corrupt history recovered cleanly');

        print('ALL STORAGE & HISTORY TESTS PASSED');
    } finally {
        rmRf(tmpDir);
    }
}

runTests()
    .then(() => loop.quit())
    .catch(err => {
        printerr(err.stack || err.message);
        loop.quit();
        imports.system.exit(1);
    });

loop.run();
