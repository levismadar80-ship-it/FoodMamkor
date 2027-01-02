"""
Module:   test_joining_message_register
Purpose:  Plays joining_message_register.py against the app: every state of a
          business with every event, sixty days in which nobody answers, every
          route and job step. A new one, or a message that appeared or went
          missing, fails until the list says so (Refs MEH-4467).
Related:  test_admin_approval_transitions.py (one move in depth: the gates, the
          overrides) · test_order_message_register.py (the same for orders)
History:  MEH-4467 (creation)
"""

import ast
import re
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.routing import APIRoute

import app.services.auth_notifications as auth_notifications
import app.services.email as email_module
import conftest
from app.config import settings
from app.constants import MAX_PRODUCER_RESUBMISSIONS
from app.main import app
from app.models.models import Producer
from app.rate_limit import limiter
from app.services import admin_digest, changes_reminder, email_outbox
from app.services import owner_email_prefs as prefs
from app.services.email_log import EMAIL_KINDS
from app.services.onboarding_followup import send_due_followups
from app.services.admin_digest import _overdue_lines
from app.services.changes_reminder import send_changes_reminders
from app.services.pending_nudge import send_pending_nudges
from app.utils.clock import business_days_waiting, utc_now
from conftest import auth_header, make_submit_ready_producer, make_user
from tests import joining_message_register as register
from tests.joining_message_register import (
    ACCOUNT_ROUTES,
    APPROVED,
    ELSEWHERE,
    EVENTS,
    IN_THE_CODE,
    JOB_STEPS,
    ROUTES,
    SILENCE,
    STATES,
    WORDS,
    Gap,
    No,
    Played,
    Says,
)

BACKEND = Path(__file__).resolve().parents[1] / "backend/app"
WRITES = {"POST", "PUT", "PATCH", "DELETE"}
ADMIN_MAIL, ADMIN_PHONE, OWNER_PHONE = (
    "boss@seq.example.com",
    "0521111111",
    "+972501234567",
)
REASON = "חסרה תמונה ברורה"
# The modules a business joins through; `admin` holds other things as well.
MODULES = {
    "auth_register_producer",
    "producer_me_review",
    "producer_owner_invite",
    "producer_owner_invite_existing",
    "producer_claim",
    "producer_draft_preview",
    "producer_owner_detach",
    "producer_access_request",
    "producer_staff",
    "admin_draft_merge",
    "admin_owned_merge",
    "admin_decisions",
}


@pytest.fixture
def sent(monkeypatch):
    """Everything that leaves the app: [(address or phone, kind, words)]."""
    out: list[tuple[str, str, str]] = []

    def deliver(
        to, subject, body, html=None, reply_to=None, headers=None, kind=None, **_
    ):
        out.append((to, kind, f"{subject}\n{body}"))
        return "sent"

    def whatsapp(to, template, **_):
        out.append((to, template.name, ""))
        return True

    monkeypatch.setattr(email_module, "_deliver", deliver)
    monkeypatch.setattr(auth_notifications, "send_template", whatsapp)
    monkeypatch.setattr(limiter, "enabled", False)
    # Nobody signs in here, and hashing a password for every admin is slow.
    monkeypatch.setattr(conftest, "hash_password", lambda _: "x")
    for name, value in {
        "admin_email": ADMIN_MAIL,
        "admin_whatsapp_to": ADMIN_PHONE,
        "whatsapp_phone_number_id": "x",
        "whatsapp_access_token": "x",
    }.items():
        monkeypatch.setattr(settings, name, value)
    return out


def _business(db, state):
    status = "pending" if state == "changes" else state
    producer, owner = make_submit_ready_producer(
        db, status=status, name=f"Farm {state}"
    )
    producer.phone = OWNER_PHONE
    if state != "draft":
        producer.submitted_for_review_at = utc_now()
    if state == "changes":
        producer.requested_changes = "יש להעלות לפחות תמונה אחת"
        producer.changes_requested_at = utc_now()
    if state == "rejected":
        producer.rejection_reason = REASON
    db.commit()
    return producer, owner


def _state(db, producer_id):
    db.expire_all()
    p = db.get(Producer, producer_id)
    if p is None:
        return "gone"
    return "changes" if p.status == "pending" and p.requested_changes else p.status


def _call(client, db, route, producer, owner):
    """The route as the screen calls it, by whoever may."""
    verb, path = route.split(" ")
    ids = {"producer_id": producer.id, "user_id": owner.id}
    extra = {
        "approve": {"params": {"slug": "the-farm"}},
        "reject": {"json": {"reason": REASON}},
        "request-changes": {"json": {"feedback": "חסרה תמונה של המוצרים"}},
        "detach-owner": {
            "json": {
                "expected_owner_user_id": str(owner.id),
                "confirm_name": producer.name,
            }
        },
    }.get(path.rsplit("/", 1)[-1], {})
    who = make_user(db, role="admin") if path.startswith("/admin") else owner
    return client.request(verb, path.format(**ids), headers=auth_header(who), **extra)


ROUTE_OF = {
    row.event: route
    for route, row in {**ROUTES, **ACCOUNT_ROUTES}.items()
    if isinstance(row, Played)
}


def test_every_event_has_a_route_that_is_played():
    assert set(ROUTE_OF) == set(EVENTS)
    assert all(tuple(sorted(row)) == tuple(sorted(STATES)) for row in EVENTS.values())


@pytest.mark.parametrize("state", STATES)
@pytest.mark.parametrize("event", EVENTS)
def test_every_state_with_every_event(event, state, client, db, sent):
    producer, owner = _business(db, state)
    producer_id, address = producer.id, owner.email
    response = _call(client, db, ROUTE_OF[event], producer, owner)
    email_outbox.dispatch_due(db)
    to_owner = sorted(kind for to, kind, _ in sent if to in (address, OWNER_PHONE))
    to_admin = sorted(kind for to, kind, _ in sent if to in (ADMIN_MAIL, ADMIN_PHONE))
    assert len(to_owner) + len(to_admin) == len(sent), sent

    expected = EVENTS[event][state]
    if expected is None:
        assert response.status_code == 409, response.text
        assert (_state(db, producer_id), sent) == (state, [])
        return
    assert response.status_code < 300, response.text
    assert _state(db, producer_id) == expected.to
    assert to_owner == sorted(expected.owner), "the owner"
    assert to_admin == sorted(expected.admin), "the admin"


def _a_day_passes(db, producer_id):
    db.expire_all()
    p = db.get(Producer, producer_id)
    for column in Producer.__table__.columns:
        value = getattr(p, column.key, None)
        if isinstance(value, datetime):
            setattr(p, column.key, value - timedelta(days=1))
    db.commit()


@pytest.mark.parametrize("state", STATES)
def test_sixty_days_in_which_nobody_answers(state, db, sent):
    producer, owner = _business(db, state)
    if state == "draft":  # a draft that is ready gets «send it», not «complete it»
        assert SILENCE[state].owner[1] == "submit_nudge"
    if state in ("pending", "changes"):
        producer.images = []  # something is missing, so there is what to remind of
        db.commit()
    producer_id, address = producer.id, owner.email
    heard: dict[int, str] = {}
    admin_asked = False
    for day in range(61):
        sent.clear()
        send_due_followups(db)
        send_pending_nudges(db)
        send_changes_reminders(db)
        admin_digest.send_morning_digest(db)
        for to, kind, _ in sent:
            if to == address:
                heard[day] = kind
        admin_asked = any(to == ADMIN_MAIL and "Farm" in w for to, _, w in sent)
        _a_day_passes(db, producer_id)
    assert heard == SILENCE[state].owner
    assert admin_asked == SILENCE[state].admin_asked, "the admin on the last morning"


def _walk(routes):
    # The app holds each router whole; its routes are one level down.
    for route in routes:
        if hasattr(route, "original_router"):
            yield from _walk(route.original_router.routes)
        elif isinstance(route, APIRoute):
            yield route


def _routes():
    for route in _walk(app.routes):
        module = route.endpoint.__module__.rsplit(".", 1)[-1]
        business = module == "admin" and route.path.startswith("/admin/producers")
        if module in MODULES or business:
            yield from (f"{verb} {route.path}" for verb in route.methods & WRITES)


def test_every_route_a_business_joins_through_says_who_hears():
    assert sorted(ROUTES) == sorted(_routes())
    every = {f"{v} {r.path}" for r in _walk(app.routes) for v in r.methods}
    named = {k for k in ELSEWHERE if k.split(" ")[0] in WRITES | {"GET"}}
    assert named | set(ACCOUNT_ROUTES) <= every


def test_every_event_elsewhere_is_still_in_the_code():
    routes = {k for k in ELSEWHERE if k.split(" ")[0] in WRITES | {"GET"}}
    assert set(IN_THE_CODE) == set(ELSEWHERE) - routes
    lines = {
        file: {line.strip() for line in file.read_text(encoding="utf-8").splitlines()}
        for file in BACKEND.rglob("*.py")
    }
    stale = [
        f"{event}: no line starts with {start!r} in {files}"
        for event, (files, start) in IN_THE_CODE.items()
        if not any(
            line.startswith(start)
            for file, held in lines.items()
            if file.match(files)
            for line in held
        )
    ]
    assert stale == []


def _imported_by(path, function):
    """What a job imports, itself or through a `_run_…` step of its own file."""
    tree = ast.parse((BACKEND / path).read_text(encoding="utf-8"))
    functions = {n.name: n for n in tree.body if isinstance(n, ast.FunctionDef)}
    called = {
        node.func.id
        for node in ast.walk(functions[function])
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
    }
    steps = {name for name in called & set(functions) if name.startswith("_run_")}
    return {
        alias.name
        for name in {function} | steps
        for node in ast.walk(functions[name])
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
    }


def test_every_daily_step_is_on_the_list():
    steps = _imported_by("startup.py", "_run_followup_job") - {"SessionLocal"}
    lines = _imported_by("services/admin_digest.py", "send_morning_digest")
    assert steps | (lines - {"send_email_result"}) | {"overdue_lines"} == set(JOB_STEPS)


def test_every_message_on_the_list_exists():
    whatsapp = (BACKEND / "services/whatsapp_templates.py").read_text(encoding="utf-8")
    templates = set(re.findall(r'"([a-z_]+_v\d+)"', whatsapp))
    answers = [*ROUTES.values(), *ELSEWHERE.values()]
    named = {k for row in answers if isinstance(row, Says) for k in row.kinds}
    assert named <= set(EMAIL_KINDS) | templates


@pytest.mark.parametrize("kind", sorted(WORDS))
def test_the_message_says_what_happened_what_now_and_where(kind, client, db, sent):
    event, state = next(
        (event, state)
        for event, row in EVENTS.items()
        for state, move in row.items()
        if move and kind in move.owner and event != "the admin deletes the business"
    )
    producer, owner = _business(db, state)
    _call(client, db, ROUTE_OF[event], producer, owner)
    email_outbox.dispatch_due(db)
    text = next(words for _, sent_kind, words in sent if sent_kind == kind)
    assert [w for w in WORDS[kind] if w not in text] == []


def test_a_refusal_after_the_last_repeat_does_not_offer_one(client, db, sent):
    """What the email offers is what the dashboard then allows."""
    for used in (MAX_PRODUCER_RESUBMISSIONS - 1, MAX_PRODUCER_RESUBMISSIONS):
        sent.clear()
        producer, owner = _business(db, "pending")
        producer.resubmission_count = used
        db.commit()
        _call(client, db, ROUTE_OF["the admin rejects"], producer, owner)
        email_outbox.dispatch_due(db)
        again = client.post("/producers/me/request-review", headers=auth_header(owner))
        offered = "לשלוח שוב" in sent[0][2]
        assert (
            offered == (again.status_code == 200) == (used < MAX_PRODUCER_RESUBMISSIONS)
        )
        assert ("/contact" in sent[0][2]) != offered


def test_a_page_that_is_live_is_approved_again_in_silence(client, db, sent):
    producer, owner = _business(db, "pending")
    for _ in range(2):
        assert _call(
            client, db, ROUTE_OF["the admin approves"], producer, owner
        ).is_success
    email_outbox.dispatch_due(db)
    assert sorted(kind for _, kind, _ in sent) == list(APPROVED.owner)


def rows():
    """(where, answer) of everything the list has an answer for."""
    for event, states in EVENTS.items():
        for state, move in states.items():
            yield f"{event}: {state}", move and (move.gap or move)
    for state, silence in SILENCE.items():
        yield f"nobody answers: {state}", silence.gap or silence
    for name in ("ROUTES", "ELSEWHERE", "LINKS", "JOB_STEPS"):
        for where, row in getattr(register, name).items():
            yield where, getattr(row, "gap", None) or row


def test_a_gap_and_a_no_say_why():
    everything = list(rows())
    assert all(a.why.strip() for _, a in everything if isinstance(a, (Gap, No)))
    # `pytest -s -k say_why` prints the line to report: how many of how many.
    gaps = [(where, a) for where, a in everything if isinstance(a, Gap)]
    print(f"\n{len(everything) - len(gaps)} of {len(everything)} answered; missing:")
    for where, gap in gaps:
        print(f"  {where} -> {gap.who}: {gap.why}")


# --- a request for changes, until the owner answers it ------------------------


def _asked_for_changes(db, days_ago):
    producer, owner = _business(db, "changes")
    producer.changes_requested_at = utc_now() - timedelta(days=days_ago)
    db.commit()
    return producer, owner


@pytest.mark.parametrize(
    "days_ago, sends",
    [(2.9, 0), (3.1, 1), (9.9, 1), (10.1, 1), (16.9, 1), (17.1, 0), (90, 0)],
)
def test_the_reminder_of_changes_has_a_window(days_ago, sends, db, sent):
    """A request older than the feature is never reminded out of nowhere."""
    _asked_for_changes(db, days_ago)
    assert (send_changes_reminders(db), len(sent)) == (sends, sends)
    assert (send_changes_reminders(db), len(sent)) == (0, sends), "twice in a day"


def test_the_reminder_of_changes_says_what_and_where(db, sent):
    producer, owner = _asked_for_changes(db, 4)
    send_changes_reminders(db)
    [(to, kind, words)] = sent
    assert (to, kind) == (owner.email, "changes_reminder")
    subject, body = words.split("\n", 1)
    assert subject == f'הבקשה של "{producer.name}" מחכה לכמה פרטים'
    for part in (producer.requested_changes, "/producer/dashboard", "\"שליחה לבדיקה\""):
        assert part in body


def test_done_moves_the_turn_and_a_new_request_moves_it_back(client, db, sent):
    producer, owner = _asked_for_changes(db, 11)
    producer_id = producer.id

    def lines():
        return [line.rsplit(" ", 3)[0] for line in _overdue_lines(db, None)]

    named = f"{producer.name} ({producer.city or 'לא צוין'}),"

    def days(since):
        return business_days_waiting(utc_now() - timedelta(days=since))

    waits_for_us = f"בתי עסק שמחכים לאישור יותר מיומיים: {named}"
    waits_for_her = f"בתי עסק שביקשנו מהם תיקונים ועוד לא חזרו: {named}"
    producer.submitted_for_review_at = utc_now() - timedelta(days=20)
    db.commit()
    assert lines() == [waits_for_her]
    assert f" {days(11)} ימי עסקים" in _overdue_lines(db, None)[0]

    done = client.post("/producers/me/request-review", headers=auth_header(owner))
    assert done.is_success
    db.expire_all()
    sent.clear()
    assert (send_changes_reminders(db), sent) == (0, [])
    assert lines() == [waits_for_us]

    asked = _call(client, db, ROUTE_OF["the admin asks for changes"], producer, owner)
    assert asked.is_success
    for _ in range(4):
        _a_day_passes(db, producer_id)
    sent.clear()
    assert send_changes_reminders(db) == 1
    assert lines() == [waits_for_her]


def test_an_owner_who_stopped_the_tips_gets_no_reminder(db, sent):
    producer, _ = _asked_for_changes(db, 4)
    prefs.opt_out(producer, prefs.TIPS)
    db.commit()
    assert (send_changes_reminders(db), sent) == (0, [])


def test_the_late_first_reminder_is_not_followed_the_next_day(db, sent):
    producer, _ = _asked_for_changes(db, 9)
    producer_id = producer.id
    for _ in range(12):
        send_changes_reminders(db)
        _a_day_passes(db, producer_id)
    assert len(sent) == 1


def test_a_blocked_owner_gets_no_reminder(db, sent):
    _, owner = _asked_for_changes(db, 4)
    owner.is_blocked = True
    draft, draft_owner = _business(db, "draft")
    draft.created_at = utc_now() - timedelta(days=4)
    draft_owner.is_blocked = True
    db.commit()
    send_changes_reminders(db)
    send_pending_nudges(db)
    assert sent == []


def test_a_rest_day_holds_the_reminder_and_one_failure_does_not(db, sent, monkeypatch):
    _asked_for_changes(db, 4)
    producer, owner = make_submit_ready_producer(db, status="pending", name="Farm two")
    producer.requested_changes = "חסרה תמונה"
    producer.changes_requested_at = utc_now() - timedelta(days=4)
    db.commit()
    monkeypatch.setattr(prefs, "rest_day_today", lambda: True)
    assert (send_changes_reminders(db), sent) == (0, [])

    monkeypatch.setattr(prefs, "rest_day_today", lambda: False)
    build, calls = changes_reminder.build_changes_email, []

    def first_one_fails(name, feedback):
        calls.append(name)
        if len(calls) == 1:
            raise RuntimeError("boom")
        return build(name, feedback)

    monkeypatch.setattr(changes_reminder, "build_changes_email", first_one_fails)
    assert (send_changes_reminders(db), len(sent), len(calls)) == (1, 1, 2)


def test_the_reminder_counts_as_mail_of_that_day(db, sent):
    producer, _ = _asked_for_changes(db, 4)
    send_changes_reminders(db)
    db.refresh(producer)
    assert prefs.mailed_recently(producer)


def test_a_crash_of_the_reminders_does_not_stop_the_daily_job(db, monkeypatch):
    def crash(_db):
        raise RuntimeError("boom")

    reported = []
    monkeypatch.setattr(changes_reminder, "send_changes_reminders", crash)
    monkeypatch.setattr(
        changes_reminder,
        "capture_background_exception",
        lambda exc, task: reported.append((str(exc), task)),
    )
    changes_reminder.run_changes_reminders(db)
    assert reported == [("boom", "changes_reminder")]
