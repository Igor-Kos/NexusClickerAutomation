# Vortex Queue Companion 1.1.8 · Windows
[Русский](README.ru.md) · [简体中文](README.zh-CN.md)

Vortex Queue Companion (formerly Nexus Clicker) is an independent Windows helper for Nexus Mods collections in Vortex. It automates the manual download clicks in Vortex and your browser. It does not install mods on its own or unlock Premium features.

## Start here
1. Extract the entire ZIP into a **new folder**. Open `VortexQueueCompanion.exe` and choose your language. No Python or build tools are required.
2. Select your browser. Sign in to Nexus Mods in that same browser profile. If upgrading, remove or disable the previous Clicker extension before adding this one.
3. **Chrome / Edge / Yandex:** open the browser’s extensions page, enable Developer mode, select **Load unpacked**, then choose the `extension` folder next to the EXE. **Firefox:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `extension/manifest.json`. Firefox removes the temporary add-on when you restart it.
4. Open the extension and allow Nexus Mods site access. Confirm the checkbox in Clicker only after the extension is enabled and access is granted. The checkbox does not grant access itself.
5. Open **official Vortex** and run the accessibility check in Clicker. Use the launcher/restart option if that check asks you to. For this release, keep **Vortex’s interface in English**; the Clicker desktop can use any of the three languages, and the extension popup follows your browser language.
6. Start with **one file** from a free-tier collection. Confirm that it appears in Vortex Downloads before leaving a collection running.

## If a download stalls
- The browser tab closes automatically only after Vortex queues that exact file. The desktop app and new extension must both be running; if confirmation is unavailable, the tab stays open. The extension uses a read-only local connection to 127.0.0.1:47683; no download URLs or credentials are transmitted.
- A loaded file page with no download button for 10 seconds may refresh **the same tab once** before any automated click. It does not auto-refresh a known countdown, or retry a click already sent.
- Sign in and check Vortex Downloads first. If the file didn’t start, choose **Retry this tab once** in the extension for a browser request already attempted, or **Retry Vortex prompt** in Clicker if the prompt is still open and nothing started. Don’t use both for the same attempt.
- **Confirmed starts** counts starts reported by Vortex while Clicker monitors it, not completed files. **Last mod downloaded** is shown only when Vortex reports a named completion. Hide the journal when you don’t need it.

## Important
This is an unofficial tool, not affiliated with or endorsed by Nexus Mods. The desktop executable is unsigned and the browser extension is loaded manually, not through a store. Vortex can still bring its own window forward. The package doesn’t change your Windows default download handler or include Vortex.

Use at your own risk: automation can stall or repeat requests and may violate the [Nexus Mods terms](https://help.nexusmods.com/article/18-terms-of-service). The software comes without warranty; see [LICENSE](LICENSE).

Browser help: [Chrome local extensions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) · [Firefox temporary add-ons](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/).
