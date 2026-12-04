"""
Module:   test_meh4211_referrer_tags_allowlisted
Purpose:  Every `?from=` tag a business card sends is one the server keeps.
          A tag missing from `_ALLOWED_REFERRERS` is stored as NULL, so the
          surface that sent it can never be measured (MEH-4211: five were).
Related:  backend/app/services/analytics.py `_ALLOWED_REFERRERS` ·
          frontend/components/ProducerCard.jsx (`?from=${referrer}`).
History:  MEH-4211 (creation).
"""

# Reads frontend source as text on purpose: the tag is a literal JSX prop and
# no backend test can run the frontend that sends it (testing.md MEH-3531).

from pathlib import Path
import re

from app.services.analytics import _ALLOWED_REFERRERS

ROOT = Path(__file__).resolve().parents[1] / "frontend"
DIRS = ("app", "components", "lib")
# `referrer="home-holiday"` on a card, a literal `?from=map` in a link, and a
# named constant (`MAP_REFERRER = "map"`, `SHARE_FROM = "share"`).
# Blind spot: a tag built at runtime (a template string, a variable).
TAG = re.compile(
    r'referrer="([a-z][a-z0-9-]*)"'
    r"|[?&]from=([a-z][a-z0-9-]*)"
    r'|[A-Z_]*(?:REFERRER|_FROM)\s*=\s*"([a-z][a-z0-9-]*)"'
)
EXTS = (".js", ".jsx", ".mjs", ".ts", ".tsx")


def _sent_tags() -> dict[str, str]:
    found: dict[str, str] = {}
    for d in DIRS:
        for f in (ROOT / d).rglob("*"):
            if f.suffix not in EXTS or "generated" in f.parts:
                continue
            for m in TAG.finditer(f.read_text(encoding="utf-8")):
                tag = m.group(1) or m.group(2) or m.group(3)
                found.setdefault(tag, str(f.relative_to(ROOT)))
    return found


def test_scan_finds_known_tags():
    # Control: a scan that found nothing would pass the test below vacuously.
    # One tag per pattern: card props, and a tag that exists only as a
    # constant (SHARE_FROM in lib/share-post.js).
    tags = _sent_tags()
    assert {"region-landing", "home-holiday"} <= set(tags), sorted(tags)
    assert tags.get("share") == "lib/share-post.js", tags.get("share")


def test_every_sent_tag_is_allowlisted():
    missing = {t: f for t, f in _sent_tags().items() if t not in _ALLOWED_REFERRERS}
    assert not missing, f"stored as NULL, add to _ALLOWED_REFERRERS: {missing}"
