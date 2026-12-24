# Plugin Center listing

Paste these into the Eagle plugin submission form. Upload [plugin-cover.png](plugin-cover.png) as the cover; the icon is `plugin/logo.png`.

## Name

Raptor

## Short description

Pair your iPhone by QR code to browse this Eagle library from Raptor.

## Introduction

This plugin connects Raptor on your iPhone to the library open in Eagle.

How to use it:

1. After installing, open Raptor from the Service tab of the plugin panel.
2. Choose how your phone connects: Local network, Tailscale, or EasyTier.
3. Scan the QR code with Raptor.

Paired phones can browse folders, thumbnails, and original files, and rate items.

What you should know:

- The plugin runs in the background whenever Eagle runs and opens port 41597 on every network this PC is on, so a firewall may ask you to allow Eagle.
- It sends your library's items, thumbnails, and original files to the phones you pair. Phones can set item ratings, but cannot change anything else in the library.
- Every request must carry the pairing token from the QR code. Reset pairing creates a new token and disconnects every paired phone.
- Phones connect over unencrypted HTTP on your local network, tailnet, or EasyTier network.
- It needs Raptor on an iPhone.

## Changelog

Initial release.

## Review notes

The main workflow needs Raptor. Without it, check the plugin from a computer on the same network:

1. Open the plugin window, choose Local network, and copy the `token` from the link under the QR code.
2. Open `http://<address>:41597/api/library/info?token=<token>`; it returns the open library's info.
3. Open `http://<address>:41597/thumbnail/<item id>?token=<token>`; it returns the item's thumbnail. Without the token, both answer 401.
