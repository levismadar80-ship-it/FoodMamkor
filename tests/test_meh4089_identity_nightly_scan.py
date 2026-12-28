"""MEH-4089 — the nightly duplicate-business scan.

MEH-3884 and MEH-4077 check a business at the moment it is created or edited.
A pair that was already in the table before those checks existed, or that
became a pair through a path none of them watches, was never reported. Once a
night every real business is compared with every other one, and the admin
is told only of the pairs not reported before. Since MEH-4148 (Sapir 02/12)
each new pair is a line in her 08:00 morning digest, not an email of its own;
the digest's send and retry are tested in test_meh4148_admin_morning_digest.
"""

from datetime import timedelta
from uuid import UUID

import pytest

from app.config import settings
from app.models import AdminSetting, Producer
from app.models.email_outbox import EmailOutbox
from app.services import admin_digest
from app.services import identity_nightly_scan as scan
from app.services.business_identity import PHONE, WEBSITE
from app.utils.clock import utc_now
from conftest import make_producer, make_user


@pytest.fixture
def outbox(db, monkeypatch):
    """The digest lines the scan queued (email_outbox rows, kind admin_digest)."""
    monkeypatch.setattr(settings, "admin_email", "ops@example.com")

    def lines() -> list[str]:
        db.expire_all()
        return [
            str(r.body)
            for r in db.query(EmailOutbox)
            .filter(EmailOutbox.kind == admin_digest.DIGEST_KIND)
            .order_by(EmailOutbox.created_at, EmailOutbox.body)
        ]

    return lines


def _biz(db, name, *, phone=None, website=None, is_test=False):
    biz = make_producer(db, name=name, status="approved")
    biz.phone = phone
    biz.website = website
    biz.is_test = is_test
    db.commit()
    return biz


def test_no_pairs_sends_nothing(db, outbox):
    _biz(db, "משק א", phone="0521111111")
    _biz(db, "משק ב", phone="0522222222")
    assert scan.run_nightly_scan(db) == 0
    assert outbox() == []


def test_one_pair_is_one_digest_line_naming_both(db, outbox):
    _biz(db, "Farmerim", phone="0525551234")
    _biz(db, "פרמרים", phone="052-555-1234")
    assert scan.run_nightly_scan(db) == 1
    [line] = outbox()
    assert line.startswith("ייתכן שיש עמודים כפולים באתר: ")
    assert "Farmerim" in line and "פרמרים" in line
    assert "אותו טלפון" in line


def test_many_pairs_are_one_line_each(db, outbox):
    _biz(db, "א1", phone="0521111111")
    _biz(db, "א2", phone="0521111111")
    _biz(db, "ב1", website="https://farm-b.co.il")
    _biz(db, "ב2", website="farm-b.co.il/")
    assert scan.run_nightly_scan(db) == 2
    assert len(outbox()) == 2


def test_a_reported_pair_is_not_sent_again(db, outbox):
    _biz(db, "Farmerim", phone="0525551234")
    _biz(db, "פרמרים", phone="0525551234")
    scan.run_nightly_scan(db)
    assert scan.run_nightly_scan(db) == 0
    assert len(outbox()) == 1


def test_only_the_new_pair_is_named_when_an_old_one_remains(db, outbox):
    _biz(db, "ישן1", phone="0521111111")
    _biz(db, "ישן2", phone="0521111111")
    scan.run_nightly_scan(db)
    _biz(db, "חדש1", website="https://new-farm.co.il")
    _biz(db, "חדש2", website="new-farm.co.il")
    assert scan.run_nightly_scan(db) == 1
    lines = outbox()
    assert len(lines) == 2
    assert "חדש1" in lines[-1] and "ישן1" not in lines[-1]


def test_a_pair_that_was_fixed_and_came_back_is_sent_again(db, outbox):
    a = _biz(db, "Farmerim", phone="0525551234")
    _biz(db, "פרמרים", phone="0525551234")
    scan.run_nightly_scan(db)
    # Days pass between the two: the same line twice in one day is one line.
    db.query(EmailOutbox).update({"created_at": utc_now() - timedelta(days=2)})
    a.phone = "0509999999"
    db.commit()
    assert scan.run_nightly_scan(db) == 0  # fixed: nothing, and forgotten
    a.phone = "0525551234"
    db.commit()
    assert scan.run_nightly_scan(db) == 1
    assert len(outbox()) == 2


def _with_id(db, n, name, *, is_test):
    # A fixed id: the scan walks the ids in order, and a test business whose
    # id sorts FIRST is the one that would pair with a real one.
    biz = Producer(
        id=UUID(int=n),
        name=name,
        city="תל אביב",
        lat=32.0,
        lng=34.8,
        status="draft",
        images=[],
        phone="0525551234",
        is_test=is_test,
    )
    db.add(biz)
    db.commit()


def test_test_businesses_are_never_scanned(db, outbox):
    _with_id(db, 1, "בדיקה", is_test=True)
    _with_id(db, 2, "בדיקה 2", is_test=True)
    _with_id(db, 3, "אמיתי", is_test=False)
    assert scan.run_nightly_scan(db) == 0
    assert outbox() == []


def test_an_owner_account_phone_makes_a_pair(db, outbox):
    owned = _biz(db, "משק עם בעלים", phone="0521111111")
    owner = make_user(db, role="producer")
    owner.phone = "0525551234"
    owner.producer_id = owned.id
    db.commit()
    _biz(db, "טיוטה", phone="0525551234")
    found = scan.find_pairs(db)
    assert [p.reasons for p in found] == [[PHONE]]
    assert found[0].owner_emails.count(owner.email) == 1


def test_no_admin_address_sends_nothing_and_marks_nothing(db, outbox, monkeypatch):
    _biz(db, "Farmerim", phone="0525551234")
    _biz(db, "פרמרים", phone="0525551234")
    monkeypatch.setattr(settings, "admin_email", "")
    assert scan.run_nightly_scan(db) == 0
    assert outbox() == []
    assert db.get(AdminSetting, scan.REPORTED_KEY) is None


@pytest.mark.parametrize("saved", ["not json", "{}", '"x"', "[1, 2]"])
def test_a_corrupt_saved_list_is_read_as_empty(db, outbox, saved):
    _biz(db, "Farmerim", phone="0525551234")
    _biz(db, "פרמרים", phone="0525551234")
    db.add(AdminSetting(key=scan.REPORTED_KEY, value=saved))
    db.commit()
    assert scan.run_nightly_scan(db) == 1


def test_a_business_of_a_test_account_is_left_out(db, outbox):
    owned = _biz(db, "של חשבון בדיקה", phone="0525551234")
    tester = make_user(db, role="producer")
    tester.is_test = True
    tester.producer_id = owned.id
    db.commit()
    _biz(db, "אמיתי", phone="0525551234")
    assert scan.find_pairs(db) == []


def test_no_admin_address_still_forgets_a_fixed_pair(db, outbox, monkeypatch):
    a = _biz(db, "ישן1", phone="0521111111")
    _biz(db, "ישן2", phone="0521111111")
    scan.run_nightly_scan(db)
    a.phone = "0509999999"  # the old pair is fixed
    db.commit()
    _biz(db, "חדש1", website="https://new-farm.co.il")
    _biz(db, "חדש2", website="new-farm.co.il")
    monkeypatch.setattr(settings, "admin_email", "")
    assert scan.run_nightly_scan(db) == 0
    assert db.get(AdminSetting, scan.REPORTED_KEY).value == "[]"
    a.phone = "0521111111"  # the old pair comes back while nobody is told
    db.commit()
    monkeypatch.setattr(settings, "admin_email", "ops@example.com")
    assert scan.run_nightly_scan(db) == 2


def test_a_second_process_holding_the_lock_sends_nothing(db, outbox):
    from sqlalchemy import text

    from app.database import SessionLocal

    _biz(db, "Farmerim", phone="0525551234")
    _biz(db, "פרמרים", phone="0525551234")
    other = SessionLocal()
    try:
        other.execute(text("SELECT pg_advisory_lock(:k)"), {"k": scan._LOCK_KEY})
        assert scan.run_nightly_scan(db) == 0
        assert outbox() == []
    finally:
        other.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": scan._LOCK_KEY})
        other.close()
    assert scan.run_nightly_scan(db) == 1


def test_a_crash_in_the_scan_never_leaves_the_job(monkeypatch):
    import app.database
    from app import startup

    class _Session:
        def rollback(self):
            pass

        def close(self):
            pass

    def boom(_db):
        raise RuntimeError("db down")

    captured = []
    monkeypatch.setattr(app.database, "SessionLocal", _Session)
    monkeypatch.setattr(scan, "run_nightly_scan", boom)
    # MEH-3977: the product-source scan shares this job; it has its own test.
    import app.services.product_source_scan as source_scan

    monkeypatch.setattr(source_scan, "run_product_source_scan", lambda _db: 0)
    monkeypatch.setattr(
        startup, "capture_background_exception", lambda e, task: captured.append(task)
    )
    startup._run_identity_scan_job()  # no raise
    assert captured == ["identity_scan"]


def test_a_name_cannot_add_a_line_to_the_digest(db, outbox):
    _biz(db, "שורה\nמזויפת", phone="0525551234")
    _biz(db, "פרמרים", phone="0525551234")
    scan.run_nightly_scan(db)
    [line] = outbox()
    assert "שורה מזויפת" in line
    assert "\n" not in line


def test_a_long_list_is_cut_and_counted(db, outbox):
    for i in range(scan.MAX_PAIRS_LISTED + 2):
        _biz(db, f"א{i}", website=f"https://farm{i}.co.il")
        _biz(db, f"ב{i}", website=f"farm{i}.co.il")
    assert scan.run_nightly_scan(db) == scan.MAX_PAIRS_LISTED + 2
    lines = outbox()
    assert len(lines) == scan.MAX_PAIRS_LISTED + 1
    assert sum(line.endswith("ועוד 2.") for line in lines) == 1


def test_the_pair_reasons_are_the_shared_rule(db):
    _biz(db, "א", phone="0525551234", website="https://same.co.il")
    _biz(db, "ב", phone="0525551234", website="same.co.il")
    assert [p.reasons for p in scan.find_pairs(db)] == [[PHONE, WEBSITE]]
