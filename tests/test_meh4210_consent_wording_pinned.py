"""MEH-4210: a consent_version key must keep meaning one wording.

newsletter_subscribers.consent_version is the s.30A proof of WHAT a subscriber
agreed to. If the footer form, the line under it, the confirm page or the confirm/welcome emails
change while NEWSLETTER_CONSENT_VERSION stays the same, new rows would claim a
wording nobody showed them. This pins a hash of that wording to the key.

Reads text on purpose (testing.md MEH-3531 carve-out): nothing at runtime
compares the wording with the key, so only a pin can.

When it fails: the wording changed. Give NEWSLETTER_CONSENT_VERSION a new key
in backend/app/routers/marketing.py and add the new hash under it here. Never
re-pin an old key to a new hash.
"""

import hashlib
import inspect
import json
import re
from pathlib import Path

from app.routers import marketing

ROOT = Path(__file__).resolve().parent.parent
PINNED = {
    "2026-12-footer-v1": "20a0d522904b2d8cd0309570dafd7902c2fc0f8a48279bd7f930220c8cdd06e4",
    "2026-12-footer-v2": "8f1e8d75a4eb6e7d994dceb023b2cdb5a8ab6a953ca40699ce856070c1dca101",
    "2026-12-footer-v3": "b5e76a5e7455246dc3f7c6f4e946410f16bf55f72a34fc2ab178e100b234f616",
    "2026-12-footer-v4": "a2cbdecf8c0aad49017d00d929ede8b2c20a227b089f8f0cb908c17a4e2f4af9",
    # MEH-4467: from v5 the hash also covers the line under the form.
    "2026-12-footer-v5": "16070a1a3f75c6f57bab52c62d55c817a6e0086d1fcea9f2ce2a30de0046066e",
}


def _email_source(sender) -> str:
    """The sender's source without `kind=`, the sent-emails log's name for the
    mail (MEH-3404). No subscriber reads it, so it is not part of the wording."""
    return re.sub(
        r'send_email\(\s*([^\n]*?), kind="[a-z_]+"\s*\)',
        r"send_email(\1)",
        inspect.getsource(sender),
    )


def _wording() -> str:
    he = json.loads((ROOT / "frontend/messages/he.json").read_text(encoding="utf-8"))
    footer = {
        k: v for k, v in he["nav"]["footer"].items() if k.startswith("newsletter_")
    }
    parts = [
        json.dumps(footer, ensure_ascii=False, sort_keys=True),
        he["privacy"]["collection_notice"]["newsletter"],
        json.dumps(he["newsletter_confirm"], ensure_ascii=False, sort_keys=True),
        _email_source(marketing._send_newsletter_confirm),
        _email_source(marketing._send_newsletter_welcome),
    ]
    return "\n".join(parts)


def test_wording_still_matches_its_consent_key() -> None:
    key = marketing.NEWSLETTER_CONSENT_VERSION
    digest = hashlib.sha256(_wording().encode("utf-8")).hexdigest()
    assert key in PINNED, f"new consent key {key!r}: add PINNED[{key!r}] = {digest!r}"
    assert PINNED[key] == digest, (
        f"the newsletter consent wording changed under the key {key!r}. "
        f"Give NEWSLETTER_CONSENT_VERSION a new key and pin {digest!r} to it."
    )
