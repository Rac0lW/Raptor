const test = require('node:test');
const assert = require('node:assert/strict');
const { addressChoices } = require('../plugin/js/addresses.js');

const ipv4 = (address) => [{ address, family: 'IPv4', internal: false }];
const addresses = (interfaces) => Object.fromEntries(
    Object.entries(addressChoices(interfaces)).map(([mode, choices]) => [mode, choices.map((choice) => choice.address)]),
);

test('sorts each address into the way it connects', () => {
    assert.deepEqual(addresses({
        en0: ipv4('192.168.50.132'),
        utun3: ipv4('100.101.102.103'),
        utun5: ipv4('10.126.126.88'),
        utun24: ipv4('172.18.0.1'),
    }), { local: ['192.168.50.132'], tailscale: ['100.101.102.103'], easytier: ['10.126.126.88'] });
});

test('finds EasyTier on Linux and Windows', () => {
    assert.deepEqual(addresses({ tun0: ipv4('10.126.126.2') }).easytier, ['10.126.126.2']);
    assert.deepEqual(addresses({ et_1a2b: ipv4('10.126.126.3') }), { local: [], tailscale: [], easytier: ['10.126.126.3'] });
});

test('keeps a 10.x.x.x Wi-Fi in the local network', () => {
    assert.deepEqual(addresses({ en0: ipv4('10.0.0.5') }), { local: ['10.0.0.5'], tailscale: [], easytier: [] });
});
