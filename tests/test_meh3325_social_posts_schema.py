"""MEH-3325: the social-post schema keeps its promises (chunk A of MEH-3324).

One queued post per business; one queued or published post per time slot
(one a day); a finished post frees both; a published row must say when and
through what; consent time and source on producers are set together and the
source is one of four.
"""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.social_posts import SocialPost
from conftest import make_producer

NOON = datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc)  # 12:00 Israel


def _post(producer, *, at=NOON, status="queued", **extra):
    return SocialPost(
        producer_id=producer.id,
        status=status,
        scheduled_for=at,
        image_url="https://res.cloudinary.com/x/image/upload/a.jpg",
        caption="בית עסק חדש במהמקור",
        **extra,
    )


def _refused(db, name):
    with pytest.raises(IntegrityError) as exc:
        db.commit()
    db.rollback()
    assert name in str(exc.value)


def test_a_second_queued_post_for_one_business_is_refused(db):
    p = make_producer(db)
    db.add(_post(p))
    db.commit()
    db.add(_post(p, at=NOON + timedelta(days=1)))
    _refused(db, "uq_social_posts_one_queued")


def test_two_businesses_on_one_slot_are_refused(db):
    a = make_producer(db, name="אחת")
    b = make_producer(db, name="שתיים")
    db.add(_post(a))
    db.commit()
    db.add(_post(b))
    _refused(db, "uq_social_posts_one_per_slot")


def test_a_cancelled_post_frees_the_business_and_the_slot(db):
    p = make_producer(db)
    db.add(_post(p, status="cancelled"))
    db.add(_post(p))
    db.commit()
    assert db.query(SocialPost).filter_by(producer_id=p.id).count() == 2


def test_a_published_post_keeps_its_slot(db):
    a = make_producer(db, name="אחת")
    b = make_producer(db, name="שתיים")
    db.add(_post(a, status="published", published_at=NOON, published_via="meta"))
    db.commit()
    db.add(_post(b))
    _refused(db, "uq_social_posts_one_per_slot")


def test_published_without_channel_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, status="published", published_at=NOON))
    _refused(db, "ck_social_posts_published")


def test_queued_with_published_at_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, published_at=NOON, published_via="metricool"))
    _refused(db, "ck_social_posts_published")


def test_an_unknown_status_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, status="in_review"))
    _refused(db, "ck_social_posts_status")


def test_an_unknown_channel_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, status="published", published_at=NOON, published_via="tiktok"))
    _refused(db, "ck_social_posts_channel")


def test_consent_needs_both_time_and_source(db):
    p = make_producer(db)
    p.social_consent_at = NOON
    _refused(db, "producers_social_consent_check")


def test_consent_source_must_be_known(db):
    p = make_producer(db)
    p.social_consent_at = NOON
    p.social_consent_source = "email"
    _refused(db, "producers_social_consent_check")


def test_consent_from_whatsapp_via_admin_is_stored(db):
    p = make_producer(db)
    p.social_consent_at = NOON
    p.social_consent_source = "whatsapp_admin"
    db.commit()
    db.refresh(p)
    assert p.social_consent_source == "whatsapp_admin"


def test_deleting_a_business_deletes_its_posts(db):
    p = make_producer(db)
    db.add(_post(p))
    db.commit()
    db.delete(p)
    db.commit()
    assert db.query(SocialPost).count() == 0
