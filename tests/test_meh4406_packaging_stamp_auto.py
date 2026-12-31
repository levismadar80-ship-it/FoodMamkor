"""MEH-4406: a product's package stamp is approved with no admin only when
everything matches (Sapir 14/12/2026, «אוטומטי רק כשהכול תואם»). Anything
less stays 'pending' for the admin's list (MEH-4254)."""

import pytest

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Product
from app.services import packaging_stamp_auto as auto
from app.services.admin_digest import DIGEST_KIND
from conftest import auth_header, make_producer, make_user

BODY = "בד״ץ קהילת חב״ד ליובאוויטש בת חפר"
NAME = "חסה ערבית בשקית"
STAMP = "https://res.cloudinary.com/demo/image/upload/v1/stamp.jpg"


def _stamp_reading(issuer, packaging_stamp=True):
    return {
        "is_certificate": False,
        "packaging_stamp": packaging_stamp,
        "issuer": issuer,
        "level": "כשר",
        "business_name": None,
        "expires_on": None,
        "expiry_uncertain": False,
        "name_match": "unclear",
    }


# --- pure: when do the names agree -------------------------------------------


def test_same_body_in_other_quote_marks_matches():
    assert auto.bodies_match('בד"ץ העדה החרדית', "בד״ץ העדה החרדית")


def test_bhashgachat_and_the_definite_article_are_ignored():
    assert auto.bodies_match("רבנות גוש עציון", "בהשגחת הרבנות גוש עציון")


def test_a_longer_printed_name_holding_the_typed_one_matches():
    assert auto.bodies_match("בד״ץ העדה החרדית", "בד״ץ העדה החרדית ירושלים")


def test_a_typed_name_that_says_more_than_the_stamp_waits_for_the_admin():
    # The page shows what was typed, so all of it has to be on the package.
    assert not auto.bodies_match("בד״ץ העדה החרדית ירושלים", "בד״ץ העדה החרדית")


def test_a_different_body_does_not_match():
    assert not auto.bodies_match("רבנות גוש עציון", "רבנות מטה יהודה")
    assert not auto.bodies_match("בד״ץ העדה החרדית", "בד״ץ בית יוסף")


def test_a_short_fragment_is_not_enough():
    # «בדץ» is 3 letters: it sits inside many bodies' names.
    assert not auto.bodies_match("בד״ץ", "בד״ץ בית יוסף")


def test_nothing_printed_or_nothing_typed_is_no_match():
    assert not auto.bodies_match(BODY, None)
    assert not auto.bodies_match("", "רבנות מטה יהודה")


def test_full_match_needs_a_package_stamp():
    assert auto.full_match(_stamp_reading(BODY), BODY)
    # A business certificate sent as a stamp photo is not a package stamp.
    assert not auto.full_match(_stamp_reading(BODY, packaging_stamp=False), BODY)
    assert not auto.full_match(None, BODY)


# --- DB: the background task ------------------------------------------------


def _pending(db, supervisor=BODY, url=STAMP):
    p = Product(
        producer_id=make_producer(db).id,
        name=NAME,
        packaging_supervisor=supervisor,
        packaging_stamp_url=url,
        packaging_stamp_status="pending",
    )
    db.add(p)
    db.commit()
    return p


def _reads(monkeypatch, reading):
    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    monkeypatch.setattr(auto, "fetch_cert_image", lambda url: ("image/jpeg", b"x"))
    monkeypatch.setattr(auto, "read_certificate", lambda image, name: reading)


def _status(db, p):
    db.expire_all()
    return db.get(Product, p.id).packaging_stamp_status


def test_a_full_match_is_approved(db, monkeypatch):
    p = _pending(db)
    _reads(monkeypatch, _stamp_reading("בהשגחת " + BODY))
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is True
    assert _status(db, p) == "approved"


@pytest.mark.parametrize(("is_test", "lines"), [(False, 1), (True, 0)])
def test_only_a_real_business_is_in_the_morning_email(db, monkeypatch, is_test, lines):
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    p = _pending(db)
    p.producer.is_test = is_test
    db.commit()
    _reads(monkeypatch, _stamp_reading(BODY))
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is True
    waiting = db.query(EmailOutbox).filter(EmailOutbox.kind == DIGEST_KIND)
    assert waiting.count() == lines


def test_after_an_admin_said_no_a_person_looks(client, db, monkeypatch):
    p = _pending(db)
    admin = make_user(db, role="admin")
    r = client.post(f"/admin/product-stamps/{p.id}/reject", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    # The owner sends a stamp again, for this product and for another one.
    second = Product(
        producer_id=p.producer_id,
        name=NAME,
        packaging_supervisor=BODY,
        packaging_stamp_url=STAMP,
        packaging_stamp_status="pending",
    )
    db.add(second)
    db.refresh(p)
    p.packaging_stamp_status = "pending"
    db.commit()
    other_business = _pending(db)
    _reads(monkeypatch, _stamp_reading(BODY))
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is False
    assert auto.auto_review_stamp(second.id, STAMP, BODY, NAME) is False
    assert _status(db, p) == _status(db, second) == "pending"
    assert auto.auto_review_stamp(other_business.id, STAMP, BODY, NAME) is True


def test_deleting_the_rejected_product_does_not_erase_the_no(client, db, monkeypatch):
    p = _pending(db)
    business = p.producer_id
    admin = make_user(db, role="admin")
    r = client.post(f"/admin/product-stamps/{p.id}/reject", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    db.refresh(p)
    db.delete(p)
    again = Product(
        producer_id=business,
        name=NAME,
        packaging_supervisor=BODY,
        packaging_stamp_url=STAMP,
        packaging_stamp_status="pending",
    )
    db.add(again)
    db.commit()
    _reads(monkeypatch, _stamp_reading(BODY))
    assert auto.auto_review_stamp(again.id, STAMP, BODY, NAME) is False
    assert _status(db, again) == "pending"


def test_when_the_reads_of_the_day_are_used_the_admin_looks(db, monkeypatch):
    p = _pending(db)
    _reads(monkeypatch, _stamp_reading(BODY))
    monkeypatch.setattr(auto, "READS_PER_DAY", 1)
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is True
    p = _pending(db)
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is False
    assert _status(db, p) == "pending"


def test_a_product_renamed_while_its_stamp_was_read_waits_for_the_admin(
    db, monkeypatch
):
    p = _pending(db)
    _reads(monkeypatch, None)

    def read_then_rename(image, name):
        """The owner saves a new name after the read began, before it ends."""
        p.name = "עגבניות שרי"
        db.commit()
        return _stamp_reading(BODY)

    monkeypatch.setattr(auto, "read_certificate", read_then_rename)
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is False
    assert _status(db, p) == "pending"


def test_another_body_on_the_photo_stays_for_the_admin(db, monkeypatch):
    p = _pending(db)
    _reads(monkeypatch, _stamp_reading("רבנות מטה יהודה"))
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is False
    assert _status(db, p) == "pending"


def test_an_unreadable_photo_stays_for_the_admin(db, monkeypatch):
    p = _pending(db)
    _reads(monkeypatch, None)
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is False
    assert _status(db, p) == "pending"


def test_a_photo_swapped_after_the_read_is_not_approved(db, monkeypatch):
    p = _pending(db, url="https://res.cloudinary.com/demo/image/upload/v1/new.jpg")
    _reads(monkeypatch, _stamp_reading(BODY))
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is False
    assert _status(db, p) == "pending"


def test_without_an_ai_key_nothing_is_fetched(db, monkeypatch):
    p = _pending(db)
    monkeypatch.setattr(settings, "anthropic_api_key", "")

    def boom(url):
        raise AssertionError("fetched without a key")

    monkeypatch.setattr(auto, "fetch_cert_image", boom)
    assert auto.auto_review_stamp(p.id, STAMP, BODY, NAME) is False
    assert _status(db, p) == "pending"
