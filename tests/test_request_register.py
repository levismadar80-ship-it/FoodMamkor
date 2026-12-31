"""Every request that is sent to the site's team, against the code.

refs MEH-4467. The list is tests/request_register.py. It fails when somebody
adds a status that waits, a notice to the admin or a promise of an answer and
does not say who is reminded and what the sender is told.
"""

import ast
import json
import re
from pathlib import Path

import pytest
from fastapi.routing import APIRoute
from sqlalchemy import CheckConstraint, event

from app.database import Base
from app.main import app
from app.models import (
    ContactMessage,
    Experience,
    InboundMessage,
    OutreachLead,
    ProducerReview,
    Product,
    Report,
)
from app.models.catalog_sync import CatalogConnection
from app.models.models import (
    CategoryRequest,
    KashrutBadgeRequest,
    ProducerNameChangeRequest,
    ProducerRecipe,
)
from app.services import admin_waiting
from app.utils.clock import israel_today, utc_now
from tests.conftest import make_producer, make_user
from tests.request_register import (
    NOTICES,
    PROMISES,
    REQUESTS,
    WAITS_FOR_OTHERS,
    Gap,
    No,
)

ROOT = Path(__file__).resolve().parents[1]
QUEUE_STATS = [q.stat for q in admin_waiting.QUEUES]


def test_every_queue_belongs_to_a_request_and_back():
    named = {r.waits for r in REQUESTS.values() if isinstance(r.waits, str)}
    assert named == set(QUEUE_STATS)


def test_every_reason_is_written():
    cells = [c for r in REQUESTS.values() for c in (r.heard, r.yes, r.no, r.waits)] + [
        *NOTICES.values(),
        *PROMISES.values(),
    ]
    assert all(c.why.strip() for c in cells if isinstance(c, (No, Gap)))


def _routes(routes):
    for route in routes:
        inner = getattr(route, "original_router", None)
        if inner is not None:
            yield from _routes(inner.routes)
        elif isinstance(route, APIRoute):
            yield from (f"{m} {route.path}" for m in route.methods)


def test_every_request_has_a_real_route():
    real = set(_routes(app.routes))
    assert len(real) > 100, "the walk found almost nothing"
    assert {r.route for r in REQUESTS.values()} - real == set()


# --- a new notice to the admin -------------------------------------------------


def _is_admin_notice(call: ast.Call) -> bool:
    name = getattr(call.func, "id", getattr(call.func, "attr", ""))
    if name in {"defer", "defer_in"}:
        return ast.unparse(call.func) != "defer"
    if not name.startswith("send_email"):
        return False
    values = [*call.args, *(k.value for k in call.keywords)]
    return any(
        w in ast.unparse(v)
        for v in values
        for w in ("admin_email", "contact_email", "recipient")
    )


def _admin_notices() -> set[str]:
    found = set()
    for path in (ROOT / "backend/app").rglob("*.py"):
        for fn in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) and any(
                isinstance(n, ast.Call) and _is_admin_notice(n) for n in ast.walk(fn)
            ):
                found.add(f"{path.stem}.{fn.name}")
    return found


def test_every_notice_to_the_admin_is_listed():
    found = _admin_notices()
    assert found - set(NOTICES) == set(), (
        "a new notice to the admin. If a person waits for an answer, add the "
        "request to tests/request_register.py; if not, say so there"
    )
    assert set(NOTICES) - found == set(), "listed, and the code no longer sends it"
    assert {v for v in NOTICES.values() if isinstance(v, str)} <= set(REQUESTS)


# --- a new status that waits ---------------------------------------------------

_WAITING = {"pending", "open", "new", "waiting", "requested", "submitted"}


def _waiting_columns() -> set[str]:
    found = set()
    for table in Base.metadata.sorted_tables:
        checks = [
            str(c.sqltext) for c in table.constraints if isinstance(c, CheckConstraint)
        ]
        for col in table.columns:
            default = getattr(col.default, "arg", None)
            allowed = {
                v
                for ck in checks
                if re.match(rf"\s*\(?{col.name}\b", ck)
                for v in re.findall(r"'(\w+)'", ck)
            }
            if (
                "pending" in col.name
                or allowed & _WAITING
                or (isinstance(default, str) and default in _WAITING)
            ):
                found.add(f"{table.name}.{col.name}")
    return found


def test_every_status_that_waits_is_reminded_or_explained(db):
    seen: list[str] = []

    @event.listens_for(db.get_bind(), "before_cursor_execute")
    def record(_c, _cur, sql, *_):
        seen.append(sql)

    try:
        admin_waiting.queue_counts(db)
    finally:
        event.remove(db.get_bind(), "before_cursor_execute", record)
    read = set(re.findall(r"\b(\w+\.\w+)\b", "\n".join(seen)))

    waiting = _waiting_columns()
    assert waiting - read - set(WAITS_FOR_OTHERS) == set(), (
        "a column can say that something waits, and nothing reminds us. Add a "
        "queue to services/admin_waiting.py, or say who it waits for"
    )
    assert set(WAITS_FOR_OTHERS) - waiting == set(), "listed, and gone from the models"


# --- a new promise -------------------------------------------------------------

_PROMISE = re.compile(
    r"נחזור אליכם|נעדכן (?:אתכם|אחרי|במייל)|נענה|התשובה תופיע|נבדוק (?:תוך|את|אותו|ו)"
)
# The legal pages, the guides, page titles, and texts a business sends.
_NOT_OURS = re.compile(
    r"^(terms|privacy|guides|seo)\.|\.whats_new\.|\.wa_greeting\.|\.faq\."
)


def _strings(node, path=""):
    if isinstance(node, dict):
        for key, value in node.items():
            yield from _strings(value, f"{path}.{key}" if path else key)
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from _strings(value, f"{path}.{i}")
    elif isinstance(node, str):
        yield path, node


def test_every_promise_of_an_answer_belongs_to_a_request():
    messages = json.loads(
        (ROOT / "frontend/messages/he.json").read_text(encoding="utf-8")
    )
    found = {
        key
        for key, text in _strings(messages)
        if _PROMISE.search(text) and not _NOT_OURS.search(key)
    }
    assert found - set(PROMISES) == set(), (
        "a sentence promises an answer from us. Say in "
        "tests/request_register.py which request it is about"
    )
    assert set(PROMISES) - found == set(), "listed, and the sentence is gone"
    assert {v for v in PROMISES.values() if isinstance(v, str)} <= set(REQUESTS)


# --- each queue, with a real row -------------------------------------------------


def _add(db, row):
    db.add(row)
    db.commit()
    return row


def _set(db, row, **values):
    for key, value in values.items():
        setattr(row, key, value)
    db.commit()


def _owner(db, producer):
    user = make_user(db, role="producer")
    _set(db, user, producer_id=producer.id)
    return user


def _report(db, p):
    row = Report(producer_id=p.id, category="other", reason="x")
    return _add(db, row), {"status": "resolved"}


def _form(db, p):
    row = ContactMessage(
        name="", email="", message="x", source="wrong_info", producer_id=p.id
    )
    return _add(db, row), {"answered_at": utc_now()}


def _whatsapp(db, _p):
    row = InboundMessage(from_phone="972501234567", body="שאלה")
    return _add(db, row), {"human_replied": True}


def _kashrut(db, p):
    row = KashrutBadgeRequest(
        producer_id=p.id,
        badge_code="kosher",
    )
    return _add(db, row), {"status": "rejected"}


def _stamp(db, p):
    row = Product(producer_id=p.id, name="גבינה", packaging_stamp_status="pending")
    return _add(db, row), {"packaging_stamp_status": "approved"}


def _category(db, p):
    row = CategoryRequest(producer_id=p.id, requested_name="קטגוריה")
    return _add(db, row), {"status": "rejected"}


def _name(db, p):
    row = ProducerNameChangeRequest(
        producer_id=p.id, current_name=p.name, requested_name="שם חדש"
    )
    return _add(db, row), {"status": "rejected"}


def _testimonial(db, p):
    _set(db, p, testimonial_images=[{"id": "a", "status": "pending"}])
    return p, {"testimonial_images": [{"id": "a", "status": "approved"}]}


def _video(db, p):
    _set(
        db,
        p,
        video_pending_provider="youtube",
        video_pending_id="abc",
        video_pending_at=utc_now(),
    )
    return p, {
        "video_pending_provider": None,
        "video_pending_id": None,
        "video_pending_at": None,
    }


def _workshop(db, p):
    row = Experience(
        host_user_id=_owner(db, p).id,
        title="סדנה",
        description="סדנת לחם",
        event_date=israel_today(),
        status="pending",
    )
    return _add(db, row), {"status": "changes_requested"}


def _recipe(db, p):
    row = ProducerRecipe(
        producer_id=p.id,
        title="מתכון",
        ingredients="א" * 20,
        instructions="ב" * 20,
        moderation_status="pending",
    )
    return _add(db, row), {"moderation_status": "needs_revision"}


def _synced(db, p):
    con = _add(
        db,
        CatalogConnection(
            producer_id=p.id,
            kind="csv",
            source_url="",
            source_key="a",
            consent_at=utc_now(),
        ),
    )
    row = Product(
        producer_id=p.id,
        name="לחם",
        is_draft=True,
        connection_id=con.id,
        external_id="1",
    )
    return _add(db, row), {"is_draft": False}


def _hidden_review(db, p):
    row = ProducerReview(
        producer_id=p.id,
        user_id=make_user(db).id,
        stars=4,
        is_hidden=True,
        edited_after_hidden_at=utc_now(),
    )
    return _add(db, row), {"is_hidden": False}


def _own_page(db, _p):
    row = OutreachLead(name="עסק", source="self_request", status="new")
    return _add(db, row), {"status": "contacted"}


def _thanks(db, _p):
    user = make_user(db)
    _set(db, user, email_verified=True)
    row = OutreachLead(
        name="עסק",
        status="registered",
        suggested_by_email=user.email.upper(),
        suggester_wants_update=True,
    )
    return _add(db, row), {"suggester_thanked_at": utc_now()}


ROWS = {
    "open_reports": _report,
    "requests_awaiting_answer": _form,
    "whatsapp_awaiting_answer": _whatsapp,
    "pending_kashrut_requests": _kashrut,
    "pending_packaging_stamps": _stamp,
    "pending_category_requests": _category,
    "pending_name_change_requests": _name,
    "pending_testimonials": _testimonial,
    "pending_videos": _video,
    "experiences_awaiting_review": _workshop,
    "recipes_awaiting_review": _recipe,
    "synced_products_awaiting": _synced,
    "hidden_reviews_edited": _hidden_review,
    "own_page_requests": _own_page,
    "suggesters_to_thank": _thanks,
}


@pytest.mark.parametrize("stat", QUEUE_STATS)
def test_a_request_is_repeated_until_it_is_answered(db, stat):
    producer = make_producer(db)
    row, answered = ROWS[stat](db, producer)
    label = next(q.label for q in admin_waiting.QUEUES if q.stat == stat)

    assert admin_waiting.waiting_lines(db) == [f"עוד מחכים לתשובה: {label} (1)"]
    # Tomorrow it is still there: reading it does not mark it as told.
    assert admin_waiting.waiting_lines(db) != []

    _set(db, row, **answered)
    assert admin_waiting.waiting_lines(db) == []


@pytest.mark.parametrize(
    "stat", [q.stat for q in admin_waiting.QUEUES if q.real is not None]
)
def test_a_test_business_stays_out_of_the_mail(db, stat):
    producer = make_producer(db)
    ROWS[stat](db, producer)
    _set(db, producer, is_test=True)

    assert admin_waiting.waiting_lines(db) == []
    assert admin_waiting.queue_counts(db)[stat] == 1, "the admin still sees it"


def test_a_workshop_its_host_cancelled_is_not_repeated(db):
    row, _ = _workshop(db, make_producer(db))
    _set(db, row, is_active=False)

    assert admin_waiting.waiting_lines(db) == []
