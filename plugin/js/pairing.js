// Runs the server in the background and shows the pairing page in the plugin window.

const MODES = {
    local: {
        addressLabel: 'Local network address',
        nameLabel: 'Host name (optional)',
        namePlaceholder: 'studio-mac.local',
        hint: 'Keep your iPhone or iPad on the same Wi-Fi network. Only enter a host name if it resolves to the address selected above.',
        missing: 'No local network address was detected. Connect this computer to Wi-Fi or Ethernet, then reopen this window.',
    },
    tailscale: {
        addressLabel: 'Tailscale address',
        nameLabel: 'MagicDNS name (optional)',
        namePlaceholder: 'studio-mac.tailnet-name.ts.net',
        hint: 'Sign in to the same tailnet on both devices. Use a MagicDNS name if you prefer a stable address.',
        missing: 'No Tailscale address was found on this computer. Start Tailscale and sign in, then try again.',
    },
    easytier: {
        addressLabel: 'EasyTier address',
        nameLabel: 'Host name (optional)',
        namePlaceholder: 'studio-mac.et.net',
        hint: 'Join the same EasyTier network on both devices. If another VPN tunnel is listed, select the EasyTier address.',
        missing: 'No EasyTier 10.x tunnel address was found. Start EasyTier and join your network, then try again.',
    },
};

const LIGHT_THEMES = ['LIGHT', 'LIGHTGRAY'];

function followTheme(theme) {
    const name = String(theme).toUpperCase();
    const dark = name === 'AUTO' ? eagle.app.isDarkColors() : !LIGHT_THEMES.includes(name);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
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
    let currentLink = '';
    let copyTimer = null;
    let applying = Promise.resolve();

    const $ = (id) => document.getElementById(id);
    const page = {
        modes: document.querySelectorAll('input[name="mode"]'),
        address: $('address'),
        addressLabel: $('address-label'),
        name: $('name'),
        nameLabel: $('name-label'),
        hint: $('hint'),
        pill: $('status-pill'),
        pillText: $('status-pill-text'),
        endpoint: $('endpoint'),
        status: $('status'),
        problemBox: $('problem-box'),
        pairing: $('pairing'),
        qr: $('qr'),
        link: $('link'),
        copy: $('copy'),
        reset: $('reset'),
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
    page.copy.addEventListener('click', async () => {
        if (!currentLink) return;
        const copied = await copyText(currentLink);
        if (!copied) return;
        clearTimeout(copyTimer);
        page.copy.textContent = 'Copied!';
        copyTimer = setTimeout(() => { page.copy.textContent = 'Copy link'; }, 1800);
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
        if (choices.length > 0) {
            page.address.disabled = false;
            page.address.replaceChildren(...choices.map((choice) => new Option(choice.label, choice.address, false, choice.address === address)));
        } else {
            page.address.disabled = true;
            page.address.replaceChildren(new Option('No address available', '', true, true));
        }
        page.nameLabel.textContent = mode.nameLabel;
        page.name.placeholder = mode.namePlaceholder;
        if (document.activeElement !== page.name) page.name.value = settings.name[settings.mode] || '';
        page.hint.textContent = mode.hint;

        if (!listening) {
            try {
                // All interfaces, so the phone can reach the PC on any address (Wi-Fi, Tailscale, EasyTier, host name).
                await server.listen('0.0.0.0');
                listening = true;
                eagle.log.info(`Raptor: listening on 0.0.0.0:${PORT}`);
            } catch (error) {
                eagle.log.error(`Raptor: cannot listen on port ${PORT}: ${error.message}`);
                return showProblem(
                    error.code === 'EADDRINUSE'
                        ? `Port ${PORT} is already in use by another program. Close it, then reopen this window.`
                        : `Cannot listen on port ${PORT}: ${error.message}`,
                    'error',
                    `Port ${PORT} busy`,
                );
            }
        }
        if (!address) return showProblem(mode.missing, 'warn', `Port ${PORT} · No address`);

        const host = settings.name[settings.mode] || address;
        const baseURL = `http://${host}:${PORT}`;
        currentLink = `raptor://connect?url=${encodeURIComponent(baseURL)}&token=${settings.token}`;

        const qr = qrcode(0, 'M');
        qr.addData(currentLink);
        qr.make();
        page.qr.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true, alt: 'Pairing QR code' });
        page.link.textContent = currentLink;
        page.endpoint.textContent = `${host}:${PORT}`;
        page.pill.dataset.state = 'ok';
        page.pillText.textContent = `Listening · :${PORT}`;
        page.status.textContent = '';
        page.status.classList.remove('problem');
        page.problemBox.hidden = true;
        page.pairing.hidden = false;
        page.copy.disabled = false;
    }

    function showProblem(text, state, pillLabel) {
        currentLink = '';
        page.endpoint.textContent = '';
        page.pill.dataset.state = state;
        page.pillText.textContent = pillLabel;
        page.status.textContent = text;
        page.status.classList.add('problem');
        page.pairing.hidden = true;
        page.problemBox.hidden = false;
        page.copy.disabled = true;
    }

    async function copyText(text) {
        try {
            if (typeof eagle !== 'undefined' && eagle.clipboard && typeof eagle.clipboard.writeText === 'function') {
                eagle.clipboard.writeText(text);
                return true;
            }
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch {
            // Fall back to execCommand below.
        }
        const box = document.createElement('textarea');
        box.value = text;
        box.style.position = 'fixed';
        box.style.opacity = '0';
        document.body.appendChild(box);
        box.select();
        const ok = document.execCommand('copy');
        box.remove();
        return ok;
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
