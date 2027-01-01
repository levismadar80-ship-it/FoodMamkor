"""The refusals no test had ever reached (MEH-4467, 23/12/2026).

A full run with coverage showed 34 places that answer 401, 403, 429 or 503 (or
stop the boot) and were never executed by a test: a check could have been
deleted with every test green. The ones a request can reach are here. Most are
an owner account with no business linked to it, which is what is left after a
business is deleted or unlinked.
"""

# ruff: noqa: F811 — fixtures reused from other test files are injected by name.

from __future__ import annotations

import uuid
from datetime import timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from joserfc import jwt as jose_jwt

from app import auth
from app.api_errors import detail_text
from app.config import settings
from app.models import ProducerLocation
from app.routers import producer_owner_invite_existing as owner_invite
from app.routers import producer_staff
from app.routers import signup_import
from app.services import admin_passkey as pk
from app.utils.clock import israel_today, utc_now
from tests.conftest import auth_header, make_producer, make_user
from tests.test_meh3305_admin_passkeys_routes import _enroll, client, passkeys_on  # noqa: F401
from tests.test_meh3839_resend_events import PATH as RESEND_PATH
from tests.test_meh3839_resend_events import _headers, secret  # noqa: F401
from tests.test_owner_mcp_oauth import _authorize_params, _pkce, _register

# Fixed, not random: it is part of test names, which every parallel worker must agree on.
SOME_ID = uuid.UUID(int=1)
ROLE_REFUSAL = "Producer access required"
RECIPE = {
    "title": "לחם שאור",
    "ingredients": "קמח, מים, מלח ומחמצת",
    "instructions": "מערבבים, מתפיחים ואופים שעה",
}


def _bag() -> dict:
    now = utc_now()
    return {
        "producer_location_id": str(SOME_ID),
        "date": israel_today().isoformat(),
        "qty_total": 3,
        "price_agorot": 1500,
        "pickup_start": (now + timedelta(hours=1)).isoformat(),
        "pickup_end": (now + timedelta(hours=3)).isoformat(),
        "cancel_until": (now + timedelta(minutes=30)).isoformat(),
    }


@pytest.fixture
def rescue_on(monkeypatch):
    monkeypatch.setattr(settings, "rescue_bags_enabled", True, raising=False)
    monkeypatch.setattr(settings, "rescue_bags_cities", "חיפה", raising=False)


# --- an owner account with no business ----------------------------------------


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/producers/me/rescue/offers", None),
        ("GET", "/producers/me/rescue/history", None),
        ("GET", "/producers/me/rescue/ratings", None),
        ("GET", "/producers/me/rescue/typical-items", None),
        ("PUT", "/producers/me/rescue/typical-items", {"items": ["לחם"]}),
        ("GET", "/producers/me/rescue/schedules", None),
        ("GET", "/producers/me/rescue/pilot-locations", None),
        ("GET", "/producers/me/posts", None),
        ("POST", "/producers/me/posts", {"body": "פתוחים השבוע"}),
        ("POST", "/producers/me/faqs", {"question": "יש חניה?", "answer": "כן, ליד"}),
        ("GET", "/producers/me/recipes", None),
        ("POST", "/producers/me/recipes", RECIPE),
        ("GET", f"/producers/me/recipes/{SOME_ID}", None),
        ("PATCH", f"/producers/me/recipes/{SOME_ID}", {"title": "לחם אחר"}),
        ("DELETE", f"/producers/me/recipes/{SOME_ID}", None),
        (
            "POST",
            "/events",
            {
                "title": "יום פתוח",
                "event_date": "2099-01-01",
                "city": "חיפה",
                "category": "other",
            },
        ),
    ],
)
def test_an_owner_without_a_business_is_refused(
    client, db, rescue_on, method, path, body
):
    owner = make_user(db, role="producer")
    r = client.request(method, path, json=body, headers=auth_header(owner))
    assert r.status_code == 403, r.text
    # The role check in front must not be what answered.
    assert detail_text(r.json()["detail"]) != ROLE_REFUSAL


def test_an_owner_without_a_business_cannot_connect_an_assistant(client, db):
    owner = make_user(db, role="producer")
    client_id = _register(client).json()["client_id"]
    r = client.post(
        "/oauth/authorize/approve",
        json=_authorize_params(client_id, _pkce()[1]),
        headers=auth_header(owner),
    )
    assert r.status_code == 403, r.text
    assert r.json()["detail"]["code"] == "oauth_no_business"


def test_a_bag_without_a_business_is_told_why(client, db, rescue_on):
    """Its own test: the approval check behind it refuses too, for another reason."""
    owner = make_user(db, role="producer")
    r = client.post("/rescue/offers", json=_bag(), headers=auth_header(owner))
    assert r.status_code == 403, r.text
    assert r.json()["detail"]["code"] == "no_linked_business"


def test_a_business_waiting_for_approval_cannot_publish_a_bag(client, db, rescue_on):
    owner = make_user(db, role="producer")
    owner.producer_id = make_producer(db, status="pending", city="חיפה").id
    db.commit()
    r = client.post("/rescue/offers", json=_bag(), headers=auth_header(owner))
    assert r.status_code == 403, r.text
    assert r.json()["detail"]["code"] == "rescue_approved_business_only"


def test_a_weekly_bag_routine_waits_for_its_town_to_open(
    client, db, rescue_on, monkeypatch
):
    producer = make_producer(db, city="חיפה")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    point = ProducerLocation(
        producer_id=producer.id,
        kind="branch",
        city="חיפה",
        address="הנביאים 10",
        lat=32.7940,
        lng=34.9896,
        location_precision="exact",
    )
    db.add(point)
    db.commit()

    def save():
        return client.put(
            f"/producers/me/rescue/locations/{point.id}/schedule",
            json={
                "weekdays": 127,
                "pickup_start": "18:00",
                "pickup_end": "20:00",
                "cancel_minutes": 60,
                "qty": 4,
                "price_agorot": 1500,
            },
            headers=auth_header(owner),
        )

    monkeypatch.setattr(settings, "rescue_bags_cities", "אילת", raising=False)
    r = save()
    assert r.status_code == 403, r.text
    assert r.json()["detail"]["code"] == "rescue_city_not_open"
    monkeypatch.setattr(settings, "rescue_bags_cities", "חיפה", raising=False)
    assert save().status_code == 200


# --- signing in ---------------------------------------------------------------


def _refresh(client, **claims):
    now = int(utc_now().timestamp())
    payload = {"exp": now + 600, "iat": now, "tv": 0, "scope": "refresh", **claims}
    token = jose_jwt.encode({"alg": settings.algorithm}, payload, auth._jwt_key())
    return client.post("/auth/refresh", cookies={"refresh_token": token})


def test_a_session_of_a_deleted_account_is_not_renewed(client, db):
    alive = make_user(db)
    assert (
        _refresh(client, sub=str(alive.id), tv=alive.token_version).status_code == 200
    )
    r = _refresh(client, sub=str(uuid.uuid4()))
    assert (r.status_code, r.json()["detail"]) == (401, "משתמש לא נמצא")


def test_a_session_that_names_no_account_is_not_renewed(client, db):
    r = _refresh(client)
    assert (r.status_code, r.json()["detail"]) == (401, "אסימון לא תקין")


def test_business_sign_up_with_apple_is_closed_when_apple_is_not_set(
    client, db, monkeypatch
):
    monkeypatch.setattr(settings, "apple_client_id", "")
    r = client.post(
        "/auth/register/producer/oauth", json={"provider": "apple", "id_token": "x"}
    )
    assert r.status_code == 503, r.text


# --- the admin's passkey as proof ---------------------------------------------


def _step_up_options(client, headers):
    r = client.post("/auth/passkey/step-up/options", headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def _signed(asked, device):
    return {"ticket": asked["ticket"], "credential": device.get(asked["options"])}


def _renew_codes(client, headers, proof):
    return client.post("/auth/passkey/recovery-codes", json=proof, headers=headers)


def test_another_admins_passkey_is_not_proof(client, db, passkeys_on):
    other = make_user(db, role="admin")
    other_device, other_headers, _ = _enroll(client, other)
    others_ticket = _step_up_options(client, other_headers)
    admin = make_user(db, role="admin")
    device, headers, _codes = _enroll(client, admin)
    for proof in (
        # Right device, a ticket issued to the other admin.
        _signed(others_ticket, device),
        # Right ticket, signed by the other admin's device.
        _signed(_step_up_options(client, headers), other_device),
    ):
        r = _renew_codes(client, headers, proof)
        assert r.status_code == 403, r.text
        assert r.json()["detail"]["code"] == "admin_passkey_reauth_required"
    # The control: the admin's own ticket and device are accepted.
    own = _signed(_step_up_options(client, headers), device)
    assert _renew_codes(client, headers, own).status_code == 200


def test_recovery_codes_cannot_be_guessed_from_inside_a_session(
    client, db, passkeys_on, monkeypatch
):
    admin = make_user(db, role="admin")
    _device, headers, codes = _enroll(client, admin)
    monkeypatch.setattr(pk, "recovery_failures_exceeded", lambda user: True)
    r = client.post(
        "/auth/passkey/recovery-codes",
        json={"recovery_code": codes[0]},
        headers=headers,
    )
    assert r.status_code == 429, r.text
    assert r.json()["detail"]["code"] == "admin_passkey_too_many_attempts"


# --- joining a business -------------------------------------------------------


def test_an_unverified_account_cannot_take_a_business_by_invite():
    # Called directly: a request reaches it only if the account changes midway.
    account = {"is_blocked": False, "token_version": 3}
    owner_invite._refuse_stale_session(
        SimpleNamespace(**account, email_verified=True), 3
    )  # does not raise
    with pytest.raises(HTTPException) as refused:
        owner_invite._refuse_stale_session(
            SimpleNamespace(**account, email_verified=False), 3
        )
    assert refused.value.status_code == 403


def test_an_admin_cannot_become_staff_of_a_business(db):
    with pytest.raises(HTTPException) as refused:
        producer_staff._refuse_staff_account(db, make_user(db, role="admin"))
    assert refused.value.status_code == 403


# --- messages from outside, and tools with no key -----------------------------


def test_an_email_report_that_is_not_text_is_refused(client, db, secret, caplog):
    r = client.post(RESEND_PATH, content=b"\xff\xfe\xfa", headers=_headers("x"))
    assert r.status_code == 401, r.text
    # A wrong signature answers the same 401; the log says which check it was.
    assert "body is not UTF-8" in caplog.text


def test_the_menu_reader_says_so_when_the_ai_gives_no_answer(client, monkeypatch):
    monkeypatch.setattr(signup_import.ai_budget, "allow_share", lambda *a: True)
    monkeypatch.setattr(signup_import, "read_menu", lambda *a: None)
    r = client.post(
        "/register/producer/import/read",
        files=[("files", ("m.jpg", b"\xff\xd8\xff\xe0" + b"0" * 64, "image/jpeg"))],
        data={"owner_confirmed": "true"},
    )
    assert r.status_code == 503, r.text


def test_the_ai_visibility_check_is_closed_without_keys(client, db, monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    r = client.post(
        "/admin/ai-visibility/runs",
        json={"slugs": ["x"]},
        headers=auth_header(make_user(db, role="admin")),
    )
    assert r.status_code == 503, r.text
    assert r.json()["detail"]["code"] == "ai_visibility_no_keys"
