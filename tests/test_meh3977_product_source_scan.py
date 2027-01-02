"""MEH-3977 — the nightly «אולי מבית» scan: a product, a business description
or a «נמכר גם דרך» list that names another live business on the site becomes
a line in the admin's 08:00 digest, once (Sapir 03/12/2026: catch it in
advance, not by chance). The matching rule itself is tested in
test_meh3977_product_source_match.
"""

import uuid
from datetime import timedelta

import pytest

from app.config import settings
from app.models import AdminSetting, Product
from app.models.email_outbox import EmailOutbox
from app.services import admin_digest
from app.services import product_source_scan as scan
from app.utils.clock import utc_now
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
    assert line.startswith(
        "כדאי לבדוק אם פרי טבע מוכר מוצרים של משק בורוכוב – אילן הלולן: "
    )
    assert "המוצר \"ביצי חופש\" מזכיר את" in line and "(בשם)" in line
    assert "בעמוד העריכה של פרי טבע" in line


def test_many_products_and_the_description_are_one_line_per_pair(db, outbox, ilan):
    shop = _biz(db, "פרי טבע", description="אצלנו הביצים של אילן הלולן")
    for name in ("ביצים L", "ביצים M", "ביצים S", "ביצי שליו"):
        _product(db, shop, name, "מאילן הלולן")
    assert scan.run_product_source_scan(db) == 1
    [line] = outbox()
    assert line.count("\"ביצי") == 3 and "\" ועוד 1 מזכירים" in line
    assert "התיאור של פרי טבע מזכיר" in line


def test_a_linked_product_is_not_reported(db, outbox, ilan):
    shop = _biz(db, "פרי טבע")
    p = _product(db, shop, "ביצי חופש", "מאילן הלולן")
    p.source_producer_id = ilan.id
    db.commit()
    assert scan.run_product_source_scan(db) == 0


def test_a_business_naming_itself_queues_nothing(db, outbox, ilan):
    ilan.description = "ביצים של אילן הלולן, משק בורוכוב"
    ilan.partner_stores = ["משק בורוכוב – אילן הלולן"]
    db.commit()
    _product(db, ilan, "ביצים", "מאילן הלולן")
    assert scan.run_product_source_scan(db) == 0


def test_two_pages_of_one_business_are_left_to_the_identity_scan(db, outbox):
    _biz(db, "משק בורוכוב", phone="0501112233")
    twin = _biz(db, "אילן הלולן ביצים", phone="050-111-2233")
    _product(db, twin, "ביצים", "להזמנות 050-111-2233, משק בורוכוב")
    assert scan.run_product_source_scan(db) == 0


def test_a_partner_list_names_the_store_as_the_seller(db, outbox, ilan):
    _biz(db, "מעדניית הכפר", description="מעדנייה בעמק")
    ilan.partner_stores = ["מעדניית הכפר", "שוק הנמל"]
    db.commit()
    assert scan.run_product_source_scan(db) == 1
    [line] = outbox()
    assert line.startswith("כדאי לבדוק אם מעדניית הכפר מוכר מוצרים של משק בורוכוב")
    assert "כתב ב\"נמכר גם דרך\" את מעדניית הכפר" in line


def test_a_draft_shop_is_scanned_but_a_hidden_source_is_not(db, outbox, ilan):
    draft = _biz(db, "חנות בבנייה", status="pending")
    _product(db, draft, "ביצים", "מאילן הלולן")
    _biz(db, "מאפיית השדה הירוק", status="hidden")
    _product(db, draft, "לחם", "של מאפיית השדה הירוק")
    assert scan.run_product_source_scan(db) == 1
    [line] = outbox()
    assert "אילן הלולן" in line


def test_a_reported_case_is_not_sent_again_until_it_comes_back(db, outbox, ilan):
    shop = _biz(db, "פרי טבע")
    p = _product(db, shop, "ביצי חופש", "מאילן הלולן")
    assert scan.run_product_source_scan(db) == 1
    assert scan.run_product_source_scan(db) == 0
    # Days pass between the two: the same line twice in one day is one line.
    db.query(EmailOutbox).update({"created_at": utc_now() - timedelta(days=2)})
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


def test_cases_past_ten_are_counted_then_named_the_next_night(db, outbox, ilan):
    for i in range(12):
        shop = _biz(db, f"חנות {i:02d}")
        _product(db, shop, "ביצים", "מאילן הלולן")
    assert scan.run_product_source_scan(db) == scan.MAX_LINES
    lines = outbox()
    assert len(lines) == scan.MAX_LINES + 1
    assert lines[-1].startswith("ועוד 2 עסקים")
    assert scan.run_product_source_scan(db) == 2
    assert scan.run_product_source_scan(db) == 0


def test_no_admin_email_queues_and_saves_nothing(db, outbox, ilan, monkeypatch):
    shop = _biz(db, "פרי טבע")
    _product(db, shop, "ביצים", "מאילן הלולן")
    monkeypatch.setattr(settings, "admin_email", "")
    assert scan.run_product_source_scan(db) == 0
    assert db.get(AdminSetting, scan.REPORTED_KEY) is None
    monkeypatch.setattr(settings, "admin_email", "ops@example.com")
    assert scan.run_product_source_scan(db) == 1


def test_a_held_lock_skips_the_run_and_a_crash_releases_it(
    db, outbox, ilan, monkeypatch
):
    from sqlalchemy import text

    shop = _biz(db, "פרי טבע")
    _product(db, shop, "ביצים", "מאילן הלולן")
    other = db.get_bind().engine.connect()
    try:
        other.execute(text("SELECT pg_advisory_lock(:k)"), {"k": scan._LOCK_KEY})
        assert scan.run_product_source_scan(db) == 0
    finally:
        other.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": scan._LOCK_KEY})
        other.close()

    def boom(_db):
        raise RuntimeError("db down")

    monkeypatch.setattr(scan, "find_cases", boom)
    with pytest.raises(RuntimeError):
        scan.run_product_source_scan(db)
    monkeypatch.undo()
    monkeypatch.setattr(settings, "admin_email", "ops@example.com")
    assert scan.run_product_source_scan(db) == 1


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
