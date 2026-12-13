"""
Module:   test_meh4399_request_photo_purge
Purpose:  The weekly purge of request photos (Sapir 13/12: delete after 60
          days): an old photo goes, a young one stays, one used on a business
          page stays, other folders are never touched, and a listing error
          deletes nothing.
Touches:  Postgres test DB (the reference check); Cloudinary listing and
          destroy are stubbed.
Related:  backend/app/services/request_photo_purge.py.
"""

from datetime import datetime, timedelta, timezone

import pytest

from app import cloudinary_utils
from app.services import request_photo_purge as purge
from tests.conftest import make_producer

NOW = datetime(2026, 12, 13, 2, 0, tzinfo=timezone.utc)


def _asset(name: str, days_old: int, folder: str = "mehamakor/requests") -> dict:
    created = NOW - timedelta(days=days_old)
    pid = f"{folder}/{name}"
    return {
        "public_id": pid,
        "secure_url": f"https://res.cloudinary.com/test-cloud/image/upload/v1/{pid}.jpg",
        "created_at": created.strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


@pytest.fixture
def destroyed(monkeypatch):
    import cloudinary.uploader

    monkeypatch.setattr(purge.settings, "cloudinary_cloud_name", "test-cloud")
    monkeypatch.setattr(
        cloudinary_utils.settings, "cloudinary_cloud_name", "test-cloud"
    )
    calls: list[str] = []

    def fake_destroy(public_id, **_kw):
        calls.append(public_id)
        return {"result": "ok"}

    monkeypatch.setattr(cloudinary.uploader, "destroy", fake_destroy)
    return calls


def test_only_photos_older_than_60_days_in_the_requests_folder_are_deleted(
    db, destroyed
):
    assets = [
        _asset("a" * 32, days_old=61),
        _asset("b" * 32, days_old=59),
        _asset("c" * 32, days_old=90, folder="mehamakor/u/abc"),
        _asset("f" * 32, days_old=90, folder="mehamakor/requests-x"),
    ]
    n = purge.purge_request_photos(db, now=NOW, list_assets=lambda: assets)
    assert destroyed == ["mehamakor/requests/" + "a" * 32]
    assert n == 1


def test_a_photo_used_on_a_business_page_is_kept(db, destroyed):
    old = _asset("d" * 32, days_old=100)
    # Stored with a transformation, as a page may hold it: still the same asset.
    stored = old["secure_url"].replace("/upload/", "/upload/c_fill,w_600/")
    make_producer(db, images=[stored])
    n = purge.purge_request_photos(db, now=NOW, list_assets=lambda: [old])
    assert destroyed == []
    assert n == 0


def test_a_listing_error_deletes_nothing_and_does_not_raise(db, destroyed):
    def boom():
        raise RuntimeError("cloudinary down")

    assert purge.purge_request_photos(db, now=NOW, list_assets=boom) == 0
    assert destroyed == []


def test_no_cloudinary_means_no_run(db, destroyed, monkeypatch):
    monkeypatch.setattr(purge.settings, "cloudinary_cloud_name", "")
    assets = [_asset("e" * 32, days_old=200)]
    assert purge.purge_request_photos(db, now=NOW, list_assets=lambda: assets) == 0
    assert destroyed == []


def test_registered_in_production_only(monkeypatch):
    from app.services import outbound_guard

    class Sched:
        def __init__(self):
            self.ids = []

        def add_job(self, _func, _trigger, **kw):
            self.ids.append(kw["id"])

    s = Sched()
    monkeypatch.setattr(outbound_guard, "is_production", lambda: False)
    assert purge.register_request_photo_purge(s) is False
    monkeypatch.setattr(outbound_guard, "is_production", lambda: True)
    assert purge.register_request_photo_purge(s) is True
    assert s.ids == [purge.JOB_ID]


def test_a_failed_reference_check_deletes_nothing(db, destroyed, monkeypatch):
    from app.services import image_refs

    def boom(*_a, **_k):
        raise RuntimeError("db down")

    monkeypatch.setattr(image_refs, "referenced_public_ids", boom)
    assets = [_asset("g" * 32, days_old=100)]
    assert purge.purge_request_photos(db, now=NOW, list_assets=lambda: assets) == 0
    assert destroyed == []


def test_a_photo_with_no_readable_date_is_kept(db, destroyed):
    bad = _asset("h" * 32, days_old=100)
    bad["created_at"] = "not a date"
    assert purge.purge_request_photos(db, now=NOW, list_assets=lambda: [bad]) == 0
    assert destroyed == []


def test_the_job_fires_on_sunday():
    from apscheduler.triggers.cron import CronTrigger
    from zoneinfo import ZoneInfo

    trigger = CronTrigger.from_crontab(purge.PURGE_CRON, timezone=purge.PURGE_TZ)
    start = datetime(2026, 12, 14, 12, 0, tzinfo=ZoneInfo(purge.PURGE_TZ))  # Monday
    fire = trigger.get_next_fire_time(None, start)
    assert fire.weekday() == 6 and fire.hour == 4  # Sunday 04:00 Israel
