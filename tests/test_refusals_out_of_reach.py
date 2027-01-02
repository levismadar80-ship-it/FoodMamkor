"""Refusals that no single request reaches (MEH-4467, 23/12/2026).

A race between two requests, a run of bad luck, or a server that starts with a
setting missing. Each test brings about that state and asks for the refusal, so
that deleting the check turns a test red. Its companion,
tests/test_refusals_reached.py, holds the refusals an ordinary request reaches.
"""

# ruff: noqa: F811 — fixtures reused from test_rescue_pilot.py are injected by name.

from __future__ import annotations

import asyncio
import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import startup
from app.auth import require_verified_email
from app.main import app
from app.models.models import RescueOrder
from app.routers import auth_register_producer
from app.services import producer_post_writes
from app.services import mcp_owner_profile, rescue_writes
from tests.conftest import auth_header, make_user
from tests.test_rescue_pilot import _seed_offer, rescue_on, shop  # noqa: F401

GONE = "משתמש לא נמצא"


def _deleted_account():
    """What the request still holds after another request deleted the row."""
    return SimpleNamespace(id=uuid.uuid4(), role="consumer", producer_id=None)


def test_a_claim_by_an_account_deleted_meanwhile_is_refused(client, db):
    app.dependency_overrides[require_verified_email] = _deleted_account
    try:
        r = client.post("/producer-claim", json={"token": "x"})
    finally:
        del app.dependency_overrides[require_verified_email]
    assert (r.status_code, r.json()["detail"]) == (401, GONE)


def test_a_sign_up_by_an_account_deleted_meanwhile_is_refused(db):
    who = (_deleted_account(), "whatsapp", None, None)
    with pytest.raises(HTTPException) as refused:
        auth_register_producer._upgrade_rows(db, None, who, (None, None))
    assert (refused.value.status_code, refused.value.detail) == (401, GONE)


def test_posts_are_refused_when_the_linked_business_is_gone(db):
    owner = SimpleNamespace(producer_id=uuid.uuid4())
    with pytest.raises(HTTPException) as refused:
        producer_post_writes.posting_producer(db, owner)
    assert refused.value.status_code == 403
    assert refused.value.detail["code"] == "post_no_business"


def test_a_bag_with_no_free_pickup_code_is_not_reserved(
    client, db, shop, rescue_on, monkeypatch
):
    offer = _seed_offer(db, shop["location"])
    db.commit()
    monkeypatch.setattr(rescue_writes, "new_pickup_code", lambda: "1234")

    def reserve(email):
        return client.post(
            "/rescue/orders",
            json={"offer_id": str(offer.id), "qty": 1},
            headers=auth_header(make_user(db, email=email)),
        )

    assert reserve("first@example.com").status_code == 201
    r = reserve("second@example.com")
    assert r.status_code == 503, r.text
    assert r.json()["detail"]["code"] == "rescue_pickup_code_failed"
    # The bag is still there for the next buyer, and nobody holds a half order.
    db.expire_all()
    assert offer.qty_left == 3
    assert db.query(RescueOrder).count() == 1


@pytest.mark.parametrize("env", ["production", "staging"])
def test_the_server_does_not_start_when_it_cannot_send_email(env, monkeypatch):
    monkeypatch.setattr(startup.settings, "env", env)
    monkeypatch.setattr(startup.settings, "resend_api_key", "")
    monkeypatch.setattr(
        startup, "_run_db_init_sync", lambda *a: pytest.fail("the start went on")
    )

    async def start():
        async with startup.lifespan(app):
            pytest.fail("the server started")

    with pytest.raises(RuntimeError, match="RESEND_API_KEY"):
        asyncio.run(start())


def test_the_assistant_never_offers_a_field_with_no_length_limit():
    assert mcp_owner_profile._server_max("contact_email") > 0
    with pytest.raises(RuntimeError, match="has no max length"):
        mcp_owner_profile._server_max("lat")
