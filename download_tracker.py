"""Read Vortex's local download lifecycle; never use click events as proof."""
from __future__ import annotations

import json
from datetime import datetime
from urllib.parse import urlsplit
import os
from pathlib import Path
import re

EVENT = re.compile(
    r"^\S+ \[[A-Z]+\] \[(MAIN|RENDERER)\] "
    r"(download starting|download completed|downloaded as dependency)\s+(\{.*\})\s*$"
)
ID = re.compile(r"[A-Za-z0-9_-]{1,80}\Z")
LIMIT = 256 * 1024
HANDOFF = re.compile(r"^(\S+) \[INFO\] \[RENDERER\] handling url\s+(\{.*\})\s*$")
QUEUE_EVENT = re.compile(r"^(\S+) \[DEBG\] \[RENDERER\] (starting download|download queued)\s+(\{.*\})\s*$")
FILE_KEY = re.compile(r"[a-z0-9_-]+/\d+/\d+\Z")


def file_identity(raw):
    url = urlsplit(raw)
    if url.scheme != "nxm" or not re.fullmatch(r"[a-z0-9_-]+", url.netloc, re.I):
        return None
    path = re.fullmatch(r"/mods/(\d+)/files/(\d+)", url.path)
    if path:
        return f"{url.netloc.lower()}/{path[1]}/{path[2]}"
    return None


def timestamp_ms(raw):
    stamp = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Missing timezone")
    return int(stamp.timestamp() * 1000)


def handoff_event(line: str):
    """Return only the public file identity and timestamp, never the signed URL."""
    match = HANDOFF.fullmatch(line)
    if not match:
        return None
    try:
        key = file_identity(json.loads(match[2])["url"])
        if key:
            return key, timestamp_ms(match[1])
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
        pass
    return None


class DownloadSummary:
    def __init__(self):
        self.started: set[str] = set()
        self.completed: set[str] = set()
        self.names: dict[str, str] = {}
        self.last_id = ""
        self.last_name = ""
        self.handoffs: dict[str, int] = {}
        self.receipts: dict[str, int] = {}
        self.pending_queues: dict[int, tuple[str, int]] = {}

    def record(self, line: str) -> None:
        handoff = handoff_event(line)
        if handoff:
            key, stamp = handoff
            self.receipts[key] = max(stamp, self.receipts.get(key, 0))
            return
        queue = QUEUE_EVENT.fullmatch(line)
        if queue:
            try:
                stamp, event, raw = queue.groups()
                stamp = timestamp_ms(stamp)
                data = json.loads(raw)
                collation = data["collationId"]
                if type(collation) is not int or collation < 0:
                    return
                if event == "starting download":
                    # Replace even an invalid/non-Nexus entry to avoid reused IDs.
                    self.pending_queues.pop(collation, None)
                    key = file_identity(data["encodedUrl"]["url"])
                    if key:
                        self.pending_queues[collation] = (key, stamp)
                else:
                    pending = self.pending_queues.pop(collation, None)
                    if pending and isinstance(data.get("downloadId"), str) and ID.fullmatch(data["downloadId"]):
                        key, started = pending
                        received = self.receipts.get(key, 0)
                        if started <= received <= stamp and stamp - started <= 600000:
                            # Only expose the receipt timestamp AFTER Vortex queues
                            # the matching file; the browser baseline excludes old clicks.
                            self.handoffs[key] = max(received, self.handoffs.get(key, 0))
            except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
                pass
            return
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
                    self.summary.pending_queues.clear()
                    self.summary.receipts.clear()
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
