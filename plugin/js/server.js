// The HTTP server that paired phones talk to.
//
//   /api/*           forwards read-only calls to Eagle's Web API on this PC
//   /thumbnail/<id>  streams the item's thumbnail, or the image itself when Eagle made none
//   /file/<id>       streams the item's original file
//   /rating/<id>     PUT {"star": 0-5} rates the item, the only change a phone can make
//
// raptor-server runs it without Eagle: it passes `answer`, and then nothing can be changed.
//
// Every request carries the pairing token, as `Authorization: Bearer <token>` or `?token=<token>`.
// Files support HTTP Range requests, which iOS needs to stream and seek videos.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream');

const PORT = 41597;
const EAGLE_API = { host: '127.0.0.1', port: 41595 };

// The Eagle calls a phone may make. Anything else could change the library or import any file of this PC.
const READ = ['GET', 'HEAD'];
const READ_OR_QUERY = ['GET', 'HEAD', 'POST'];
const EAGLE_CALLS = new Map([
    ['/api/application/info', READ],
    ['/api/folder/list', READ],
    ['/api/folder/listRecent', READ],
    ['/api/item/info', READ],
    ['/api/item/list', READ],
    ['/api/item/thumbnail', READ],
    ['/api/library/info', READ],
    ['/api/v2/app/info', READ],
    ['/api/v2/folder/get', READ_OR_QUERY],
    ['/api/v2/item/countAll', READ],
    ['/api/v2/item/get', READ_OR_QUERY],
    ['/api/v2/item/getComments', READ],
    ['/api/v2/item/query', ['POST']],
    ['/api/v2/library/info', READ],
    ['/api/v2/tag/get', READ_OR_QUERY],
    ['/api/v2/tag/getRecentTags', READ],
    ['/api/v2/tag/getStarredTags', READ],
    ['/api/v2/tagGroup/get', READ],
]);

const CONTENT_TYPES = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
    tif: 'image/tiff', tiff: 'image/tiff', ico: 'image/x-icon',
    mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg',
    pdf: 'application/pdf', txt: 'text/plain; charset=utf-8',
};

/**
 * @param {object} options
 * @param {() => string} options.token - the current pairing token
 * @param {(id: string) => Promise<{filePath: string, thumbnailPath: string, noThumbnail: boolean} | undefined>} options.findItem
 * @param {number} [options.port]
 * @param {{host: string, port: number}} [options.eagleApi]
 * @param {(pathname: string, query: object) => object | undefined} [options.answer] - answers API calls in Eagle's place, read-only
 */
function createServer({ token, findItem, port = PORT, eagleApi = EAGLE_API, answer }) {
    const sockets = new Set();
    const server = http.createServer((req, res) => {
        handle(req, res, { token: token(), findItem, eagleApi, answer }).catch((error) => {
            if (res.headersSent) res.destroy();
            else sendText(res, 500, error.message);
        });
    });
    server.on('connection', (socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
    });

    return {
        /** Listens on `host` only (`0.0.0.0` for every IPv4 interface). Resolves once listening; rejects with the listen error. */
        async listen(host) {
            await this.close();
            await new Promise((resolve, reject) => {
                server.once('error', reject);
                server.listen(port, host, () => {
                    server.off('error', reject);
                    resolve();
                });
            });
        },
        /** Stops listening and drops every open connection. */
        close() {
            if (!server.listening) return Promise.resolve();
            const closed = new Promise((resolve) => server.close(() => resolve()));
            for (const socket of [...sockets]) socket.destroy();
            return closed;
        },
    };
}

async function handle(req, res, { token, findItem, eagleApi, answer }) {
    res.setHeader('X-Raptor-Plugin', '1');
    const url = new URL(req.url, 'http://plugin');
    if (!carriesToken(req, url, token)) return sendText(res, 401, 'Pair this phone again: the pairing token is wrong.');
    url.searchParams.delete('token');

    if (url.pathname.startsWith('/api/')) {
        const methods = EAGLE_CALLS.get(url.pathname);
        if (!methods) return sendText(res, 403, 'Phones can only read and rate items.');
        if (!methods.includes(req.method)) return sendText(res, 405, 'Method not allowed');
        return answer ? sendAnswer(req, res, url.pathname, answer) : forwardToEagle(req, res, url, eagleApi);
    }

    const rated = url.pathname.match(/^\/rating\/([^/]+)$/);
    if (rated) {
        if (req.method !== 'PUT') return sendText(res, 405, 'Method not allowed');
        if (answer) return sendText(res, 403, 'This server is read-only.');
        return saveRating(req, res, decodeURIComponent(rated[1]), { findItem, eagleApi });
    }

    const match = url.pathname.match(/^\/(thumbnail|file)\/([^/]+)$/);
    if (!match) return sendText(res, 404, 'Not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed');

    const [, kind, id] = match;
    const item = await findItem(decodeURIComponent(id));
    if (!item) return sendText(res, 404, 'No item with this ID in the library open in Eagle.');
    if (kind === 'file') return sendFile(req, res, item.filePath);
    if (!item.noThumbnail && item.thumbnailPath) return sendFile(req, res, item.thumbnailPath);
    if (contentType(item.filePath).startsWith('image/')) return sendFile(req, res, item.filePath);
    return sendText(res, 404, 'This item has no thumbnail.');
}

function carriesToken(req, url, token) {
    const bearer = (req.headers.authorization || '').match(/^Bearer (.+)$/);
    const given = bearer ? bearer[1] : url.searchParams.get('token') || '';
    const digest = (text) => crypto.createHash('sha256').update(text).digest();
    return Boolean(token) && crypto.timingSafeEqual(digest(given), digest(token));
}

function forwardToEagle(req, res, url, eagleApi) {
    const headers = { ...req.headers, host: `${eagleApi.host}:${eagleApi.port}` };
    delete headers.authorization;
    const upstream = http.request({ ...eagleApi, method: req.method, path: url.pathname + url.search, headers }, (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        pipeline(answer, res, () => {});
    });
    res.on('close', () => upstream.destroy());
    upstream.on('error', () => {
        if (res.headersSent) res.destroy();
        else sendText(res, 502, 'Eagle is not answering. Make sure Eagle is running.');
    });
    req.pipe(upstream);
}

/** Answers like Eagle's Web API V2, for POST calls only. */
async function sendAnswer(req, res, pathname, answer) {
    if (req.method !== 'POST') return sendText(res, 405, 'Method not allowed');
    const query = await readJSON(req, 100_000);
    if (!isQuery(query)) return sendText(res, 400, 'Not a valid query.');
    const data = answer(pathname, query);
    if (!data) return sendText(res, 404, 'This server does not answer that call.');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ status: 'success', data }));
}

function isQuery(query) {
    const optional = (value, check) => value === undefined || check(value);
    const isCount = (value) => Number.isInteger(value) && value >= 0;
    const isTexts = (value) => Array.isArray(value) && value.every((text) => typeof text === 'string');
    return query !== null && typeof query === 'object'
        && [query.offset, query.limit, query.rating].every((value) => optional(value, isCount))
        && [query.folders, query.tags, query.keywords, query.fields].every((value) => optional(value, isTexts))
        && optional(query.query, (value) => typeof value === 'string');
}

/** Eagle's update call can also rename, move and trash items, so it gets nothing from the phone but a checked rating. */
async function saveRating(req, res, id, { findItem, eagleApi }) {
    const star = await readStar(req);
    if (star === null) return sendText(res, 400, 'Send {"star": n} with a whole number from 0 to 5.');
    if (!await findItem(id)) return sendText(res, 404, 'No item with this ID in the library open in Eagle.');
    const status = await updateItem(eagleApi, { id, star });
    if (status !== 200) return sendText(res, 502, 'Eagle did not save the rating.');
    return sendText(res, 200, 'Saved');
}

/** Returns the rating in the request body, or `null` if it holds no valid one. */
async function readStar(req) {
    const { star } = await readJSON(req, 1000) || {};
    return Number.isInteger(star) && star >= 0 && star <= 5 ? star : null;
}

/** Returns the request body, or `null` if it is no JSON or longer than `maxLength`. */
async function readJSON(req, maxLength) {
    req.setEncoding('utf8');
    let body = '';
    for await (const chunk of req) {
        body += chunk;
        if (body.length > maxLength) return null;
    }
    try {
        return JSON.parse(body);
    } catch {
        return null;
    }
}

/** Resolves to Eagle's status code, or `null` when Eagle does not answer. */
function updateItem(eagleApi, change) {
    return new Promise((resolve) => {
        const request = http.request({
            ...eagleApi, method: 'POST', path: '/api/v2/item/update', headers: { 'Content-Type': 'application/json' }, timeout: 10_000,
        }, (answer) => {
            answer.resume();
            resolve(answer.statusCode);
        });
        request.on('timeout', () => request.destroy());
        request.on('error', () => resolve(null));
        request.end(JSON.stringify(change));
    });
}

function contentType(filePath) {
    return CONTENT_TYPES[path.extname(filePath).slice(1).toLowerCase()] || 'application/octet-stream';
}

async function sendFile(req, res, filePath) {
    const stat = await fs.promises.stat(filePath).catch(() => null);
    if (!stat || !stat.isFile()) return sendText(res, 404, 'The file is missing from the library.');

    const etag = `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
    const lastModified = stat.mtime.toUTCString();
    const headers = {
        'Content-Type': contentType(filePath),
        'Accept-Ranges': 'bytes',
        'ETag': etag,
        'Last-Modified': lastModified,
        'Cache-Control': 'private, no-cache',
    };
    if (matchesETag(req.headers['if-none-match'], etag)) {
        res.writeHead(304, headers);
        return res.end();
    }
    const ifRange = req.headers['if-range'];
    const unchanged = !ifRange || ifRange === etag || ifRange === lastModified;
    const range = unchanged ? parseRange(req.headers.range, stat.size) : null;
    if (range === 'unsatisfiable') {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` });
        return res.end();
    }
    if (range) {
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`, 'Content-Length': range.end - range.start + 1 });
    } else {
        res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    }
    if (req.method === 'HEAD' || stat.size === 0) return res.end();
    // Closes the file when the phone stops early, as video players do on every seek.
    pipeline(fs.createReadStream(filePath, range || {}), res, () => {});
}

function matchesETag(header, etag) {
    return (header || '').split(',').some((tag) => ['*', etag].includes(tag.trim().replace(/^W\//, '')));
}

/** Returns `{start, end}` for one satisfiable byte range, `'unsatisfiable'`, or `null` to send the whole file. */
function parseRange(header, size) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(header || '');
    if (!match || (match[1] === '' && match[2] === '')) return null;
    if (match[1] === '') {
        const suffixLength = Number(match[2]);
        if (suffixLength === 0 || size === 0) return 'unsatisfiable';
        return { start: Math.max(0, size - suffixLength), end: size - 1 };
    }
    const start = Number(match[1]);
    const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
    if (start >= size || start > end) return 'unsatisfiable';
    return { start, end };
}

function sendText(res, status, text) {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(text);
}

module.exports = { PORT, createServer };
