"""Read Vortex's local download lifecycle; never use click events as proof."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re

EVENT = re.compile(
    r"^\S+ \[[A-Z]+\] \[(MAIN|RENDERER)\] "
    r"(download starting|download completed|downloaded as dependency)\s+(\{.*\})\s*$"
)
ID = re.compile(r"[A-Za-z0-9_-]{1,80}\Z")
LIMIT = 256 * 1024


class DownloadSummary:
    def __init__(self):
        self.started: set[str] = set()
        self.completed: set[str] = set()
        self.names: dict[str, str] = {}
        self.last_id = ""
        self.last_name = ""

    def record(self, line: str) -> None:
        match = EVENT.fullmatch(line)
        if not match:
            return
        origin, event, raw = match.groups()
        if (origin != "MAIN" and event != "downloaded as dependency") or (origin != "RENDERER" and event == "downloaded as dependency"):
            return
        try:
            data = json.loads(raw)
        except ValueError:
            return
        if not isinstance(data, dict):
            return
        identifier = data.get("downloadId")
        if not isinstance(identifier, str) or not ID.fullmatch(identifier):
            return
        if event == "download starting":
            self.started.add(identifier)
        elif event == "download completed":
            if identifier not in self.completed:
                self.completed.add(identifier)
                self.last_id = identifier
                self.last_name = self.names.get(identifier, "")
        else:
            title = data.get("dependency")
            if isinstance(title, str):
                clean = " ".join(title.split())[:180]
                if clean and "://" not in clean:
                    self.names[identifier] = clean
                    if identifier == self.last_id:
                        self.last_name = clean


class VortexLogTail:
    def __init__(self, path: Path):
        self.path = path
        self.summary = DownloadSummary()
        self._file = None
        self._offset = 0
        self._pending = b""
        self._primed = False
        self.available = False
        self.poll()

    def poll(self):
        try:
            with self.path.open("rb") as stream:
                info = stream.seek(0, 2)
                stat = os.fstat(stream.fileno())
                key = (stat.st_dev, stat.st_ino)
                if not self._primed:
                    # Do not import older starts into the session counter.
                    self._offset = info
                    self._primed = True
                elif self._file != key or info < self._offset:
                    self._offset = 0
                    self._pending = b""
                self._file = key
                stream.seek(self._offset)
                block = stream.read(LIMIT)
                self._offset += len(block)
                self.available = True
        except OSError:
            self.available = False
            return
        if not block:
            return
        *lines, self._pending = (self._pending + block).split(b"\n")
        if len(self._pending) > LIMIT:
            self._pending = b""
        for line in lines:
            self.summary.record(line.decode("utf-8", errors="replace").rstrip("\r"))
