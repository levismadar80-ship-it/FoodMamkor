"""MEH-4465: the server's phone parser and the frontend's read every notation
in tests/fixtures/phone-notations.json the same way. The frontend half is
frontend/__tests__/phone-market.test.js; this is the server half.

A number of the market (Israel) gives ("972", national); anything else
(foreign, short code, noise) gives None or another calling code.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.market import MARKET
from app.services.chat_business_extras import _whatsapp_reachable
from app.utils.phone import split_number

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "phone-notations.json"
_DATA = json.loads(FIXTURE.read_text(encoding="utf-8"))
ROWS = _DATA["rows"]
WHATSAPP_ROWS = ROWS + _DATA["stray_plus_rows"]


def test_the_table_has_both_kinds_of_row() -> None:
    # A table of only market numbers (or only foreign ones) would hold half
    # the contract.
    assert sum(r["national"] is None for r in ROWS) >= 5
    assert sum(r["national"] is not None for r in ROWS) >= 15


@pytest.mark.parametrize("row", ROWS, ids=[repr(r["raw"]) for r in ROWS])
def test_server_reads_each_notation_as_the_table_says(row: dict) -> None:
    parts = split_number(row["raw"])
    got = parts[1] if parts and parts[0] == MARKET.phone_country_code else None
    assert got == row["national"]


@pytest.mark.parametrize("row", WHATSAPP_ROWS, ids=[repr(r["raw"]) for r in WHATSAPP_ROWS])
def test_chat_offers_whatsapp_exactly_when_the_page_builds_the_link(row: dict) -> None:
    # The AI chat names WhatsApp as a way to reach the business only when the
    # page shows the button (frontend normalizePhone, same table).
    assert _whatsapp_reachable(row["raw"]) is row["whatsapp"]
