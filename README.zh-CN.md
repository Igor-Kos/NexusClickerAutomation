# Vortex Queue Companion 1.1.8 · Windows
[English](README.md) · [Русский](README.ru.md)

Vortex Queue Companion（原 Nexus Clicker）帮助在官方 Vortex 和浏览器中自动点击 Nexus Mods 合集的手动下载按钮。它不会自行安装模组，也不会解锁 Premium 功能。

## 首次使用
1. 将整个 ZIP 解压到**新文件夹**，运行 `VortexQueueCompanion.exe` 并选择语言。不需要 Python 或编译工具。
2. 选择浏览器，并在同一个浏览器配置文件中登录 Nexus Mods。升级时，请先移除或停用旧版扩展。
3. **Chrome / Edge / Yandex：**打开扩展管理页，开启开发者模式，选择“加载已解压的扩展程序”，然后选择 EXE 旁边的 `extension` 文件夹。**Firefox：**打开 `about:debugging#/runtime/this-firefox`，选择“临时载入附加组件”，再选择 `extension/manifest.json`。Firefox 重启后需重新载入该扩展。
4. 打开扩展并允许访问 Nexus Mods。确认扩展已启用且已获得网站访问权限后，再勾选 Clicker 中的确认框。勾选不会授予权限。
5. 打开**官方 Vortex**，在 Clicker 中检查可访问性。如检查提示需要启动或重启，请使用对应按钮。本版要求 **Vortex 界面为英文**。Clicker 可切换三种语言；扩展弹窗跟随浏览器语言。
6. 先从合集测试**一个文件**，确认下载出现在 Vortex 的下载列表后，再让合集继续运行。

## 下载卡住时
- 仅当 Vortex 确认对应文件已加入下载队列后，浏览器标签页才会自动关闭。桌面程序和新扩展必须同时运行；未确认时保留标签页。扩展通过 127.0.0.1:47683 进行本地只读查询，不传输下载链接或凭据。
- 如果已加载的文件页面连续 10 秒没有出现下载按钮，且尚未发出自动点击，扩展可能在后台刷新**同一个标签页一次**。倒计时中或点击发出后不会自动重试。
- 先登录并检查 Vortex 下载列表。如果文件未开始下载，可以在扩展中重试已发送过请求的标签页，或在原提示仍打开时使用 Clicker 的 Vortex 提示重试。不要对同一请求同时使用两种方式。
- “已确认开始”统计本次监控中 Vortex 报告的下载开始次数，不是完成次数。“上次下载的模组”只在 Vortex 报告已完成的模组名称后显示。日志可以折叠。

## 注意
本工具为独立开发，与 Nexus Mods 无隶属关系，亦未获得其背书。EXE 未签名，扩展需手动载入，不通过应用商店。Vortex 仍可能自行将窗口切到前台。本软件包不包含 Vortex，也不会修改 Windows 默认链接处理程序。

请自行承担风险：自动化可能卡住、重复发出请求，或违反 [Nexus Mods 服务条款](https://help.nexusmods.com/article/18-terms-of-service)。本软件不提供保证，详见 [LICENSE](LICENSE)。
