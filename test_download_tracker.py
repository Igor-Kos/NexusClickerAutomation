from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from download_tracker import DownloadSummary, VortexLogTail

START = '2026-12-18T23:31:29.991Z [DEBG] [MAIN] download starting {"downloadId":"abc123"}'
DONE = '2026-12-18T23:31:50.950Z [DEBG] [MAIN] download completed {"downloadId":"abc123"}'
NAME = '2026-12-18T23:31:54.697Z [INFO] [RENDERER] downloaded as dependency {"dependency":"Sample Mod","downloadId":"abc123"}'

class DownloadTests(TestCase):
    def test_only_main_starts_and_repeat_is_not_recounted(self):
        track = DownloadSummary()
        for line in (START.replace("[MAIN]","[RENDERER]"), START.replace("download starting","queuing download"),
                     DONE, START, START, START.replace("abc123","other")):
            track.record(line)
        self.assertEqual(track.started, {"abc123","other"})

    def test_named_completion_requires_matching_id_and_does_not_change_start_count(self):
        track = DownloadSummary()
        track.record(NAME)
        self.assertEqual(track.last_name, "")
        track.record(DONE.replace("abc123","different"))
        self.assertEqual(track.last_name, "")
        track.record(DONE)
        self.assertEqual(track.last_name, "Sample Mod")
        track.record(DONE.replace("abc123","newest"))
        track.record(NAME)
        self.assertEqual(track.last_name, "")
        self.assertEqual(track.started, set())

    def test_tail_excludes_history_carries_partial_line_and_handles_rotation(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "vortex.log"
            path.write_text(START.replace("abc123","old") + "\n", encoding="utf-8")
            tail = VortexLogTail(path)
            self.assertTrue(tail.available)
            self.assertEqual(tail.summary.started, set())
            with path.open("a", encoding="utf-8") as file:
                file.write(START[:20])
            tail.poll()
            self.assertEqual(tail.summary.started, set())
            with path.open("a", encoding="utf-8") as file:
                file.write(START[20:] + "\n" + DONE + "\n" + NAME + "\n")
            tail.poll()
            self.assertEqual(tail.summary.started, {"abc123"})
            self.assertEqual(tail.summary.last_name, "Sample Mod")
            path.replace(Path(tmp) / "vortex1.log")
            path.write_text(START + "\n" + START.replace("abc123","new") + "\n", encoding="utf-8")
            tail.poll()
            self.assertEqual(tail.summary.started, {"abc123","new"})
