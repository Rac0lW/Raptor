#!/usr/bin/env node
// raptor-server: serves an Eagle library to Raptor without Eagle, read-only.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');
const { createServer } = require('../plugin/js/server.js');
const { addressChoices } = require('../plugin/js/addresses.js');
const qrcode = require('../plugin/vendor/qrcode.js');
const { Library } = require('./library.js');
const { examine, describe } = require('./doctor.js');

// Next to the plugin's 41597, so both can run.
const DEFAULT_PORT = '41598';
const TOKEN_FILE = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'raptor-server', 'token');

const USAGE = `Usage:
  raptor-server serve <path to .library> [--port ${DEFAULT_PORT}]
  raptor-server pair [--host <address or name>] [--port ${DEFAULT_PORT}]
  raptor-server reset                      disconnect every paired phone
  raptor-server doctor <path to .library>  list what syncing left behind

The library is only ever read.`;

async function main() {
    const { values, positionals: [command, root] } = parseArgs({
        allowPositionals: true,
        options: { port: { type: 'string', default: DEFAULT_PORT }, host: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
    const port = Number(values.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Not a port: ${values.port}`);
    if (values.help) return console.log(USAGE);
    if (command === 'serve' && root) return serve(path.resolve(root), port);
    if (command === 'doctor' && root) return console.log(describe(await examine(path.resolve(root))));
    if (command === 'pair') return pair(values.host, port);
    if (command === 'reset') {
        saveNewToken();
        return console.log('Every paired phone is disconnected. Run `raptor-server pair` to pair again.');
    }
    console.error(USAGE);
    process.exitCode = 2;
}

async function serve(root, port) {
    const library = await Library.open(root);
    readToken();
    const server = createServer({
        // Read on every request, so `reset` takes effect at once.
        token: readToken,
        findItem: (id) => library.findItem(id),
        answer: (pathname, query) => library.answer(pathname, query),
        port,
    });
    await server.listen('0.0.0.0');
    const stopWatching = library.watch((error) => console.error(`Cannot rescan the library: ${error.message}`));
    console.log(`Serving ${library.items.length} items of ${path.basename(root)}, read-only, on port ${port}.\nRun \`raptor-server pair\` to pair a phone.`);
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.once(signal, () => {
            stopWatching();
            server.close();
        });
    }
}

function pair(host, port) {
    const { local, tailscale, easytier } = addressChoices();
    const choices = [...local, ...tailscale, ...easytier];
    const address = host || (choices[0] && choices[0].address);
    if (!address) throw new Error('This computer has no network address. Connect it, or pass --host.');
    const link = `raptor://connect?url=${encodeURIComponent(`http://${address}:${port}`)}&token=${readToken()}`;
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    console.log(`${qr.createASCII(1, 2)}\n\n${link}\n\nThe code connects to ${address}. Scan it in Raptor, or paste the link.`);
    const others = choices.filter((choice) => choice.address !== address);
    if (others.length > 0) console.log(`Other addresses for --host: ${others.map(({ label }) => label).join(', ')}`);
}

function readToken() {
    try {
        return fs.readFileSync(TOKEN_FILE, 'utf8').trim() || saveNewToken();
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return saveNewToken();
    }
}

function saveNewToken() {
    const token = crypto.randomBytes(24).toString('base64url');
    fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
    fs.writeFileSync(TOKEN_FILE, token, { mode: 0o600 });
    return token;
}

main().catch((error) => {
    console.error(error.code === 'EADDRINUSE' ? 'The port is used by another program. Pass another one with --port.' : error.message);
    process.exitCode = 1;
});
