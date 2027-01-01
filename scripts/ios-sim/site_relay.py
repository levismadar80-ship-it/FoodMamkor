"""
Module:   site_relay
Purpose:  Safari on the simulator opens the checked site through an address on
          this runner (http://127.0.0.1:<port>), and the relay asks the real
          site for it, with the Vercel bypass header when there is one.
Touches:  the target site, GET and HEAD only; listens on 127.0.0.1 only.
Does NOT: hand the secret to the browser, a URL or a log. Does NOT follow a
          redirect itself: the browser does, through the relay.
Related:  scripts/ios-sim/side_swipe_check.py (the one caller).
History:  MEH-4467 (1/1/2027). The check used to set Vercel's cookie in Safari
          from /robots.txt. Staging sends that page to vercel.com too, so the
          cookie was set there, and the check read Vercel's sign-in page (runs
          of 53164862567: «the first touch did not reach the page», then 0 rows).
"""
import http.client
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# The connection's own headers, and those that would send Safari to https on
# this address. The length is written again from the body.
_DROP = {"connection", "keep-alive", "transfer-encoding", "content-length", "strict-transport-security", "date", "server"}


class _Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def page_header(name, value, origin):
    """The header Safari gets, or None when it must not reach it."""
    low = name.lower()
    if low in _DROP:
        return None
    if low == "content-security-policy":
        parts = [p.strip() for p in value.split(";")]
        return "; ".join(p for p in parts if p and p != "upgrade-insecure-requests")
    if low == "location" and value.startswith(origin):
        return value[len(origin):] or "/"
    return value


def start(origin, headers):
    """Serve `origin` on this machine. Returns the address to open and a stop function."""
    opener = urllib.request.build_opener(_Stay)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def relay(self):
            if not self.path.startswith("/"):  # «.other.site/x» would name another host
                self.send_error(400)
                return
            sent = {k: v for k, v in self.headers.items() if k.lower() not in {"host", "connection", "content-length"}}
            req = urllib.request.Request(origin + self.path, headers={**sent, **headers}, method=self.command)
            try:
                try:
                    answer = opener.open(req, timeout=60)
                except urllib.error.HTTPError as exc:  # a 3xx or 4xx is an answer too
                    answer = exc
                with answer:
                    body = answer.read()
            except (OSError, http.client.HTTPException):
                self.send_error(502)
                return
            self.send_response(answer.status)
            for name, value in answer.headers.items():
                value = page_header(name, value, origin)
                if value is not None:
                    self.send_header(name, value)
            if self.command != "HEAD" and answer.status != 304:
                self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def refuse(self):
            """The check reads the site and changes nothing there: a page's own
            counters and forms stop here."""
            self.close_connection = True  # its body was not read
            self.send_error(405)

        do_GET = do_HEAD = relay
        do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = refuse

        def log_message(self, *_):
            """Quiet: a page is some hundred requests."""

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def stop():
        server.shutdown()
        server.server_close()

    return f"http://127.0.0.1:{server.server_port}", stop
