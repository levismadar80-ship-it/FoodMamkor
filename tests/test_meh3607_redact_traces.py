"""MEH-3607: no secret survives in a Playwright trace that CI uploads."""

import importlib.util
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _load(rel: str):
    spec = importlib.util.spec_from_file_location(Path(rel).stem, ROOT / rel)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


redactor = _load("scripts/ci/redact_trace_secrets.py")

ENV = {
    "VERCEL_AUTOMATION_BYPASS_SECRET": "bypass-value-123",
    "DEMO_ADMIN_PASSWORD": 'p"ss w&rd',
    "HOME": "/home/someone",
}
# Shaped like Vercel's cookie: the payload carries the secret, base64-encoded.
JWT = "eyJhbGciOiJIUzI1NiJ9.eyJieXBhc3MiOiJ4In0.c2lnbmF0dXJl"


def _trace(path: Path) -> Path:
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("0-trace.network", '{"value":"bypass-value-123"}')
        z.writestr("resources/a.json", '{"password":"p\\"ss w&rd"}')
        z.writestr("0-trace.trace", '{"body":"{\\"password\\":\\"p\\\\\\"ss w&rd\\"}"}')
        z.writestr("1-trace.network", f"_vercel_jwt={JWT}; path=/home/someone")
        z.writestr("form", "password=p%22ss+w%26rd")
    return path


def test_secrets_and_jwts_leave_the_trace_and_the_rest_stays(tmp_path):
    trace = _trace(tmp_path / "trace.zip")

    assert redactor.main([str(trace)], ENV) == 0

    with zipfile.ZipFile(trace) as z:
        assert z.testzip() is None
        text = {n: z.read(n).decode() for n in z.namelist()}
    assert text == {
        "0-trace.network": '{"value":"[redacted]"}',
        "resources/a.json": '{"password":"[redacted]"}',
        "0-trace.trace": '{"body":"{\\"password\\":\\"[redacted]\\"}"}',
        "1-trace.network": "_vercel_jwt=[redacted]; path=/home/someone",
        "form": "password=[redacted]",
    }


def test_plain_text_output_is_cleaned(tmp_path):
    page = tmp_path / "error-context.md"
    page.write_text("textbox: bypass-value-123")
    assert redactor.main([str(page)], ENV) == 0
    assert page.read_text() == "textbox: [redacted]"


def test_a_trace_that_cannot_be_cleaned_is_deleted(tmp_path):
    broken = tmp_path / "trace.zip"
    broken.write_bytes(b"bypass-value-123 not a zip")
    assert redactor.main([str(broken)], ENV) == 1
    assert list(tmp_path.iterdir()) == []


def test_placeholder_search_never_carries_the_secret_across_a_redirect(monkeypatch):
    seen: list[str | None] = []

    class Other(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.headers.get("x-vercel-protection-bypass"))
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *args):
            pass

    other = HTTPServer(("127.0.0.1", 0), Other)

    class Site(Other):
        def do_GET(self):
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{other.server_port}/sso")
            self.end_headers()

    site = HTTPServer(("127.0.0.1", 0), Site)
    for server in (other, site):
        Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("VERCEL_AUTOMATION_BYPASS_SECRET", "bypass-value-123")
    search = _load("scripts/check_placeholder_search.py")
    try:
        with pytest.raises(search.Unreachable, match="HTTP 302"):
            search.search_counts(f"http://127.0.0.1:{site.server_port}", "x")
    finally:
        for server in (other, site):
            server.shutdown()
            server.server_close()
    assert seen == []


def test_the_reporter_and_the_script_share_one_rule():
    reporter = (ROOT / "frontend/e2e/_redact-reporter.ts").read_text(encoding="utf-8")
    assert f"/{redactor.SECRET_NAME.pattern}/" in reporter
    assert f"MIN_LENGTH = {redactor.MIN_LENGTH};" in reporter
    assert f"/{redactor.JWT.pattern.decode()}/g" in reporter
