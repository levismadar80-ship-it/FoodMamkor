"""
Module:   test_billing_register
Purpose:  Checks billing_register.py, the one list of what can happen to what a
          business owes, against the code. Every state of a month's bill is
          played with every event, through the real routes and the real daily
          job. Nothing can be added to billing (a route, a job step, an email, a
          status, a caller of the ledger) without a line on the list.
Related:  billing_register.py (the list, and how to add to it) ·
          _billing_steps.py (how a cell is played) ·
          test_billing_sequences.py (the same events in a random order)
History:  MEH-3180 (creation; Sapir 29/12/2026)
"""

import ast
import re
from pathlib import Path

import pytest
from fastapi.routing import APIRoute

from _billing_life import new_life
from _billing_steps import (
    CLOSED,
    EVENTS,
    MARCH,
    REMINDED,
    STATES,
    STOPPED,
    TOLD,
    CannotHappen,
    play,
)
from app import pricing
from app.main import app
from app.models.billing_accounts import STATEMENT_STATUSES
from app.services import billing_bills
from app.services.email_log import EMAIL_KINDS
from billing_register import (
    AROUND,
    CANNOT,
    CELLS,
    FROM_OUTSIDE,
    LETTERS,
    MONTH_JOB,
    NO_CALLER,
    NOT_WRITTEN,
    NOTICE_JOB,
    QUESTIONS,
    ROUTES,
    SILENT,
    STRIPE,
    TIMING,
    WAITING,
    Gap,
    No,
)

TESTS = Path(__file__).resolve().parent
APP = TESTS.parent / "backend" / "app"
WRITES = {"POST", "PUT", "PATCH", "DELETE"}


def _source(path):
    return ast.parse(path.read_text(encoding="utf-8"))


# ---------- every state with every event ----------


def _expected(state, event):
    if event in CANNOT[state]:
        return "cannot happen"
    same = CELLS[state]["nothing"]
    cell = CELLS[state].get(event, same)
    # Refused, and nothing else changed.
    return f"{cell} | {same}" if re.fullmatch(r"refused \w+", cell) else cell


@pytest.mark.parametrize("event", list(EVENTS))
@pytest.mark.parametrize("state", list(STATES))
def test_what_follows(db, client, monkeypatch, state, event):
    life = new_life(db, monkeypatch, client)
    try:
        happened = play(life, state, event)
    except CannotHappen:
        happened = "cannot happen"
    assert happened == _expected(state, event)


def test_the_list_names_only_states_and_events_that_exist():
    assert list(CELLS) == list(CANNOT) == list(STATES)
    for state in STATES:
        listed = [*CELLS[state], *CANNOT[state]]
        assert set(listed) <= set(EVENTS) and len(listed) == len(set(listed)), state


def test_every_status_of_a_month_is_played():
    played = {
        word
        for row in CELLS.values()
        for cell in row.values()
        for word in re.findall(r"^(?:refused \w+ \| )?([a-z_]+) \d", cell)
    }
    assert played | set(NOT_WRITTEN) == set(STATEMENT_STATUSES)


# ---------- nothing the code can do is missing from the list ----------


def _billing_routes():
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
        if "/billing/" in route.path or route.path.endswith("/billing")
        for verb in route.methods & WRITES
    }


def test_every_route_that_writes_is_on_the_list():
    assert sorted(ROUTES) == sorted(_billing_routes())
    assert {e for e in ROUTES.values() if isinstance(e, str)} <= set(EVENTS)


# What a job calls that is not a step of it.
_PLUMBING = {
    "is_rest_day",
    "israel_today",
    "SessionLocal",
    "capture_background_exception",
}


def _steps(module, job):
    """The names a job calls, in the order they are written."""
    body = next(
        node
        for node in _source(APP / "services" / f"{module}.py").body
        if isinstance(node, ast.FunctionDef) and node.name == job
    )
    calls = [
        node
        for stmt in body.body
        for node in ast.walk(stmt)
        if isinstance(node, ast.Call)
    ]
    calls.sort(key=lambda c: (c.func.lineno, c.func.col_offset))
    steps = []
    for call in calls:
        owner = call.func.value if isinstance(call.func, ast.Attribute) else None
        if isinstance(owner, ast.Name) and owner.id in ("db", "logger"):
            continue
        name = call.func.attr if owner is not None else call.func.id
        if name not in _PLUMBING and name not in steps:
            steps.append(name)
    return steps


@pytest.mark.parametrize(
    ("module", "job", "listed"),
    [
        ("billing_month", "run_billing_month_job", MONTH_JOB),
        ("billing_notice", "run_billing_notice_job", NOTICE_JOB),
    ],
)
def test_every_step_of_the_daily_jobs_is_on_the_list_in_its_order(module, job, listed):
    assert _steps(module, job) == list(listed)


def _uses():
    """{«module.function» of a billing service: the files that name it}."""
    modules = {p.stem for p in (APP / "services").glob("billing_*.py")}
    uses: dict[str, set[str]] = {}
    for path in APP.rglob("*.py"):
        tree = _source(path)
        imported = {
            alias.asname or alias.name: f"{node.module.rsplit('.', 1)[-1]}.{alias.name}"
            for node in ast.walk(tree)
            if isinstance(node, ast.ImportFrom)
            and (node.module or "").startswith("app.services.billing_")
            for alias in node.names
        }
        for node in ast.walk(tree):
            if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
                if node.value.id in modules:
                    uses.setdefault(f"{node.value.id}.{node.attr}", set()).add(
                        path.stem
                    )
            elif isinstance(node, ast.Name):
                name = imported.get(node.id)
                own = f"{path.stem}.{node.id}" if path.stem in modules else None
                for used in (name, own):
                    if used:
                        uses.setdefault(used, set()).add(path.stem)
    return uses


def _functions():
    return {
        f"{path.stem}.{node.name}"
        for path in (APP / "services").glob("billing_*.py")
        for node in _source(path).body
        if isinstance(node, ast.FunctionDef) and not node.name.startswith("_")
    }


def test_everything_the_site_tells_billing_is_on_the_list():
    uses = _uses()
    # The billing routes are on ROUTES already.
    outside = {
        name
        for name in _functions()
        if any(not user.startswith("billing") for user in uses.get(name, ()))
    }
    assert sorted(FROM_OUTSIDE) == sorted(outside)


def test_what_nothing_calls_is_on_the_list():
    assert sorted(NO_CALLER) == sorted(_functions() - set(_uses()))


# ---------- the emails ----------


def test_every_billing_email_is_read_and_has_its_four_answers():
    kinds = {kind for kind in EMAIL_KINDS if kind.startswith("billing_")}
    assert {kind for kind, _ in LETTERS} == kinds
    assert set(TIMING) == kinds
    assert all(set(says) == set(QUESTIONS) for says in LETTERS.values())


def _text(db, client, monkeypatch, kind, where):
    if isinstance(where, str):  # held word for word by test_meh4467_charged_letters.py
        kept = (TESTS / "fixtures" / "billing_letters.txt").read_text(encoding="utf-8")
        [text] = [
            letter.split("\n", 1)[1]
            for letter in ("\n\n" + kept).split("\n\n=== ")
            if letter.startswith(f"{where}\n")
        ]
        return text
    life = new_life(db, monkeypatch, client)
    play(life, *where)
    [text] = [
        f"{subject}\n{body}" for k, subject, body, _ in life.post.sent if k == kind
    ]
    return text


@pytest.mark.parametrize(("kind", "where"), list(LETTERS), ids=str)
def test_the_email_says_what_the_list_says(db, client, monkeypatch, kind, where):
    text = _text(db, client, monkeypatch, kind, where)
    for question, answer in LETTERS[kind, where].items():
        if isinstance(answer, str):
            assert answer in text, question
        elif isinstance(answer, Gap) and answer.words:
            assert answer.words not in text, f"{question}: closed, take it off the list"


def test_the_bill_has_no_words_yet():
    """Once it has, its rows in LETTERS say what it answers, and a cell of the
    table shows its text."""
    assert billing_bills.BILL_WORDS is None
    assert billing_bills.REMINDER_WORDS is None


def test_every_test_the_list_leans_on_exists():
    answers = [*AROUND.values(), *(t for row in TIMING.values() for t in row)]
    named = [answer for answer in answers if isinstance(answer, str)]
    for test in named:
        module, name = test.split("::")
        tests = {
            node.name
            for node in _source(TESTS / f"{module}.py").body
            if isinstance(node, ast.FunctionDef)
        }
        assert name in tests, test


def test_where_nobody_is_told_no_email_leaves():
    for state, event in SILENT:
        cell = CELLS[state][event]
        assert "=>" not in cell, f"{state}, {event}: closed, take it off the list"


# ---------- billing is off ----------


def test_as_shipped_nothing_is_sent_charged_or_stopped(db, client, monkeypatch):
    """The same month with the switches as they are on the site."""
    shipped = {
        name: getattr(pricing, name)
        for name in (
            "BILLING_NOTICES_OPEN",
            "PAYMENT_REQUESTS_OPEN",
            "DEBT_STOPS_ORDERS",
            "BILLING_PHASE",
            "LAUNCH_OVER_FROM",
            "CHARGING_FROM",
        )
    }
    life = new_life(db, monkeypatch, client)
    for name, value in shipped.items():
        monkeypatch.setattr(pricing, name, value)
    life.go(MARCH)
    life.book(1500, MARCH)
    for day in (TOLD, CLOSED, REMINDED, STOPPED):
        life.go(day)
        life.morning()
    assert (life.statements(), life.entries(), life.bills()) == ([], [], [])
    assert life.post.log == []
    assert not life.stopped()


# ---------- the line to report ----------


def open_gaps():
    """Every answer of the list, and why each one that is missing is missing."""
    said = {
        **{f"{kind}, {where}: {q}": a for (kind, where), says in LETTERS.items() for q, a in says.items()},
        **{
            f"{kind}: {q}": a
            for kind, row in TIMING.items()
            for q, a in zip(("leaves", "not when it should not", "on time", "stops"), row, strict=True)
        },
        **{f"nobody is told: {s}, {e}": a for (s, e), a in SILENT.items()},
        **{f"no answer: {what}": end for what, (_, end) in WAITING.items()},
        **AROUND,
        **{f"Stripe: {event}": a for event, a in STRIPE.items()},
        **NO_CALLER,
    }  # fmt: skip
    gaps = {where: a.why for where, a in said.items() if isinstance(a, Gap)}
    return said, gaps


def test_a_gap_and_a_no_say_why():
    said, gaps = open_gaps()
    assert all(a.why.strip() for a in said.values() if isinstance(a, No | Gap))
    kinds = {a for a in STRIPE.values() if isinstance(a, str)}
    assert kinds <= set(EMAIL_KINDS)
    cells = len(STATES) * len(EVENTS)
    # `pytest -s -k say_why` prints the lines to report.
    print(
        f"\n{cells} cells played; {len(said) - len(gaps)} of {len(said)} answered; missing:"
    )
    for where, why in gaps.items():
        print(f"  {where}: {why}")
