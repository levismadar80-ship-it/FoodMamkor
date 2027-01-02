"""
Module:   test_booking_message_register
Purpose:  Checks booking_message_register.py against the code: no route, daily
          job or kind of message about a sign-up, a surprise bag, a group buy
          or the delivery waiting list can be added without a line that says
          who hears of it, and every message is composed by the site's own
          sender and read for the words that answer each question.
Related:  test_booking_message_matrix.py (every event, played against a person
          in every status) · test_order_message_register.py (the orders' twin)
History:  MEH-4467 (creation)
"""

import inspect
from types import SimpleNamespace

import pytest
from fastapi.routing import APIRoute

from app.main import app
from app.services import booking_still_true, email
from app.startup import register_scheduler_jobs
from tests import booking_message_texts as texts
from tests.booking_message_matrix_answers import HEARD
from tests.booking_message_register import (
    BY_HAND,
    JOBS,
    MESSAGES,
    QUESTIONS,
    ROUTES,
    Gap,
    No,
    Played,
)

DELIVER = inspect.signature(email._deliver)  # read before a test replaces it
WRITES = {"POST", "PUT", "PATCH", "DELETE"}
# A write route with one of these in its path is about a booking.
ABOUT = ("registration", "event", "experience", "group-buys", "rescue", "waitlist")
# Kinds that go to people of these four areas and have no check of their own,
# because what they say stays true.
STAYS_TRUE = {
    "registration_cancelled",
    "registration_dropped",
    "signup_cancel_confirmed",
    "rescue_cancelled",
    "rescue_released",
    "prepay_refund",
    "group_buy_cancelled",
    "group_buy_expired",
    "group_buy_left",
    "group_buy_waitlist_closed",
    "group_buy_closed_business",
    "group_buy_final_price_business",
    "pickup_updated",
    "page_hidden",
}


def _routes():
    def walk(routes):
        # The app holds each router whole; its routes are one level down.
        for route in routes:
            if hasattr(route, "original_router"):
                yield from walk(route.original_router.routes)
            elif isinstance(route, APIRoute):
                yield route

    return {
        f"{verb} {route.path}"
        for route in walk(app.routes)
        for verb in route.methods & WRITES
        if any(word in route.path for word in ABOUT) and "upload" not in route.path
    }


def test_every_route_that_changes_a_booking_says_who_hears():
    assert sorted(ROUTES) == sorted(_routes())


def test_every_daily_job_on_the_list_runs():
    ids = []
    scheduler = SimpleNamespace(add_job=lambda *_a, id=None, **_k: ids.append(id))
    register_scheduler_jobs(scheduler)
    ours = {
        i for i in ids if any(w in i for w in ("registration", "group_buy", "waitlist"))
    }
    assert ours == set(JOBS)


def test_what_the_list_says_was_played_was_played():
    named = [
        e
        for r in (*ROUTES.values(), *JOBS.values())
        if isinstance(r, Played)
        for e in r.events
    ]
    for event in named:
        area, _, what = event.partition(": ")
        assert what in HEARD[area], event


def _composed(monkeypatch, name):
    """[(kind, subject and text)] of what the site's own sender hands over."""
    out = []

    def deliver(*args, **kwargs):
        got = DELIVER.bind(*args, **kwargs).arguments
        out.append((got.get("kind"), f"{got['subject']}\n{got['body']}"))
        return "sent"

    monkeypatch.setattr(email, "_deliver", deliver)
    getattr(texts, name)()
    return out


def _all_texts():
    return {
        name
        for name, f in inspect.getmembers(texts, inspect.isfunction)
        if f.__module__ == texts.__name__ and not name.startswith("_")
    }


def test_every_message_is_read_and_answers_every_question(monkeypatch):
    assert _all_texts() == set(MESSAGES)
    for name, says in MESSAGES.items():
        assert set(says) == set(QUESTIONS), name
    composed = {kind for name in MESSAGES for kind, _ in _composed(monkeypatch, name)}
    assert composed == set(booking_still_true.CHECKS) | STAYS_TRUE


def test_everybody_who_hears_reads_a_message_that_is_on_the_list(monkeypatch):
    composed = {kind for name in MESSAGES for kind, _ in _composed(monkeypatch, name)}
    heard = {
        k
        for rows in HEARD.values()
        for r in rows.values()
        for ks in r.heard.values()
        for k in ks
    }
    # Not about one booking: a whole account blocked, a business or its
    # workshop turned down.
    assert heard - composed == {
        "blocked_orders_customer",
        "blocked_orders_business",
        "producer_rejected",
        "experience_taken_down",
    }


@pytest.mark.parametrize("name", sorted(MESSAGES))
def test_the_message_says_what_the_list_says(monkeypatch, name):
    composed = _composed(monkeypatch, name)
    assert composed, "nothing is sent"
    text = composed[0][1]
    wrong = []
    for question, answer in MESSAGES[name].items():
        if isinstance(answer, str) and answer not in text:
            wrong.append(f"{question}: \"{answer}\" is not in the message")
        if isinstance(answer, Gap) and answer.words in text:
            wrong.append(f"{question}: the gap is closed, take it off the list")
    assert not wrong, f"{name}\n" + "\n".join(wrong) + f"\n---\n{text}"


def test_say_why():
    """`pytest -s -k say_why` prints the line to report."""
    cells = [
        *((f"{n}: {q}", a) for n, says in MESSAGES.items() for q, a in says.items()),
        *ROUTES.items(),
        *BY_HAND.items(),
    ]
    gaps = [(where, a.why) for where, a in cells if isinstance(a, Gap)]
    assert all(a.why.strip() for _, a in cells if isinstance(a, No | Gap))
    print(f"\n{len(cells) - len(gaps)} of {len(cells)} answered; missing:")
    for where, why in gaps:
        print(f"  {where}: {why}")
