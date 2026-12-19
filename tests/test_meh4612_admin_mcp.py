"""MEH-4612: the admin MCP preview shows a duplicate before the confirm, and
shows the values the row will be saved with (items 6 and 7)."""

from __future__ import annotations

from app.models.admin_ops import OutreachLead
from tests.conftest import make_producer
from tests.test_admin_mcp import admin_on  # noqa: F401
from tests.test_admin_mcp_writes import (  # noqa: F401 — fixtures
    _audit_in_test_session,
    _err,
    _ok,
    _result,
    conn,
)


def test_a_duplicate_lead_shows_in_the_preview(client, db, conn):  # noqa: F811 — fixture imported above
    lead = OutreachLead(name="מאפיית הכפר", city="חיפה", source="manual", status="new")
    db.add(lead)
    db.commit()
    preview = _ok(
        _result(
            client,
            conn["token"],
            "admin_create_lead",
            {"name": "מאפיית הכפר", "city": "חיפה"},
        )
    )
    assert preview["duplicate_lead"]["id"] == str(lead.id)
    assert preview["duplicate_lead"]["admin_url"].endswith("/he/admin/outreach")
    assert "already exists" in preview["warning"]


def test_a_refused_duplicate_lead_keeps_the_existing_id(client, db, conn):  # noqa: F811 — fixture imported above
    args = {"name": "מאפיית הכפר", "city": "חיפה"}
    preview = _ok(_result(client, conn["token"], "admin_create_lead", args))
    lead = OutreachLead(name="מאפיית הכפר", city="חיפה", source="manual", status="new")
    db.add(lead)
    db.commit()
    text = _err(
        _result(
            client,
            conn["token"],
            "admin_create_lead",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert str(lead.id) in text


def test_a_lead_preview_shows_the_cleaned_values(client, db, conn):  # noqa: F811 — fixture imported above
    args = {"name": "  מאפיית הים ", "instagram": "@sea_bakery"}
    preview = _ok(_result(client, conn["token"], "admin_create_lead", args))
    assert preview["after"] == {"name": "מאפיית הים", "instagram": "sea_bakery"}
    assert "name" in preview["warning"] and "instagram" in preview["warning"]
    assert "duplicate_lead" not in preview


def test_a_duplicate_business_shows_in_the_preview(client, db, conn):  # noqa: F811 — fixture imported above
    existing = make_producer(db, name="גבינות הגליל")
    existing.instagram = "galil_cheese"
    db.commit()
    preview = _ok(
        _result(
            client,
            conn["token"],
            "admin_create_draft_business",
            {"name": "גבינות", "instagram": "galil_cheese"},
        )
    )
    match = preview["duplicates"][0]
    assert match["id"] == str(existing.id)
    assert match["admin_edit_url"].endswith(f"/he/admin/producers/{existing.id}/edit")
    assert preview["duplicates_total"] == 1


def test_a_refused_duplicate_business_names_the_match(client, db, conn):  # noqa: F811 — fixture imported above
    args = {"name": "גבינות", "instagram": "galil_cheese"}
    preview = _ok(_result(client, conn["token"], "admin_create_draft_business", args))
    existing = make_producer(db, name="גבינות הגליל")
    existing.instagram = "galil_cheese"
    db.commit()
    text = _err(
        _result(
            client,
            conn["token"],
            "admin_create_draft_business",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert str(existing.id) in text and "גבינות הגליל" in text


def test_a_long_short_description_shows_cut_in_the_preview(client, db, conn):  # noqa: F811 — fixture imported above
    draft = make_producer(db, status="draft", name="טיוטה")
    long_text = "א" * 260
    preview = _ok(
        _result(
            client,
            conn["token"],
            "admin_update_draft_business",
            {"business_id": str(draft.id), "short_description": long_text},
        )
    )
    assert len(preview["after"]["short_description"]) <= 200
    assert "short_description" in preview["warning"]
