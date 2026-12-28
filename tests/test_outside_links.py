"""The monthly check of links to other sites (scripts/ops/outside_links.py, MEH-4407)."""

import importlib.util
import socket
import urllib.error
from pathlib import Path
from types import SimpleNamespace

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ops" / "outside_links.py"
spec = importlib.util.spec_from_file_location("outside_links", SCRIPT)
outside_links = importlib.util.module_from_spec(spec)
spec.loader.exec_module(outside_links)


def _site(tmp_path, text, name="frontend/lib/a.js"):
    file = tmp_path / name
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(text, encoding="utf-8")
    return outside_links.links(tmp_path)


def test_a_link_in_code_and_in_a_message_is_found(tmp_path):
    _site(tmp_path, '{"a": "<a href=\\"https://www.kolzchut.org.il/he/x\\">"}', "frontend/messages/he.json")
    found = _site(tmp_path, 'export const U = "https://www.gov.il/he/pages/y";')
    assert found == {
        "https://www.gov.il/he/pages/y": "frontend/lib/a.js",
        "https://www.kolzchut.org.il/he/x": "frontend/messages/he.json",
    }


@pytest.mark.parametrize(
    "text",
    [
        "// see https://nextjs.org/docs/app\n",
        "/* https://nextjs.org/docs/app */",
        "const a = 1; // https://nextjs.org/docs/app\n",
        'const u = `https://www.facebook.com/${key}`;',
        'placeholder="https://instagram.com/x"',
        'fetch("https://api.indexnow.org/indexnow")',
        'const own = "https://mehamakor.co.il/join";',
    ],
)
def test_what_nobody_clicks_is_left_out(tmp_path, text):
    assert _site(tmp_path, text) == {}


def test_the_real_site_has_links_from_each_kind_of_source():
    """An empty scan would report «nothing broken» for ever."""
    hosts = " ".join(outside_links.links())
    for host in ("gov.il", "kolzchut.org.il", "support.google.com", "facebook.com/groups"):
        assert host in hosts


def _raises(error):
    def opener(request, timeout):
        raise error

    return opener


class _Answer(SimpleNamespace):
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def _http(code):
    return urllib.error.HTTPError("https://a.example", code, "", {}, None)


@pytest.mark.parametrize(
    ("opener", "kind"),
    [
        (lambda request, timeout: _Answer(status=200), "ok"),
        (_raises(_http(404)), "broken"),
        (_raises(_http(410)), "broken"),
        (_raises(urllib.error.URLError(socket.gaierror(socket.EAI_NONAME, "no name"))), "broken"),
        (_raises(_http(403)), "unknown"),
        (_raises(_http(503)), "unknown"),
        (_raises(TimeoutError("slow")), "unknown"),
        (_raises(urllib.error.URLError(socket.gaierror(socket.EAI_AGAIN, "try again"))), "unknown"),
    ],
)
def test_only_a_page_that_is_gone_is_broken(opener, kind):
    assert outside_links.verdict("https://a.example", opener)[0] == kind


def test_a_scan_that_found_nothing_is_an_error(monkeypatch):
    monkeypatch.setattr(outside_links, "links", lambda: {})
    assert outside_links.main([]) == 2


def test_a_run_that_opened_nothing_is_an_error(monkeypatch):
    monkeypatch.setattr(outside_links, "links", lambda: {"https://a.example": "x.js"})
    monkeypatch.setattr(outside_links, "verdict", lambda url: ("unknown", "refused"))
    assert outside_links.main([]) == 2
