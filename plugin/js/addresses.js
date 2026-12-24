// The IPv4 addresses of this PC that a phone could reach, for each way to connect.

const os = require('os');

// Adapters of containers, virtual machines, and VPN tunnels; phones on the Wi-Fi can't reach them.
const VIRTUAL_ADAPTER = /docker|^br-|^veth|^virbr|^vboxnet|virtualbox|^vmnet|vmware|hyper-v|vethernet|wsl|^podman|^cni|^flannel|^lxc|^lxd|^zt|^utun|^tun|^tap|^ppp|^wg/i;

// EasyTier's tunnel adapters: utun* on macOS, tun* on Linux, et_* on Windows.
const EASYTIER_ADAPTER = /^utun|^tun|^tap|^et_|easytier/i;

function interfaceAddresses(interfaces) {
    return Object.entries(interfaces).flatMap(([name, addresses]) => addresses
        .filter((address) => (address.family === 'IPv4' || address.family === 4) && !address.internal)
        .map((address) => ({ name, address: address.address })));
}

// Tailscale hands out addresses from the carrier-grade NAT range, 100.64.0.0/10.
function isTailscale(address) {
    const [first, second] = address.split('.').map(Number);
    return first === 100 && second >= 64 && second <= 127;
}

// EasyTier networks usually use 10.x.x.x (10.126.126.0/24 by default). Other VPNs can look the same, so the user picks.
function isEasyTier({ name, address }) {
    return address.startsWith('10.') && EASYTIER_ADAPTER.test(name);
}

function isLinkLocal(address) {
    return address.startsWith('169.254.');
}

/** @returns {{local: Choice[], tailscale: Choice[], easytier: Choice[]}} where Choice is `{address, label}` */
function addressChoices(interfaces = os.networkInterfaces()) {
    const all = interfaceAddresses(interfaces).filter(({ address }) => !isLinkLocal(address));
    const choice = ({ name, address }) => ({ address, label: `${address} (${name})` });
    const local = all.filter((entry) => !isTailscale(entry.address) && !isEasyTier(entry) && !VIRTUAL_ADAPTER.test(entry.name)).map(choice);
    const tailscale = all.filter(({ address }) => isTailscale(address)).map(choice);
    const easytier = all.filter(isEasyTier).map(choice);
    return { local, tailscale, easytier };
}

module.exports = { addressChoices };
