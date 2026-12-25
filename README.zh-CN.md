# Raptor 插件

[English](README.md) | **简体中文** | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md)

这是一个 [Eagle](https://eagle.cool) 插件，让 Raptor iOS 应用可以通过局域网、Tailscale 或 EasyTier 访问 Eagle，并提供资料库的缩略图和原文件。手机端只能读取资料库和给素材评分。只要 Eagle 处于运行状态，插件就会在后台运行，并监听电脑所在每个网络的 `47900` 端口。

## 安装

从 [Releases](https://github.com/Rac0lW/Raptor/releases/latest) 下载 `Raptor.eagleplugin`，在 Eagle 打开的状态下双击安装。

如需从源码运行，在 Eagle 中打开插件面板（按 `P` 键），选择 **开发者选项… → 导入本地项目**，然后选中 `plugin` 文件夹。

## 配对手机

在插件面板的 **服务** 标签页中打开 **Raptor**，然后选择手机的连接方式：

- **局域网**：选择这台电脑在 Wi-Fi 下的地址。仅在主机名（例如 `my-pc.local`）确实指向该地址时才填写主机名。
- **Tailscale**：插件会自动选中电脑的 Tailscale 地址。如更偏好使用 MagicDNS 名称，也可以手动输入。
- **EasyTier**：如果电脑的 EasyTier 地址以 `10.` 开头，插件会自动选中。若列表中同时出现了其他 VPN，请手动选择 EasyTier 的地址。

随后页面会显示配对二维码和链接。点击 **Reset pairing**（重置配对）会断开所有已配对的手机。在 Windows 上，如弹出防火墙提示，请允许 Eagle 通过。

## 不使用 Eagle

`raptor-server` 可以直接从资料库文件夹向 Raptor 提供服务，无需打开或安装 Eagle。它只会读取资料库，不会引发同步冲突；但手机端也无法通过它给素材评分。需要 Node.js 20 或更高版本。

```sh
npm link                                        # 在当前目录执行一次即可
raptor-server serve ~/Pictures/My.library       # 在 47901 端口提供服务，直到手动停止
raptor-server pair                              # 显示配对二维码；可用 --host 指定其他地址
raptor-server reset                             # 断开所有已配对的手机
raptor-server doctor ~/Pictures/My.library      # 列出冲突副本和不完整的素材
```

在资料库同步过程中，素材会保留最近一次可读取的版本。变更通常会在几秒内生效；如果系统漏掉了文件事件，也会在一分钟内刷新。

## 测试

使用 Node.js 20 或更高版本运行 `node --test`。

## 发布

1. 在 `plugin/manifest.json` 中提高 `version`。
2. 在 Eagle 插件面板的 **开发** 标签页中，打开本插件的 `…` 菜单并选择 **打包插件**。
3. 将 `.eagleplugin` 文件上传到 GitHub Release，并使用 [docs/plugin-store-listing.md](docs/plugin-store-listing.md) 中的文案提交到 Eagle 插件中心。

## 致谢

最初基于 `kwguo` 开发的 [Talon-Plugin](https://github.com/shana0440/Talon-Plugin)（MIT 许可证）衍生。二维码生成使用了 Kazuhiko Arase 的 [qrcode-generator](plugin/vendor/LICENSE-qrcode.txt)（MIT 许可证）。
