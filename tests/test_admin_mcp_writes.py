"""Admin MCP chunk 3a (MEH-2109, 11/12/2026): the write tools — leads and
draft pages, each a preview first and a confirm with the preview's token.

What is held here, by behaviour:
- a preview saves nothing; a confirm with its token applies it, once;
- a confirm with changed arguments, another tool's token, a used token or a
  row that moved since the preview is refused;
- a business that is not a draft is refused, and a draft never becomes
  public from here; the fields that are hers (status, kosher, licence,
  recommendation) are refused as unknown arguments;
- a read-only connection (admin:read alone) cannot write;
- every applied write leaves one admin_audit_log row.
"""

from __future__ import annotations

import json

import pytest

from app.models import Producer
from app.models.admin_ops import AdminAuditLog, OutreachLead
from app.models.oauth import OAuthGrant
from app.services import admin_audit
from tests.conftest import make_producer
from tests.test_admin_mcp import _admin, _call, _connect_admin, admin_on  # noqa: F401


@pytest.fixture
def conn(client, db, admin_on):  # noqa: F811 — the fixture imported above
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    # The shared helper asks for admin:read; an app that asks for nothing
    # gets both scopes (test_admin_mcp: the check lists admin:write).
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    grant.scope = "admin:read admin:write"
    db.commit()
    return {"token": tokens["access_token"], "user": user}


@pytest.fixture(autouse=True)
def _audit_in_test_session(db, monkeypatch):
    """admin_audit.write opens its own SessionLocal; in tests the row must
    land where the test reads (the same database, its own session)."""
    rows: list[dict] = []

    def capture(row, note):
        rows.append({**row, "details": note})
        db.add(AdminAuditLog(**row, details=note or None))
        db.flush()

    monkeypatch.setattr(admin_audit, "write", capture)
    return rows


def _result(client, token, name, args):
    return _call(client, token, name, args)


def _ok(result):
    assert not result.get("isError"), result
    return json.loads(result["content"][0]["text"])


def _err(result):
    assert result.get("isError") is True, result
    return result["content"][0]["text"]


def _preview_then_confirm(client, token, name, args):
    preview = _ok(_result(client, token, name, args))
    assert preview["preview"] is True and preview["applied"] is False
    return preview, _result(
        client,
        token,
        name,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


# --- leads -----------------------------------------------------------------------


def test_a_lead_preview_saves_nothing_and_the_confirm_adds_it(client, db, conn):
    args = {"name": "מאפיית בדיקה", "city": "חיפה", "phone": "0501234567"}
    before = db.query(OutreachLead).count()
    preview, applied = _preview_then_confirm(
        client, conn["token"], "admin_create_lead", args
    )
    assert preview["will_apply"] == args
    out = _ok(applied)
    assert out["applied"] is True
    assert db.query(OutreachLead).count() == before + 1
    assert db.query(OutreachLead).filter_by(name="מאפיית בדיקה").one().city == "חיפה"


def test_a_confirm_with_other_arguments_is_refused(client, db, conn):
    args = {"name": "מאפיית בדיקה", "city": "חיפה"}
    preview = _ok(_result(client, conn["token"], "admin_create_lead", args))
    text = _err(
        _result(
            client,
            conn["token"],
            "admin_create_lead",
            {
                **args,
                "city": "עכו",
                "confirm": True,
                "confirm_token": preview["confirm_token"],
            },
        )
    )
    assert "does not match a current preview" in text
    assert db.query(OutreachLead).filter_by(name="מאפיית בדיקה").count() == 0


def test_a_confirm_token_applies_once(client, db, conn):
    lead = OutreachLead(name="ליד", status="new", source="manual")
    db.add(lead)
    db.commit()
    args = {"lead_id": str(lead.id), "status": "contacted"}
    preview, applied = _preview_then_confirm(
        client, conn["token"], "admin_update_lead", args
    )
    _ok(applied)
    # Put the row back as it was at the preview: only the spent token can
    # refuse the second confirm now.
    db.refresh(lead)
    lead.status = "new"
    db.commit()
    again = _result(
        client,
        conn["token"],
        "admin_update_lead",
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )
    _err(again)
    db.refresh(lead)
    assert lead.status == "new"


def test_a_lead_that_moved_since_the_preview_is_refused(client, db, conn):
    lead = OutreachLead(name="ליד", status="new", source="manual")
    db.add(lead)
    db.commit()
    args = {"lead_id": str(lead.id), "notes": "התקשרנו"}
    preview = _ok(_result(client, conn["token"], "admin_update_lead", args))
    lead.notes = "מישהי אחרת כתבה כאן"
    db.commit()
    _err(
        _result(
            client,
            conn["token"],
            "admin_update_lead",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    db.refresh(lead)
    assert lead.notes == "מישהי אחרת כתבה כאן"


def test_another_tools_token_does_not_confirm(client, db, conn):
    lead = OutreachLead(name="ליד", status="new", source="manual")
    db.add(lead)
    db.commit()
    link = _ok(
        _result(
            client,
            conn["token"],
            "admin_create_prefill_link",
            {"lead_id": str(lead.id)},
        )
    )
    _err(
        _result(
            client,
            conn["token"],
            "admin_update_lead",
            {
                "lead_id": str(lead.id),
                "status": "contacted",
                "confirm": True,
                "confirm_token": link["confirm_token"],
            },
        )
    )


def test_a_prefill_link_is_made_on_confirm(client, db, conn):
    lead = OutreachLead(name="ליד", status="new", source="manual")
    db.add(lead)
    db.commit()
    _, applied = _preview_then_confirm(
        client, conn["token"], "admin_create_prefill_link", {"lead_id": str(lead.id)}
    )
    out = _ok(applied)
    db.refresh(lead)
    assert lead.prefill_token
    assert out["prefill_url"].endswith(
        f"/register/producer?prefill={lead.prefill_token}"
    )


# --- draft pages -----------------------------------------------------------------


def test_a_draft_is_created_as_a_draft(client, db, conn):
    _, applied = _preview_then_confirm(
        client,
        conn["token"],
        "admin_create_draft_business",
        {"name": "גבינות הגליל", "city": "צפת"},
    )
    out = _ok(applied)
    row = db.query(Producer).filter(Producer.id == out["business"]["id"]).one()
    assert row.status == "draft"


def test_a_draft_is_edited(client, db, conn):
    draft = make_producer(db, status="draft", name="טיוטה")
    _, applied = _preview_then_confirm(
        client,
        conn["token"],
        "admin_update_draft_business",
        {"business_id": str(draft.id), "description": "גבינות עיזים מהחווה"},
    )
    _ok(applied)
    db.refresh(draft)
    assert draft.description == "גבינות עיזים מהחווה"
    assert draft.status == "draft"


@pytest.mark.parametrize("status", ["approved", "pending", "rejected", "inactive"])
def test_a_page_that_is_not_a_draft_is_refused(client, db, conn, status):
    page = make_producer(db, status=status, name="עסק")
    text = _err(
        _result(
            client,
            conn["token"],
            "admin_update_draft_business",
            {"business_id": str(page.id), "description": "שינוי"},
        )
    )
    assert "Only a draft page" in text


@pytest.mark.parametrize(
    "field,value",
    [
        ("status", "approved"),
        ("kosher", True),
        ("producer_license_number", "123"),
        ("is_recommended", True),
        ("in_season_until", "2027-01-01"),
    ],
)
def test_her_fields_are_not_arguments(client, db, conn, field, value):
    draft = make_producer(db, status="draft", name="טיוטה")
    text = _err(
        _result(
            client,
            conn["token"],
            "admin_update_draft_business",
            {"business_id": str(draft.id), field: value},
        )
    )
    assert f"'{field}' was unexpected" in text
    db.refresh(draft)
    assert draft.status == "draft"


def test_a_draft_published_between_preview_and_confirm_is_refused(client, db, conn):
    draft = make_producer(db, status="draft", name="טיוטה")
    args = {"business_id": str(draft.id), "description": "חדש"}
    preview = _ok(_result(client, conn["token"], "admin_update_draft_business", args))
    draft.status = "approved"
    db.commit()
    _err(
        _result(
            client,
            conn["token"],
            "admin_update_draft_business",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    db.refresh(draft)
    assert draft.description != "חדש"


# --- scope and audit ---------------------------------------------------------------


def test_a_read_only_connection_cannot_write(client, db, conn):
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == conn["user"].id).one()
    grant.scope = "admin:read"
    db.commit()
    text = _err(_result(client, conn["token"], "admin_create_lead", {"name": "ליד"}))
    assert "admin:write" in text


def test_every_applied_write_leaves_one_audit_row(
    client, db, conn, _audit_in_test_session
):
    _preview_then_confirm(
        client, conn["token"], "admin_create_lead", {"name": "ליד אחד"}
    )
    # Only the MCP rows: connecting (the OAuth approve) is an /admin POST too.
    rows = [r for r in _audit_in_test_session if r["action"].startswith("MCP ")]
    assert [r["action"] for r in rows] == ["MCP admin_create_lead"]
    assert rows[0]["actor_id"] == conn["user"].id
    assert rows[0]["details"] == {"via": "mcp-admin"}


def test_a_preview_leaves_no_audit_row(client, db, conn, _audit_in_test_session):
    _ok(_result(client, conn["token"], "admin_create_lead", {"name": "ליד"}))
    assert [r for r in _audit_in_test_session if r["action"].startswith("MCP ")] == []
