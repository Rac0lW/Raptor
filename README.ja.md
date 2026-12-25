# Raptor プラグイン

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | **日本語**

Raptor iOS アプリからローカルネットワーク、Tailscale、または EasyTier 経由で Eagle に接続し、ライブラリのサムネイルやファイルを提供する [Eagle](https://eagle.cool) プラグインです。スマートフォン側でできるのはライブラリの閲覧とアイテムの評価のみです。Eagle の起動中、プラグインはバックグラウンドで動作し、コンピュータが接続しているすべてのネットワークのポート `47900` で待ち受けます。

## インストール

[Releases](https://github.com/Rac0lW/Raptor/releases/latest) から `Raptor.eagleplugin` をダウンロードし、Eagle を起動した状態でダブルクリックしてインストールします。

ソースコードから実行する場合は、Eagle でプラグインパネルを開き（`P` キー）、**開発者オプション… → ローカルプロジェクトをインポート** を選んで `plugin` フォルダを指定してください。

## スマートフォンをペアリング

プラグインパネルの **サービス** タブから **Raptor** を開き、接続方法を選びます：

- **ローカルネットワーク**：Wi-Fi 上のこのコンピュータのアドレスを選びます。`my-pc.local` のようなホスト名は、そのアドレスを指している場合にのみ入力してください。
- **Tailscale**：コンピュータの Tailscale アドレスが自動で選択されます。MagicDNS 名を使いたい場合は入力してください。
- **EasyTier**：アドレスが `10.` で始まる場合、コンピュータの EasyTier アドレスが自動で選択されます。別の VPN も一覧に表示されている場合は、EasyTier のアドレスを選んでください。

設定後、ペアリング用の QR コードとリンクが表示されます。**Reset pairing**（ペアリングをリセット）を押すと、ペアリング済みのスマートフォンがすべて切断されます。Windows でファイアウォールの許可を求められた場合は、Eagle の通信を許可してください。

## Eagle を使わずに利用する

`raptor-server` を使うと、Eagle を閉じているときやインストールしていない環境でも、フォルダから直接 Raptor にライブラリを配信できます。ライブラリは読み取り専用でアクセスするため同期の競合は起きませんが、スマートフォンからアイテムを評価することはできません。Node.js 20 以上が必要です。

```sh
npm link                                        # このフォルダで一度だけ実行
raptor-server serve ~/Pictures/My.library       # 停止するまでポート 47901 で配信
raptor-server pair                              # ペアリング用 QR コードを表示（--host で別アドレスを指定可能）
raptor-server reset                             # ペアリング済みのスマートフォンをすべて切断
raptor-server doctor ~/Pictures/My.library      # 競合コピーや不完全なアイテムを一覧表示
```

ライブラリの同期中でも、各アイテムは最後に読み取れたバージョンを保持します。変更は数秒以内に反映され、システムが変更通知を取りこぼした場合でも 1 分以内に更新されます。

## テスト

Node.js 20 以上で `node --test` を実行します。

## 公開

1. `plugin/manifest.json` の `version` を上げます。
2. Eagle のプラグインパネルの **開発** タブで、プラグインの `…` メニューから **プラグインをパック** を選びます。
3. `.eagleplugin` ファイルを GitHub のリリースに添付し、[docs/plugin-store-listing.md](docs/plugin-store-listing.md) のテキストを使って Eagle プラグインセンターに提出します。

## 謝辞

本プラグインは、`kwguo` 氏による [Talon-Plugin](https://github.com/shana0440/Talon-Plugin)（MIT ライセンス）をもとに作成されています。QR コード生成には Kazuhiko Arase 氏の [qrcode-generator](plugin/vendor/LICENSE-qrcode.txt)（MIT ライセンス）を使用しています。
