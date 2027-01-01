"""MEH-4821: what the site assistant could not answer about the site itself.

The model marks a topic from a closed list, the visitor never sees the mark,
and the admin gets a topic and a count, never a question or a visitor. The
business side of the same mechanism is tests/test_meh3506_unanswered_topics.py.
The model is never called.
"""

import inspect
from datetime import date
from types import SimpleNamespace
from uuid import uuid4

import pytest
from conftest import auth_header, make_producer, make_user

from app.models.unanswered_topics import ProducerUnansweredTopicMonthly
from app.models.unanswered_topics import SiteUnansweredTopicMonthly as Row
from app.routers import chat
from app.schemas.schemas import ChatRequest
from app.services import chat_shared
from app.services import unanswered_topics as topics
from app.utils.clock import israel_today

NO_INFO = "אין לי מידע על זה. אפשר לכתוב לנו."


@pytest.fixture(autouse=True)
def _empty(db):
    db.query(Row).delete()
    db.commit()


@pytest.fixture
def visitor():
    """A visitor address of this test's own: the limiter outlives a test."""
    return f"visitor-{uuid4().hex}"


@pytest.fixture
def answer(monkeypatch):
    """Sets what the model answers; returns the calls it got."""
    calls = []

    def _set(text):
        def create(**kwargs):
            calls.append(kwargs)
            return SimpleNamespace(content=[SimpleNamespace(type="text", text=text)])

        fake = SimpleNamespace(messages=SimpleNamespace(create=create))
        monkeypatch.setattr(chat_shared, "_get_client", lambda: fake)
        monkeypatch.setattr(chat, "_live_data_context", lambda *a, **k: None)
        monkeypatch.setattr(chat, "_global_chat_allowed", lambda: True)
        return calls

    return _set


def _ask(db, visitor, producer=None):
    body = ChatRequest(
        messages=[{"role": "user", "content": "איך מוחקים חשבון? זה דנה, 0501234567"}],
        producer_id=producer.id if producer else None,
    )
    request = SimpleNamespace(
        headers={}, client=SimpleNamespace(host=visitor), state=SimpleNamespace()
    )
    return inspect.unwrap(chat.chat)(request, body, db).reply


def _counts(db):
    db.expire_all()
    return {r.topic: r.asked for r in db.query(Row)}


def test_an_unanswered_site_question_is_a_topic_and_a_count_only(db, answer, visitor):
    calls = answer(f"{NO_INFO}\n[[topic:account]]")
    assert _ask(db, visitor) == NO_INFO
    assert _counts(db) == {"account": 1}
    assert db.query(Row).one().month == israel_today().replace(day=1)
    # Nothing but the count: a new column has to be thought about here.
    assert {c.name for c in Row.__table__.columns} == {
        "month", "topic", "asked", "created_at", "updated_at",
    }  # fmt: skip
    system = "\n".join(b["text"] for b in calls[0]["system"])
    assert topics.site_prompt(bags=False) in system and topics.PROMPT not in system


@pytest.mark.parametrize(
    "marker, topic",
    [
        ("[[topic:account]]", "account"),
        ("[[account]]", "account"),
        ("[[נושא:account]]", "account"),
        ("[[Topic:\naccount]]", "account"),
        ("[[\u200btopic:account]]", "account"),
        ("(topic:account)", "account"),
        ('{"topic":"account"}', "account"),
        ("topic: account", "account"),
        ("**topic: account**", "account"),
        ("topic - account", "account"),
        ("topic: kosher", None),
        ("[[kosher]]", None),
    ],
)
def test_no_shape_of_the_marker_reaches_the_visitor(marker, topic):
    found = topics.split_marker(f"{NO_INFO}\n{marker}", topics.SITE_TOPICS)
    assert found == (NO_INFO, topic)


@pytest.mark.parametrize(
    "text",
    [
        "I have no information on this topic: delivery times differ by business.",
        "Topic: events and workshops are on the events page.",
        "כתבו לנו (נושא: החשבון) ונעזור.",
    ],
)
def test_a_plain_sentence_is_never_cut(text):
    assert topics.split_marker(text, topics.SITE_TOPICS) == (text, None)


def test_the_month_is_israel_s(db, answer, visitor, monkeypatch):
    monkeypatch.setattr(topics, "israel_today", lambda: date(2027, 2, 1))
    answer(f"{NO_INFO}\n[[topic:account]]")
    _ask(db, visitor)
    assert db.query(Row).one().month == date(2027, 2, 1)


def test_the_same_visitor_counts_once_a_day_and_another_adds(db, answer, visitor):
    answer(f"{NO_INFO}\n[[topic:account]]")
    for _ in range(3):
        _ask(db, visitor)
    assert _counts(db) == {"account": 1}
    _ask(db, f"{visitor}-b")
    assert _counts(db) == {"account": 2}


@pytest.mark.parametrize(
    "reply", ["נרשמים בעמוד ההרשמה.", f"{NO_INFO}\n[[topic:0501234567]]"]
)
def test_an_answer_or_a_topic_off_the_list_counts_nothing(db, answer, visitor, reply):
    answer(reply)
    assert "topic" not in _ask(db, visitor)
    assert _counts(db) == {}


def test_a_question_about_a_business_is_the_business_s_not_the_site_s(
    db, answer, visitor
):
    producer = make_producer(db, name=f"מאפיית נושאים {uuid4().hex[:6]}")
    calls = answer(f"{NO_INFO}\n[[topic:parking]]")
    assert _ask(db, visitor, producer) == NO_INFO
    assert _counts(db) == {}
    owned = db.query(ProducerUnansweredTopicMonthly).filter_by(producer_id=producer.id)
    assert [(r.topic, r.asked) for r in owned] == [("parking", 1)]
    system = "\n".join(b["text"] for b in calls[0]["system"])
    assert topics.site_prompt(bags=False) not in system


def test_a_failed_write_never_costs_the_answer(db, answer, visitor, monkeypatch):
    answer(f"{NO_INFO}\n[[topic:account]]")
    # No month: the database itself refuses the row.
    monkeypatch.setattr(topics, "_month_back", lambda *a: None)
    assert _ask(db, visitor) == NO_INFO
    assert _counts(db) == {}  # and the session still works


def _row(db, topic, asked, month):
    db.add(Row(topic=topic, asked=asked, month=month))
    db.commit()


def test_three_months_are_summed_and_the_fourth_is_left_out(db):
    for month in (date(2027, 1, 1), date(2026, 12, 1), date(2026, 11, 1)):
        _row(db, "delivery", 1, month)
    _row(db, "delivery", 50, date(2026, 10, 1))
    assert topics.site_topics(db, date(2027, 1, 31)) == [
        {"topic": "delivery", "asked": 3}
    ]


def test_the_admin_sees_none_one_and_many_most_asked_first(client, db):
    admin = make_user(db, role="admin", email=f"a-{uuid4().hex[:8]}@example.com")
    month = israel_today().replace(day=1)

    def get():
        res = client.get("/admin/analytics", headers=auth_header(admin))
        assert res.status_code == 200, res.text
        return res.json()["assistant_misses"]

    assert get() == []
    _row(db, "other", 1, month)
    assert get() == [{"topic": "other", "asked": 1}]
    _row(db, "account", 4, month)
    _row(db, "retired_topic", 9, month)  # left the list: not shown
    assert get() == [{"topic": "account", "asked": 4}, {"topic": "other", "asked": 1}]
