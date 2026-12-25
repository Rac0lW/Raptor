# Raptor Plugin

**English** | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md)

An [Eagle](https://eagle.cool) plugin that lets the Raptor iOS app reach Eagle over a local network, Tailscale, or EasyTier, and serves the library's thumbnails and files. Phones can only read the library and rate items. The plugin runs in the background whenever Eagle runs, on port `47900` of every network the PC is on.

## Install

Download `Raptor.eagleplugin` from [Releases](https://github.com/Rac0lW/Raptor/releases/latest) and double-click it with Eagle open.

To run it from source, open Eagle's plugin panel (press `P`), choose **Developer options… → Import Local Project**, and pick the `plugin` folder.

## Pair a phone

Open **Raptor** from the **Service** tab of the plugin panel, then pick how the phone connects:

- **Local network**: pick this PC's address on the Wi-Fi. Type a host name, such as `my-pc.local`, only if it points to that address.
- **Tailscale**: the PC's Tailscale address is picked for you. Type its MagicDNS name if you prefer it.
- **EasyTier**: the PC's EasyTier address is picked for you if it starts with `10.`. If another VPN is listed too, pick the EasyTier address.

The page then shows the pairing QR code and link. **Reset pairing** disconnects every paired phone. On Windows, allow Eagle through the firewall when asked.

## Without Eagle

`raptor-server` serves a library to Raptor straight from its folder, with Eagle closed or not installed. It only ever reads the library, so it can't cause sync conflicts, and phones can't rate items through it. It needs Node.js 20 or later.

```sh
npm link                                        # once, in this folder
raptor-server serve ~/Pictures/My.library       # serves on port 47901 until you stop it
raptor-server pair                              # shows the pairing QR code; --host picks another address
raptor-server reset                             # disconnects every paired phone
raptor-server doctor ~/Pictures/My.library      # lists conflict copies and incomplete items
```

While a library is still syncing, an item keeps its last readable version. Changes show up within seconds, or within a minute if the system misses them.

## Test

Run `node --test` with Node.js 20 or later.

## Publish

1. Raise `version` in `plugin/manifest.json`.
2. Choose **Pack Plugin** from the plugin's `…` menu in Eagle's **Development** tab.
3. Attach the `.eagleplugin` file to a GitHub release, and submit it to the Eagle plugin store with the texts in [docs/plugin-store-listing.md](docs/plugin-store-listing.md).

## Acknowledgments

Originally derived from [Talon-Plugin](https://github.com/shana0440/Talon-Plugin) by `kwguo` (MIT License). QR code generation uses [qrcode-generator](plugin/vendor/LICENSE-qrcode.txt) by Kazuhiko Arase (MIT License).
