const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../plugin/js/server.js');
const { Library } = require('../server/library.js');
const { examine } = require('../server/doctor.js');

const PORT = 45998;
const COPY = 'metadata.sync-conflict-20261222-101258-ABCDEFG.json';

function makeLibrary(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'raptor-library-'));
    t.after(() => fs.rmSync(root, { recursive: true }));
    fs.writeFileSync(path.join(root, 'metadata.json'), JSON.stringify({ folders: [
        { id: 'F1', name: 'Animals', password: 'hunter2', children: [{ id: 'F2', name: 'Birds', children: [] }] },
    ] }));
    addItem(root, { id: 'cat', name: 'Black Cat', ext: 'png', tags: ['pet', 'dark'], folders: ['F1'], star: 5, modificationTime: 3 });
    addItem(root, { id: 'owl', name: 'Owl', ext: 'png', tags: ['dark'], folders: ['F2'], modificationTime: 2 });
    addItem(root, { id: 'old', name: 'Trashed', ext: 'png', tags: ['gone'], folders: ['F1'], isDeleted: true, modificationTime: 1 });
    return root;
}

function addItem(root, item) {
    const folder = path.join(root, 'images', `${item.id}.info`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'metadata.json'), JSON.stringify(item));
    fs.writeFileSync(path.join(folder, `${item.name}.${item.ext}`), `original of ${item.id}`);
}

const inItem = (root, id, file) => path.join(root, 'images', `${id}.info`, file);
const ids = (result) => result.data.map((item) => item.id);

test('lists and filters items like Eagle', async (t) => {
    const library = await Library.open(makeLibrary(t));
    const get = (query) => ids(library.answer('/api/v2/item/get', query));
    assert.deepEqual(get({}), ['cat', 'owl']);
    assert.deepEqual(get({ folders: ['F1'] }), ['cat']);
    assert.deepEqual(get({ tags: ['dark', 'pet'] }), ['cat']);
    assert.deepEqual(get({ keywords: ['CAT', 'black'] }), ['cat']);
    assert.deepEqual(get({ rating: 0 }), ['owl']);
    assert.deepEqual(library.answer('/api/v2/item/get', { offset: 1, limit: 1, fields: ['id', 'star'] }), { data: [{ id: 'owl' }], total: 2, offset: 1, limit: 1 });
    assert.deepEqual(ids(library.answer('/api/v2/item/query', { query: 'birds dark' })), ['owl']);
});

test('counts only items outside the trash', async (t) => {
    const library = await Library.open(makeLibrary(t));
    const [animals] = library.answer('/api/v2/folder/get', {}).data;
    assert.deepEqual([animals.imageCount, animals.children[0].imageCount, animals.password], [1, 1, 'hunter2']);
    assert.deepEqual(library.answer('/api/v2/tag/get', {}).data, [{ name: 'dark', imageCount: 2 }, { name: 'pet', imageCount: 1 }]);
});

test('keeps an item while its metadata is being synced, and drops a deleted one', async (t) => {
    const root = makeLibrary(t);
    const library = await Library.open(root);
    const listed = async () => {
        await library.scan();
        return ids(library.answer('/api/v2/item/get', {}));
    };
    fs.writeFileSync(inItem(root, 'cat', 'metadata.json'), '{"id":"ca');
    assert.deepEqual(await listed(), ['cat', 'owl']);
    fs.rmSync(inItem(root, 'cat', 'metadata.json'));
    assert.deepEqual(await listed(), ['cat', 'owl']);
    fs.rmSync(inItem(root, 'cat', 'Black Cat.png'));
    assert.deepEqual(await listed(), ['owl']);
    addItem(root, { id: 'cat', name: 'Cat', ext: 'png', tags: [], folders: [], modificationTime: 4 });
    assert.deepEqual(await listed(), ['cat', 'owl']);
});

test('serves the last good scan while the library is gone', async (t) => {
    const root = makeLibrary(t);
    const library = await Library.open(root);
    fs.renameSync(path.join(root, 'images'), path.join(root, 'elsewhere'));
    await assert.rejects(library.scan());
    assert.deepEqual(ids(library.answer('/api/v2/item/get', {})), ['cat', 'owl']);
});

test('notices changes on disk', async (t) => {
    const root = makeLibrary(t);
    const library = await Library.open(root);
    t.after(library.watch(assert.ifError));
    // File events are only reliable once the watcher has got going.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    addItem(root, { id: 'new', name: 'New', ext: 'png', tags: [], folders: [], modificationTime: 9 });
    for (let i = 0; i < 100 && library.items.length < 3; i++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(ids(library.answer('/api/v2/item/get', {})), ['new', 'cat', 'owl']);
});

test('finds files renamed or copied by syncing', async (t) => {
    const root = makeLibrary(t);
    const library = await Library.open(root);
    fs.renameSync(inItem(root, 'cat', 'Black Cat.png'), inItem(root, 'cat', 'Old Name.png'));
    fs.writeFileSync(inItem(root, 'cat', 'Old Name (conflicted copy 2026-03-12).png'), 'copy');
    assert.equal((await library.findItem('cat')).filePath, inItem(root, 'cat', 'Old Name.png'));
    assert.equal(await library.findItem('old'), undefined);
});

test('serves a library over HTTP without ever changing it', async (t) => {
    const root = makeLibrary(t);
    const library = await Library.open(root);
    const server = createServer({
        token: () => 'secret', port: PORT, findItem: (id) => library.findItem(id), answer: (pathname, query) => library.answer(pathname, query),
    });
    await server.listen('127.0.0.1');
    t.after(() => server.close());
    const call = (url, options) => fetch(`http://127.0.0.1:${PORT}${url}`, { headers: { authorization: 'Bearer secret' }, ...options });
    const before = snapshot(root);

    const answer = await (await call('/api/v2/item/get', { method: 'POST', body: '{"limit":1}' })).json();
    assert.deepEqual([answer.status, ids(answer.data), answer.data.total], ['success', ['cat'], 2]);
    assert.equal(await (await call('/file/cat')).text(), 'original of cat');
    assert.equal((await call('/rating/cat', { method: 'PUT', body: '{"star":1}' })).status, 403);
    assert.equal((await call('/api/v2/item/update', { method: 'POST', body: '{}' })).status, 403);
    for (const body of ['', 'null', '{"tags":"dark"}', '{"offset":-1}']) {
        assert.equal((await call('/api/v2/item/get', { method: 'POST', body })).status, 400, body);
    }
    await examine(root);
    assert.deepEqual(snapshot(root), before);
});

test('doctor reports lost edits, not bookkeeping', async (t) => {
    const root = makeLibrary(t);
    const cat = JSON.parse(fs.readFileSync(inItem(root, 'cat', 'metadata.json')));
    fs.writeFileSync(inItem(root, 'cat', COPY), JSON.stringify({ ...cat, tags: ['pet'], lastModified: 7 }));
    fs.writeFileSync(inItem(root, 'owl', COPY), fs.readFileSync(inItem(root, 'owl', 'metadata.json')));
    fs.rmSync(inItem(root, 'owl', 'Owl.png'));
    fs.mkdirSync(path.join(root, 'images', 'empty.info'));
    const report = await examine(root);
    assert.equal(report.copies.length, 2);
    assert.deepEqual(report.edits.map(({ id, changes }) => [id, changes]), [['cat', [{ field: 'tags', current: ['pet', 'dark'], copy: ['pet'] }]]]);
    assert.deepEqual(report.empty, ['empty']);
    assert.deepEqual(report.noOriginal, [{ id: 'owl', name: 'Owl' }]);
});

function snapshot(root) {
    return fs.readdirSync(root, { recursive: true }).sort().map((file) => {
        const { mtimeMs, size } = fs.statSync(path.join(root, file));
        return [file, mtimeMs, size];
    });
}
