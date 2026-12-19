from __future__ import annotations

import json
from pathlib import Path
import tempfile
import time
import tkinter as tk
import unittest
from unittest.mock import patch

from setup_checks import VERSION, vortex_readiness


class SetupTests(unittest.TestCase):
    def test_readiness_requires_a_usable_control(self):
        self.assertEqual(vortex_readiness("ready", lambda: False), "inaccessible")
        self.assertEqual(vortex_readiness("ready", lambda: True), "ready")
        self.assertEqual(vortex_readiness("unknown", lambda: True), "ready")
        self.assertEqual(vortex_readiness("needs_restart", lambda: True), "inaccessible")
        self.assertEqual(vortex_readiness("not_running", lambda: self.fail("unexpected probe")), "not_running")

    def test_extension_manifest_and_desktop_version_match(self):
        manifest = json.loads((Path(__file__).parent / "extension" / "manifest.json").read_text())
        self.assertEqual(manifest["version"], VERSION)
        self.assertEqual(manifest["action"]["default_popup"], "setup.html")
        self.assertEqual(manifest["host_permissions"], ["https://www.nexusmods.com/*/mods/*"])


def smoke(module):
    """Drive the original wizard with an isolated state directory and fake browser/Vortex."""
    with tempfile.TemporaryDirectory(prefix="nexus-v11-test-") as tmp:
        folder = Path(tmp)
        browser = module.BrowserOption("chrome", "Mock Chrome", folder / "chrome.exe", "chrome://extensions", True)
        root = tk.Tk()
        root.withdraw()
        # Real widget layout and navigation, no browser launch or live clicks.
        try:
            with patch.multiple(
                module, APP_DIR=folder, CONFIG_PATH=folder / "settings.json",
                detect_browsers=lambda: [browser], install_extension_files=lambda _key: (folder, False),
                extension_directory=lambda _key: module.resource_path("extension"),
            ), patch.object(module.DesktopApp, "_open_extensions"), \
                    patch.object(module.DesktopApp, "_start_runner") as launch, \
                    patch.object(module.vortex, "accessibility_state", return_value="ready"), \
                    patch.object(module.vortex, "ui_has_buttons", return_value=False) as usable:
                desktop = module.DesktopApp(root)
                assert desktop.page == "language"
                assert desktop.t("continue") == "Continue"
                desktop.language.set("ru")
                desktop.show_language_page()
                assert desktop.t("continue") == "Продолжить"
                desktop._continue_language()
                assert desktop.page == "welcome"
                desktop._continue_after_welcome()
                assert desktop.page == "browser" and desktop.selected_browser() == browser
                desktop.show_extension_page()
                assert desktop.extension_continue_button.instate(["disabled"])
                desktop.extension_manual.set(True)
                desktop._confirm_extension_in_browser()
                assert desktop.extension_continue_button.instate(["!disabled"])
                assert desktop.extension_status.get() == desktop.t("extension_manual_ok")
                desktop.extension_manual.set(False)
                desktop._confirm_extension_in_browser()
                assert desktop.extension_continue_button.instate(["disabled"])
                desktop.extension_manual.set(True)
                desktop._confirm_extension_in_browser()
                assert desktop.extension_continue_button.instate(["!disabled"])
                desktop._continue_after_extension()
                assert desktop.page == "vortex"

                def settle():
                    deadline = time.monotonic() + 3
                    while desktop.vortex_check_pending and time.monotonic() < deadline:
                        root.update()
                        time.sleep(.02)
                    assert not desktop.vortex_check_pending

                settle()
                assert desktop.start_button.instate(["disabled"])
                assert not launch.called
                usable.return_value = True
                desktop._check_vortex_accessibility()
                settle()
                assert desktop.start_button.instate(["!disabled"])
                usable.return_value = False
                desktop.start_button.invoke()
                settle()
                assert not launch.called and desktop.start_button.instate(["disabled"])
                usable.return_value = True
                desktop._check_vortex_accessibility()
                settle()
                desktop.start_button.invoke()
                settle()
                launch.assert_called_once()
                desktop._show_main()
                desktop.download_count_var.set("7")
                desktop.runner = module.DownloadRunner(
                    module.RunnerConfig(0, folder / "last.txt", folder / "count.txt", "ru"), desktop.events
                )
                original_runner = desktop.runner
                desktop._switch_language("zh")
                assert desktop.page == "main" and desktop.runner is original_runner
                assert desktop.t("language_menu") == "语言"
                assert desktop.download_count_var.get() == "7"
                assert desktop.runner.language == "zh"
                desktop._switch_language("en")
                assert desktop.t("language_menu") == "Language"
                assert desktop.download_count_var.get() == "7"
                launch.assert_called_once()

        finally:
            root.destroy()
