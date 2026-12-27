"""MEH-4878: outside production no stored photo is ever deleted.

Staging and production share one Cloudinary cloud, and the reference check of
MEH-3247 reads only the database of the environment it runs in. A photo removed
on staging could therefore be one the live site still shows.

conftest.py makes every test look like production, so each test here switches
that off itself.
"""

import cloudinary.api
import cloudinary.uploader
import pytest

from app import cloudinary_utils
from app.config import settings
from app.services import image_mirror, outbound_guard
from scripts import cleanup_cloudinary_orphans as cleanup

_PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/a/bread.jpg"
_STORY = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/producers/x.jpg"


@pytest.fixture
def deleted(monkeypatch):
    calls = []
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "demo")
    monkeypatch.setattr(
        cloudinary.uploader,
        "destroy",
        lambda public_id, **_kw: calls.append(public_id) or {"result": "ok"},
    )
    monkeypatch.setattr(image_mirror, "drop_copies", lambda url: calls.append(url))
    return calls


def _environment(monkeypatch, production):
    monkeypatch.setattr(outbound_guard, "is_production", lambda: production)


def test_staging_deletes_no_photo(monkeypatch, deleted):
    _environment(monkeypatch, False)
    assert cloudinary_utils.destroy_image(_PHOTO, context="test") is True
    cloudinary_utils.destroy_removed_images([_PHOTO], [], context="test")
    cloudinary_utils.destroy_replaced(_PHOTO, None, context="test")
    # the path a business deletion takes, which skips the reserved-folder rule
    cloudinary_utils.destroy_image(_STORY, bypass_reserved=True, context="test")
    assert deleted == []


def test_production_still_deletes(monkeypatch, deleted):
    _environment(monkeypatch, True)
    assert cloudinary_utils.destroy_image(_PHOTO, context="test") is True
    assert deleted == ["mehamakor/u/a/bread", _PHOTO]


def test_orphan_cleanup_refuses_to_delete_on_staging(monkeypatch):
    """Against staging's database every live photo looks like an orphan."""
    _environment(monkeypatch, False)
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "demo")

    def _never(*_a, **_kw):
        raise AssertionError("the cleanup went on after the refusal")

    monkeypatch.setattr(cleanup, "SessionLocal", _never)
    monkeypatch.setattr(cloudinary.api, "delete_resources", _never)
    with pytest.raises(SystemExit) as refused:
        cleanup.main(["--apply"])
    assert refused.value.code == 1
