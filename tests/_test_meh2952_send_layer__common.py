"""Shared helpers, constants and fixtures of `tests/test_meh2952_send_layer.py`.

Moved here verbatim by the MEH-3540 mechanical split. Not collected by
pytest (no `test_` prefix); `tests/test_meh2952_send_layer.py` is the module pytest runs.
"""

from __future__ import annotations

import ast
import logging
from datetime import timedelta
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace

import pytest
import resend

from app.config import settings
from app.models.models import (
    ProducerLocation,
    ProducerRecipe,
    ProducerReview,
    ProducerWhatsAppClick,
    RescueOffer,
    RescueOrder,
)
from app.utils.clock import israel_today, utc_now
from app.services import email as email_module
from app.services import indexnow
from app.services import whatsapp as whatsapp_module
from app.services.whatsapp_templates import OtpCodeV1, ProducerApprovedV2
from tests.conftest import (
    SUBMIT_READY_IMAGE,
    auth_header,
    make_producer,
    make_submit_ready_producer,
    make_user,
)

from tests._test_meh2952_send_layer__pinned import (  # noqa: F401 -- the test files read the table from here
    AUTH,
    BUS,
    CON,
    NONE,
    OWN,
    PINNED,
)

REPO = Path(__file__).resolve().parents[1]
APP_DIR = REPO / "backend" / "app"

# Recipient domains here are deliberately NOT RFC 2606 reserved: send_email
# drops example.com / *.test before the API call (MEH-2550), which would make
# a "nothing sent" assertion pass for the wrong reason.
ADMIN_EMAIL = "ops@mehamakor-ops.co.il"
ADMIN_WA = "+972500000001"
OTP_NUMBER = "+972501112233"  # the recipient, and on the OTP test list
OTP_CODE = "246810"


# ---------------------------------------------------------------------------
# transport recorder
# ---------------------------------------------------------------------------


class _OkResp:
    status_code = 200

    def raise_for_status(self):
        return None

    def json(self):
        return {"messages": [{"id": "wamid.meh2952"}]}


@pytest.fixture
def transport(monkeypatch):
    """Configure both channels and record every call that reaches a transport."""
    box = SimpleNamespace(emails=[], whatsapp=[])

    monkeypatch.setattr(settings, "resend_api_key", "re_meh2952_test")
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", "PNID")
    monkeypatch.setattr(settings, "whatsapp_access_token", "TOKEN")
    monkeypatch.setattr(settings, "admin_email", ADMIN_EMAIL)
    monkeypatch.setattr(settings, "admin_whatsapp_to", ADMIN_WA)

    class _Emails:
        @staticmethod
        def send(params, options=None):  # options: the SDK's Idempotency-Key
            box.emails.append(params)

    monkeypatch.setattr(
        email_module, "configure_resend", lambda key: SimpleNamespace(Emails=_Emails)
    )

    monkeypatch.setattr(resend.Contacts, "get", lambda **_: {})
    monkeypatch.setattr(resend.Contacts, "remove", lambda **_: {})
    monkeypatch.setattr(indexnow, "_post", lambda batch: None)

    real_post = whatsapp_module.httpx.post

    def _post(url, *args, **kwargs):
        if "/messages" in str(url):
            box.whatsapp.append(kwargs.get("json"))
            return _OkResp()
        return real_post(url, *args, **kwargs)

    monkeypatch.setattr(whatsapp_module.httpx, "post", _post)
    return box


def _to(emails):
    return sorted(e["to"] for e in emails)


def _wa_to(messages):
    return sorted(m["to"] for m in messages)


# ---------------------------------------------------------------------------
# 2. production-profile guard (required by the product owner)
# ---------------------------------------------------------------------------


@pytest.fixture
def production(monkeypatch, transport):
    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.setattr(settings, "railway_environment", "production")
    monkeypatch.setattr(settings, "otp_test_numbers", OTP_NUMBER)
    monkeypatch.setattr(settings, "otp_test_code", OTP_CODE)
    return transport


def _approvable(db, *, is_test: bool, owner_email: str, phone: str):
    producer = make_producer(
        db,
        name="חוות בדיקה" if is_test else "חוות אמת",
        status="pending",
        images=[SUBMIT_READY_IMAGE],
        phone_verified=True,
    )
    producer.phone = phone
    producer.is_test = is_test
    owner = make_user(db, email=owner_email, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


# ---------------------------------------------------------------------------
# 3b. the cause is also the ACTING account (review follow-up)
# ---------------------------------------------------------------------------

REVIEW_BODY = "המוצרים מדהימים ואוהבת את השירות!"


def _real_business_with_owner(db, owner_email="owner@sample.co.il"):
    producer = make_producer(db, name="מאפיית השדה")
    producer.slug = "maafiyat-hasade"
    owner = make_user(db, email=owner_email, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


# ---------------------------------------------------------------------------
# 3c. a test row never logs at WARNING or above (Sentry captures ERROR)
# ---------------------------------------------------------------------------


def _loud(caplog):
    return [
        f"{r.name}: {r.getMessage()}"
        for r in caplog.records
        if r.levelno >= logging.WARNING and r.name.startswith("app.")
    ]


def _identity_match():
    import uuid

    from app.services.business_identity import IdentityMatch

    return IdentityMatch(uuid.uuid4(), "y", "draft", None, ["phone"])


def _notifier_calls():
    from app.services import auth_notifications as an
    from app.services import draft_merge_emails as dm

    return [
        ("registered", lambda tc: an.notify_producer_registered("x", "0521234567", tc)),
        (
            "approved",
            lambda tc: an.notify_producer_approved(
                "x", "0521234567", None, "id", test_cause=tc
            ),
        ),
        (
            "changes",
            lambda tc: an.notify_producer_changes_requested(
                "x", "0521234567", "תמונה", test_cause=tc
            ),
        ),
        ("new_recipe", lambda tc: an.notify_admin_new_recipe("x", "y", test_cause=tc)),
        (
            "resubmit",
            lambda tc: an.notify_admin_producer_resubmit("x", "c", test_cause=tc),
        ),
        (
            "claim_link_requested",
            lambda tc: an.notify_admin_claim_link_requested("x", "c", test_cause=tc),
        ),
        (
            "review_ready",
            lambda tc: an.notify_admin_producer_review_ready("x", "c", test_cause=tc),
        ),
        (
            "sensitive",
            lambda tc: an.notify_admin_producer_sensitive_edit(
                "x", ["phone"], test_cause=tc
            ),
        ),
        (
            "category",
            lambda tc: an.notify_admin_new_category_request("x", "y", test_cause=tc),
        ),
        (
            "new_producer",
            lambda tc: an.notify_admin_new_producer("x", "c", test_cause=tc),
        ),
        (
            "draft_twin",
            lambda tc: dm.notify_admin_draft_twin("x", "y", ["phone"], test_cause=tc),
        ),
        (
            "identity_matches",
            lambda tc: dm.notify_admin_identity_matches(
                "x", [_identity_match()], "signup", test_cause=tc
            ),
        ),
        (
            "draft_merged",
            lambda tc: dm.send_owner_draft_merged(
                "o@example.com", "x", "y", test_cause=tc
            ),
        ),
        (
            "other_owner_merged",
            lambda tc: dm.send_other_owner_merged(
                "o@example.com",
                "x",
                dm.MergedPage("y", "k***@example.com", True),
                test_cause=tc,
            ),
        ),
        (
            "keep_owner_merged",
            lambda tc: dm.send_keep_owner_merged(
                "o@example.com",
                "x",
                dm.MergedPage("y", "o***@example.com", False),
                test_cause=tc,
            ),
        ),
    ]


# ---------------------------------------------------------------------------
# 3d. scheduled owner messages exclude test businesses outright
# ---------------------------------------------------------------------------


@pytest.fixture
def digest_gates(monkeypatch):
    from app.services import rescue_digest as digest_module

    monkeypatch.setattr(settings, "rescue_bags_enabled", True, raising=False)
    monkeypatch.setattr(settings, "rescue_bags_cities", "חיפה", raising=False)
    monkeypatch.setattr(digest_module, "digest_enabled", lambda: True)


def _due_digest_offer(db, *, is_test: bool, phone: str):
    producer = make_producer(db, name="מאפיית הקודים", city="חיפה")
    producer.phone = phone
    producer.is_test = is_test
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    location = ProducerLocation(
        producer_id=producer.id,
        kind="branch",
        is_primary=True,
        city="חיפה",
        address="הנביאים 10",
        lat=32.7940,
        lng=34.9896,
        location_precision="exact",
    )
    db.add(location)
    db.commit()
    now = utc_now().replace(tzinfo=None)
    offer = RescueOffer(
        producer_location_id=location.id,
        date=israel_today(),
        qty_total=5,
        qty_left=3,
        price_agorot=1500,
        pickup_start=now - timedelta(minutes=10),
        pickup_end=now + timedelta(minutes=120),
        cancel_until=now - timedelta(minutes=11),
        status="active",
    )
    db.add(offer)
    db.commit()
    buyer = make_user(db, email=f"buyer-{phone[-4:]}@sample.co.il")
    db.add(
        RescueOrder(
            offer_id=offer.id,
            user_id=buyer.id,
            qty=1,
            pickup_code="0431",
            status="reserved",
        )
    )
    db.commit()
    db.refresh(offer)
    return offer


def _badged(db, *, is_test: bool, phone: str):
    producer = make_producer(db, name="חוות בדיקה" if is_test else "חוות אמת")
    producer.phone = phone
    producer.is_test = is_test
    producer.kashrut_badges = ["badatz"]
    producer.kashrut_expires_at = utc_now() + timedelta(days=5)
    db.commit()
    return producer


# ---------------------------------------------------------------------------
# 4. inventory guard
# ---------------------------------------------------------------------------

SEND_NAMES = frozenset(
    {
        "send_email",
        "send_text",
        "send_template",
        # MEH-3296: the outcome-returning twins the order outbox uses.
        "send_template_result",
        "send_email_result",
        "_send_email",
        # MEH-4467: one participant's letter, framed in her language.
        "_tell_participant",
        "_send_notification_email",
        # MEH-3535: queueing an email is sending it, later. Same flag rule.
        "enqueue_email",
        "_queue_mail",
    }
)
FLAG = "test_cause"


@dataclass(frozen=True)
class Site:
    file: str  # relative to backend/app
    func: str  # enclosing function, dotted for nesting; "<module>" at top level
    callee: str
    flag: ast.expr | None  # the test_cause= value, or None when absent
    line: int


def _callee_name(func: ast.expr, aliases: dict[str, str]) -> str | None:
    if isinstance(func, ast.Name):
        return aliases.get(func.id, func.id)
    if isinstance(func, ast.Attribute):
        return func.attr
    return None


def _flag(call: ast.Call) -> ast.expr | None:
    for kw in call.keywords:
        if kw.arg == FLAG:
            return kw.value
    return None


def _walk(tree: ast.Module):
    """Yield (enclosing function node or None, dotted name, call) for every Call."""

    def visit(node, stack):
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.FunctionDef | ast.AsyncFunctionDef):
                yield from visit(child, [*stack, child])
            else:
                if isinstance(child, ast.Call):
                    fn = stack[-1] if stack else None
                    name = ".".join(f.name for f in stack) or "<module>"
                    yield fn, name, child
                yield from visit(child, stack)

    yield from visit(tree, [])


def _aliases(tree: ast.Module) -> dict[str, str]:
    out = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            for a in node.names:
                if a.asname:
                    out[a.asname] = a.name
    return out


def collect_sites(source: str, rel: str) -> list[Site]:
    """Every send-layer call — and every send function passed as a VALUE.

    `background_tasks.add_task(send_email, ...)` never calls `send_email`
    syntactically, so a call-only walk cannot see it. A send name used as a
    positional argument of another call is recorded as a site with callee
    `<outer>(<send name>)`, e.g. `add_task(send_email)`, and its flag is the
    `test_cause=` of that outer call — the kwarg add_task forwards.
    """
    tree = ast.parse(source)
    aliases = _aliases(tree)
    sites = []
    for _fn, name, call in _walk(tree):
        callee = _callee_name(call.func, aliases)
        if callee in SEND_NAMES:
            sites.append(Site(rel, name, callee, _flag(call), call.lineno))
        for arg in call.args:
            if isinstance(arg, ast.Name | ast.Attribute):
                passed = _callee_name(arg, aliases)
                if passed in SEND_NAMES:
                    sites.append(
                        Site(rel, name, f"{callee}({passed})", _flag(call), call.lineno)
                    )
    return sites


def _is_param_passthrough(fn, call: ast.Call) -> bool:
    flag = _flag(call)
    if fn is None or not isinstance(flag, ast.Name) or flag.id != FLAG:
        return False
    params = [a.arg for a in fn.args.args + fn.args.kwonlyargs]
    return FLAG in params


def wrapper_violations(sources: dict[str, str]) -> list[str]:
    """Functions that forward their own `test_cause` param into a send are
    wrappers; every call to a wrapper — direct, or as the first argument of
    `add_task(...)` — must pass a non-constant `test_cause=`. Fixpoint, so a
    wrapper of a wrapper is held to the same rule. A wrapper whose callers all
    forgot the flag would otherwise pass the site check while sending."""
    parsed = {rel: ast.parse(src) for rel, src in sources.items()}
    aliases = {rel: _aliases(t) for rel, t in parsed.items()}
    # Each tree is walked once: the rounds below ran past the 60 s limit in CI.
    calls = {rel: list(_walk(t)) for rel, t in parsed.items()}
    # Only a call that hands on its own parameter can make its function a wrapper.
    handed_on = [
        (rel, fn, call)
        for rel, found in calls.items()
        for fn, _name, call in found
        if _is_param_passthrough(fn, call)
    ]
    wrappers: set[str] = set()

    def local_wrapper_names(fn) -> set[str]:
        # `notify = a_wrapper if x else b_wrapper; notify(..., test_cause=...)`
        # — a local name bound to a wrapper is a call to that wrapper.
        if fn is None:
            return set()
        out = set()
        for node in ast.walk(fn):
            if (
                isinstance(node, ast.Assign)
                and len(node.targets) == 1
                and isinstance(node.targets[0], ast.Name)
                and any(
                    isinstance(n, ast.Name) and n.id in wrappers | SEND_NAMES
                    for n in ast.walk(node.value)
                )
            ):
                out.add(node.targets[0].id)
        return out

    changed = True
    while changed:
        changed = False
        for rel, fn, call in handed_on:
            callee = _callee_name(call.func, aliases[rel])
            if fn.name not in wrappers and (
                callee in SEND_NAMES
                or callee in wrappers
                or callee in local_wrapper_names(fn)
            ):
                wrappers.add(fn.name)
                changed = True
    out = []
    for rel, found in calls.items():
        for _fn, name, call in found:
            callee = _callee_name(call.func, aliases[rel])
            first = _callee_name(call.args[0], aliases[rel]) if call.args else None
            if callee in wrappers:
                target = callee
            elif callee == "add_task" and first in wrappers:
                target = first
            else:
                continue
            if target in SEND_NAMES:
                continue  # held by the site check instead
            flag = _flag(call)
            if flag is None or isinstance(flag, ast.Constant):
                out.append(f"{rel}:{call.lineno} {name} → {target} without {FLAG}=")
    return sorted(out)


def site_violations(sites: list[Site], pinned: dict) -> list[str]:
    out = []
    counts = Counter((s.file, s.func, s.callee) for s in sites)
    for key in sorted(set(counts) | set(pinned)):
        if key not in pinned:
            out.append(f"NEW send site, not pinned: {key} ×{counts[key]}")
            continue
        n, group, _why = pinned[key]
        if counts.get(key, 0) != n:
            out.append(f"site count changed: {key} pinned {n}, found {counts[key]}")
    for s in sites:
        entry = pinned.get((s.file, s.func, s.callee))
        if entry is None:
            continue
        group = entry[1]
        if group == "none":
            if s.flag is not None:
                out.append(
                    f"{s.file}:{s.line} {s.func} is group none but passes {FLAG}="
                )
        elif s.flag is None:
            out.append(f"{s.file}:{s.line} {s.func} → {s.callee} has no {FLAG}=")
        elif isinstance(s.flag, ast.Constant):
            out.append(
                f"{s.file}:{s.line} {s.func} → {s.callee} passes a constant "
                f"{FLAG}={s.flag.value!r}"
            )
    return out


def _app_sources() -> dict[str, str]:
    return {
        str(p.relative_to(APP_DIR)): p.read_text(encoding="utf-8")
        for p in sorted(APP_DIR.rglob("*.py"))
    }
