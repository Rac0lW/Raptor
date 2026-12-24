const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../plugin/js/server.js');

const PORT = 45997;
const EAGLE_PORT = 45995;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eagle-plugin-'));
const video = path.join(dir, 'video.mp4');
const image = path.join(dir, 'image.png');
fs.writeFileSync(video, Buffer.alloc(20_000_000));
fs.writeFileSync(image, 'small image');

const items = {
    video: { filePath: video, thumbnailPath: image, noThumbnail: false },
    bareVideo: { filePath: video, thumbnailPath: '', noThumbnail: true },
    smallImage: { filePath: image, thumbnailPath: '', noThumbnail: true },
};
const eagleCalls = [];
const eagle = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
        eagleCalls.push({ method: req.method, url: req.url, body, authorization: req.headers.authorization });
        res.end('{"status":"success"}');
    });
});
const server = createServer({
    token: () => 'secret',
    findItem: async (id) => items[id],
    port: PORT,
    eagleApi: { host: '127.0.0.1', port: EAGLE_PORT },
});

function request(url, { method = 'GET', headers = {}, body, stopEarly = false } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            host: '127.0.0.1', port: PORT, path: url, method, agent: false,
            headers: { authorization: 'Bearer secret', ...headers },
        }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => {
                chunks.push(chunk);
                if (stopEarly) { res.destroy(); resolve(); }
            });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
            res.on('error', stopEarly ? () => {} : reject);
        });
        req.on('error', reject);
        req.end(body);
    });
}

test.before(async () => {
    await new Promise((resolve) => eagle.listen(EAGLE_PORT, '127.0.0.1', resolve));
    await server.listen('127.0.0.1');
});
test.after(async () => {
    await server.close();
    eagle.close();
    eagle.closeAllConnections();
    fs.rmSync(dir, { recursive: true });
});

test('refuses a wrong token', async () => {
    assert.equal((await request('/file/video', { headers: { authorization: 'Bearer wrong' } })).status, 401);
});

test('forwards reads and queries without the pairing token', async () => {
    eagleCalls.length = 0;
    assert.equal((await request('/api/item/list?limit=5&token=secret')).status, 200);
    assert.equal((await request('/api/v2/item/query', { method: 'POST', body: '{"query":"cat"}' })).status, 200);
    assert.deepEqual(eagleCalls, [
        { method: 'GET', url: '/api/item/list?limit=5', body: '', authorization: undefined },
        { method: 'POST', url: '/api/v2/item/query', body: '{"query":"cat"}', authorization: undefined },
    ]);
});

test('never forwards calls that could change the library', async () => {
    eagleCalls.length = 0;
    const refused = [
        ['/api/item/moveToTrash', 403], ['/api/item/addFromPath', 403], ['/api/library/switch', 403],
        ['/api/v2/item/update', 403], ['/api/item/list/../moveToTrash', 403], ['/api/item/%6doveToTrash', 403],
        ['/api/item/list', 405],
    ];
    for (const [url, status] of refused) assert.equal((await request(url, { method: 'POST' })).status, status, url);
    assert.deepEqual(eagleCalls, []);
});

test('saves a rating and nothing else', async () => {
    eagleCalls.length = 0;
    const rate = (id, body, method = 'PUT') => request(`/rating/${id}`, { method, body });
    assert.equal((await rate('video', '{"star":5,"isDeleted":true,"id":"smallImage"}')).status, 200);
    assert.deepEqual(eagleCalls.map(({ url, body }) => [url, JSON.parse(body)]), [
        ['/api/v2/item/update', { id: 'video', star: 5 }],
    ]);

    eagleCalls.length = 0;
    for (const body of ['', 'null', '{}', '{"star":6}', '{"star":-1}', '{"star":2.5}', '{"star":"5"}', `{"star":5,"x":"${'x'.repeat(2000)}"}`]) {
        assert.equal((await rate('video', body)).status, 400, body.slice(0, 40));
    }
    assert.equal((await rate('missing', '{"star":5}')).status, 404);
    assert.equal((await rate('video', '{"star":5}', 'POST')).status, 405);
    assert.equal((await request('/rating/video', { method: 'PUT', body: '{"star":5}', headers: { authorization: 'Bearer wrong' } })).status, 401);
    assert.deepEqual(eagleCalls, []);
});

test('answers 304 until the file changes', async () => {
    const first = await request('/thumbnail/video');
    assert.equal(first.body.toString(), 'small image');
    const again = await request('/thumbnail/video', { headers: { 'if-none-match': first.headers.etag } });
    assert.equal(again.status, 304);
    assert.equal(again.body.length, 0);
    assert.equal((await request('/thumbnail/video', { headers: { 'if-none-match': '"old"' } })).status, 200);
});

test('serves ranges, and the whole file when If-Range is outdated', async () => {
    const part = await request('/file/smallImage', { headers: { range: 'bytes=0-4' } });
    assert.equal(part.status, 206);
    assert.equal(part.body.toString(), 'small');
    const outdated = await request('/file/smallImage', { headers: { range: 'bytes=0-4', 'if-range': '"old"' } });
    assert.equal(outdated.status, 200);
    assert.equal(outdated.body.toString(), 'small image');
});

test('falls back to the original only for images', async () => {
    assert.equal((await request('/thumbnail/smallImage')).body.toString(), 'small image');
    assert.equal((await request('/thumbnail/bareVideo')).status, 404);
});

test('closes the file when the phone stops early', { skip: process.platform === 'win32' }, async () => {
    const openFiles = () => fs.readdirSync('/dev/fd').length;
    const before = openFiles();
    for (let i = 0; i < 30; i++) await request('/file/video', { stopEarly: true });
    for (let i = 0; i < 40 && openFiles() > before + 3; i++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(openFiles() <= before + 3, `${openFiles() - before} files still open`);
});
