"""Read-only loopback endpoint for the browser to verify a matching Vortex handoff."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
import time
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from download_tracker import FILE_KEY, VortexLogTail

PORT = 47683


class HandoffBridge:
    def __init__(self, path: Path, port: int = PORT):
        self.tail = VortexLogTail(path)
        self.port = port
        self.epoch = uuid4().hex
        self.lock = threading.Lock()
        self.server = None

    def start(self):
        bridge = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass  # Never persist requests or file identifiers.

            def do_GET(self):
                parsed = urlsplit(self.path)
                keys = parse_qs(parsed.query).get("file", [])
                if (self.headers.get("Host") not in
                        {f"127.0.0.1:{bridge.server.server_port}"} or
                        parsed.path != "/v1/handoff" or len(keys) != 1 or
                        not FILE_KEY.fullmatch(keys[0]) or len(keys[0]) > 200):
                    self.send_error(404)
                    return
                with bridge.lock:
                    bridge.tail.poll()
                    available = bridge.tail.available
                    payload = {
                        "protocol": "vqc-handoff-v1",
                        "epoch": bridge.epoch,
                        "cursor": time.time_ns() // 1_000_000,
                        "received": bridge.tail.summary.handoffs.get(keys[0], 0),
                    }
                body = json.dumps(payload).encode("utf-8")
                self.send_response(200 if available else 503)
                self.send_header("Content-Type", "application/json")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        self.server = ThreadingHTTPServer(("127.0.0.1", self.port), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        if self.server is not None:
            self.server.shutdown()
            self.server.server_close()
            self.server = None
