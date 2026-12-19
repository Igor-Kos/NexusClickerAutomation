"""Finish an already-built Vortex Queue Companion folder; create and verify a local ZIP."""
from __future__ import annotations

import hashlib
import html
import importlib.metadata as md
import json
from pathlib import Path
import re
import sys
import zipfile


def inline(text):
    text = html.escape(text)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    return re.sub(r"\[([^\]]+)\]\((https://[^() ]+|LICENSE)\)", r'<a href="\2">\1</a>', text)


def render(doc):
    parts = []
    opened = ""
    for line in doc.splitlines():
        if line.startswith("[English]") or line.startswith("[Русский]"):
            continue
        if line.startswith("- "):
            tag, text = "ul", line[2:]
        elif re.match(r"^\d+\. ", line):
            tag, text = "ol", line.split(". ", 1)[1]
        else:
            tag, text = "", line
        if tag != opened:
            if opened:
                parts.append(f"</{opened}>")
            if tag:
                parts.append(f"<{tag}>")
            opened = tag
        if tag:
            parts.append(f"<li>{inline(text)}</li>")
        elif line.startswith("## "):
            parts.append(f"<h2>{inline(text[3:])}</h2>")
        elif line.startswith("# "):
            parts.append(f"<h1>{inline(text[2:])}</h1>")
        elif line.strip():
            parts.append(f"<p>{inline(text)}</p>")
    if opened:
        parts.append(f"</{opened}>")
    return "\n".join(parts)


root, target = map(Path, sys.argv[1:])
langs = [("en", "README.md"), ("ru", "README.ru.md"), ("zh-CN", "README.zh-CN.md")]
body = "\n".join(
    f'<article id="{name}" lang="{name}">{render((root / doc).read_text(encoding="utf-8"))}</article>'
    for name, doc in langs
)
header = """<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vortex Queue Companion 1.1.7 · Start here</title>
<style>
:root{color-scheme:light dark}body{font:16px/1.65 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px}
nav{display:flex;flex-wrap:wrap;gap:12px;padding-bottom:12px}nav a{border:1px solid GrayText;border-radius:8px;padding:4px 12px}
h1,h2{line-height:1.2}li{margin:8px 0}article{padding:10px 0 25px;scroll-margin-top:12px}
article+article{border-top:1px solid GrayText}code{overflow-wrap:anywhere}
</style>
<nav aria-label="Languages"><a href="#en">English</a><a href="#ru" lang="ru">Русский</a><a href="#zh-CN" lang="zh-CN">简体中文</a></nav>
"""
(root / "START HERE.html").write_text(header + body + "\n</html>\n", encoding="utf-8")

notices = ["Vortex Queue Companion 1.1.7 | Third-party software notices\n"]
p = Path(sys.base_prefix) / "LICENSE.txt"
if p.is_file():
    notices.append("Python\n" + p.read_text(encoding="utf-8", errors="replace"))
for name in ("PyInstaller", "pywinauto", "pywin32", "comtypes", "six", "packaging"):
    dist = md.distribution(name)
    for f in dist.files or []:
        if ".dist-info" not in str(f) or not re.search(r"licen[cs]e|copying|notice", f.name, re.I):
            continue
        path = dist.locate_file(f)
        if path.is_file():
            notices.append(f"{name} {dist.version} / {f.name}\n" + path.read_text(encoding="utf-8", errors="replace"))
(root / "THIRD-PARTY-NOTICES.txt").write_text("\n\n".join(notices), encoding="utf-8")

manifest = json.loads((root / "extension/manifest.json").read_text(encoding="utf-8"))
assert manifest["version"] == "1.1.7"
locs = [
    json.loads((root / "extension/_locales" / lang / "messages.json").read_text(encoding="utf-8"))
    for lang in ("en", "ru", "zh_CN")
]
assert all(d.keys() == locs[0].keys() for d in locs)
assert all(entry["message"].strip() for d in locs for entry in d.values())
top_level = {"VortexQueueCompanion.exe", "README.md", "README.ru.md", "README.zh-CN.md", "LICENSE",
             "START HERE.html", "THIRD-PARTY-NOTICES.txt", "extension"}
assert {p.name for p in root.iterdir()} == top_level, list(root.iterdir())
with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for p in sorted(root.rglob("*")):
        if p.is_file():
            assert not re.search(r"windhawk|focus.preview|\.patch$", p.name, re.I)
            if p.parent == root and p.name in {doc for _, doc in langs}:
                continue
            archive.write(p, p.relative_to(root).as_posix())
with zipfile.ZipFile(target) as archive:
    assert archive.testzip() is None
    for name in archive.namelist():
        assert hashlib.sha256(archive.read(name)).digest() == hashlib.sha256((root / name).read_bytes()).digest()
print(f"Verified package: {target} ({target.stat().st_size:,} bytes)")
