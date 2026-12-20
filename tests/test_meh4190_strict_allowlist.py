"""MEH-4190 (14/12) — Cloudinary strict transformations. Every transformation
the backend builds is on the allowlist, and the nightly job marks each one
allowed (making it once first when Cloudinary has not seen it)."""

import cloudinary.api
import cloudinary.exceptions
import cloudinary.uploader
import pytest

from app.config import settings
from app.services import cloudinary_strict, image_mirror, social_post_queue
from app.services.kashrut_cert_reader import as_jpeg_url

LIST = set(cloudinary_strict.allowed_transformations())
CLOUD = "dfzpscjks"


def _segment(url: str) -> str:
    return url.split("/upload/", 1)[1].split("/", 1)[0]


def test_backend_builders_are_on_the_list(monkeypatch):
    heic = f"https://res.cloudinary.com/{CLOUD}/image/upload/v1/mehamakor/a.heic"
    assert _segment(image_mirror._source_url(heic, "v1/mehamakor/a.heic")) in LIST
    cert = f"https://res.cloudinary.com/{CLOUD}/image/upload/v1/mehamakor/kashrut/c.jpg"
    assert _segment(as_jpeg_url(cert)) in LIST
    assert social_post_queue._POST_TRANSFORM.rstrip("/") in LIST


def test_the_list_has_no_duplicates_and_no_empty_entry():
    raw = cloudinary_strict.allowed_transformations()
    assert len(raw) == len(set(raw))
    assert all(tx and "/" not in tx and " " not in tx for tx in raw)


@pytest.fixture
def creds(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", CLOUD)
    monkeypatch.setattr(settings, "cloudinary_api_key", "k")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "s")


def test_every_entry_is_marked_allowed(monkeypatch, creds):
    updated, made = [], []
    unseen = {"f_jpg,q_95"}

    def update(tx, **kw):
        assert kw == {"allowed_for_strict": True}
        if tx in unseen:
            raise cloudinary.exceptions.NotFound(tx)
        updated.append(tx)

    def explicit(public_id, **kw):
        made.append((public_id, kw["eager"][0]["raw_transformation"]))
        unseen.discard(kw["eager"][0]["raw_transformation"])

    monkeypatch.setattr(cloudinary.api, "update_transformation", update)
    monkeypatch.setattr(cloudinary.uploader, "explicit", explicit)
    assert cloudinary_strict.allow_site_transformations() == []
    assert sorted(updated) == sorted(LIST)
    assert made == [("home/hero-produce", "f_jpg,q_95")]


def test_a_failure_is_reported_not_raised(monkeypatch, creds):
    reports = []
    monkeypatch.setattr(
        "app.sentry.capture_background_exception",
        lambda exc, task: reports.append((str(exc), task)),
    )

    def update(tx, **kw):
        raise cloudinary.exceptions.RateLimited("slow down")

    monkeypatch.setattr(cloudinary.api, "update_transformation", update)
    failed = cloudinary_strict.allow_site_transformations()
    assert sorted(failed) == sorted(LIST)
    assert reports == [
        (
            f"{len(LIST)} Cloudinary transformations not allowed",
            "cloudinary_strict_allowlist",
        )
    ]


def test_no_credentials_does_nothing(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_api_key", "")
    called = []
    monkeypatch.setattr(
        cloudinary.api, "update_transformation", lambda *a, **k: called.append(a)
    )
    assert cloudinary_strict.allow_site_transformations() == []
    assert called == []


def test_the_nightly_job_runs_it(monkeypatch):
    ran = []
    monkeypatch.setattr(image_mirror, "sweep_missing", lambda: ran.append("sweep"))
    monkeypatch.setattr(
        cloudinary_strict, "allow_site_transformations", lambda: ran.append("allow")
    )
    image_mirror.run_image_mirror_sweep()
    assert ran == ["sweep", "allow"]
