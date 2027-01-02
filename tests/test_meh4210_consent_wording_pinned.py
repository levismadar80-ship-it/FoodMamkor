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
from app.services import email_branding

ROOT = Path(__file__).resolve().parent.parent
PINNED = {
    "2026-12-footer-v1": "20a0d522904b2d8cd0309570dafd7902c2fc0f8a48279bd7f930220c8cdd06e4",
    "2026-12-footer-v2": "8f1e8d75a4eb6e7d994dceb023b2cdb5a8ab6a953ca40699ce856070c1dca101",
    "2026-12-footer-v3": "b5e76a5e7455246dc3f7c6f4e946410f16bf55f72a34fc2ab178e100b234f616",
    "2026-12-footer-v4": "a2cbdecf8c0aad49017d00d929ede8b2c20a227b089f8f0cb908c17a4e2f4af9",
    "2026-12-footer-v5": "ac59c40ea990d558ba26c36f445c26721c13de59d411120a99572935886c57d0",
    # MEH-4467: from v6 the hash also covers the line under the form.
    "2026-12-footer-v6": "948cae97a9cf555a4b5b5e228748e09232469b354f0ac9ced3e595423072f202",
    "2026-12-footer-v7": "d207f101aa0b69ce8e8b6ef81232b671bdb2d066d80c1d31adc55a959730d35e",
    "2026-12-footer-v8": "a3c87cfb2df09f3292969c9fe3a92877e76f86b1caa5fedf774744116aadc3b2",
    # MEH-4467: v8 was pinned on another base and never matched the joined
    # wording; v8 never reached staging or production. v9 is that wording.
    "2026-12-footer-v9": "db8688b8120f9480288a42083c42bdb3c96dcc2d95201f4cf8cdf1978021f2b6",
    "2026-12-footer-v10": "151557d04b3f5c1ec57d8bd7b4cc2953e53d828c842035d6cb4a65a80c8aba11",
    # MEH-4467: the same words; only the text size of the two emails changed.
    "2026-12-footer-v11": "1c146a5080ae66c0328bc0a0d49180e61c7c246a095d8ceda61baf1b9f2ad25a",
    # MEH-4467: the same words; the confirm page's title lost its full stop.
    "2027-01-footer-v12": "6e80b95b5f837cc05a5440a0a235da36195735438255b9c9535aa91eca593071",
}


def _email_source(sender) -> str:
    """The sender's source without what no subscriber reads, so it is not part
    of the wording: `kind=`, the sent-emails log's name for the mail (MEH-3404),
    `headers=`, the mail client's own unsubscribe button (MEH-4467), and how
    the call is broken into lines. A colour named in email_branding.py is read as
    its value (MEH-4467), so a changed colour still changes the hash."""

    def words_only(found: re.Match) -> str:
        args = " ".join(found[1].split()).rstrip(",")
        args = re.sub(r', headers=[a-z_]+\((?:[A-Z_]+, )?token\)|, kind="[a-z_]+"', "", args)
        return f"send_email({args})"

    source = inspect.getsource(sender)
    for name, value in vars(email_branding).items():
        if re.fullmatch(r"#[0-9A-Fa-f]{6}", str(value)):
            source = source.replace(f"{{{name}}}", value)
    # An f-string whose only fields were colours is a plain string again.
    source = re.sub(r'\bf("""[^{}]*?""")', r"\1", source)
    call = r"send_email\((\n.*?\n    |[^\n]*)\)"
    return re.sub(call, words_only, source, flags=re.S)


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
