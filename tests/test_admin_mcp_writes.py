"""Admin MCP chunk 3a (MEH-2109, 11/12/2026): the write tools — leads and
draft pages, each a preview first and a confirm with the preview's token.

What is held here, by behaviour:
- a preview saves nothing; a confirm with its token applies it, once;
- a confirm with changed arguments, another tool's token, a used token or a
  row that moved since the preview is refused;
- a business that is not a draft is refused, and a draft never becomes
  public from here; the fields that are hers (status, kosher, licence,
  recommendation) are refused as unknown arguments;
- a draft that has an owner is refused (it is hers); a draft the business
  already has a link to is edited only after a preview that says so;
- a lead is never set to 'registered' or reopened after 'declined';
- an expired token, lead A's token on lead B and another connection's token
  are refused; the write budget refuses the write after the last one;
- a read-only connection (admin:read alone) cannot write;
- every applied write leaves one admin_audit_log row, in the same
  transaction as the change, naming the row it changed; no write queues a
  task (nothing is sent).
"""

from __future__ import annotations

import json

import pytest

from app.models import Producer
from app.models.admin_ops import AdminAuditLog, OutreachLead
from app.models.oauth import OAuthGrant
from app.models.share_links import ShareLink
from app.services import admin_audit, mcp_admin_writes
from app.services import mcp_confirm_token as confirm_token
from app.utils.clock import utc_now
from datetime import timedelta
from tests.conftest import make_producer, make_user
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
        ("kashrut_dairy", True),
        ("producer_license_number", "123"),
        ("is_recommended", True),
        ("recommended_note", "מומלץ"),
        ("in_season_until", "2027-01-01"),
        ("images", ["https://example.com/a.jpg"]),
        ("category_ids", [1]),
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


def test_a_draft_edited_elsewhere_since_the_preview_is_refused(client, db, conn):
    """Another field moved (the row's last-change time is bound)."""
    draft = make_producer(db, status="draft", name="טיוטה")
    args = {"business_id": str(draft.id), "description": "חדש"}
    preview = _ok(_result(client, conn["token"], "admin_update_draft_business", args))
    draft.contact_name = "שם אחר"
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


def test_a_draft_with_an_owner_is_refused(client, db, conn):
    draft = make_producer(db, status="draft", name="טיוטה של בעלת העסק")
    owner = make_user(db, role="producer", email="owner-draft@example.com")
    owner.producer_id = draft.id
    db.commit()
    text = _err(
        _result(
            client,
            conn["token"],
            "admin_update_draft_business",
            {"business_id": str(draft.id), "description": "שינוי"},
        )
    )
    assert "belongs to a business owner" in text


def test_a_draft_the_business_has_a_link_to_warns_in_the_preview(client, db, conn):
    draft = make_producer(db, status="draft", name="טיוטה")
    args = {"business_id": str(draft.id), "description": "שינוי"}
    quiet = _ok(_result(client, conn["token"], "admin_update_draft_business", args))
    assert "warning" not in quiet
    db.add(
        ShareLink(
            producer_id=draft.id,
            scope="draft_preview",
            code_hash="x" * 64,
            expires_at=utc_now() + timedelta(days=3),
        )
    )
    db.commit()
    loud = _ok(_result(client, conn["token"], "admin_update_draft_business", args))
    assert "will see this change" in loud["warning"]


@pytest.mark.parametrize("start,to", [("new", "registered"), ("declined", "new")])
def test_a_lead_is_not_registered_or_reopened(client, db, conn, start, to):
    lead = OutreachLead(name="ליד", status=start, source="manual")
    db.add(lead)
    db.commit()
    _err(
        _result(
            client,
            conn["token"],
            "admin_update_lead",
            {"lead_id": str(lead.id), "status": to},
        )
    )
    db.refresh(lead)
    assert lead.status == start


def test_an_expired_token_is_refused(client, db, conn, monkeypatch):
    preview = _ok(_result(client, conn["token"], "admin_create_lead", {"name": "ליד"}))
    monkeypatch.setattr(confirm_token, "CONFIRM_TTL", -1)
    _err(
        _result(
            client,
            conn["token"],
            "admin_create_lead",
            {"name": "ליד", "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert db.query(OutreachLead).filter_by(name="ליד").count() == 0


def test_lead_a_token_does_not_change_lead_b(client, db, conn):
    a = OutreachLead(name="א", status="new", source="manual")
    b = OutreachLead(name="ב", status="new", source="manual")
    db.add_all([a, b])
    db.commit()
    preview = _ok(
        _result(
            client,
            conn["token"],
            "admin_update_lead",
            {"lead_id": str(a.id), "status": "contacted"},
        )
    )
    _err(
        _result(
            client,
            conn["token"],
            "admin_update_lead",
            {
                "lead_id": str(b.id),
                "status": "contacted",
                "confirm": True,
                "confirm_token": preview["confirm_token"],
            },
        )
    )
    db.refresh(b)
    assert b.status == "new"


def test_another_connections_token_is_refused(client, db, conn):
    preview = _ok(_result(client, conn["token"], "admin_create_lead", {"name": "ליד"}))
    other = _admin(db)
    _, tokens = _connect_admin(client, other)
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == other.id).one()
    grant.scope = "admin:read admin:write"
    db.commit()
    _err(
        _result(
            client,
            tokens["access_token"],
            "admin_create_lead",
            {"name": "ליד", "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert db.query(OutreachLead).filter_by(name="ליד").count() == 0


def test_the_write_budget_refuses_past_its_limit(client, db, conn, monkeypatch):
    monkeypatch.setattr(mcp_admin_writes, "WRITE_BUDGET", "1/hour")
    _ok(
        _preview_then_confirm(
            client, conn["token"], "admin_create_lead", {"name": "א"}
        )[1]
    )
    text = _err(
        _preview_then_confirm(
            client, conn["token"], "admin_create_lead", {"name": "ב"}
        )[1]
    )
    assert "Too many changes" in text
    assert db.query(OutreachLead).filter_by(name="ב").count() == 0


# --- scope and audit ---------------------------------------------------------------


def test_a_read_only_connection_cannot_write(client, db, conn):
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == conn["user"].id).one()
    grant.scope = "admin:read"
    db.commit()
    text = _err(_result(client, conn["token"], "admin_create_lead", {"name": "ליד"}))
    assert "admin:write" in text


def _mcp_audit_rows(db):
    # Only the MCP rows: connecting (the OAuth approve) is an /admin POST too.
    db.expire_all()
    return (
        db.query(AdminAuditLog)
        .filter(AdminAuditLog.action.like("MCP %"))
        .order_by(AdminAuditLog.created_at)
        .all()
    )


def _seed_for(db, tool):
    """Arguments for one applied write of `tool`, and the id it changes (None
    for a create: read from the result)."""
    if tool in ("admin_create_lead", "admin_create_draft_business"):
        return {"name": "חדש"}, None
    if tool == "admin_update_draft_business":
        draft = make_producer(db, status="draft", name="טיוטה")
        return {"business_id": str(draft.id), "description": "תיאור"}, str(draft.id)
    lead = OutreachLead(name="ליד", status="new", source="manual")
    db.add(lead)
    db.commit()
    if tool == "admin_update_lead":
        return {"lead_id": str(lead.id), "notes": "הערה"}, str(lead.id)
    return {"lead_id": str(lead.id)}, str(lead.id)


@pytest.mark.parametrize("tool", sorted(mcp_admin_writes.WRITE_HANDLERS))
def test_every_applied_write_leaves_one_audit_row_naming_its_row(
    client, db, conn, monkeypatch, tool
):
    queued: list = []
    monkeypatch.setattr(
        mcp_admin_writes, "_run_after_commit", lambda tasks: queued.extend(tasks.tasks)
    )
    args, target = _seed_for(db, tool)
    out = _ok(_preview_then_confirm(client, conn["token"], tool, args)[1])
    if target is None:
        target = (out.get("lead") or out.get("business"))["id"]
    rows = _mcp_audit_rows(db)
    assert [(r.action, r.target_id) for r in rows] == [(f"MCP {tool}", target)]
    assert rows[0].actor_id == conn["user"].id
    assert rows[0].details == {"via": "mcp-admin"}
    # Nothing is sent: no write queues a task (an email, a message, a post).
    assert queued == []


def test_the_audit_row_commits_with_the_change(client, db, conn, monkeypatch):
    """The separate after-commit writer is not used: if it were, a write
    whose row was dropped would still leave the change."""
    monkeypatch.setattr(
        admin_audit, "write", lambda *_a, **_k: pytest.fail("separate writer used")
    )
    draft = make_producer(db, status="draft", name="טיוטה")
    _ok(
        _preview_then_confirm(
            client,
            conn["token"],
            "admin_update_draft_business",
            {"business_id": str(draft.id), "description": "תיאור"},
        )[1]
    )
    assert len(_mcp_audit_rows(db)) == 1


def test_a_refused_save_leaves_no_audit_row(client, db, conn):
    lead = OutreachLead(name="ליד", status="new", source="manual")
    db.add(lead)
    db.commit()
    args = {"lead_id": str(lead.id), "notes": "הערה"}
    preview = _ok(_result(client, conn["token"], "admin_update_lead", args))
    db.delete(lead)
    db.commit()
    _err(
        _result(
            client,
            conn["token"],
            "admin_update_lead",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert _mcp_audit_rows(db) == []


def test_a_preview_leaves_no_audit_row(client, db, conn):
    _ok(_result(client, conn["token"], "admin_create_lead", {"name": "ליד"}))
    assert _mcp_audit_rows(db) == []
