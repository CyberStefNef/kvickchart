"""Standalone browser viewer with an independent, in-memory figure service."""
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import queue
import secrets
import socketserver
import subprocess
import sys
import sysconfig
import threading
import time
import webbrowser
from urllib.request import Request
from ._display import _LOCAL_HTTP


@dataclass
class Viewer:
    process: subprocess.Popen
    url: str
    pid: int

    def close(self) -> None:
        try:
            with _LOCAL_HTTP.open(Request(self.url + "close", data=b"", method="POST"), timeout=5):
                pass
        except OSError:
            # Closing an already closed/expired view is harmless.
            return
        self.process.wait(timeout=5)

    def wait(self) -> None:
        while True:
            try:
                with _LOCAL_HTTP.open(self.url + "status", timeout=5) as response:
                    response.read()
            except OSError:
                return
            time.sleep(.1)


def _viewer_command():
    """Locate this installation's service entry point, including user installs.

    Launch the service as its own application. Launching another ``python -m``
    from user code makes debuggers attach and own the viewer's lifetime too.
    No debugger settings or tracing hooks are modified here.
    """
    name = "kvickchart-viewer.exe" if os.name == "nt" else "kvickchart-viewer"
    candidates = [Path(sysconfig.get_path("scripts")) / name, Path(sys.executable).parent / name]
    from importlib.metadata import distribution, PackageNotFoundError
    try:
        installed = distribution("kvickchart")
        candidates.extend(installed.locate_file(file) for file in installed.files or () if file.name == name)
    except PackageNotFoundError:
        pass
    for candidate in candidates:
        if candidate.is_file():
            return [str(candidate)]
    raise RuntimeError("KvickChart's viewer service is missing. Install the package in this interpreter (pip install kvickchart), or reinstall the editable package in a source checkout.")


def show(chart, *, wait=False, open_browser=True):
    # Keep runtime and data in memory; no HTML/image file is created.
    content = ("<!doctype html><html><head><meta charset='utf-8'><title>KvickChart</title>"
               "<style>body{margin:0;padding:12px;background:Canvas;color:CanvasText;color-scheme:light dark;font:13px sans-serif}"
               "button{margin-bottom:8px}</style></head><body>"
               "<button onclick=\"fetch(location.pathname+'close',{method:'POST'}).then(()=>document.body.replaceChildren(document.createTextNode('Viewer closed')))\">Close viewer</button>"
               + chart._repr_html_() + "<script>setInterval(()=>fetch(location.pathname+'alive'),15000)</script></body></html>").encode()
    # The viewer outlives this process. On Windows it also needs its own console,
    # or it would end with the terminal that ran the script.
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    process = subprocess.Popen(_viewer_command(), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, start_new_session=os.name == "posix", creationflags=flags)
    try:
        try:
            process.stdin.write(content)
            process.stdin.close()
            ready = queue.Queue()
            threading.Thread(target=lambda: ready.put(process.stdout.readline()), daemon=True).start()
            message = json.loads(ready.get(timeout=15))
            url, pid = message['url'], message['pid']
        except (OSError, queue.Empty, ValueError, KeyError) as error:
            raise RuntimeError("Browser viewer failed before its readiness acknowledgement") from error
        if not url.startswith("http://127.0.0.1:") or not isinstance(pid, int) or pid <= 0:
            raise RuntimeError("Browser viewer failed before its readiness acknowledgement")
        process.stdout.close()
        if os.name == "posix" and pid != process.pid:
            # Reap the short-lived launcher; the acknowledged service now has
            # an independent owner rather than being a kernel descendant.
            # A Windows launcher instead stays open as long as the service.
            process.wait(timeout=5)
    except BaseException:
        if process.poll() is None:
            process.kill()
            process.wait()
        raise
    viewer = Viewer(process, url, pid)
    if open_browser:
        if not webbrowser.open(viewer.url):
            print("KvickChart: open " + viewer.url, file=sys.stderr)
    if wait:
        viewer.wait()
    return viewer


class _Server(ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        # HTTPServer also looks up the DNS name of 127.0.0.1, which nothing here
        # uses. On macOS that can take longer than show() waits for the viewer.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


def _serve():
    content = sys.stdin.buffer.read(256 * 1024 * 1024 + 1)
    if len(content) > 256 * 1024 * 1024:
        raise ValueError("Viewer HTML exceeds the prototype's 256 MiB limit")
    token = "/" + secrets.token_urlsafe(24) + "/"
    last_used = time.monotonic()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def valid_host(self):
            return self.headers.get("Host") == f"127.0.0.1:{server.server_port}"

        def do_GET(self):
            nonlocal last_used
            if not self.valid_host() or self.path not in (token, token + "alive", token + "status"):
                self.send_error(404)
                return
            if self.path != token + "status":
                last_used = time.monotonic()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8" if self.path == token else "text/plain")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(content if self.path == token else b"alive")

        def do_POST(self):
            if not self.valid_host() or self.path != token + "close":
                self.send_error(404)
                return
            self.send_response(204)
            self.end_headers()
            threading.Thread(target=server.shutdown, daemon=True).start()

    server = _Server(("127.0.0.1", 0), Handler)

    def expire_unused():
        while time.monotonic() - last_used < 300:
            time.sleep(15)
        server.shutdown()

    threading.Thread(target=expire_unused, daemon=True).start()
    print(json.dumps({'url': f"http://127.0.0.1:{server.server_port}{token}", 'pid': os.getpid()}), flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()


def main():
    if os.name == 'posix':
        # Kernel frontends can terminate their entire descendant process tree.
        # Hand off ownership using the standard POSIX service lifecycle. Keep
        # the inherited pipes until the actual service acknowledges readiness.
        if os.fork():
            os._exit(0)
        os.setsid()
    _serve()


if __name__ == "__main__":
    main()
