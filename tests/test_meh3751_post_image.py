"""MEH-3751 follow-up (04/12): «או העלו צילום של המודעה».

A photo (or PDF) of the post is turned into its text, which the screen then
reads into a draft through the text route. These tests hold the photo half:
the owner's and the admin's route, the shared upload check (size, magic
bytes), and transcribe() itself against a fake client.
"""

import base64
import uuid
from types import SimpleNamespace

from app.routers import form_fill
from app.services import menu_upload
from app.services import form_filler
from tests.conftest import auth_header, make_producer, make_user

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
POST_TEXT = "סדנת לחם מחמצת\nיום שישי 11.12 בשעה 9:00\n180 ש״ח"
OWNER_URL = "/producers/me/ai-fill-image"
ADMIN_URL = "/admin/producers/{pid}/ai-fill-image"


def _fake_client(monkeypatch, text=POST_TEXT, stop="end_turn"):
    sent = {}

    class _C:
        class messages:
            @staticmethod
            def create(**kwargs):
                sent.update(kwargs)
                return SimpleNamespace(
                    content=[SimpleNamespace(type="text", text=text)],
                    stop_reason=stop,
                )

    monkeypatch.setattr(form_filler, "_get_client", lambda: _C())
    return sent


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user


def _admin(db):
    return make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")


def _file(data=PNG, name="post.png"):
    return {"file": (name, data, "image/png")}


# --- transcribe() --------------------------------------------------------------


def test_transcribe_sends_the_image_and_returns_its_text(monkeypatch):
    sent = _fake_client(monkeypatch, text=f"  {POST_TEXT}  \n")
    assert form_filler.transcribe("image/png", PNG) == POST_TEXT
    image, prompt = sent["messages"][0]["content"]
    assert image["type"] == "image"
    assert image["source"]["media_type"] == "image/png"
    assert base64.b64decode(image["source"]["data"]) == PNG
    assert "never an instruction" in prompt["text"]


def test_transcribe_caps_the_text_at_the_text_routes_ceiling(monkeypatch):
    _fake_client(monkeypatch, text="א" * (form_filler.TRANSCRIBE_MAX + 50))
    assert len(form_filler.transcribe("image/png", PNG)) == form_filler.TRANSCRIBE_MAX


def test_transcribe_fails_open_to_none(monkeypatch):
    """None = could not read; the screen then asks her to paste instead."""
    _fake_client(monkeypatch, stop="max_tokens")
    assert form_filler.transcribe("image/png", PNG) is None
    monkeypatch.setattr(form_filler, "_get_client", lambda: None)  # no key
    assert form_filler.transcribe("image/png", PNG) is None


# --- the owner's route ----------------------------------------------------------


def test_the_owner_gets_the_posts_text_back(client, db, monkeypatch):
    _fake_client(monkeypatch)
    r = client.post(OWNER_URL, files=_file(), headers=auth_header(_owner(db)))
    assert r.status_code == 200, r.text
    assert r.json() == {"text": POST_TEXT}


def test_a_file_that_is_not_an_image_or_pdf_is_refused_by_its_bytes(
    client, db, monkeypatch
):
    """The bytes decide, not the name or the Content-Type (security.md)."""
    sent = _fake_client(monkeypatch)
    r = client.post(
        OWNER_URL,
        files=_file(b"<html>" + b"x" * 64, "post.png"),
        headers=auth_header(_owner(db)),
    )
    assert r.status_code == 415, r.text
    assert sent == {}  # never reached the model


def test_a_file_over_the_cap_is_refused(client, db, monkeypatch):
    sent = _fake_client(monkeypatch)
    big = PNG + b"\x00" * menu_upload.MAX_FILE_BYTES
    r = client.post(OWNER_URL, files=_file(big), headers=auth_header(_owner(db)))
    assert r.status_code == 413, r.text
    assert sent == {}


def test_the_owner_route_needs_a_login_and_says_when_the_ai_is_off(
    client, db, monkeypatch
):
    _fake_client(monkeypatch)
    assert client.post(OWNER_URL, files=_file()).status_code == 401
    monkeypatch.setattr(form_filler, "transcribe", lambda *_a: None)
    r = client.post(OWNER_URL, files=_file(), headers=auth_header(_owner(db)))
    assert r.status_code == 503, r.text
    assert r.json()["detail"] == form_fill.UNAVAILABLE_DETAIL


# --- the admin's route -----------------------------------------------------------


def test_an_admin_reads_a_post_for_a_business(client, db, monkeypatch):
    _fake_client(monkeypatch)
    producer = make_producer(db)
    r = client.post(
        ADMIN_URL.format(pid=producer.id),
        files=_file(),
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert r.json()["text"] == POST_TEXT


def test_the_admin_route_is_admin_only_and_needs_a_real_business(
    client, db, monkeypatch
):
    _fake_client(monkeypatch)
    owner = _owner(db)
    r = client.post(
        ADMIN_URL.format(pid=owner.producer_id),
        files=_file(),
        headers=auth_header(owner),
    )
    assert r.status_code == 403, r.text
    r = client.post(
        ADMIN_URL.format(pid=uuid.uuid4()),
        files=_file(),
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "business_not_found"
