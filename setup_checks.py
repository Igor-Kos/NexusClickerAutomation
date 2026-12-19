"""Small, side-effect-free setup decisions."""
from __future__ import annotations

VERSION = "1.1.7"


def vortex_readiness(process_state: str, has_usable_button) -> str:
    if process_state == "not_running":
        return "not_running"
    if process_state not in {"ready", "unknown"}:
        return "inaccessible"
    return "ready" if has_usable_button() else "inaccessible"
