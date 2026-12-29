"""
Module:   test_meh4399_request_photos
Purpose:  Photos and an optional city on the «פתחו לי חנות» request
          (/recommend?mine=1, Sapir 13/12).
          - POST /upload/request-photo needs no account, cleans the photo the
            way a review photo is cleaned, and stores it in the requests
            folder; no AI call (nothing here is shown on the site).
          - POST /business-suggestions takes up to 3 of those URLs and keeps
            them in the lead's notes; any other URL is a 422.
          - The city may be left out of an own-business request only.
Touches:  Postgres test DB via TestClient; Cloudinary and the admin digest are
          stubbed.
Does NOT: cover the rest of the own-business path
          (tests/test_self_request_demo.py) or review photos
          (tests/test_meh3034_review_photos.py).
Related:  backend/app/routers/upload.py upload_request_photo ·
          backend/app/services/request_photos.py is_request_photo.
"""

import asyncio
import io
import uuid
from unittest.mock import MagicMock

import pytest
from PIL import Image

from app.models.models import OutreachLead
from app.services import request_photos, review_photos

ENDPOINT = "/business-suggestions"
UPLOAD = "/upload/request-photo"


def _photo(folder: str = request_photos.REQUEST_FOLDER) -> str:
    return f"https://res.cloudinary.com/demo/image/upload/v1/{folder}/{uuid.uuid4().hex}.jpg"


def _own(**overrides) -> dict:
    body = {
        "name": "המאפייה של רותי",
        "city": "חיפה",
        "phone": "0521234567",
        "own_business": True,
    }
    body.update(overrides)
    return body


def _stub_notify(monkeypatch) -> MagicMock:
    import app.routers.business_suggestions as mod

    mock = MagicMock()
    monkeypatch.setattr(mod, "notify_admin_new_business_suggestion", mock)
    return mock


def _png() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (30, 30), (10, 120, 60)).save(out, format="PNG")
    return out.getvalue()


def _stub_store(monkeypatch) -> list:
    from app.routers import upload

    stored: list = []

    async def _store(contents, folder):
        stored.append((contents, folder))
        return _photo()

    monkeypatch.setattr(upload, "_store_clean_photo", _store)
    return stored


# --- the upload -----------------------------------------------------------


def test_upload_needs_no_account_and_stores_a_clean_jpeg(client, monkeypatch):
    stored = _stub_store(monkeypatch)
    checked = []
    monkeypatch.setattr(review_photos, "moderate_photo", lambda *a: checked.append(a))
    r = client.post(UPLOAD, files={"file": ("p.png", _png(), "image/png")})
    assert r.status_code == 200, r.text
    assert request_photos.is_request_photo(r.json()["url"])
    contents, folder = stored[0]
    assert contents[:3] == b"\xff\xd8\xff"  # re-encoded: no EXIF, no GPS
    assert folder == request_photos.REQUEST_FOLDER
    assert checked == []  # private to the admin: no AI call, no cost


def test_a_photo_pillow_cannot_reencode_is_stored_raw_for_cloudinary(
    client, monkeypatch
):
    # A HEIC: strip_metadata returns None and Cloudinary re-encodes it to jpg
    # (format="jpg" in _store_clean_photo), the review path's behaviour.
    stored = _stub_store(monkeypatch)
    monkeypatch.setattr(review_photos, "strip_metadata", lambda contents, kind: None)
    raw = _png()
    r = client.post(UPLOAD, files={"file": ("p.png", raw, "image/png")})
    assert r.status_code == 200, r.text
    assert stored == [(raw, request_photos.REQUEST_FOLDER)]


def test_upload_of_a_non_image_is_400_and_stores_nothing(client, monkeypatch):
    stored = _stub_store(monkeypatch)
    r = client.post(UPLOAD, files={"file": ("p.png", b"%PDF-1.4 hello", "image/png")})
    assert r.status_code == 400, r.text
    assert stored == []


def test_store_goes_to_the_requests_folder_as_jpeg(monkeypatch):
    import cloudinary.uploader

    from app.routers import upload

    calls = []

    def fake_upload(contents, **kw):
        calls.append(kw)
        return {"secure_url": _photo()}

    monkeypatch.setattr(upload.settings, "cloudinary_cloud_name", "demo")
    monkeypatch.setattr(cloudinary.uploader, "upload", fake_upload)
    asyncio.run(upload._store_clean_photo(b"x", request_photos.REQUEST_FOLDER))
    assert calls[0]["folder"] == "mehamakor/requests"
    assert calls[0]["format"] == "jpg"
    assert len(calls[0]["public_id"]) == 32  # a fresh UUID, never the file's name


# --- the request ----------------------------------------------------------


def test_photos_go_into_the_lead_notes(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    urls = [_photo(), _photo()]
    r = client.post(ENDPOINT, json=_own(photo_urls=urls))
    assert r.status_code == 201, r.text
    notes = db.query(OutreachLead).one().notes
    for url in urls:
        assert url in notes.splitlines()  # one per line, so the admin list links it


def test_photos_on_an_existing_lead_are_appended(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    assert client.post(ENDPOINT, json=_own()).status_code == 201
    url = _photo()
    assert client.post(ENDPOINT, json=_own(photo_urls=[url])).status_code == 201
    assert url in db.query(OutreachLead).one().notes.splitlines()


def test_four_photos_is_422(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    r = client.post(ENDPOINT, json=_own(photo_urls=[_photo() for _ in range(4)]))
    assert r.status_code == 422
    assert db.query(OutreachLead).count() == 0


def test_a_photo_outside_the_requests_folder_is_422(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    for url in (
        _photo("mehamakor/u/abc/reviews"),
        "https://example.com/mehamakor/requests/x.jpg",
        "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/requests.jpg",
        "https://res.cloudinary.com/demo/image/upload/q_auto/mehamakor/requests/x.jpg",
    ):
        r = client.post(ENDPOINT, json=_own(photo_urls=[url]))
        assert r.status_code == 422, url
    assert db.query(OutreachLead).count() == 0


def test_another_cloud_is_422_when_ours_is_set(client, db, monkeypatch):
    from app.config import settings

    _stub_notify(monkeypatch)
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "ours")
    r = client.post(ENDPOINT, json=_own(photo_urls=[_photo()]))  # cloud "demo"
    assert r.status_code == 422
    assert db.query(OutreachLead).count() == 0


def test_a_community_suggestion_does_not_keep_photos(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    url = _photo()
    body = {
        "name": "גבינות הגליל",
        "city": "צפת",
        "instagram": "galil",
        "photo_urls": [url],
    }
    assert client.post(ENDPOINT, json=body).status_code == 201
    assert url not in (db.query(OutreachLead).one().notes or "")


def test_honeypot_with_photos_stores_nothing(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    r = client.post(ENDPOINT, json=_own(photo_urls=[_photo()], company="bot"))
    assert r.status_code == 201
    assert db.query(OutreachLead).count() == 0


# --- the city -------------------------------------------------------------


def test_own_business_without_a_city_is_kept(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    for body in (
        _own(city=None),
        {k: v for k, v in _own().items() if k != "city"},
        _own(city="  "),
    ):
        db.query(OutreachLead).delete()
        db.commit()
        r = client.post(ENDPOINT, json=body)
        assert r.status_code == 201, (body, r.text)
        lead = db.query(OutreachLead).one()
        assert lead.city is None
        assert lead.source == "self_request"


def test_no_city_never_matches_a_city_less_lead(client, db, monkeypatch):
    """A guessed name alone must not fill the phone of an admin-typed lead that
    has no city (security review): a request without a city is a new lead."""
    _stub_notify(monkeypatch)
    db.add(
        OutreachLead(name="המאפייה של רותי", city=None, source="admin", status="new")
    )
    db.commit()
    assert client.post(ENDPOINT, json=_own(city=None)).status_code == 201
    admin_lead = db.query(OutreachLead).filter_by(source="admin").one()
    assert admin_lead.phone is None
    assert db.query(OutreachLead).count() == 2


def test_a_community_suggestion_still_needs_a_city(client, db, monkeypatch):
    _stub_notify(monkeypatch)
    body = {"name": "גבינות הגליל", "instagram": "galil"}
    assert client.post(ENDPOINT, json=body).status_code == 422
    assert client.post(ENDPOINT, json={**body, "city": ""}).status_code == 422
    assert db.query(OutreachLead).count() == 0


def test_a_full_day_says_the_request_can_go_without_the_photo(client, monkeypatch):
    """MEH-4900: the count is everyone's, so it never says «you» sent too many."""
    from app.routers import upload

    stored = _stub_store(monkeypatch)
    monkeypatch.setattr(upload, "REQUEST_PHOTOS_PER_DAY", 1)
    answers = [
        client.post(UPLOAD, files={"file": ("a.png", _png(), "image/png")})
        for _ in range(2)
    ]
    assert [a.status_code for a in answers] == [200, 429]
    assert answers[1].json()["detail"]["code"] == "request_photo_full"
    assert len(stored) == 1


@pytest.mark.parametrize("status", ["contacted", "declined"])
def test_a_request_never_sets_the_phone_or_the_answer_of_a_lead(
    client, db, monkeypatch, status
):
    """MEH-4900: anyone can send the name and town of a lead we have."""
    _stub_notify(monkeypatch)
    db.add(OutreachLead(name="המאפייה של רותי", city="חיפה", status=status))
    db.commit()
    assert client.post(ENDPOINT, json=_own()).status_code == 201
    lead = db.query(OutreachLead).one()
    assert (lead.phone, lead.status, lead.source) == (None, status, "self_request")
    assert "0521234567" in lead.notes


def test_repeat_suggestions_leave_room_for_the_business(client, db, monkeypatch):
    from app.routers.business_suggestions import NOTES_MAX_LEN

    _stub_notify(monkeypatch)
    lead = OutreachLead(
        name="המאפייה של רותי",
        city="חיפה",
        source="community",
        status="new",
        notes="א" * (NOTES_MAX_LEN // 2),
    )
    db.add(lead)
    db.commit()
    before = lead.notes
    body = {**_own(), "own_business": False, "reason": "טעים שם מאוד"}
    assert client.post(ENDPOINT, json=body).status_code == 201
    db.refresh(lead)
    assert lead.notes == before
    assert client.post(ENDPOINT, json=_own()).status_code == 201
    db.refresh(lead)
    assert "0521234567" in lead.notes
