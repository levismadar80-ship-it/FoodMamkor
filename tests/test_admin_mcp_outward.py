"""Admin MCP chunk 3b-2 (MEH-2109, 11/12/2026): the steps that reach a
business owner or the public — the owner invite, the claim link, the publish
with consent and the thanks to a suggester — are CHECKED from the chat and
pressed by the admin on the site.

What is held here, by behaviour:
- each check changes nothing: no token, no link, no stamp, no mail, no
  status change, no audit row;
- when a check says ready, the admin's press on the existing endpoint goes
  through for the same row;
- when the endpoint would refuse, the check says not ready and names why
  (each refusal of each endpoint, one state at a time);
- the check points at the admin page where the button is;
- a connection with admin:read alone may run the checks.
"""

from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from sqlalchemy import inspect as sa_inspect

from app.models import Producer
from app.models.admin_ops import AdminAuditLog, OutreachLead
from app.models.oauth import OAuthGrant
from app.models.share_links import ShareLink
from app.services import mcp_admin_outward as outward
from app.services.mcp_directory import ToolInputError
from app.utils.clock import utc_now
from tests.conftest import SUBMIT_READY_IMAGE, auth_header, make_producer, make_user
from tests.test_admin_mcp import _call, admin_on  # noqa: F401
from tests import test_admin_mcp_writes as _writes

conn = _writes.conn
_audit_in_test_session = _writes._audit_in_test_session

INVITE = "admin_prepare_owner_invite"
CLAIM = "admin_prepare_claim_link"
PUBLISH = "admin_prepare_publish_with_consent"
THANK = "admin_prepare_thank_suggester"
CONSENT = {"consent_confirmed": True, "consent_note": "אישרה בוואטסאפ, 11.12"}


def _ok(result):
    assert not result.get("isError"), result
    return json.loads(result["content"][0]["text"])


def _err(result):
    assert result.get("isError") is True, result
    return result["content"][0]["text"]


def _check(client, conn, name, args):
    return _ok(_call(client, conn["token"], name, args))


def _admin_headers(db):
    return auth_header(make_user(db, role="admin"))


def _own(db, producer):
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return owner


def _row(db, producer):
    db.expire_all()
    p = db.get(Producer, producer.id)
    return {
        column.name: getattr(p, column.name)
        for column in sa_inspect(Producer).columns
        if column.name != "updated_at"
    }


def _counts(db):
    return (db.query(ShareLink).count(), db.query(AdminAuditLog).count())


def _nothing_written(db, before_rows, before_counts, producer):
    assert _row(db, producer) == before_rows
    # Connecting writes its own audit rows; the check adds none.
    assert _counts(db) == before_counts


@pytest.fixture
def sent(monkeypatch):
    """Every mail the four endpoints could send, recorded instead."""
    calls = MagicMock()
    monkeypatch.setattr("app.routers.admin_outreach.send_email", calls)
    monkeypatch.setattr(
        "app.routers.producer_owner_invite.send_owner_invite_email", calls
    )
    return calls


# --- owner invite ---------------------------------------------------------------


def _invitable(db, **kw):
    kw.setdefault("images", [SUBMIT_READY_IMAGE])
    return make_producer(db, status=kw.pop("status", "approved"), **kw)


def _press_invite(client, db, producer, email=None):
    return client.post(
        f"/admin/producers/{producer.id}/owner-invite",
        json={"email": email, "name": "דנה כהן", **CONSENT},
        headers=_admin_headers(db),
    )


def test_owner_invite_check_is_ready_writes_nothing_and_the_press_goes_through(
    client, db, conn, sent
):
    producer = _invitable(db)
    before, counts = _row(db, producer), _counts(db)
    out = _check(client, conn, INVITE, {"business_id": str(producer.id)})
    assert out["ready"] is True and out["problems"] == []
    assert out["open_url"].endswith(
        f"/he/admin/producers/{producer.id}/edit?tab=owner"
    )
    assert "nothing is sent" in out["press_on_site"]
    assert out["email_given"] is False
    _nothing_written(db, before, counts, producer)
    sent.assert_not_called()
    assert _press_invite(client, db, producer).status_code == 200


def test_owner_invite_with_an_email_says_the_press_mails_it(client, db, conn, sent):
    producer = _invitable(db)
    out = _check(
        client,
        conn,
        INVITE,
        {"business_id": str(producer.id), "email": " Owner@Example.com "},
    )
    assert out["ready"] is True and out["email_given"] is True
    assert "invite mail goes out at once" in out["press_on_site"]
    sent.assert_not_called()
    assert _press_invite(client, db, producer, "owner@example.com").status_code == 200
    sent.assert_called_once()


def test_owner_invite_check_refuses_an_address_longer_than_the_form_takes(
    client, db, conn, sent
):
    producer = _invitable(db)
    long_email = "owner." + "a" * 50 + "@" + "b" * 140 + ".example.com"
    text = _err(
        _call(
            client,
            conn["token"],
            INVITE,
            {"business_id": str(producer.id), "email": long_email},
        )
    )
    assert "longer than 200" in text
    assert _press_invite(client, db, producer, long_email).status_code == 422


def _draft_status(db, p):
    p.status = "draft"
    db.commit()


def _with_owner(db, p):
    _own(db, p)


def _no_photo(db, p):
    p.images = []
    db.commit()


def _accepted(db, p):
    p.owner_invite_accepted_at = utc_now()
    db.commit()


@pytest.mark.parametrize(
    "case",
    [
        (_draft_status, "Only an approved or hidden"),
        (
            lambda db, p: (setattr(p, "status", "pending"), db.commit()),
            "Only an approved",
        ),
        (_with_owner, "already has an owner"),
        (_no_photo, "no photo"),
        (_accepted, "already accepted"),
    ],
)
def test_owner_invite_check_refuses_what_the_endpoint_refuses(
    client, db, conn, sent, case
):
    make_state, problem = case
    producer = _invitable(db)
    make_state(db, producer)
    out = _check(client, conn, INVITE, {"business_id": str(producer.id)})
    assert out["ready"] is False
    assert any(problem in p for p in out["problems"]), out["problems"]
    assert _press_invite(client, db, producer).status_code in (409, 422)


def test_owner_invite_check_refuses_an_email_that_has_an_account(
    client, db, conn, sent
):
    producer = _invitable(db)
    make_user(db, email="taken@example.com")
    out = _check(
        client,
        conn,
        INVITE,
        {"business_id": str(producer.id), "email": "TAKEN@example.com"},
    )
    assert out["ready"] is False
    assert any("already has a Mehamakor account" in p for p in out["problems"])
    assert _press_invite(client, db, producer, "taken@example.com").status_code == 409


def test_owner_invite_check_refuses_an_email_that_is_not_one(client, db, conn):
    producer = _invitable(db)
    out = _check(
        client, conn, INVITE, {"business_id": str(producer.id), "email": "not-mail"}
    )
    assert out["ready"] is False
    assert any("not valid" in p for p in out["problems"])


def test_owner_invite_check_names_an_open_invite_and_a_hidden_page(
    client, db, conn, sent
):
    producer = _invitable(db, status="inactive")
    assert _press_invite(client, db, producer).status_code == 200
    out = _check(client, conn, INVITE, {"business_id": str(producer.id)})
    assert out["ready"] is True
    notes = " ".join(out["notes"])
    assert "A new one replaces it" in notes
    assert "goes live when the owner accepts" in notes


# --- claim link -----------------------------------------------------------------


def test_claim_link_check_is_ready_writes_nothing_and_the_press_goes_through(
    client, db, conn
):
    draft = make_producer(db, status="draft")
    before, counts = _row(db, draft), _counts(db)
    out = _check(client, conn, CLAIM, {"business_id": str(draft.id)})
    assert out["ready"] is True and out["problems"] == []
    assert out["open_url"].endswith("?tab=owner")
    _nothing_written(db, before, counts, draft)
    r = client.post(
        f"/admin/producers/{draft.id}/claim-link", headers=_admin_headers(db)
    )
    assert r.status_code == 200
    again = _check(client, conn, CLAIM, {"business_id": str(draft.id)})
    assert any("A new link cancels it" in n for n in again["notes"])


@pytest.mark.parametrize(
    "case",
    [
        ("approved", False, "only for a draft"),
        ("pending", False, "only for a draft"),
        ("inactive", False, "only for a draft"),
        ("draft", True, "already claimed"),
    ],
)
def test_claim_link_check_refuses_what_the_endpoint_refuses(client, db, conn, case):
    status, owned, problem = case
    producer = make_producer(db, status=status)
    if owned:
        _own(db, producer)
    out = _check(client, conn, CLAIM, {"business_id": str(producer.id)})
    assert out["ready"] is False
    assert any(problem in p for p in out["problems"]), out["problems"]
    r = client.post(
        f"/admin/producers/{producer.id}/claim-link", headers=_admin_headers(db)
    )
    assert r.status_code == 409


# --- publish with consent -------------------------------------------------------


def _publishable(db, **kw):
    kw.setdefault("name", "Olive Hill")
    kw.setdefault("by_arrangement", True)
    return make_producer(db, status="draft", images=[SUBMIT_READY_IMAGE], **kw)


def _press_publish(client, db, producer, slug=None):
    query = f"?slug={slug}" if slug else ""
    return client.post(
        f"/admin/producers/{producer.id}/publish-with-consent{query}",
        json=CONSENT,
        headers=_admin_headers(db),
    )


def test_publish_check_is_ready_writes_nothing_and_the_press_goes_through(
    client, db, conn
):
    draft = _publishable(db)
    before, counts = _row(db, draft), _counts(db)
    out = _check(client, conn, PUBLISH, {"business_id": str(draft.id)})
    assert out["ready"] is True and out["problems"] == []
    assert out["status"] == "draft"
    assert any("not verified" in n for n in out["notes"])
    assert "goes live at once" in out["press_on_site"]
    _nothing_written(db, before, counts, draft)
    r = _press_publish(client, db, draft)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "approved"


def test_publish_check_asks_for_an_address_the_way_the_endpoint_does(client, db, conn):
    draft = _publishable(db, name="חוות הזיתים")
    out = _check(client, conn, PUBLISH, {"business_id": str(draft.id)})
    assert out["ready"] is False
    assert out["suggested_slug"]
    assert any("no English web address" in p for p in out["problems"])
    refused = _press_publish(client, db, draft)
    assert refused.status_code == 422
    assert refused.json()["detail"]["suggested"] == out["suggested_slug"]
    typed = _check(
        client,
        conn,
        PUBLISH,
        {"business_id": str(draft.id), "slug": out["suggested_slug"]},
    )
    assert typed["ready"] is True and typed["slug"] == out["suggested_slug"]
    assert _press_publish(client, db, draft, out["suggested_slug"]).status_code == 200


def test_publish_check_offers_the_free_address_when_the_typed_one_is_taken(
    client, db, conn
):
    taken = make_producer(db, status="approved", name="Other")
    taken.slug = "olive-hill"
    db.commit()
    draft = _publishable(db)
    out = _check(
        client, conn, PUBLISH, {"business_id": str(draft.id), "slug": "olive-hill"}
    )
    assert out["ready"] is False
    assert any("is taken" in p for p in out["problems"])
    refused = _press_publish(client, db, draft, "olive-hill")
    assert refused.status_code == 409
    assert refused.json()["detail"]["suggested"] == out["suggested_slug"]


def test_publish_check_keeps_the_address_the_page_already_has(client, db, conn):
    draft = _publishable(db)
    draft.slug = "old-address"
    db.commit()
    out = _check(
        client, conn, PUBLISH, {"business_id": str(draft.id), "slug": "new-address"}
    )
    assert out["ready"] is True
    assert out["slug"] == "old-address"
    assert any("already has the address old-address" in n for n in out["notes"])
    r = _press_publish(client, db, draft, "new-address")
    assert r.status_code == 200, r.text
    assert r.json()["slug"] == "old-address"


@pytest.mark.parametrize("typed", ["חוות-הזיתים", "%20%20"])
def test_publish_check_refuses_an_address_that_is_not_latin(client, db, conn, typed):
    draft = _publishable(db)
    raw = typed.replace("%20", " ")
    out = _check(client, conn, PUBLISH, {"business_id": str(draft.id), "slug": raw})
    assert out["ready"] is False
    assert any("English letters" in p for p in out["problems"]), out["problems"]
    assert _press_publish(client, db, draft, typed).status_code == 422


def test_publish_check_refuses_a_reserved_address(client, db, conn):
    draft = _publishable(db)
    out = _check(client, conn, PUBLISH, {"business_id": str(draft.id), "slug": "admin"})
    assert out["ready"] is False
    assert any("reserved" in p for p in out["problems"])
    assert _press_publish(client, db, draft, "admin").status_code == 400


def _organizer(db, p):
    p.kind = "organizer"
    db.commit()


@pytest.mark.parametrize(
    ("make_state", "problem"),
    [
        (_draft_status, None),
        (
            lambda db, p: (setattr(p, "status", "approved"), db.commit()),
            "Only a business draft",
        ),
        (_with_owner, "Only a business draft"),
        (_organizer, "Only a business draft"),
        (_no_photo, "no photo"),
    ],
)
def test_publish_check_refuses_what_the_endpoint_refuses(
    client, db, conn, make_state, problem
):
    draft = _publishable(db)
    make_state(db, draft)
    out = _check(client, conn, PUBLISH, {"business_id": str(draft.id)})
    if problem is None:  # the control: a plain draft stays publishable
        assert out["ready"] is True
        return
    assert out["ready"] is False
    assert any(problem in p for p in out["problems"]), out["problems"]
    assert _press_publish(client, db, draft).status_code in (409, 422)


# --- thank the suggester -------------------------------------------------------


def _lead(db, *, account="verified", **over):
    fields = {
        "name": "מעדניית הזיתים",
        "city": "חיפה",
        "source": "community",
        "status": "registered",
        "suggested_by_name": "דנה",
        "suggested_by_email": "dana@example-suggester.co.il",
        "suggester_wants_update": True,
    } | over
    if account is not None and fields.get("suggested_by_email"):
        make_user(
            db,
            email=fields["suggested_by_email"],
            email_verified=(account == "verified"),
        )
    lead = OutreachLead(**fields)
    db.add(lead)
    db.commit()
    db.refresh(lead)
    return lead


def _press_thank(client, db, lead):
    return client.post(
        f"/admin/outreach/{lead.id}/thank-suggester", headers=_admin_headers(db)
    )


def test_thank_check_is_ready_sends_nothing_and_the_press_goes_through(
    client, db, conn, sent
):
    lead = _lead(db, suggested_by_email="Dana@Example-Suggester.co.il")
    counts = _counts(db)
    out = _check(client, conn, THANK, {"lead_id": str(lead.id)})
    assert out["ready"] is True and out["problems"] == []
    assert out["open_url"].endswith("/he/admin/outreach")
    sent.assert_not_called()
    db.expire_all()
    assert db.get(OutreachLead, lead.id).suggester_thanked_at is None
    assert _counts(db) == counts
    assert _press_thank(client, db, lead).status_code == 200
    sent.assert_called_once()


@pytest.mark.parametrize(
    "case",
    [
        ("verified", {"suggested_by_email": None}, "no email"),
        ("verified", {"suggester_wants_update": False}, "did not ask"),
        (None, {}, "verified account"),
        ("unverified", {}, "verified account"),
        ("verified", {"suggester_thanked_at": utc_now()}, "already sent"),
        ("verified", {"status": "contacted"}, "not joined"),
    ],
)
def test_thank_check_refuses_what_the_endpoint_refuses(client, db, conn, sent, case):
    account, over, problem = case
    lead = _lead(db, account=account, **over)
    out = _check(client, conn, THANK, {"lead_id": str(lead.id)})
    assert out["ready"] is False
    assert any(problem in p for p in out["problems"]), out["problems"]
    assert _press_thank(client, db, lead).status_code == 409
    sent.assert_not_called()


def test_thank_check_matches_the_address_exactly_not_as_a_pattern(
    client, db, conn, sent
):
    # A verified account dana1x@… must not stand in for dana_x@…: an
    # underscore is a wildcard in LIKE, never in the endpoint's comparison.
    make_user(db, email="dana1x@example.com", email_verified=True)
    lead = _lead(db, account=None, suggested_by_email="dana_x@example.com")
    out = _check(client, conn, THANK, {"lead_id": str(lead.id)})
    assert out["ready"] is False
    assert _press_thank(client, db, lead).status_code == 409


# --- every check -----------------------------------------------------------------


def test_the_checks_are_listed_read_only(client, db, conn):
    from app.services.mcp_admin_tools import ADMIN_SERVER
    from app.services.mcp_sdk import listed_tools

    tools = {t.name: t for t in listed_tools(ADMIN_SERVER)}
    for name in (INVITE, CLAIM, PUBLISH, THANK):
        assert tools[name].annotations.read_only_hint is True, name
        assert tools[name].annotations.destructive_hint is False, name


def test_a_read_only_connection_may_check(client, db, conn):
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == conn["user"].id).one()
    grant.scope = "admin:read"
    db.commit()
    draft = make_producer(db, status="draft")
    assert _check(client, conn, CLAIM, {"business_id": str(draft.id)})["ready"] is True


def test_a_connection_without_read_is_refused():
    ctx = SimpleNamespace(db=None, session=SimpleNamespace(has_scope=lambda s: False))
    for handler in outward.OUTWARD_HANDLERS.values():
        with pytest.raises(ToolInputError, match="admin:read"):
            handler(ctx, {})


@pytest.mark.parametrize(
    ("name", "key"),
    [
        (INVITE, "business_id"),
        (CLAIM, "business_id"),
        (PUBLISH, "business_id"),
        (THANK, "lead_id"),
    ],
)
def test_an_unknown_or_bad_id_is_refused(client, db, conn, name, key):
    assert "No " in _err(
        _call(
            client, conn["token"], name, {key: "00000000-0000-0000-0000-000000000000"}
        )
    )
    assert "must be an id" in _err(_call(client, conn["token"], name, {key: "x"}))
