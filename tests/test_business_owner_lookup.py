"""MEH-4467: one lookup decides which account is a business's owner.

No constraint stops two accounts sharing `producer_id`. Eighteen places asked
the database for "the first" with no order, so with two accounts the mail went
to whichever row came back that day. `services/business_owner.py` is the one
answer; the last test here fails on the next copy.
"""

import re
from datetime import timedelta
from pathlib import Path

from app.services.business_owner import owner_account, owner_email, verified_owner
from app.services.social_post_queue import owned_by_test
from app.utils.clock import utc_now

from conftest import make_producer, make_user

APP = Path(__file__).resolve().parents[1] / "backend" / "app"


def _two_accounts(db):
    """The newer account is stored first, so an unordered query meets it first."""
    shop = make_producer(db)
    db.flush()
    newer = make_user(db, email="newer@example.com")
    newer.producer_id, newer.created_at = shop.id, utc_now()
    newer.email_verified = True
    db.flush()
    older = make_user(db, email="older@example.com")
    older.producer_id, older.created_at = shop.id, utc_now() - timedelta(days=30)
    older.email_verified = True
    db.commit()
    return shop, older, newer


def test_the_oldest_account_wins(db):
    shop, older, _ = _two_accounts(db)
    assert owner_account(db, shop.id).id == older.id
    assert owner_email(db, shop.id) == "older@example.com"
    assert verified_owner(db, shop.id).id == older.id


def test_a_blocked_or_unverified_account_gets_no_unasked_mail(db):
    shop, older, newer = _two_accounts(db)
    older.is_blocked = True
    db.commit()
    assert verified_owner(db, shop.id).id == newer.id
    newer.email_verified = False
    db.commit()
    assert verified_owner(db, shop.id) is None


def test_a_business_with_no_account(db):
    shop = make_producer(db)
    db.commit()
    assert owner_account(db, shop.id) is None
    assert owner_email(db, shop.id) is None
    assert owned_by_test(db, shop) is False


def test_a_test_owner_still_marks_the_business_as_a_test(db):
    shop, older, _ = _two_accounts(db)
    older.is_test = True
    db.commit()
    assert owned_by_test(db, shop) is True


# `query(User.id)…first()` only asks whether an account exists, so its order
# does not matter; every query that reads an account or its address does.
_COPY = re.compile(
    r"\.query\(User(?!\.id\))[^)]*\)\s*"
    r"\.filter\((?:[^()]|\([^()]*\))*User\.producer_id ==(?:[^()]|\([^()]*\))*\)\s*"
    r"(?:\.order_by\([^\n]*\)\s*)?\.first\(\)"
)


def test_nothing_looks_the_owner_up_by_itself():
    assert _COPY.search("db.query(User).filter(User.producer_id == p.id).first()")
    copies = [
        f"{path.relative_to(APP)}:{text.count(chr(10), 0, hit.start()) + 1}"
        for path in APP.rglob("*.py")
        for text in [path.read_text(encoding="utf-8")]
        for hit in _COPY.finditer(text)
    ]
    assert copies == [], "use app.services.business_owner"
