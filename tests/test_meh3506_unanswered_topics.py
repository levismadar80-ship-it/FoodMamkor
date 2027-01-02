"""MEH-3506, stage B: what the site chat could not answer about a business.

The model marks a topic from a closed list; the visitor never sees the mark;
the business gets a topic and a count, never a question or a visitor. Covers
the marker (whole, cut, unknown, repeated), the count (once a day per visitor
and topic, per month), the owner's list (0 / 1 / many, three months, order),
the public payload (nothing), clearing by an answer and hiding a topic. The
model is never called.
"""

import inspect
import json
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest

import app.services.approved_edit_moderation as moderation
from app.models.producer_faqs import FAQ_QUESTION_MAX
from app.models.unanswered_topics import ProducerUnansweredTopicMonthly as TopicRow
from app.routers import chat
from app.services import chat_shared
from app.schemas.schemas import ChatRequest
from app.services import dismissed_hints, unanswered_topics as topics
from app.utils.clock import israel_today
from conftest import auth_header, make_producer, make_user

NOT_THERE = "זה לא כתוב בעמוד של בית העסק. אפשר לשאול אותו ישירות."


def _owner(db):
    producer = make_producer(db, name=f"מאפיית נושאים {uuid4().hex[:6]}")
    user = make_user(db, role="producer", email=f"t-{uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return producer, user


def _answers(monkeypatch, text):
    calls = []

    class _Client:
        class messages:  # mirrors the SDK attribute name
            @staticmethod
            def create(**kwargs):
                calls.append(kwargs)
                return SimpleNamespace(
                    content=[SimpleNamespace(type="text", text=text)]
                )

    monkeypatch.setattr(chat_shared, "_get_client", lambda: _Client())
    monkeypatch.setattr(chat, "_live_data_context", lambda *a, **k: None)
    monkeypatch.setattr(chat, "_global_chat_allowed", lambda: True)
    return calls


@pytest.fixture
def visitor():
    """A visitor address of this test's own: the limiter outlives a test."""
    return f"visitor-{uuid4().hex}"


def _ask(db, producer, visitor, text="יש אצלכם חניה? זה דנה, 0501234567"):
    body = ChatRequest(
        messages=[{"role": "user", "content": text}],
        producer_id=producer.id if producer else None,
    )
    request = SimpleNamespace(
        headers={}, client=SimpleNamespace(host=visitor), state=SimpleNamespace()
    )
    return inspect.unwrap(chat.chat)(request, body, db).reply


def _row(db, producer, topic, asked, month=None):
    db.add(
        TopicRow(
            producer_id=producer.id,
            topic=topic,
            asked=asked,
            month=month or israel_today().replace(day=1),
        )
    )
    db.commit()


def _counts(db, producer):
    db.expire_all()
    return {
        r.topic: r.asked for r in db.query(TopicRow).filter_by(producer_id=producer.id)
    }


# ---------- the marker ----------


@pytest.mark.parametrize(
    "marker, topic",
    [
        ("\n[[topic:parking]]", "parking"),
        ("\n[topic: parking]", "parking"),
        (" [[Topic:PARKING]]", "parking"),
        ("\n[[topic:parking", "parking"),  # cut before the brackets closed
        ("\n[[topic:par", None),
        ("\n[[topic:]]", None),
        ("\n[[topic:0501234567]]", None),
        ("\n[[topic:חניה]]", None),
        ("\n[[topic:kosher]]", None),  # has a field of its own, not on the list
        ("\n[[topic:parking]]\n[[topic:visits]]", "parking"),
        # what a model does to a format it was only described
        ("\n[[**topic**:parking]]", "parking"),
        ("\n**[[topic:parking]]**", "parking"),
        ("\n[[topics:gift_wrap]]", "gift_wrap"),
        ("\n[[\u200ftopic:parking]]\u200f", "parking"),
        ("\n[ [topic:parking] ]", "parking"),
        ("\n[[topic:parking\n]]", "parking"),
        ("\ntopic:parking", "parking"),
        ("\n`topic: parking`", "parking"),
        ("\n[[top", None),
        ("\n[[", None),
        ("", None),
    ],
)
def test_marker_never_reaches_the_reply(marker, topic):
    assert topics.split_marker(NOT_THERE + marker) == (NOT_THERE, topic)


def test_an_answer_that_only_looks_like_it_stays_whole():
    for text in (
        "The topic: how we bake [twice a day].",
        "יש חניה [ברחוב]. פתוח 08:00 עד 14:00.",
    ):
        assert topics.split_marker(text) == (text, None)


def test_text_after_the_marker_stays():
    reply, topic = topics.split_marker("לא כתוב.\n[[topic:visits]]\nאפשר לשאול.")
    assert topic == "visits"
    assert "topic" not in reply and "אפשר לשאול." in reply


# ---------- counting ----------


def test_an_unanswered_question_is_a_topic_and_a_count_only(db, monkeypatch, visitor):
    producer, _user = _owner(db)
    calls = _answers(monkeypatch, f"{NOT_THERE}\n[[topic:parking]]")
    assert _ask(db, producer, visitor) == NOT_THERE
    assert _counts(db, producer) == {"parking": 1}
    stored = db.query(TopicRow).filter_by(producer_id=producer.id).one()
    assert stored.month == israel_today().replace(day=1)
    # Nothing but the count: a new column has to be thought about here.
    assert {c.name for c in TopicRow.__table__.columns} == {
        "producer_id", "month", "topic", "asked", "created_at", "updated_at",
    }  # fmt: skip
    system = "\n".join(b["text"] for b in calls[0]["system"])
    assert topics.PROMPT in system
    # The rule is outside the fence of what the business wrote.
    assert system.index(topics.PROMPT) < system.index("\n<business_page>\n")


def test_the_same_visitor_counts_once_a_day_and_another_adds(db, monkeypatch, visitor):
    producer, _user = _owner(db)
    _answers(monkeypatch, f"{NOT_THERE}\n[[topic:parking]]")
    for _ in range(3):
        _ask(db, producer, visitor)
    assert _counts(db, producer) == {"parking": 1}
    _ask(db, producer, f"{visitor}-b")
    assert _counts(db, producer) == {"parking": 2}
    other, _user = _owner(db)
    _ask(db, other, visitor)
    assert _counts(db, other) == {"parking": 1}


def test_an_answered_question_counts_nothing(db, monkeypatch, visitor):
    producer, _user = _owner(db)
    _answers(monkeypatch, "בית העסק כתב שיש חניה ברחוב.")
    assert _ask(db, producer, visitor) == "בית העסק כתב שיש חניה ברחוב."
    assert _counts(db, producer) == {}


def test_no_business_no_count_and_still_no_marker(db, monkeypatch, visitor):
    _answers(monkeypatch, f"{NOT_THERE}\n[[topic:parking]]")
    before = db.query(TopicRow).count()
    assert _ask(db, None, visitor, "איך נרשמים?") == NOT_THERE
    assert db.query(TopicRow).count() == before


def test_a_failed_count_never_costs_the_answer(db, monkeypatch, visitor):
    producer, _user = _owner(db)
    _answers(monkeypatch, f"{NOT_THERE}\n[[topic:parking]]")

    def boom(*a, **k):
        raise RuntimeError("limiter down")

    monkeypatch.setattr(topics, "_first_today", boom)
    assert _ask(db, producer, visitor) == NOT_THERE
    assert _counts(db, producer) == {}


def test_a_failed_write_never_costs_the_answer(db, monkeypatch, visitor):
    producer, _user = _owner(db)
    _answers(monkeypatch, f"{NOT_THERE}\n[[topic:parking]]")
    # No month: the database itself refuses the row.
    monkeypatch.setattr(topics, "_month_back", lambda *a: None)
    assert _ask(db, producer, visitor) == NOT_THERE
    assert _counts(db, producer) == {}  # and the session still works


# ---------- the owner's list ----------


def test_owner_sees_none_one_and_many_most_asked_first(client, db):
    producer, user = _owner(db)
    get = lambda: client.get("/producers/me", headers=auth_header(user)).json()  # noqa: E731
    assert get()["unanswered_topics"] == []
    _row(db, producer, "visits", 1)
    assert get()["unanswered_topics"] == [{"topic": "visits", "asked": 1}]
    _row(db, producer, "parking", 4)
    _row(db, producer, "retired_topic", 9)  # left the list: not shown
    assert get()["unanswered_topics"] == [
        {"topic": "parking", "asked": 4},
        {"topic": "visits", "asked": 1},
    ]


def test_three_months_are_summed_and_the_fourth_is_left_out(db):
    producer, _user = _owner(db)
    for month in (date(2027, 1, 1), date(2026, 12, 1), date(2026, 11, 1)):
        _row(db, producer, "parking", 1, month)
    _row(db, producer, "parking", 50, date(2026, 10, 1))
    # Across a year's end.
    assert topics.topics_of(db, producer.id, date(2027, 1, 31)) == [
        {"topic": "parking", "asked": 3}
    ]


def test_the_public_page_carries_none_of_it(client, db):
    producer, _user = _owner(db)
    _row(db, producer, "parking", 4)
    res = client.get(f"/producers/{producer.id}")
    assert res.status_code == 200
    body = res.json()
    assert "unanswered_topics" not in body
    assert "parking" not in json.dumps(body)


# ---------- answering and hiding ----------

ANSWER = {"question": "יש חניה?", "answer": "כן, ברחוב."}


def _post(client, user, **extra):
    return client.post(
        "/producers/me/faqs", json={**ANSWER, **extra}, headers=auth_header(user)
    )


def test_an_answer_clears_its_topic_in_every_month(client, db, monkeypatch):
    monkeypatch.setattr(moderation, "moderate", lambda *a: "APPROVED")
    producer, user = _owner(db)
    _row(db, producer, "parking", 4)
    _row(db, producer, "parking", 2, date(2026, 1, 1))
    _row(db, producer, "visits", 1)
    other, _u = _owner(db)
    _row(db, other, "parking", 7)
    assert _post(client, user, topic="parking").status_code == 201
    assert _counts(db, producer) == {"visits": 1}
    assert _counts(db, other) == {"parking": 7}


def test_an_answer_with_no_topic_or_a_refused_one_clears_nothing(
    client, db, monkeypatch
):
    monkeypatch.setattr(moderation, "moderate", lambda *a: "APPROVED")
    producer, user = _owner(db)
    _row(db, producer, "parking", 4)
    assert _post(client, user).status_code == 201
    assert _post(client, user, topic="anything").status_code == 422
    monkeypatch.setattr(moderation, "moderate", lambda *a: "REJECTED")
    assert _post(client, user, topic="parking").status_code == 422
    assert _counts(db, producer) == {"parking": 4}


def test_every_topic_can_be_hidden_and_brought_back(client, db):
    _producer, user = _owner(db)
    for dismissed in (True, False):
        for key in topics.TOPICS:
            r = client.put(
                "/producers/me/dismissed-hints",
                json={"key": f"chat_topic:{key}", "dismissed": dismissed},
                headers=auth_header(user),
            )
            assert r.status_code == 200, r.text
        assert len(r.json()["dismissed_hints"]) == (
            len(topics.TOPICS) if dismissed else 0
        )


def test_all_tips_together_fit_the_column():
    # The DB CHECK caps the list; one allergens row on top of the closed list.
    assert len(dismissed_hints.ALLOWED_HINTS) + 1 <= dismissed_hints.MAX_DISMISSED
    assert max(map(len, dismissed_hints.ALLOWED_HINTS)) <= 40


@pytest.mark.parametrize("lang", ["he", "en"])
def test_the_dashboard_has_words_for_every_topic(lang):
    path = Path(__file__).parent.parent / f"frontend/messages/{lang}.json"
    faq = json.loads(path.read_text("utf-8"))["dashboard"]["producer"]["faq"]
    assert set(faq["topics"]) == set(faq["topic_questions"]) == set(topics.TOPICS)
    longest = max(map(len, faq["topic_questions"].values()))
    assert longest <= FAQ_QUESTION_MAX
