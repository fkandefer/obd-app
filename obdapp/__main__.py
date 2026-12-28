"""Lokalny serwer: dostępny tylko z tego komputera."""
import argparse
import json
import re
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .elm import ObdError
from .session import Session

PAGE = Path(__file__).parent / "static" / "index.html"


def ports():
    from serial.tools import list_ports
    skip = ("Bluetooth-Incoming-Port", "debug-console", "wlan-debug")
    found = [p for p in list_ports.comports() if not any(s in p.device for s in skip)]
    found.sort(key=lambda p: (p.vid is None, p.device))
    return [{"device": p.device, "usb": p.vid is not None, "text": p.description or ""} for p in found]


def make_handler(ses, port):
    hosts = {"127.0.0.1:%d" % port, "localhost:%d" % port}
    gets = {"/api/state": ses.state, "/api/ports": ports, "/api/codes": ses.codes,
            "/api/history": ses.history, "/api/trips": ses.trips}
    posts = {"/api/connect": ses.connect, "/api/disconnect": lambda r: ses.disconnect(), "/api/clear": ses.clear,
             "/api/settings": ses.settings, "/api/trip/start": lambda r: ses.trip_start(),
             "/api/trip/stop": lambda r: ses.trip_stop()}

    class Handler(BaseHTTPRequestHandler):
        def send(self, code, body, kind="application/json; charset=utf-8", extra=()):
            self.send_response(code)
            for k, v in (("Content-Type", kind), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"),
                         ("X-Content-Type-Options", "nosniff"), *extra):
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def run(self, fn, *args):
            try:
                code, out = 200, fn(*args)
            except ObdError as e:
                code, out = 409, {"error": str(e)}
            except (ValueError, TypeError) as e:
                code, out = 400, {"error": "Nieprawidłowe dane: %s" % e}
            except Exception as e:
                code, out = 500, {"error": "Błąd apki: %s" % e}
            self.send(code, json.dumps(out if out is not None else {}, ensure_ascii=False).encode())

        def allowed(self):
            # obce strony w przeglądarce nie mogą sterować autem
            if self.headers.get("Host") in hosts:
                return True
            self.send(403, b"{}")
            return False

        def do_GET(self):
            if not self.allowed():
                return
            if self.path == "/":
                return self.send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
            m = re.fullmatch(r"/przejazdy/([\w-]+\.csv)", self.path)
            if m:
                f = ses.data / "przejazdy" / m.group(1)
                if f.is_file():
                    return self.send(200, f.read_bytes(), "text/csv; charset=utf-8",
                                     [("Content-Disposition", 'attachment; filename="%s"' % m.group(1))])
            if self.path in gets:
                return self.run(gets[self.path])
            self.send(404, b"{}")

        def do_POST(self):
            if not self.allowed():
                return
            size = int(self.headers.get("Content-Length") or 0)
            if self.headers.get("X-Obd-App") != "1" or size > 100000:
                return self.send(403, b"{}")
            try:
                req = json.loads(self.rfile.read(size) or b"{}")
            except ValueError:
                req = None
            if not isinstance(req, dict):
                return self.send(400, b"{}")
            if self.path in posts:
                return self.run(posts[self.path], req)
            self.send(404, b"{}")

        def log_message(self, *a):
            pass

    return Handler


def main():
    a = argparse.ArgumentParser(prog="obdapp")
    a.add_argument("--port", type=int, default=8327)
    a.add_argument("--bez-przegladarki", action="store_true")
    o = a.parse_args()
    ses = Session()
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", o.port), make_handler(ses, o.port))
    except OSError as e:
        raise SystemExit("Port %d jest zajęty (apka już działa?): %s" % (o.port, e))
    srv.daemon_threads = True
    url = "http://127.0.0.1:%d" % o.port
    print("Apka działa: %s  (Ctrl+C kończy)" % url, flush=True)
    if not o.bez_przegladarki:
        threading.Timer(0.3, webbrowser.open, [url]).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        ses.disconnect()


if __name__ == "__main__":
    main()
