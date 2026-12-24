// Reads an Eagle library straight from its folder on disk, without Eagle. Nothing here writes to the library.
//
// The folder may be synced from other computers while we read it, so an item can be half there at any moment.

const fs = require('fs');
const path = require('path');

const READS_AT_ONCE = 64;
const RESCAN_EVERY = 60_000;
const SETTLE_TIME = 1_000;

// Copies that Syncthing and Dropbox leave next to a file that changed in two places.
const CONFLICT_COPY = /\.sync-conflict-\d{8}-\d{6}|conflicted copy|冲突副本/;

class Library {
    /** @param {string} root - the `.library` folder */
    constructor(root) {
        this.root = root;
        /** @type {Map<string, {stamp: string, item: object}>} every readable item, trashed ones too */
        this.entries = new Map();
        this.folders = [];
        /** The items outside the trash, newest first, as Eagle lists them. */
        this.items = [];
    }

    static async open(root) {
        const library = new Library(root);
        await library.scan();
        return library;
    }

    /** Brings the items up to date. Reads only the metadata that changed since the last scan. */
    async scan() {
        const { folders } = await readJSON(path.join(this.root, 'metadata.json'));
        const images = path.join(this.root, 'images');
        const ids = (await fs.promises.readdir(images)).filter((name) => name.endsWith('.info')).map((name) => name.slice(0, -5));
        const entries = new Map();
        await forEachAtOnce(ids, async (id) => {
            const entry = await this.readEntry(id);
            if (entry) entries.set(id, entry);
        });
        this.entries = entries;
        this.folders = folders;
        this.items = [...entries.values()].map(({ item }) => item).filter((item) => !item.isDeleted)
            .sort((a, b) => b.modificationTime - a.modificationTime || (a.id < b.id ? 1 : -1));
    }

    async readEntry(id) {
        const known = this.entries.get(id);
        const file = path.join(this.itemFolder(id), 'metadata.json');
        try {
            const { size, mtimeMs, ino } = await fs.promises.stat(file);
            const stamp = `${size}-${mtimeMs}-${ino}`;
            if (known && known.stamp === stamp) return known;
            const item = await readJSON(file);
            return item.id === id ? { stamp, item } : known;
        } catch {
            // An empty folder is what syncing leaves of a deleted item. Otherwise the metadata is still on its way, so the last version stands.
            const files = await fs.promises.readdir(this.itemFolder(id)).catch(() => []);
            return files.length > 0 ? known : undefined;
        }
    }

    /** Rescans after changes on disk, and every minute because file events can get lost. Returns a function that stops it. */
    watch(onError) {
        let timer;
        let stopped = false;
        const schedule = (delay) => {
            clearTimeout(timer);
            if (!stopped) timer = setTimeout(rescan, delay);
        };
        let scanning = false;
        let changed = false;
        const rescan = async () => {
            scanning = true;
            changed = false;
            // The last good scan keeps being served, for example while the disk is unmounted.
            await this.scan().catch(onError);
            scanning = false;
            schedule(changed ? SETTLE_TIME : RESCAN_EVERY);
        };
        let settling = false;
        let watcher;
        try {
            watcher = fs.watch(this.root, { recursive: true }, () => {
                changed = true;
                // Not restarted by each event, or a long sync would hold the scan back until its end.
                if (scanning || settling) return;
                settling = true;
                clearTimeout(timer);
                timer = setTimeout(() => { settling = false; rescan(); }, SETTLE_TIME);
            });
            watcher.on('error', onError);
        } catch (error) {
            onError(error);
        }
        // Catches what changed after the first scan and before the watcher got going.
        schedule(SETTLE_TIME);
        return () => {
            stopped = true;
            clearTimeout(timer);
            if (watcher) watcher.close();
        };
    }

    itemFolder(id) {
        return path.join(this.root, 'images', `${id}.info`);
    }

    /** Where the item's files are, in the shape of Eagle's plugin API. */
    async findItem(id) {
        const entry = this.entries.get(id);
        if (!entry || entry.item.isDeleted) return undefined;
        const folder = this.itemFolder(id);
        const { original, thumbnail } = itemFiles(entry.item, await fs.promises.readdir(folder).catch(() => []));
        return {
            filePath: path.join(folder, original || path.basename(`${entry.item.name}.${entry.item.ext}`)),
            thumbnailPath: thumbnail ? path.join(folder, thumbnail) : '',
            noThumbnail: !thumbnail,
        };
    }

    /** Answers the calls of Eagle's Web API that Raptor makes; `undefined` for any other. */
    answer(pathname, query) {
        switch (pathname) {
            case '/api/v2/folder/get': return page(this.listFolders(), query);
            case '/api/v2/tag/get': return page(this.listTags(), query);
            case '/api/v2/item/get': return pickFields(page(this.filterItems(query), query), query.fields);
            case '/api/v2/item/query': return page(this.searchItems(query.query), query);
            default: return undefined;
        }
    }

    listFolders() {
        const counts = countEach(this.items, (item) => item.folders);
        const describe = (folder) => ({
            id: folder.id,
            name: folder.name,
            description: folder.description,
            // Raptor compares it with what the user types, as it does with Eagle's answer.
            password: folder.password,
            passwordTips: folder.passwordTips,
            imageCount: counts.get(folder.id) || 0,
            children: (folder.children || []).map(describe),
        });
        return this.folders.map(describe);
    }

    listTags() {
        return [...countEach(this.items, (item) => item.tags)]
            .map(([name, imageCount]) => ({ name, imageCount }))
            .sort((a, b) => b.imageCount - a.imageCount);
    }

    /** An item must be in one of `folders` itself, not in a subfolder, and have every tag and every keyword in its name. */
    filterItems({ folders, tags, keywords, rating }) {
        const words = keywords && keywords.map((word) => word.toLowerCase());
        return this.items.filter((item) => (!folders || folders.some((id) => (item.folders || []).includes(id)))
            && (!tags || tags.every((tag) => (item.tags || []).includes(tag)))
            && (!words || words.every((word) => item.name.toLowerCase().includes(word)))
            && (rating === undefined || (item.star || 0) === rating));
    }

    /** Every word must appear in the item's name, type, tags, note, link, text or folder names. */
    searchItems(text = '') {
        const words = text.toLowerCase().split(/\s+/).filter(Boolean);
        const names = new Map();
        const collect = (folders) => folders.forEach((folder) => {
            names.set(folder.id, folder.name);
            collect(folder.children || []);
        });
        collect(this.folders);
        return this.items.filter((item) => {
            const folders = (item.folders || []).map((id) => names.get(id) || '');
            const searched = [item.name, item.ext, item.annotation, item.url, item.text, ...(item.tags || []), ...folders].join('\n').toLowerCase();
            return words.every((word) => searched.includes(word));
        });
    }
}

/** Finds an item's files by name. Synced file names can differ from the metadata in Unicode form, or lag behind a rename. */
function itemFiles(item, files) {
    const named = (name) => files.find((file) => file.normalize() === name.normalize());
    const thumbnail = named(`${item.name}_thumbnail.png`);
    const others = files.filter((file) => file !== 'metadata.json' && !file.startsWith('.') && !/_thumbnail\.png$/.test(file)
        && !CONFLICT_COPY.test(file) && path.extname(file).slice(1).toLowerCase() === item.ext.toLowerCase());
    return { original: named(`${item.name}.${item.ext}`) || (others.length === 1 ? others[0] : undefined), thumbnail };
}

function page(all, { offset = 0, limit = 50 }) {
    return { data: all.slice(offset, offset + limit), total: all.length, offset, limit };
}

function pickFields(result, fields) {
    if (!fields) return result;
    const pick = (item) => Object.fromEntries(fields.filter((field) => field in item).map((field) => [field, item[field]]));
    return { ...result, data: result.data.map(pick) };
}

function countEach(items, keysOf) {
    const counts = new Map();
    for (const item of items) for (const key of new Set(keysOf(item))) counts.set(key, (counts.get(key) || 0) + 1);
    return counts;
}

async function readJSON(file) {
    return JSON.parse(await fs.promises.readFile(file, 'utf8'));
}

async function forEachAtOnce(values, work) {
    const queue = values.values();
    await Promise.all(Array.from({ length: READS_AT_ONCE }, async () => {
        for (const value of queue) await work(value);
    }));
}

module.exports = { Library, CONFLICT_COPY, itemFiles, readJSON, forEachAtOnce };
