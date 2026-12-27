"""MEH-4467: a cart reminder consent key must keep meaning one wording.

cart_reminder_consents.consent_version is the s. 30A proof of WHAT a buyer
agreed to, by where she agreed. If the words beside the box or the switch
change while CART_REMINDER_CONSENT_VERSIONS stays, new rows would claim a
wording nobody showed them. This pins a hash of the words to each key.

Reads text on purpose (testing.md MEH-3531 carve-out), like
tests/test_meh4210_consent_wording_pinned.py for the newsletter: nothing at
runtime compares the wording with the key.

When it fails: give that source a new key in backend/app/models/saved_carts.py
and add the new hash under it here. Never re-pin an old key. A new key asks
every buyer again (unless the old one is in CART_REMINDER_STILL_HOLD, for words that ask
for exactly the same thing), so change the words only when they must change.
"""

import hashlib
import json
from pathlib import Path

import pytest

from app.models.saved_carts import CART_REMINDER_CONSENT_VERSIONS

ROOT = Path(__file__).resolve().parent.parent
PINNED = {
    "2026-12-order-sheet-v3": "fa32fcaa31574fb05cbbf9014793f037aec8fc74e489948a509ad35fe63b1d89",
    "2026-12-order-sheet-v4": "472274b4abcc6a29f74c06d766267ac1dfe3f296edb911a5fc8f1db6261768ef",
    "2026-12-settings-v3": "a9aa47f25c4fb1a866dac2884a9043be966219ca0ce31bf20e31b122e37a929e",
    "2026-12-settings-v2": "df8cfd620f7d3dd028a07268fd3890578e8167c73b3e6352a3ec64cd1e748a2a",
}


def _shown(source: str) -> list[str]:
    he = json.loads((ROOT / "frontend/messages/he.json").read_text(encoding="utf-8"))
    if source == "order_sheet":
        sheet = he["producer"]["detail"]["order_sheet"]
        return [sheet["cart_reminder_label"], sheet["cart_reminder_hint"]]
    setting = he["settings"]["profile"]["cart_reminder"]
    return [setting["heading"], setting["body"], setting["limits"]]


@pytest.mark.parametrize("source", ["order_sheet", "settings"])
def test_wording_still_matches_its_consent_key(source: str) -> None:
    key = CART_REMINDER_CONSENT_VERSIONS[source]
    digest = hashlib.sha256("\n".join(_shown(source)).encode("utf-8")).hexdigest()
    assert PINNED.get(key) == digest, (
        f"the {source} consent wording changed under the key {key!r}. "
        f"Give it a new key and pin {digest!r} to it."
    )


@pytest.mark.parametrize("source", ["order_sheet", "settings"])
def test_what_she_ticks_says_it_is_advertising(source: str) -> None:
    assert "פרסומת" in _shown(source)[0]
