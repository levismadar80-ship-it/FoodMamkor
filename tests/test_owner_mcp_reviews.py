"""Owner MCP: read the business's reviews, reply to one through the
dashboard's own path, and read the page's numbers (refs MEH-2109; Sapir
13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp»)."""

from unittest import mock

from app.models.models import ProducerReview
from app.services import review_public_writes
from conftest import make_user
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok

REPLY = "תודה רבה, שמחנו שאהבתם את הלחם"


def _setup(client, db, monkeypatch, verdict="APPROVED"):
    monkeypatch.setattr(review_public_writes, "_moderate_reply_text", lambda _: verdict)
    shop = Shop(db)
    author = make_user(db, email=f"author-{shop.producer.id.hex[:6]}@example.com")
    review = ProducerReview(
        producer_id=shop.producer.id, user_id=author.id, stars=5, body="לחם מעולה"
    )
    db.add(review)
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, review, tokens["access_token"]


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def _reply_of(db, review):
    db.expire_all()
    return db.get(ProducerReview, review.id).reply


def test_list_shows_her_reviews_without_naming_the_reviewer(client, db, monkeypatch):
    _, review, token = _setup(client, db, monkeypatch)
    out = _ok(_call(client, token, "list_my_reviews", {}))
    [only] = out["reviews"]
    assert only["review_id"] == str(review.id)
    assert (only["stars"], only["text"], only.get("reply")) == (5, "לחם מעולה", None)
    assert "author-" not in str(out) and "user_id" not in str(out)


def test_a_review_an_admin_hid_is_listed_without_its_text(client, db, monkeypatch):
    _, review, token = _setup(client, db, monkeypatch)
    review.is_hidden = True
    db.commit()
    [only] = _ok(_call(client, token, "list_my_reviews", {}))["reviews"]
    assert only["hidden"] is True and only.get("text") is None


def test_reply_is_written_only_after_the_confirm(client, db, monkeypatch):
    _, review, token = _setup(client, db, monkeypatch)
    args = {"review_id": str(review.id), "reply": REPLY}
    with mock.patch.object(review_public_writes, "notify_reviewer_reply") as mailed:
        preview = _ok(_call(client, token, "reply_to_review", args))
        assert preview["before"] == {"reply": None}
        assert "emailed" in preview["action"]
        assert _reply_of(db, review) is None
        out = _ok(_confirm(client, token, "reply_to_review", args))
    assert out["review"]["reply"] == REPLY == _reply_of(db, review)
    assert mailed.call_count == 1


def test_a_rejected_reply_writes_nothing(client, db, monkeypatch):
    _, review, token = _setup(client, db, monkeypatch, verdict="REJECTED")
    args = {"review_id": str(review.id), "reply": REPLY}
    preview = _ok(_call(client, token, "reply_to_review", args))
    confirmed = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "הנחיות" in _error(_call(client, token, "reply_to_review", confirmed))
    assert _reply_of(db, review) is None


def test_an_empty_reply_removes_it(client, db, monkeypatch):
    _, review, token = _setup(client, db, monkeypatch)
    review.reply = REPLY
    db.commit()
    args = {"review_id": str(review.id), "reply": ""}
    out = _ok(_confirm(client, token, "reply_to_review", args))
    assert out["action"].startswith("Remove")
    assert _reply_of(db, review) is None


def test_a_reply_written_in_between_stales_the_token(client, db, monkeypatch):
    _, review, token = _setup(client, db, monkeypatch)
    args = {"review_id": str(review.id), "reply": REPLY}
    preview = _ok(_call(client, token, "reply_to_review", args))
    review.reply = "תודה"
    db.commit()
    stale = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    _error(_call(client, token, "reply_to_review", stale))
    assert _reply_of(db, review) == "תודה"


def test_another_business_review_is_unreachable(client, db, monkeypatch):
    _, _, token = _setup(client, db, monkeypatch)
    other = Shop(db)
    author = make_user(db, email="someone-else@example.com")
    theirs = ProducerReview(producer_id=other.producer.id, user_id=author.id, stars=1)
    db.add(theirs)
    db.commit()
    args = {"review_id": str(theirs.id), "reply": REPLY}
    assert "No review" in _error(_call(client, token, "reply_to_review", args))


def test_stats_carry_the_windows_and_no_email(client, db, monkeypatch):
    _, _, token = _setup(client, db, monkeypatch)
    out = _ok(_call(client, token, "get_my_stats", {}))
    assert set(out["profile_views"]) == {"last_7d", "last_30d", "total"}
    assert out["group_buy_joins_30d"] == {"people": 0, "units": 0}
    assert "pickup_hosts" not in out and "@" not in str(out)
