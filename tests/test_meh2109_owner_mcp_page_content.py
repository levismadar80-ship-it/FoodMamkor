"""Owner MCP: questions and answers, updates and the page video (refs MEH-2109).

Through the dashboard's own saves: the AI check runs before anything is
written, the caps hold, a yes is good for what she saw and once, and only her
own rows are reached.
"""

import uuid
from datetime import timedelta

import pytest
from fastapi import HTTPException

from app.limits import MAX_FAQS, MAX_LIVE_POSTS
from app.models import Producer
from app.models.producer_faqs import ProducerFaq
from app.models.producer_posts import ProducerPost
from app.routers import producer_posts, producer_video
from app.services import approved_edit_moderation
from app.utils.clock import utc_now
from _test_meh3263_order_route__common import Shop
from test_meh2109_owner_mcp_product_setup import _do, setup  # noqa: F401
from test_owner_mcp_orders import _error, _ok, flag_on  # noqa: F401

FAQ = {"question": "יש חניה?", "answer": "כן, ליד הבית."}
VIDEO = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"


@pytest.fixture
def s(setup, monkeypatch):  # noqa: F811
    setup.verdict = "APPROVED"
    setup.checked = []

    def moderate(texts, surface):
        setup.checked.append(texts)
        return setup.verdict

    monkeypatch.setattr(approved_edit_moderation, "moderate", moderate)
    setup.alerts = []
    monkeypatch.setattr(
        producer_posts, "fire_new_post_alert", lambda *a: setup.alerts.append(a)
    )
    return setup


def _faq(s, producer_id=None, days_old=0, **over):
    row = ProducerFaq(producer_id=producer_id or s.shop.producer.id, **{**FAQ, **over})
    s.db.add(row)
    s.db.commit()
    s.db.query(ProducerFaq).filter_by(id=row.id).update(
        {"updated_at": utc_now() - timedelta(days=days_old)}
    )
    s.db.commit()
    return str(row.id)


def _post(s, producer_id=None):
    now = utc_now()
    row = ProducerPost(
        producer_id=producer_id or s.shop.producer.id,
        body="עוגיות תמרים",
        expires_at=now + timedelta(days=7),
        created_at=now,
        updated_at=now,
    )
    s.db.add(row)
    s.db.commit()
    return str(row.id)


def _count(s, model):
    s.db.expire_all()
    return s.db.query(model).count()


def _yes(s, tool, args):
    """The confirm call of a fresh preview, not sent yet."""
    token = _ok(s.call(tool, args))["confirm_token"]
    return {**args, "confirm": True, "confirm_token": token}


# --- questions and answers


def test_a_question_is_added_changed_and_deleted(s):
    preview, done = _do(s, "save_faq", {**FAQ, "topic": "parking"})
    assert preview["before"] == {"faqs": 0}
    faq_id = done["faq"]["faq_id"]
    listed = _ok(s.call("list_my_faqs", {}))["faqs"]
    assert [(r["faq_id"], r["question"]) for r in listed] == [(faq_id, "יש חניה?")]
    preview, done = _do(s, "save_faq", {"faq_id": faq_id, "answer": "ברחוב הגפן."})
    assert preview["before"] == FAQ
    assert done["faq"]["question"] == FAQ["question"]
    assert done["faq"]["answer"] == "ברחוב הגפן."
    # The check reads the pair, also when only the answer changed.
    assert s.checked[-1] == {**s.checked[0], **s.checked[-1]}
    assert len(s.checked[-1]) == 2
    _do(s, "delete_faq", {"faq_id": faq_id})
    assert _count(s, ProducerFaq) == 0


def test_the_id_alone_says_an_old_answer_is_still_right(s):
    faq_id = _faq(s, days_old=300)
    assert _ok(s.call("list_my_faqs", {}))["faqs"][0]["check_again"] is True
    preview, _ = _do(s, "save_faq", {"faq_id": faq_id})
    assert "still right" in preview["action"]
    assert s.checked == []  # nothing changed: no AI call
    assert _ok(s.call("list_my_faqs", {}))["faqs"][0]["check_again"] is False


def test_a_rejected_text_is_not_saved_and_a_preview_costs_no_check(s):
    sent = _yes(s, "save_faq", FAQ)
    assert s.checked == []
    s.verdict = "REJECTED"
    error = _error(s.call("save_faq", sent))
    assert "does not match" not in error and len(s.checked) == 1
    assert _count(s, ProducerFaq) == 0


def test_the_eleventh_question_is_refused_at_the_preview(s):
    for i in range(MAX_FAQS):
        _faq(s, question=f"שאלה {i}?")
    assert str(MAX_FAQS) in _error(s.call("save_faq", FAQ))
    assert _count(s, ProducerFaq) == MAX_FAQS


@pytest.mark.parametrize(
    "args",
    [
        {"question": "יש חניה?"},
        {"question": "?", "answer": "כן"},
        {**FAQ, "topic": "kosher"},
        {**FAQ, "faq_id": "abc"},
        {**FAQ, "producer_id": str(uuid.uuid4())},
    ],
)
def test_a_wrong_question_is_refused(s, args):
    assert _error(s.call("save_faq", args))
    assert _count(s, ProducerFaq) == 0


def test_a_question_changed_after_the_preview_needs_a_new_one(s):
    faq_id = _faq(s)
    calls = [
        ("save_faq", {"faq_id": faq_id, "answer": "לא."}),
        ("delete_faq", {"faq_id": faq_id}),
    ]
    sent = [(tool, _yes(s, tool, args)) for tool, args in calls]
    s.db.query(ProducerFaq).update({"answer": "רק בשישי.", "updated_at": utc_now()})
    s.db.commit()
    for tool, args in sent:
        assert "does not match" in _error(s.call(tool, args))
    s.db.expire_all()
    assert s.db.query(ProducerFaq).one().answer == "רק בשישי."


# --- updates


def test_an_update_goes_up_with_its_alert_and_comes_down(s):
    preview, done = _do(s, "publish_update", {"text": "לחם כוסמין מיום ראשון"})
    assert "alert" in preview["effect"] and done["update"]["has_photo"] is False
    assert len(s.alerts) == 1
    row = s.db.query(ProducerPost).one()
    assert (row.expires_at - row.created_at).days == 30
    listed = _ok(s.call("list_my_updates", {}))["updates"]
    assert [u["update_id"] for u in listed] == [str(row.id)]
    _do(s, "delete_update", {"update_id": str(row.id)})
    assert _count(s, ProducerPost) == 0


def test_a_flagged_update_is_saved_without_an_alert(s):
    s.verdict = "FLAGGED"
    _do(s, "publish_update", {"text": "לחם", "days": 7})
    assert _count(s, ProducerPost) == 1 and s.alerts == []


def test_a_rejected_update_is_not_posted(s):
    sent = _yes(s, "publish_update", {"text": "לחם"})
    s.verdict = "REJECTED"
    assert _error(s.call("publish_update", sent))
    assert _count(s, ProducerPost) == 0 and s.alerts == []


def test_approved_after_the_preview_needs_a_new_yes_for_the_alert(s):
    mine = s.db.query(Producer).filter_by(id=s.shop.producer.id)
    mine.update({"status": "pending"})
    s.db.commit()
    preview = _ok(s.call("publish_update", {"text": "לחם"}))
    assert preview.get("effect") is None
    mine.update({"status": "approved"})
    s.db.commit()
    sent = {"text": "לחם", "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "current preview" in _error(s.call("publish_update", sent))
    assert _count(s, ProducerPost) == 0 and s.alerts == []


def test_approved_while_the_text_is_checked_needs_a_new_yes(s, monkeypatch):
    mine = s.db.query(Producer).filter_by(id=s.shop.producer.id)
    mine.update({"status": "pending"})
    s.db.commit()
    sent = _yes(s, "publish_update", {"text": "לחם"})

    def moderate(texts, surface):
        mine.update({"status": "approved"}, synchronize_session=False)
        s.db.commit()
        return "APPROVED"

    monkeypatch.setattr(approved_edit_moderation, "moderate", moderate)
    assert "current preview" in _error(s.call("publish_update", sent))
    assert _count(s, ProducerPost) == 0 and s.alerts == []


@pytest.mark.parametrize(
    ("tool", "args", "model"),
    [("save_faq", FAQ, ProducerFaq), ("publish_update", {"text": "לחם"}, ProducerPost)],
)
def test_one_yes_saves_once_and_only_what_she_saw(s, monkeypatch, tool, args, model):
    sent = _yes(s, tool, args)
    _ok(s.call(tool, sent))
    s.db.query(model).delete()
    s.db.commit()
    assert "current preview" in _error(s.call(tool, sent))

    # Another row lands while the AI reads the text. Other words: the same ones
    # within one second would carry the token just spent.
    sent = _yes(s, tool, {k: v + " היום" for k, v in args.items()})

    def moderate(texts, surface):
        (_faq if model is ProducerFaq else _post)(s)
        return "APPROVED"

    monkeypatch.setattr(approved_edit_moderation, "moderate", moderate)
    assert "current preview" in _error(s.call(tool, sent))
    assert _count(s, model) == 1


@pytest.mark.parametrize("args", [{}, {"text": " "}, {"text": "לחם", "days": 8}])
def test_a_wrong_update_is_refused(s, args):
    assert _error(s.call("publish_update", args))
    assert _count(s, ProducerPost) == 0


def test_a_full_page_takes_no_more_updates(s):
    for _ in range(MAX_LIVE_POSTS):
        _post(s)
    assert str(MAX_LIVE_POSTS) in _error(s.call("publish_update", {"text": "לחם"}))


# --- the page video


def test_a_video_waits_for_the_check_and_can_be_removed(s):
    preview, done = _do(s, "set_page_video", {"url": VIDEO + "&t=3"})
    assert "checks a new video" in preview["effect"]
    assert done["video"]["on_page"] is None
    assert "dQw4w9WgXcQ" in done["video"]["waiting_for_check"]
    _, done = _do(s, "set_page_video", {"remove": True})
    assert done["video"]["waiting_for_check"] is None
    assert s.db.get(Producer, s.shop.producer.id).video_pending_id is None


def test_the_video_preview_says_what_happens_to_the_others(s):
    mine = s.db.query(Producer).filter_by(id=s.shop.producer.id)
    _do(s, "set_page_video", {"url": VIDEO})
    again = _ok(s.call("set_page_video", {"url": VIDEO}))
    assert "already waits" in again["effect"]
    assert "goes live" not in "".join(again["next_step"].split("\n"))
    other = _ok(s.call("set_page_video", {"url": VIDEO[:-1] + "A"}))
    assert "replaces the one that waits" in other["effect"]
    mine.update(
        {
            "video_provider": "youtube",
            "video_id": VIDEO[-11:],
            "video_verified_at": utc_now(),
            "video_pending_id": VIDEO[-11:-1] + "A",
        }
    )
    s.db.commit()
    preview, done = _do(s, "set_page_video", {"url": VIDEO})
    assert "already on her page" in preview["effect"] and "dropped" in preview["effect"]
    assert done["video"]["waiting_for_check"] is None
    assert VIDEO[-11:] in done["video"]["on_page"]


def test_a_video_approved_meanwhile_is_seen_under_the_lock(s):
    producer = s.db.get(Producer, s.shop.producer.id)
    assert producer.video_id is None
    s.db.query(Producer).filter_by(id=producer.id).update(
        {"video_provider": "youtube", "video_id": VIDEO[-11:]},
        synchronize_session=False,
    )
    producer_video.drop_video(s.db, producer.id)
    s.db.expire_all()
    assert s.db.get(Producer, producer.id).video_id is None


@pytest.mark.parametrize(
    "args",
    [{}, {"url": VIDEO, "remove": True}, {"url": "https://example.com/v"}, {"url": 5}],
)
def test_a_wrong_video_is_refused(s, args):
    assert _error(s.call("set_page_video", args))
    assert _ok(s.call("list_my_updates", {}))["video"].get("waiting_for_check") is None


# --- who may


def test_another_business_is_out_of_reach(s):
    other = Shop(s.db).producer.id
    faq_id, post_id = _faq(s, other), _post(s, other)
    for tool, args in (
        ("save_faq", {"faq_id": faq_id, "answer": "לא."}),
        ("delete_faq", {"faq_id": faq_id}),
        ("delete_update", {"update_id": post_id}),
    ):
        assert _error(s.call(tool, args))
    assert _ok(s.call("list_my_faqs", {}))["faqs"] == []
    assert _ok(s.call("list_my_updates", {}))["updates"] == []
    assert _count(s, ProducerFaq) == 1 and _count(s, ProducerPost) == 1


def test_an_email_not_verified_yet_saves_no_public_text(s):
    s.shop.owner.email_verified = False
    s.db.commit()
    assert "not verified" in _error(s.call("save_faq", FAQ))
    assert "not verified" in _error(s.call("publish_update", {"text": "לחם"}))


def test_an_event_organizer_has_no_page_for_these(s):
    s.db.query(Producer).filter_by(id=s.shop.producer.id).update({"kind": "organizer"})
    s.db.commit()
    with pytest.raises(HTTPException):
        producer_posts.updates_business(s.db, s.shop.owner)
    assert _error(s.call("save_faq", FAQ))
    assert _error(s.call("publish_update", {"text": "לחם"}))
