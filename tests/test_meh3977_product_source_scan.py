"""MEH-3977 — the nightly «אולי מבית» scan: a product, a business description
or a «נמכר גם דרך» list that names another live business on the site becomes
a line in the admin's 08:00 digest, once (Sapir 03/12/2026: catch it in
advance, not by chance). The matching rule itself is tested in
test_meh3977_product_source_match.
"""

import uuid

import pytest

from app.config import settings
from app.models import AdminSetting, Product
from app.models.email_outbox import EmailOutbox
from app.services import admin_digest
from app.services import product_source_scan as scan
from conftest import make_producer, make_user


@pytest.fixture
def outbox(db, monkeypatch):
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


def _biz(db, name, *, status="approved", slug=None, **fields):
    biz = make_producer(db, name=name, status=status)
    biz.slug = slug or f"s-{uuid.uuid4().hex[:8]}"
    biz.description = fields.pop("description", "")
    for k, v in fields.items():
        setattr(biz, k, v)
    db.commit()
    return biz


@pytest.fixture
def ilan(db):
    return _biz(db, "משק בורוכוב – אילן הלולן", slug="ilanhalulan-t")


def _product(db, shop, name, description=""):
    p = Product(producer_id=shop.id, name=name, description=description)
    db.add(p)
    db.commit()
    return p


def test_nothing_named_queues_nothing(db, outbox, ilan):
    shop = _biz(db, "פרי טבע")
    _product(db, shop, "ביצי חופש", "תבנית 12")
    assert scan.run_product_source_scan(db) == 0
    assert outbox() == []


def test_a_product_naming_a_live_business_is_one_line(db, outbox, ilan):
    shop = _biz(db, "פרי טבע")
    _product(db, shop, "ביצי חופש", "מגיעות אלינו מאילן הלולן")
    assert scan.run_product_source_scan(db) == 1
    [line] = outbox()
    assert line.startswith("אולי מבית משק בורוכוב – אילן הלולן: ")
    assert "«ביצי חופש»" in line and "של פרי טבע" in line and "(בשם)" in line


def test_a_linked_product_is_not_reported(db, outbox, ilan):
    shop = _biz(db, "פרי טבע")
    p = _product(db, shop, "ביצי חופש", "מאילן הלולן")
    p.source_producer_id = ilan.id
    db.commit()
    assert scan.run_product_source_scan(db) == 0


def test_a_description_and_a_partner_list_are_reported(db, outbox, ilan):
    _biz(db, "מעדניית הכפר", description="אצלנו גם הביצים של אילן הלולן")
    _biz(db, "חוות הזית", partner_stores=["משק בורוכוב", "שוק הנמל"])
    assert scan.run_product_source_scan(db) == 2
    text = " | ".join(outbox())
    assert "התיאור של מעדניית הכפר" in text
    assert "ב«נמכר גם דרך» של חוות הזית" in text


def test_a_draft_shop_is_scanned_but_a_hidden_source_is_not(db, outbox, ilan):
    draft = _biz(db, "חנות בבנייה", status="pending")
    _product(db, draft, "ביצים", "מאילן הלולן")
    hidden = _biz(db, "מאפיית השדה הירוק", status="hidden")
    _product(db, draft, "לחם", "של מאפיית השדה הירוק")
    assert hidden.id  # the hidden one is no source: only Ilan's line
    assert scan.run_product_source_scan(db) == 1
    [line] = outbox()
    assert "אילן הלולן" in line


def test_a_reported_case_is_not_sent_again_until_it_comes_back(db, outbox, ilan):
    shop = _biz(db, "פרי טבע")
    p = _product(db, shop, "ביצי חופש", "מאילן הלולן")
    assert scan.run_product_source_scan(db) == 1
    assert scan.run_product_source_scan(db) == 0
    p.description = "תבנית 12"
    db.commit()
    assert scan.run_product_source_scan(db) == 0
    p.description = "מאילן הלולן"
    db.commit()
    assert scan.run_product_source_scan(db) == 1
    assert len(outbox()) == 2


def test_test_businesses_are_never_scanned(db, outbox, ilan):
    test_row = _biz(db, "חנות בדיקה", is_test=True)
    _product(db, test_row, "ביצים", "מאילן הלולן")
    owned = _biz(db, "חנות של משתמש בדיקה")
    _product(db, owned, "ביצים", "מאילן הלולן")
    user = make_user(db, email=f"t{uuid.uuid4().hex[:6]}@example.com")
    user.is_test = True
    user.producer_id = owned.id
    db.commit()
    assert scan.run_product_source_scan(db) == 0


def test_more_than_ten_cases_are_counted(db, outbox, ilan):
    shop = _biz(db, "פרי טבע")
    for i in range(12):
        _product(db, shop, f"ביצים {i}", "מאילן הלולן")
    assert scan.run_product_source_scan(db) == 12
    lines = outbox()
    assert len(lines) == scan.MAX_LINES + 1
    assert "ועוד 2 מקרים" in lines[-1]


def test_a_crafted_name_cannot_add_a_line(db, outbox, ilan):
    shop = _biz(db, "פרי\nטבע")
    _product(db, shop, "ביצים\nשורה נוספת", "מאילן הלולן")
    scan.run_product_source_scan(db)
    [line] = outbox()
    assert "\n" not in line


def test_an_unreadable_saved_list_reads_as_empty(db, outbox, ilan):
    db.add(AdminSetting(key=scan.REPORTED_KEY, value="{not json"))
    db.commit()
    shop = _biz(db, "פרי טבע")
    _product(db, shop, "ביצים", "מאילן הלולן")
    assert scan.run_product_source_scan(db) == 1


def test_a_crash_in_one_nightly_scan_never_skips_the_other(monkeypatch):
    import app.database
    from app import startup
    from app.services import identity_nightly_scan

    class _Session:
        def rollback(self):
            pass

        def close(self):
            pass

    def boom(_db):
        raise RuntimeError("db down")

    ran, captured = [], []
    monkeypatch.setattr(app.database, "SessionLocal", _Session)
    monkeypatch.setattr(identity_nightly_scan, "run_nightly_scan", boom)
    monkeypatch.setattr(scan, "run_product_source_scan", lambda _db: ran.append(1) or 0)
    monkeypatch.setattr(
        startup, "capture_background_exception", lambda e, task: captured.append(task)
    )
    startup._run_identity_scan_job()  # no raise
    assert ran == [1] and captured == ["identity_scan"]

    monkeypatch.setattr(scan, "run_product_source_scan", boom)
    startup._run_identity_scan_job()  # no raise
    assert captured == ["identity_scan", "identity_scan", "product_source_scan"]
