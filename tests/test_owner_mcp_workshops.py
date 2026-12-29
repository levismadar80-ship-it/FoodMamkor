"""Owner MCP: list, add, change, reschedule and cancel the business's
workshops (experiences), preview then confirm, through the dashboard's own
paths (refs MEH-2109; Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp»)."""

import uuid
from datetime import timedelta
from types import SimpleNamespace

import pytest

from app.models import Experience
from app.utils.clock import israel_today
from conftest import make_user
from _test_experiences__common import _make_experience, _mock_moderation
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok


def _day(n):
    return (israel_today() + timedelta(days=n)).isoformat()


def _setup(client, db, monkeypatch, status="approved"):
    _mock_moderation(monkeypatch)  # FLAGGED: a changed text waits for review
    shop = Shop(db)
    shop.owner.email_verified = True
    db.commit()
    ex = _make_experience(
        db,
        shop.owner,
        title="סדנת מחמצת",
        status=status,
        registration_method="whatsapp",
    )
    _, tokens = _connect(client, shop.owner)
    return shop, ex, tokens["access_token"]


def _row(db, ex_id):
    db.expire_all()
    return db.get(Experience, ex_id)


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def test_list_shows_her_workshops_with_status(client, db, monkeypatch):
    _, ex, token = _setup(client, db, monkeypatch)
    out = _ok(_call(client, token, "list_my_workshops", {}))
    assert [w["workshop_id"] for w in out["workshops"]] == [str(ex.id)]
    first = out["workshops"][0]
    assert first["title"] == "סדנת מחמצת" and first["status"] == "approved"
    assert first["price_per_person"] == 150.0
    assert first["url"].endswith(f"/experiences/{ex.id}")


def test_a_text_change_warns_and_sends_it_back_to_review(client, db, monkeypatch):
    _, ex, token = _setup(client, db, monkeypatch)
    args = {"workshop_id": str(ex.id), "title": "סדנת מחמצת למתחילות"}
    preview = _ok(_call(client, token, "update_workshop", args))
    assert "checks it again" in preview["note"]
    assert _row(db, ex.id).title == "סדנת מחמצת"
    out = _ok(_confirm(client, token, "update_workshop", args))
    assert out["workshop"]["status"] == "pending"
    assert _row(db, ex.id).title == "סדנת מחמצת למתחילות"


def test_a_tally_change_keeps_it_approved(client, db, monkeypatch):
    _, ex, token = _setup(client, db, monkeypatch)
    args = {"workshop_id": str(ex.id), "participants_count": 4}
    preview = _ok(_call(client, token, "update_workshop", args))
    assert "note" not in preview
    _ok(_confirm(client, token, "update_workshop", args))
    row = _row(db, ex.id)
    assert row.participants_count == 4 and row.status == "approved"


def test_cancel_sets_it_inactive(client, db, monkeypatch):
    _, ex, token = _setup(client, db, monkeypatch)
    args = {"workshop_id": str(ex.id), "is_active": False}
    assert _ok(_call(client, token, "update_workshop", args))["action"].startswith(
        "Cancel the workshop"
    )
    _ok(_confirm(client, token, "update_workshop", args))
    row = _row(db, ex.id)
    assert row.is_active is False and row.status == "approved"


def test_a_token_dies_when_the_workshop_changed_in_the_dashboard(
    client, db, monkeypatch
):
    _, ex, token = _setup(client, db, monkeypatch)
    args = {"workshop_id": str(ex.id), "duration_minutes": 120}
    preview = _ok(_call(client, token, "update_workshop", args))
    ex.title = "שונה בלוח הבקרה"
    db.commit()
    assert "does not match" in _error(
        _call(
            client,
            token,
            "update_workshop",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert _row(db, ex.id).duration_minutes is None


def test_photo_and_address_cannot_be_written(client, db, monkeypatch):
    _, ex, token = _setup(client, db, monkeypatch)
    for field, value in (
        ("image_url", "https://res.cloudinary.com/x/y.jpg"),
        ("address", "רחוב אחר 5"),
    ):
        assert field in _error(
            _call(
                client,
                token,
                "update_workshop",
                {"workshop_id": str(ex.id), field: value},
            )
        )


def test_create_waits_for_review_when_flagged(client, db, monkeypatch):
    shop, _, token = _setup(client, db, monkeypatch)
    args = {
        "title": "סדנת גבינות ביתיות",
        "description": "נכין יחד גבינה לבנה ולבנה, ונטעם מה שהכנו בסוף הסדנה.",
        "location_type": "public",
        "city": "חדרה",
        "event_date": _day(20),
        "event_time": "17:00",
        "price_per_person": 180,
        "registration_method": "external_url",
        "registration_url": "https://example.com/signup",
    }
    preview = _ok(_call(client, token, "create_workshop", args))
    assert preview["before"] == {"workshops": 1} and "note" in preview
    out = _ok(_confirm(client, token, "create_workshop", args))
    assert out["workshop"]["status"] == "pending"
    assert db.query(Experience).filter_by(host_user_id=shop.owner.id).count() == 2


def test_create_needs_a_verified_email(client, db, monkeypatch):
    shop, _, token = _setup(client, db, monkeypatch)
    shop.owner.email_verified = False
    db.commit()
    args = {
        "title": "סדנה",
        "description": "תיאור ארוך מספיק כדי לעבור את הבדיקה של הטופס.",
        "location_type": "public",
        "city": "חדרה",
    }
    assert "not verified" in _error(_call(client, token, "create_workshop", args))


def test_another_hosts_workshop_is_unreachable(client, db, monkeypatch):
    _, _, token = _setup(client, db, monkeypatch)
    other = _make_experience(
        db, make_user(db, email=f"h{uuid.uuid4().hex[:6]}@example.com")
    )
    for target in (str(other.id), str(uuid.uuid4())):
        assert "No workshop" in _error(
            _call(
                client,
                token,
                "update_workshop",
                {"workshop_id": target, "duration_minutes": 60},
            )
        )


def test_every_refused_try_counts_like_the_dashboard(client, db, monkeypatch):
    """MEH-4900: a refused save already paid for the text review."""
    from fastapi import HTTPException

    from app.services import mcp_owner_workshops as mod

    def refuse(*_a, **_k):
        raise HTTPException(status_code=409, detail="יש כבר יותר מדי סדנאות")

    _, _, token = _setup(client, db, monkeypatch)
    args = {
        "title": "סדנת לחם",
        "description": "תיאור ארוך מספיק כדי לעבור את הבדיקה של הטופס.",
        "location_type": "public",
        "city": "חדרה",
        "event_date": _day(20),
        "event_time": "17:00",
        "price_per_person": 180,
        "registration_method": "external_url",
        "registration_url": "https://example.com/signup",
    }
    preview = _ok(_call(client, token, "create_workshop", args))
    # After the preview: it runs the same save, undone (MEH-4467).
    monkeypatch.setattr(mod, "submit_experience_for", refuse)
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    for _ in range(10):
        assert "יותר מדי" in _error(_call(client, token, "create_workshop", confirm))
    assert "Too many tries" in _error(_call(client, token, "create_workshop", confirm))


def test_a_tool_with_no_limit_of_its_own_counts_tries_too(client, db, monkeypatch):
    from fastapi import HTTPException

    from app.services import mcp_owner_page_writes as writes

    def refuse(_tasks):
        raise HTTPException(status_code=409, detail="לא")

    shop, _, _ = _setup(client, db, monkeypatch)
    monkeypatch.setattr(writes, "TRY_BUDGET", "2/hour")
    ctx = SimpleNamespace(db=db, session=SimpleNamespace(producer=shop.producer))
    messages = []
    for _ in range(3):
        with pytest.raises(writes.ToolInputError) as caught:
            writes._apply(ctx, "token", refuse)
        messages.append(str(caught.value))
    assert messages[:2] == ["לא", "לא"]
    assert "Too many changes" in messages[2]
