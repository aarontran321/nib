"""Loopback-only Nib demo."""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from trace_arm import simulate
import spatial


ROOT = Path(__file__).parent
THREE = ROOT / "node_modules/three"
FILES = {"/": ROOT / "index.html", "/flat": ROOT / "flat.html",
         "/three.js": THREE / "build/three.module.js",
         "/RoundedBoxGeometry.js": THREE / "examples/jsm/geometries/RoundedBoxGeometry.js",
         "/mujoco.js": ROOT / "node_modules/@mujoco/mujoco/mujoco.js",
         "/mujoco.wasm": ROOT / "node_modules/@mujoco/mujoco/mujoco.wasm",
         **{"/"+name: ROOT / name for name in ("app.js", "view.js", "machine.js", "studio.js",
                                                "sim.js", "planner.js", "audio.js", "live.xml")}}
TYPES = {".js": "text/javascript", ".wasm": "application/wasm", ".xml": "text/xml", ".html": "text/html"}


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind="application/json", status=200):
        self.send_response(status)
        self.send_header("Content-Type", kind if kind == "application/wasm" else kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = FILES.get(self.path.split("?")[0])
        if not path or not path.is_file():
            return self.send_error(404)
        if path.name == "index.html" and not FILES["/three.js"].exists():
            path = FILES["/flat"]
        self.reply(path.read_bytes(), TYPES[path.suffix])

    def do_POST(self):
        if self.path not in ("/trace", "/spatial"):
            return self.send_error(404)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 256000:
                raise ValueError
            request = json.loads(self.rfile.read(size))
            points = request["points"]
            blocks = request["blocks"] if self.path == "/spatial" else [request["block"]]
            if not isinstance(blocks,list) or not 1 <= len(blocks) <= 2:
                raise ValueError
            if not isinstance(points, list) or not all(
                isinstance(p, list) and len(p) == 2 and
                all(type(v) in (float, int) for v in p) for p in [*points, *blocks]
            ):
                raise ValueError
            start = request.get("start")
            if start is not None and not (isinstance(start, list) and len(start) == 3 and
                                          all(type(v) in (float, int) for v in start)):
                raise ValueError
            result = spatial.simulate(points, blocks, start) if self.path == "/spatial" else simulate(points, blocks[0])
        except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
            return self.reply(b'{"error":"Invalid stroke","frames":[]}', status=400)
        self.reply(json.dumps(result, allow_nan=False).encode())


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8765))
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"Open http://127.0.0.1:{port}/", flush=True)
        server.serve_forever()
