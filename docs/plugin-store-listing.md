# Eagle Plugin Center Listing

Copy these fields into the Eagle Plugin Center submission form.
- Cover image: [plugin-cover.png](plugin-cover.png)
- Plugin icon: `plugin/logo.png`

## Name

Raptor

## Short description

Companion bridge for Raptor on iPhone and iPad — scan a QR code to browse your Eagle library and rate items over Wi-Fi, Tailscale, or EasyTier.

## Introduction

**Raptor** connects your open Eagle library to the **Raptor** app on iPhone and iPad with a quick QR scan.

### Features

- **Flexible networking**: connect over local Wi-Fi, Tailscale, or EasyTier mesh VPN, with optional custom host names or MagicDNS.
- **Full browsing & media streaming**: browse folders, tags, thumbnails, original images, and stream videos with HTTP Range support.
- **Safe by design**: paired devices have read-only access to your library files and can only update star ratings (`0–5`). They cannot move, rename, import, or delete items.
- **Instant revocation**: every request requires a random pairing token. Click **Reset pairing** anytime to rotate the token and disconnect all paired devices.

### Getting started

1. Install this plugin and open **Raptor** from the **Service** tab in Eagle's plugin panel (`P`).
2. Select **Local Wi-Fi**, **Tailscale**, or **EasyTier** and verify the detected address.
3. Scan the QR code (or copy the pairing link) in the Raptor iOS app.

### Technical & privacy notes

- Runs as an Eagle background service on port `47900` across all network interfaces (`0.0.0.0`). On Windows, allow Eagle through the firewall when prompted.
- Traffic uses HTTP directly between your computer and your paired device on your local network or private VPN (Tailscale / EasyTier), with no third-party relay server.
- Requires the Raptor companion app on iOS / iPadOS 18 or later.

### Acknowledgments

Originally derived from [Talon-Plugin](https://github.com/shana0440/Talon-Plugin) by `kwguo` (MIT License).

## Changelog

- Independent Raptor branding, redesigned pairing interface with dark/light theme support, and one-click link copy.
- Dedicated plugin ID and default port (`47900`).
- Support for Local Wi-Fi, Tailscale, and EasyTier, with read-only library access and star-rating support.

## Review notes

To test the plugin without the iOS app, use another browser or `curl` on the same network:

1. Open **Raptor** from the **Service** tab, choose **Local Wi-Fi**, and click **Copy link** to get the `token` parameter.
2. Request `http://<address>:47900/api/library/info?token=<token>` — returns the open library's metadata (`200 OK`).
3. Request `http://<address>:47900/thumbnail/<item-id>?token=<token>` — streams the item's thumbnail (`200 OK`).
4. Repeating either request without a valid token returns `401 Unauthorized`; write endpoints such as `/api/item/moveToTrash` return `403 Forbidden`.
