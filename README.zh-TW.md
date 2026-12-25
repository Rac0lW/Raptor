# Raptor 外掛

[English](README.md) | [简体中文](README.zh-CN.md) | **繁體中文** | [日本語](README.ja.md)

這是一個 [Eagle](https://eagle.cool) 外掛，讓 Raptor iOS App 能透過區域網路、Tailscale 或 EasyTier 連線到 Eagle，並提供資料庫的縮圖與檔案。手機端僅能讀取資料庫及為素材評分。只要 Eagle 正在執行，外掛就會在背景運作，並在電腦所連線的每個網路上監聽 `47900` 連接埠。

## 安裝

從 [Releases](https://github.com/Rac0lW/Raptor/releases/latest) 下載 `Raptor.eagleplugin`，在開啟 Eagle 的狀態下雙擊安裝。

若要從原始碼執行，請在 Eagle 中開啟外掛面板（按 `P` 鍵），選擇 **開發者選項… → 匯入本機專案**，再選取 `plugin` 資料夾。

## 配對手機

在外掛面板的 **服務** 分頁中開啟 **Raptor**，接著選擇手機的連線方式：

- **區域網路**：選擇這台電腦在 Wi-Fi 下的位址。只有在主機名稱（例如 `my-pc.local`）確實指向該位址時，才填寫主機名稱。
- **Tailscale**：外掛會自動選取電腦的 Tailscale 位址。若偏好使用 MagicDNS 名稱，也可以手動輸入。
- **EasyTier**：若電腦的 EasyTier 位址以 `10.` 開頭，外掛會自動選取。如果清單中同時有其他 VPN，請手動選擇 EasyTier 的位址。

接著頁面會顯示配對 QR Code 與連結。點選 **Reset pairing**（重設配對）會中斷所有已配對手機的連線。在 Windows 上跳出防火牆提示時，請允許 Eagle 通過。

## 不使用 Eagle

`raptor-server` 可以直接從資料夾向 Raptor 提供資料庫服務，即使 Eagle 未開啟或未安裝也能使用。它只會讀取資料庫，因此不會造成同步衝突，但手機端也無法透過它為素材評分。需要 Node.js 20 或以上版本。

```sh
npm link                                        # 在此資料夾執行一次即可
raptor-server serve ~/Pictures/My.library       # 在 47901 連接埠提供服務，直到手動停止
raptor-server pair                              # 顯示配對 QR Code；可用 --host 指定其他位址
raptor-server reset                             # 中斷所有已配對的手機
raptor-server doctor ~/Pictures/My.library      # 列出衝突副本與不完整的素材
```

資料庫仍在同步時，素材會保留最後一個可讀取的版本。變更會在幾秒內顯示；若系統遺漏檔案變更事件，也會在一分鐘內更新。

## 測試

使用 Node.js 20 或以上版本執行 `node --test`。

## 發布

1. 調高 `plugin/manifest.json` 中的 `version`。
2. 在 Eagle 外掛面板的 **開發** 分頁中，點開此外掛的 `…` 選單並選擇 **打包外掛**。
3. 將 `.eagleplugin` 檔案附加到 GitHub Release，並使用 [docs/plugin-store-listing.md](docs/plugin-store-listing.md) 中的文案提交至 Eagle 外掛中心。

## 致謝

最初衍生自 `kwguo` 的 [Talon-Plugin](https://github.com/shana0440/Talon-Plugin)（MIT 授權條款）。QR Code 產生使用 Kazuhiko Arase 的 [qrcode-generator](plugin/vendor/LICENSE-qrcode.txt)（MIT 授權條款）。
