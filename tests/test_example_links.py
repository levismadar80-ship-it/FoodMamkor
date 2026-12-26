"""Every page that needs a personal link or a [param] has an example (MEH-4467).

Sapir 25/12/2026: "no example" is not a reason to leave a page unchecked. A new
page of that kind fails here until backend/scripts/example_links.py can make a
working address for it. That the addresses really open is checked by
`example_links.py --check` on the seeded database (start-local-backend.sh).
"""

from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import pytest

from app import site_pages

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "frontend" / "app" / "[locale]"
# Reached from a flow, but the page itself takes no token.
NO_TOKEN = {"/account-deleted", "/business-gone", "/owner-invite", "/staff-invite"}


def _module():
    path = ROOT / "backend" / "scripts" / "example_links.py"
    spec = importlib.util.spec_from_file_location("example_links", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _needing_an_example() -> set[str]:
    found = set()
    for page in APP.rglob("page.js*"):
        parts = [p for p in page.parent.relative_to(APP).parts if not p.startswith("(")]
        if any(p.startswith("[") for p in parts):
            found.add("/" + "/".join(parts))
    flow = {
        p for p, why in site_pages.NOT_FOR_ASSISTANT.items() if why == site_pages._FLOW
    }
    return found | (flow - NO_TOKEN)


def test_every_link_page_has_an_example() -> None:
    missing = sorted(_needing_an_example() - set(_module().EXAMPLES))
    assert missing == [], (
        "add a builder to EXAMPLES in backend/scripts/example_links.py"
    )


def test_no_example_for_a_page_that_is_gone() -> None:
    assert sorted(set(_module().EXAMPLES) - _needing_an_example()) == []


def test_the_scan_sees_real_pages() -> None:
    # Control: an empty scan would pass the first test on nothing.
    pages = _needing_an_example()
    assert {"/favorites/shared/[token]", "/verify-email", "/events/[id]"} <= pages


def test_the_diet_pages_checked_are_the_sites_own() -> None:
    text = (ROOT / "frontend" / "lib" / "diet-pages.js").read_text(encoding="utf-8")
    mod = _module()
    site = re.search(r"DIET_PAGE_MIN = (\d+)", text)
    assert site and int(site.group(1)) == mod.DIET_PAGE_MIN
    params = re.findall(r'filterParam: "(\w+)", backed: true', text)
    assert params == list(mod.DIET_PARAMS)


def test_links_are_refused_on_another_host(monkeypatch) -> None:
    mod = _module()

    class _Remote:
        class url:  # noqa: N801 — stands in for engine.url
            host = "db.example.com"

    monkeypatch.setattr(mod, "engine", _Remote)
    with pytest.raises(SystemExit, match="REFUSING"):
        mod._refuse_remote()
