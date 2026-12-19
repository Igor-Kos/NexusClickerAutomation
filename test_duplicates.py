from pathlib import Path
from queue import Queue
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

import runner
from runner import DownloadRunner, RunnerConfig, StableDownload, dialog_identity


class DuplicateTests(unittest.TestCase):
    def test_exact_observed_placeholder_never_qualifies(self):
        names = ["Download mod", "Loading...", "Free", "Download one by one",
                 "Premium", "Get all your mods fast"]
        self.assertIsNone(dialog_identity(names))
        self.assertEqual(dialog_identity([*names[:1], "A real mod", *names[2:]]), "A real mod")

    def test_transient_and_ambiguous_names_fail_closed(self):
        self.assertIsNone(dialog_identity(["Download mod", "Loading…", "A real mod"]))
        self.assertIsNone(dialog_identity(["Download mod", "A", "B"]))
        self.assertIsNone(dialog_identity(["Other dialog", "A"]))

    def test_consecutive_samples_and_aba_replay(self):
        guard = StableDownload()
        for value in (None, "A", None, "A"):
            self.assertEqual(guard.observe(value), "")
        key = guard.observe("A")
        self.assertEqual(key, "a")
        guard.reserve(key)
        self.assertEqual(guard.observe("B"), "")
        key = guard.observe("B")
        self.assertEqual(key, "b")
        guard.reserve(key)
        self.assertEqual(guard.observe("A"), "")
        self.assertEqual(guard.observe("A"), "")

    def test_position_layout_can_have_author_metadata(self):
        self.assertEqual(dialog_identity(["Download mod", "Real Mod", "Mod Author", "4/32", "Free"]), "Real Mod")
        self.assertEqual(dialog_identity(["Real Mod", "Mod Author", "4/32", "Free"]), "Real Mod")
        self.assertIsNone(dialog_identity(["Loading…", "Mod Author", "4/32", "Free"]))

    def test_retry_uses_only_the_current_reserved_title(self):
        guard = StableDownload("A")
        guard.observe("A")
        guard.observe("A")
        self.assertEqual(guard.retry("b"), "")
        self.assertEqual(guard.retry("a"), "a")
        self.assertEqual(guard.retry("a"), "")
        self.assertEqual(guard.observe("A"), "")
        guard.observe("B")
        self.assertEqual(guard.retry("a"), "")

    def test_real_runner_never_calls_loading_then_clicks_one_time(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            run = DownloadRunner(RunnerConfig(0, root / "last.txt", root / "count.txt"), Queue())
            click = Mock()
            samples = iter([None, (click, "A"), (click, "A"), (click, "A"), None, (click, "A"), (click, "A")])

            def sample():
                found = next(samples, "end")
                if found == "end":
                    run.stop()
                    return None
                return found

            with patch.object(runner, "acquire_single_instance", return_value=None), patch.object(runner, "find_download_button", side_effect=sample):
                run.run()
            click.invoke.assert_called_once()
            self.assertEqual((root / "count.txt").read_text(), "1")
