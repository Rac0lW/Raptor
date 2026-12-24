// Runs the server in the background and shows the pairing page in the plugin window.

const MODES = {
    local: {
        addressLabel: 'Address',
        nameLabel: 'Host name (optional)',
        namePlaceholder: 'my-pc.local',
        hint: 'Your phone must be on the same network. Type a host name only if it points to the address above.',
        missing: 'This PC has no local network address. Connect it to your Wi-Fi or Ethernet.',
    },
    tailscale: {
        addressLabel: 'Tailscale address',
        nameLabel: 'MagicDNS name (optional)',
        namePlaceholder: 'my-pc.tailnet-name.ts.net',
        hint: 'Your phone must be signed in to the same tailnet.',
        missing: 'This PC has no Tailscale address. Start Tailscale and sign in.',
    },
    easytier: {
        addressLabel: 'EasyTier address',
        nameLabel: 'Host name (optional)',
        namePlaceholder: 'my-pc.et.net',
        hint: 'Your phone must be in the same EasyTier network. If another VPN is listed too, pick the EasyTier address.',
        missing: 'This PC has no EasyTier address starting with 10. Start EasyTier and join your network.',
    },
};

const LIGHT_THEMES = ['LIGHT', 'LIGHTGRAY'];

function followTheme(theme) {
    const name = String(theme).toUpperCase();
    const dark = name === 'AUTO' ? eagle.app.isDarkColors() : !LIGHT_THEMES.includes(name);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

eagle.onThemeChanged(followTheme);

eagle.onPluginCreate((plugin) => {
    followTheme(eagle.app.theme);

    const path = require('path');
    const crypto = require('crypto');
    const qrcode = require(path.join(plugin.path, 'vendor', 'qrcode.js'));
    const { addressChoices } = require(path.join(plugin.path, 'js', 'addresses.js'));
    const { PORT, createServer } = require(path.join(plugin.path, 'js', 'server.js'));

    const settings = loadSettings();
    const server = createServer({
        token: () => settings.token,
        findItem: (id) => eagle.item.getById(id),
    });
    let listening = false;
    let applying = Promise.resolve();

    const $ = (id) => document.getElementById(id);
    const page = {
        modes: document.querySelectorAll('input[name="mode"]'),
        address: $('address'), addressLabel: $('address-label'),
        name: $('name'), nameLabel: $('name-label'), hint: $('hint'),
        status: $('status'), pairing: $('pairing'), qr: $('qr'), link: $('link'), reset: $('reset'),
    };

    page.modes.forEach((radio) => radio.addEventListener('change', () => {
        settings.mode = radio.value;
        saveAndApply();
    }));
    page.address.addEventListener('change', () => {
        settings.address[settings.mode] = page.address.value;
        saveAndApply();
    });
    page.name.addEventListener('input', () => {
        settings.name[settings.mode] = page.name.value.trim();
        saveAndApply();
    });
    page.reset.addEventListener('click', () => {
        if (!confirm('Every paired phone will be disconnected and must scan the new code. Reset pairing?')) return;
        settings.token = newToken();
        saveAndApply();
    });
    eagle.onPluginShow(apply);

    apply();

    function saveAndApply() {
        localStorage.setItem('settings', JSON.stringify(settings));
        apply();
    }

    // One at a time, so renders never race on the server.
    function apply() {
        applying = applying.then(render, render);
        return applying;
    }

    async function render() {
        const mode = MODES[settings.mode];
        const choices = addressChoices()[settings.mode];
        const address = choices.some((choice) => choice.address === settings.address[settings.mode])
            ? settings.address[settings.mode]
            : choices[0] && choices[0].address;

        page.modes.forEach((radio) => { radio.checked = radio.value === settings.mode; });
        page.addressLabel.textContent = mode.addressLabel;
        page.address.replaceChildren(...choices.map((choice) => new Option(choice.label, choice.address, false, choice.address === address)));
        page.nameLabel.textContent = mode.nameLabel;
        page.name.placeholder = mode.namePlaceholder;
        if (document.activeElement !== page.name) page.name.value = settings.name[settings.mode] || '';
        page.hint.textContent = mode.hint;

        if (!listening) {
            try {
                // All interfaces, so the phone can reach the PC on any address (Wi-Fi, Tailscale, host name).
                await server.listen('0.0.0.0');
                listening = true;
                eagle.log.info(`Raptor: listening on 0.0.0.0:${PORT}`);
            } catch (error) {
                eagle.log.error(`Raptor: cannot listen on port ${PORT}: ${error.message}`);
                return showProblem(error.code === 'EADDRINUSE'
                    ? `Port ${PORT} is used by another program. Close it, then reopen this window.`
                    : `Cannot listen on port ${PORT}: ${error.message}`);
            }
        }
        if (!address) return showProblem(mode.missing);

        const baseURL = `http://${settings.name[settings.mode] || address}:${PORT}`;
        const link = `raptor://connect?url=${encodeURIComponent(baseURL)}&token=${settings.token}`;
        const qr = qrcode(0, 'M');
        qr.addData(link);
        qr.make();
        page.qr.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true, alt: 'Pairing QR code' });
        page.link.textContent = link;
        page.status.textContent = `Listening on port ${PORT} on every network of this PC. The code connects to ${settings.name[settings.mode] || address}.`;
        page.status.classList.remove('problem');
        page.pairing.hidden = false;
    }

    function showProblem(text) {
        page.status.textContent = text;
        page.status.classList.add('problem');
        page.pairing.hidden = true;
    }

    function loadSettings() {
        const saved = JSON.parse(localStorage.getItem('settings') || '{}');
        const loaded = { address: {}, name: {}, ...saved };
        if (!MODES[loaded.mode]) loaded.mode = 'local';
        if (!loaded.token) {
            loaded.token = newToken();
            localStorage.setItem('settings', JSON.stringify(loaded));
        }
        return loaded;
    }

    function newToken() {
        return crypto.randomBytes(24).toString('base64url');
    }
});
