# Vortex Queue Companion

[Русский](README.ru.md) · [简体中文](README.zh-CN.md)

An unofficial Windows helper that automates the manual download clicks for Nexus Mods collections in Vortex. Formerly Nexus Clicker. It does not unlock Premium features or install mods on its own.

**[Download 1.1.7 for Windows x64](https://github.com/Igor-Kos/NexusClickerAutomation/releases/download/v1.1.7/VortexQueueCompanion-1.1.7-Windows-x64.zip)** · [Release notes](https://github.com/Igor-Kos/NexusClickerAutomation/releases/tag/v1.1.7)

> **Use at your own risk.** Automated site interaction may violate the [Nexus Mods Terms of Service](https://help.nexusmods.com/article/18-terms-of-service) and could put your account at risk. Nexus Mods does not endorse this project.

## Quick start

1. Extract the Windows ZIP into a new folder. Open **START HERE.html** for the three-language guide, then run `VortexQueueCompanion.exe`.
2. Load the bundled browser extension, allow access to Nexus Mods, and sign in using that same browser profile. Disable the old extension first if you’re upgrading.
3. Open stock Vortex with its interface set to **English**, then run the accessibility check in the companion.
4. Test **one file** and confirm it appears in Vortex Downloads before starting a full collection.

The EXE is unsigned. The extension is loaded manually, and Firefox requires it to be reloaded after a browser restart. No patched Vortex, Windhawk, or build tools are required.

## Version 1.1.8 — automatic tab closing

The new desktop app and browser extension close a download tab only after Vortex queues that exact file. The extension checks a read-only local endpoint at `127.0.0.1:47683`; no signed download URLs or credentials are transmitted. If the matching confirmation is unavailable, the tab remains open. Update both the EXE and extension together.

## If a download stalls

A loaded mod page with no download button can refresh the same tab once after 10 seconds, but only before a click is reserved. Before manually retrying, check the download list in Vortex.

Released under the [MIT License](LICENSE).
