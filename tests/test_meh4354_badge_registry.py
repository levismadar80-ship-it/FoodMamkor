"""MEH-4354 — the kashrut and certificate badge codes stay one list.

MEH-4352 removed «מוצרי חלב מהחווה» (artisan-dairy): it sat in the kashrut
list with no body that certifies it, and nothing checked the list. Two guards:

1. Every requestable code names who issues its document (BADGE_ISSUERS).
2. The server's codes equal the site's: CODE_TO_KEY in KashrutBadgeStrip.jsx
   for kashrut, the hasCert(...) codes in lib/badges.js for certificates.

The frontend lists are read as text: they live in JS modules that no Python
code runs, and this test is the only place the two languages meet.
"""

import re
from pathlib import Path

from app.services.trust_tier import (
    BADGE_ISSUERS,
    CERT_BADGE_CODES,
    REQUESTABLE_BADGE_CODES,
    VALID_BADGE_CODES,
)

ROOT = Path(__file__).resolve().parents[1]
STRIP = ROOT / "frontend/components/KashrutBadgeStrip.jsx"
BADGES = ROOT / "frontend/lib/badges.js"


def frontend_kashrut_codes(src: str) -> set[str]:
    block = re.search(r"export const CODE_TO_KEY = \{(.*?)\n\};", src, re.S)
    assert block, "CODE_TO_KEY not found in KashrutBadgeStrip.jsx"
    return set(re.findall(r'^\s*"?([a-z-]+)"?\s*:', block.group(1), re.M))


def frontend_cert_codes(src: str) -> set[str]:
    src = re.sub(r"//[^\n]*", "", src)  # a commented-out case is not a code
    return set(re.findall(r'hasCert\(\s*producer\s*,\s*"([a-z-]+)"\s*\)', src))


def test_parsers_read_the_real_files():
    # control: if a parser stopped matching, every comparison below would be
    # against an empty set and could pass for the wrong reason
    assert "mehadrin" in frontend_kashrut_codes(STRIP.read_text())
    assert "olive-oil-board" in frontend_cert_codes(BADGES.read_text())


def test_every_requestable_code_names_its_issuer():
    missing = sorted(REQUESTABLE_BADGE_CODES - BADGE_ISSUERS.keys())
    assert not missing, (
        f"no issuer for {missing} — a badge that reads as a certificate needs a body that certifies it"
    )
    assert all(v.strip() for v in BADGE_ISSUERS.values())


def test_no_issuer_for_a_code_that_is_gone():
    stale = sorted(BADGE_ISSUERS.keys() - REQUESTABLE_BADGE_CODES)
    assert not stale, f"issuer listed for removed codes {stale}"


def test_server_and_site_kashrut_codes_match():
    site = frontend_kashrut_codes(STRIP.read_text())
    assert site == set(VALID_BADGE_CODES), (
        f"server only: {sorted(set(VALID_BADGE_CODES) - site)}; site only: {sorted(site - set(VALID_BADGE_CODES))}"
    )


def test_server_and_site_certificate_codes_match():
    site = frontend_cert_codes(BADGES.read_text())
    assert site == set(CERT_BADGE_CODES), (
        f"server only: {sorted(set(CERT_BADGE_CODES) - site)}; site only: {sorted(site - set(CERT_BADGE_CODES))}"
    )
