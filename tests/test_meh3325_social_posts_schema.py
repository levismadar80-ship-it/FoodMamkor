"""MEH-3325: the social-post schema keeps its promises (chunk A of MEH-3324).

One queued post per business; one queued or published post per Israel
calendar day; a cancelled, failed or skipped post frees both; a published row
says when and through what, a failed one why; a deleted business leaves its
posts behind; consent time and source on producers are set together and the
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
        consent_at=NOON - timedelta(days=1),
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
    _refused(db, "uq_social_posts_one_per_day")


def test_two_times_on_one_israel_day_are_refused(db):
    a = make_producer(db, name="אחת")
    b = make_producer(db, name="שתיים")
    db.add(_post(a))
    db.commit()
    db.add(_post(b, at=NOON + timedelta(hours=5)))  # 17:00 Israel, same day
    _refused(db, "uq_social_posts_one_per_day")


def test_the_israel_day_is_used_not_the_utc_day(db):
    a = make_producer(db, name="אחת")
    b = make_producer(db, name="שתיים")
    # 23:30 UTC on the 9th is 01:30 Israel on the 10th: the same Israel day.
    db.add(_post(a, at=datetime(2026, 12, 9, 23, 30, tzinfo=timezone.utc)))
    db.commit()
    db.add(_post(b))
    _refused(db, "uq_social_posts_one_per_day")


@pytest.mark.parametrize("finished", ["cancelled", "skipped", "failed"])
def test_a_finished_post_frees_the_business_and_the_day(db, finished):
    a = make_producer(db, name="אחת")
    b = make_producer(db, name="שתיים")
    error = "Metricool 500" if finished == "failed" else None
    db.add(_post(a, status=finished, error=error))
    db.add(_post(a, at=NOON + timedelta(days=1)))
    db.add(_post(b))
    db.commit()
    assert db.query(SocialPost).filter_by(producer_id=a.id).count() == 2


def test_a_published_business_can_be_queued_again(db):
    p = make_producer(db)
    db.add(_post(p, status="published", published_at=NOON, published_via="meta"))
    db.add(_post(p, at=NOON + timedelta(days=1)))
    db.commit()
    assert db.query(SocialPost).filter_by(producer_id=p.id).count() == 2


def test_a_published_post_keeps_its_slot(db):
    a = make_producer(db, name="אחת")
    b = make_producer(db, name="שתיים")
    db.add(_post(a, status="published", published_at=NOON, published_via="meta"))
    db.commit()
    db.add(_post(b))
    _refused(db, "uq_social_posts_one_per_day")


def test_published_without_channel_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, status="published", published_at=NOON))
    _refused(db, "ck_social_posts_published")


def test_published_without_time_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, status="published", published_via="meta"))
    _refused(db, "ck_social_posts_published")


def test_queued_with_a_channel_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, published_via="meta"))
    _refused(db, "ck_social_posts_published")


def test_failed_without_error_is_refused(db):
    p = make_producer(db)
    db.add(_post(p, status="failed"))
    _refused(db, "ck_social_posts_failed_error")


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


def test_consent_source_without_time_is_refused(db):
    p = make_producer(db)
    p.social_consent_source = "dashboard"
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


def test_deleting_a_business_keeps_its_published_post(db):
    p = make_producer(db)
    db.add(
        _post(
            p,
            status="published",
            published_at=NOON,
            published_via="meta",
            post_url="https://www.instagram.com/p/abc/",
        )
    )
    db.commit()
    db.delete(p)
    db.commit()
    kept = db.query(SocialPost).one()
    assert kept.producer_id is None
    assert kept.post_url == "https://www.instagram.com/p/abc/"
