"""
MEH-4467: scripts/ios-sim/site_relay.py stands between Safari and a site that
only answers a request with the bypass header. The site here sends everyone else
to a sign-in page elsewhere, for every path, as staging does: that is how the
finger check read vercel.com and found nothing (run 53164862567, 1/1/2027).
"""
import importlib.util
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("site_relay", ROOT / "scripts" / "ios-sim" / "site_relay.py")
site_relay = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(site_relay)

KEY = "x-vercel-protection-bypass"


class _Site(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get(KEY) != "s3cret":
            self.send_response(302)
            self.send_header("Location", "https://sign-in.example/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.path == "/old":
            self.send_response(307)
            self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/new")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        body = "דף".encode()
        self.send_response(404 if self.path == "/none" else 200)
        self.send_header("Content-Security-Policy", "default-src 'self'; upgrade-insecure-requests")
        self.send_header("Strict-Transport-Security", "max-age=1")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


class _Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def _get(url):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _Stay)
    try:
        return opener.open(url, timeout=10)
    except urllib.error.HTTPError as exc:
        return exc


@pytest.fixture
def relay(monkeypatch):
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    site = ThreadingHTTPServer(("127.0.0.1", 0), _Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    stops = []

    def start(headers):
        here, stop = site_relay.start(f"http://127.0.0.1:{site.server_port}", headers)
        stops.append(stop)
        return here

    yield start
    for stop in stops:
        stop()
    site.shutdown()
    site.server_close()


def test_the_site_answers_and_safari_never_holds_the_secret(relay):
    with _get(relay({KEY: "s3cret"}) + "/") as answer:
        assert answer.status == 200
        assert answer.read().decode() == "דף"
        assert "s3cret" not in str(answer.headers)


def test_without_the_header_the_sign_in_page_is_what_it_is(relay):
    with _get(relay({}) + "/") as answer:
        assert (answer.status, answer.headers["Location"]) == (302, "https://sign-in.example/")


def test_nothing_sends_safari_to_https_on_this_address(relay):
    with _get(relay({KEY: "s3cret"}) + "/") as answer:
        assert answer.headers["Strict-Transport-Security"] is None
        assert answer.headers["Content-Security-Policy"] == "default-src 'self'"


def test_a_redirect_inside_the_site_stays_on_the_relay(relay):
    with _get(relay({KEY: "s3cret"}) + "/old") as answer:
        assert (answer.status, answer.headers["Location"]) == (307, "/new")


def test_a_missing_page_stays_missing(relay):
    with _get(relay({KEY: "s3cret"}) + "/none") as answer:
        assert answer.status == 404


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
def test_nothing_is_written_to_the_site(relay, method):
    req = urllib.request.Request(relay({KEY: "s3cret"}) + "/", data=b"x", method=method)
    with _get(req) as answer:
        assert answer.status == 405


def test_a_path_cannot_name_another_host(relay):
    import socket

    port = int(relay({KEY: "s3cret"}).rsplit(":", 1)[1])
    with socket.create_connection(("127.0.0.1", port), timeout=10) as s:
        s.sendall(b"GET .evil.example/x HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
        assert b" 400 " in s.recv(200).split(b"\r\n")[0]


def test_a_site_that_is_gone_is_an_error_page():
    here, stop = site_relay.start("http://127.0.0.1:1", {})
    try:
        with _get(here + "/") as answer:
            assert answer.status == 502
    finally:
        stop()
