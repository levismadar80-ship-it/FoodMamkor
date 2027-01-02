"""MEH-3404 — the log of sent emails: the row each send writes, whether it
arrived, who may see it, and «שליחה חוזרת».

Resend is stubbed at its SDK; the rows, the queries and the guards are real.
"""

from __future__ import annotations

import ast
import json
import uuid
from datetime import timedelta
from pathlib import Path

import pytest
import resend

import app.services.email as email_module
from app.config import settings
from app.database import SessionLocal
from app.models.email_events import EmailEvent, EmailLog
from app.services import email_log, outbound_guard, retention_purge
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "backend" / "app"
OWNER = "owner@farm.co.il"


@pytest.fixture
def outbox(monkeypatch):
    """Resend stand-in, in production mode: keeps what was sent, gives it back."""
    sent: dict[str, dict] = {}

    def send(params):
        email_id = str(uuid.uuid4())
        sent[email_id] = params
        return {"id": email_id}

    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.setattr(resend.Emails, "send", staticmethod(send))
    # A deleted account also leaves the newsletter list.
    monkeypatch.setattr(resend.Contacts, "get", lambda **_: {})
    monkeypatch.setattr(resend.Contacts, "remove", lambda **_: {})
    monkeypatch.setattr(
        resend.Emails,
        "get",
        staticmethod(lambda i: {**sent[i], "id": i, "to": [sent[i]["to"]]}),
    )
    return sent


@pytest.fixture
def admin_headers(db):
    return auth_header(make_user(db, email="admin@mehamakor.co.il", role="admin"))


def _rows(db):
    db.expire_all()
    return db.query(EmailLog).order_by(EmailLog.created_at).all()


def _send(to=OWNER, kind="order_received", subject="הזמנה חדשה מרונית"):
    return email_module.send_email_result(to, subject, "גוף המייל", kind=kind)


def _event(db, row, event_type):
    db.add(
        EmailEvent(
            svix_id=uuid.uuid4().hex,
            event_type=event_type,
            kind=row.kind,
            resend_email_id=row.resend_email_id,
        )
    )
    db.commit()


def _list(client, headers, **params):
    r = client.get("/admin/emails", params=params, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["items"]


# --- the row ---------------------------------------------------------------


def test_a_sent_email_writes_one_row_without_address_or_words(db, outbox):
    user = make_user(db, email=OWNER)
    assert _send(to="Owner@Farm.co.il") == "sent"
    [row] = _rows(db)
    assert (row.kind, row.outcome, row.user_id) == ("order_received", "sent", user.id)
    assert row.resend_email_id in outbox
    stored = " ".join(str(getattr(row, c.name)) for c in EmailLog.__table__.columns)
    assert "owner@" not in stored.lower()
    assert "רונית" not in stored and "גוף" not in stored


def test_a_failed_send_keeps_the_error_class_only(db, outbox, monkeypatch):
    def boom(params):
        raise RuntimeError(f"rejected {params['to']}")

    monkeypatch.setattr(resend.Emails, "send", staticmethod(boom))
    assert _send() == "failed"
    [row] = _rows(db)
    assert (row.outcome, row.error, row.resend_email_id) == (
        "failed",
        "RuntimeError",
        None,
    )


def test_outside_production_the_row_names_the_real_recipient(db, outbox, monkeypatch):
    monkeypatch.setattr(outbound_guard, "is_production", lambda: False)
    monkeypatch.setattr(settings, "admin_email", "admin@mehamakor.co.il")
    assert _send() == "sent"
    [row] = _rows(db)
    assert row.outcome == "redirected"
    assert row.recipient_hash == email_log.address_hash(OWNER)


def test_an_email_nobody_was_meant_to_get_writes_nothing(db, outbox):
    email_module.send_email(OWNER, "s", "b", test_cause=True, kind="welcome")
    email_module.send_email("a@example.com", "s", "b", kind="welcome")
    assert _rows(db) == []


def test_a_log_that_cannot_be_written_does_not_cost_the_email(outbox, monkeypatch):
    def down():
        raise RuntimeError("db down")

    monkeypatch.setattr("app.database.SessionLocal", down)
    assert _send() == "sent"
    assert len(outbox) == 1


def test_a_send_inside_a_transaction_holding_the_user_row_does_not_hang(db, outbox):
    """The insert's FK would wait on the caller's own lock: it gives up instead."""
    user = make_user(db, email=OWNER)
    with SessionLocal() as holder:
        holder.query(type(user)).filter_by(id=user.id).with_for_update().one()
        assert _send() == "sent"
        holder.rollback()


# --- the list --------------------------------------------------------------


@pytest.mark.parametrize(
    "events,status",
    [
        ([], "sent"),
        (["email.delivery_delayed"], "delayed"),
        (["email.delivered", "email.delivery_delayed"], "delivered"),
        (["email.clicked"], "delivered"),
        (["email.delivered", "email.bounced"], "bounced"),
        (["email.suppressed"], "bounced"),
        (["email.failed"], "failed"),
        (["email.delivered", "email.complained"], "complained"),
    ],
)
def test_status_comes_from_what_resend_reported(  # noqa: PLR0913
    client, db, outbox, admin_headers, events, status
):
    _send()
    [row] = _rows(db)
    for event_type in events:
        _event(db, row, event_type)
    [item] = _list(client, admin_headers)
    assert item["status"] == status


def test_problem_filter_keeps_only_emails_with_a_problem(
    client, db, outbox, admin_headers, monkeypatch
):
    _send(kind="welcome")
    _send(kind="order_confirmed")
    fine, bounced = _rows(db)
    _event(db, fine, "email.delivered")
    _event(db, bounced, "email.bounced")
    monkeypatch.setattr(
        resend.Emails, "send", staticmethod(lambda p: (_ for _ in ()).throw(OSError()))
    )
    _send(kind="prepay_refund")
    kinds = {i["kind"] for i in _list(client, admin_headers, status="problem")}
    assert kinds == {"order_confirmed", "prepay_refund"}


def test_search_by_address_and_by_business(client, db, outbox, admin_headers):
    user = make_user(db, email=OWNER)
    producer = make_producer(db, name="משק 100% טבעי")
    user.producer_id = producer.id
    db.commit()
    _send()
    _send(to="other@farm.co.il")
    [by_address] = _list(client, admin_headers, q=" OWNER@farm.co.il ")
    assert by_address["recipient"] == OWNER
    assert by_address["business_name"] == "משק 100% טבעי"
    assert len(_list(client, admin_headers, q="100%")) == 1
    assert _list(client, admin_headers, q="200%") == []
    # an address with no account shows its domain only
    [stranger] = _list(client, admin_headers, q="other@farm.co.il")
    assert stranger["recipient"] == "***@farm.co.il"


def test_an_address_changed_since_is_not_shown_as_the_recipient(
    client, db, outbox, admin_headers
):
    user = make_user(db, email=OWNER)
    _send()
    user.email = "new@farm.co.il"
    db.commit()
    [item] = _list(client, admin_headers)
    assert item["recipient"] == "***@farm.co.il"


def test_pages_do_not_repeat_or_skip_rows_of_the_same_moment(
    client, db, outbox, admin_headers
):
    for _ in range(5):
        _send()
    moment = utc_now()
    db.query(EmailLog).update({EmailLog.created_at: moment})
    db.commit()
    seen, cursor = [], {}
    while page := _list(client, admin_headers, limit=2, **cursor):
        seen += [i["id"] for i in page]
        cursor = {"before": page[-1]["created_at"], "before_id": page[-1]["id"]}
    assert len(seen) == len(set(seen)) == 5


def test_only_an_admin_sees_the_log_or_sends_again(client, db, outbox):
    user = make_user(db, email=OWNER)
    _send()
    [row] = _rows(db)
    headers = auth_header(user)
    path = f"/admin/emails/{row.id}/resend"
    assert client.get("/admin/emails").status_code == 401
    assert client.get("/admin/emails", headers=headers).status_code == 403
    assert client.post(path).status_code == 401
    assert client.post(path, headers=headers).status_code == 403
    assert len(outbox) == 1


# --- send again ------------------------------------------------------------


def _resend(client, headers, log_id):
    return client.post(f"/admin/emails/{log_id}/resend", headers=headers)


def _sent_earlier(db):
    """The rows, moved out of the window in which nothing is sent again."""
    rows = _rows(db)
    for row in rows:
        row.created_at -= email_log.RESEND_COOLDOWN + timedelta(minutes=1)
    db.commit()
    return rows


def _refused(response, code):
    assert (response.status_code, response.json()["detail"]["code"]) == (409, code)


def test_send_again_sends_the_same_email_once(client, db, outbox, admin_headers):
    _send()
    [row] = _sent_earlier(db)
    assert _resend(client, admin_headers, row.id).status_code == 204
    first, second = outbox.values()
    for part in ("to", "subject", "text", "html", "tags"):
        assert second[part] == first[part]
    # the second copy is its own row, and the original says when it was resent
    original, copy = _rows(db)
    assert original.resent_at is not None and copy.resent_at is None

    again = _resend(client, admin_headers, row.id)
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "email_log_just_resent"
    # nor does a press on the fresh copy send a third
    _refused(_resend(client, admin_headers, copy.id), "email_log_just_resent")
    assert len(outbox) == 2


def test_send_again_works_once_the_cooldown_passed(client, db, outbox, admin_headers):
    _send()
    [row] = _sent_earlier(db)
    row.resent_at = utc_now() - email_log.RESEND_COOLDOWN - timedelta(seconds=1)
    db.commit()
    assert _resend(client, admin_headers, row.id).status_code == 204


def test_a_security_email_is_never_sent_again(client, db, outbox, admin_headers):
    _send(kind="password_reset")
    [row] = _sent_earlier(db)
    [item] = _list(client, admin_headers)
    assert item["can_resend"] is False
    r = _resend(client, admin_headers, row.id)
    assert (r.status_code, r.json()["detail"]["code"]) == (
        409,
        "email_log_not_resendable",
    )
    assert len(outbox) == 1


def test_customer_details_go_again_only_to_who_still_runs_that_business(
    client, db, outbox, admin_headers
):
    producer = make_producer(db, name="משק")
    owner = make_user(db, email=OWNER, role="producer")
    owner.producer_id = producer.id
    db.commit()
    _send(kind="order_new_order")
    [row] = _sent_earlier(db)
    assert _list(client, admin_headers)[0]["can_resend"] is True

    # detached, then running another business: neither gets the customer's details
    other = make_producer(db, name="מאפייה")
    for producer_id in (None, other.id):
        owner.producer_id = producer_id
        db.commit()
        assert _list(client, admin_headers)[0]["can_resend"] is False
        _refused(_resend(client, admin_headers, row.id), "email_log_not_resendable")
    assert len(outbox) == 1


def test_a_copy_to_an_extra_address_is_never_sent_again(
    client, db, outbox, admin_headers
):
    """It may have been removed, paused or unsubscribed since."""
    _send(to="partner@farm.co.il", kind="order_copy")
    [row] = _sent_earlier(db)
    _refused(_resend(client, admin_headers, row.id), "email_log_not_resendable")


def test_a_spam_complaint_stops_that_email(client, db, outbox, admin_headers):
    _send()
    [row] = _sent_earlier(db)
    _event(db, row, "email.complained")
    _refused(_resend(client, admin_headers, row.id), "email_log_not_resendable")
    assert len(outbox) == 1


def test_an_email_resend_no_longer_has_gives_the_claim_back(
    client, db, outbox, admin_headers, monkeypatch
):
    _send()
    [row] = _sent_earlier(db)

    def gone(_):
        raise RuntimeError("not found")

    monkeypatch.setattr(resend.Emails, "get", staticmethod(gone))
    _refused(_resend(client, admin_headers, row.id), "email_log_unreadable")
    [row] = _rows(db)
    assert row.resent_at is None


def test_a_resend_that_fails_can_be_pressed_again(
    client, db, outbox, admin_headers, monkeypatch
):
    _send()
    [row] = _sent_earlier(db)

    def refuse(_):
        raise RuntimeError("down")

    with monkeypatch.context() as down:
        down.setattr(resend.Emails, "send", staticmethod(refuse))
        _refused(_resend(client, admin_headers, row.id), "email_log_resend_failed")
    assert _resend(client, admin_headers, row.id).status_code == 204


def test_an_email_the_business_can_stop_is_never_sent_again():
    from app.services.owner_email_prefs import CATALOG

    assert [k for k in CATALOG if email_log.EMAIL_KINDS[k]] == []


def test_send_again_of_a_missing_row_is_404(client, admin_headers):
    assert _resend(client, admin_headers, uuid.uuid4()).status_code == 404


# --- how long it is kept ----------------------------------------------------


def test_rows_go_after_30_days(db, outbox):
    _send(kind="welcome")
    _send(kind="prepay_refund")
    old, _ = _rows(db)
    old.created_at = utc_now() - timedelta(days=31)
    db.commit()
    result = retention_purge.run_purge(db)
    assert result.email_log_deleted == 1
    assert [r.kind for r in _rows(db)] == ["prepay_refund"]


def test_rows_go_with_the_account(client, db, outbox):
    _send()  # before the account exists: found by the address fingerprint
    user = make_user(db, email=OWNER)
    _send()
    _send(to="other@farm.co.il")
    headers = auth_header(user)
    r = client.request(
        "POST", "/auth/me/delete", headers=headers, json={"password": "Zx7Yp9Mq2Lr4"}
    )
    assert r.status_code == 200, r.text
    # nor does the goodbye email leave a row behind
    assert "account_deleted" in {p["tags"][0]["value"] for p in outbox.values()}
    [left] = _rows(db)
    assert left.recipient_hash == email_log.address_hash("other@farm.co.il")


# --- every email has a name -------------------------------------------------

_SENDERS = {"send_email", "send_email_result", "_send_email"}


def _calls():
    """(where, kind expression or None) of every send in the app. A wrapper
    that forwards **opts is judged by its own callers."""
    for path in sorted(APP.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            name = getattr(node.func, "attr", getattr(node.func, "id", ""))
            if name == "add_task" and node.args:
                first = node.args[0]
                name = getattr(first, "attr", getattr(first, "id", ""))
            if name not in _SENDERS or any(k.arg is None for k in node.keywords):
                continue
            kind = next((k.value for k in node.keywords if k.arg == "kind"), None)
            yield f"{path.relative_to(ROOT)}:{node.lineno}", kind


def test_every_send_in_the_code_names_its_kind():
    calls = list(_calls())
    assert len(calls) > 80, "the scan found too few sends to mean anything"
    assert [where for where, kind in calls if kind is None] == []
    unknown = [
        (where, kind.value)
        for where, kind in calls
        if isinstance(kind, ast.Constant) and kind.value not in email_log.EMAIL_KINDS
    ]
    assert unknown == []


def test_kinds_built_at_runtime_are_listed():
    from app.services.signup_writes import _COMPOSERS
    from app.services import (
        admin_digest,
        billing_bills,
        billing_month,
        billing_notice,
        billing_report,
        billing_unmarked_orders,
        cart_reminder,
        change_notices,
        document_expiry_email,
        email_outbox,
        holiday_campaigns,
        onboarding_followup,
        owner_tomorrow_email,
        product_order_outbox,
        rescue_reminders,
        staff_invite_expiry,
    )

    built = {
        *change_notices.KINDS,
        staff_invite_expiry.KIND,
        *_COMPOSERS,
        *(f"onboarding_{step}" for step, *_ in onboarding_followup._FOLLOWUP_STEPS),
        *(
            f"order_{k}"
            for k, row in product_order_outbox.KINDS.items()
            if row.to_business
        ),
        admin_digest.DIGEST_KIND,
        cart_reminder.EMAIL_KIND,
        document_expiry_email.KIND,
        holiday_campaigns.EMAIL_KIND,
        owner_tomorrow_email.KIND,
        rescue_reminders.REMINDER_KIND,
        rescue_reminders.EVENING_REMINDER_KIND,
        billing_notice.KIND_NOTICE,
        billing_notice.KIND_REMINDER,
        billing_notice.KIND_TRACK,
        billing_notice.KIND_STOPPED,
        billing_month.KIND_SUMMARY,
        billing_report.KIND_ANSWER,
        billing_bills.KIND_BILL,
        billing_bills.KIND_REMINDER,
        billing_unmarked_orders.KIND,
        email_outbox.LAST_MONTH_KIND,
    }
    assert built - set(email_log.EMAIL_KINDS) == set()


def test_order_email_kinds_are_listed():
    """_mail(to, subject, body, test, "<kind>"): the two order outboxes. A buyer's
    email goes through _buyer_mail(order, to, texts, test, "<kind>") (MEH-4467)."""
    found = set()
    for name in ("product_order_outbox", "order_destination_outbox"):
        tree = ast.parse((APP / "services" / f"{name}.py").read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Call)
                and getattr(node.func, "id", getattr(node.func, "attr", ""))
                in ("_mail", "_buyer_mail")
                and isinstance(node.args[4], ast.Constant)
            ):
                found.add((name, node.args[4].value))
    assert {k for _, k in found} - set(email_log.EMAIL_KINDS) == set()
    # An extra address may have been removed or unsubscribed since.
    assert {k for n, k in found if n == "order_destination_outbox"} == {
        "order_copy",
        "order_sample",
    }
    assert len(found) >= 7


def test_outbox_kinds_are_listed():
    """enqueue_email(db, "<kind>", …): the kinds that wait in email_outbox."""
    found = set()
    for path in APP.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (
                isinstance(node, ast.Call)
                and getattr(node.func, "id", getattr(node.func, "attr", ""))
                in {"enqueue_email", "_send_notification_email"}
                and len(node.args) > 1
                and isinstance(node.args[1], ast.Constant)
            ):
                found.add(node.args[1].value)
    assert len(found) >= 8
    assert found - set(email_log.EMAIL_KINDS) == set()


@pytest.mark.parametrize("locale", ["he", "en"])
def test_every_kind_has_a_name_on_the_screen(locale):
    messages = json.loads(
        (ROOT / "frontend" / "messages" / f"{locale}.json").read_text(encoding="utf-8")
    )
    names = messages["admin"]["emails"]["kinds"]
    assert set(names) - {"other"} == set(email_log.EMAIL_KINDS)


# Kinds the admin may send again that hold no customer's name, phone or address:
# to the person themselves, to the admin, or about the business alone. Read the
# email before adding a kind here; one with a customer's details goes in
# CUSTOMER_DETAIL_KINDS instead (MEH-4467).
_WITHOUT_CUSTOMER_DETAILS = frozenset(
    {
        "welcome",
        "submission_received",
        "producer_approved",
        "producer_changes_requested",
        "producer_rejected",
        "page_merged",
        "category_request_answered",
        "reply_removed",
        "owner_detach",
        "recipe_approved",
        "recipe_changes",
        "recipe_rejected",
        "experience_approved",
        "experience_changes",
        "experience_rejected",
        "kashrut_approved",
        "kashrut_rejected",
        "video_approved",
        "video_rejected",
        "certificate_approved",
        "certificate_rejected",
        "supervisor_approved",
        "supervisor_rejected",
        "stamp_approved",
        "stamp_rejected",
        "post_removed",
        "review_reply",
        "brand_post_live",
        "brand_post_failed",
        "whatsapp_template_alert",
        "order_received",
        "order_confirmed",
        "order_closed",
        "order_no_show",
        "order_items_removed",
        "order_repeat_skipped_buyer",
        "order_repeat_stopped_buyer",
        "blocked_orders_customer",
        "rescue_no_show",
        "group_buy_join_confirmed",
        "group_buy_goal_reached",
        "group_buy_closed_business",
        "group_buy_cancelled",
        "group_buy_expired",
        "group_buy_final_price",
        "group_buy_allergens_changed",
        "group_buy_no_show",
        "visitor_confirmation",
        "waitlist_confirmation",
        "registration_dropped",
        "rescue_released",
        "signup_cancel_confirmed",
        "group_buy_left",
        "group_buy_waitlist_closed",
        "group_buy_final_price_business",
        "suggester_thanks",
        "contact_message",
        "admin_report",
        "admin_new_business",
        "admin_business_ready",
        "admin_business_resubmitted",
        "admin_sensitive_edit",
        "admin_claim_link_request",
        "admin_shop_request",
        "admin_shop_connected",
    }
)


def test_every_kind_sent_again_is_sorted_by_customer_details():
    """A resend of an email with a customer's details is checked against the
    account it goes to (_can_resend). A new kind left out of both lists would
    go again to an address that no longer runs the business."""
    again = {kind for kind, ok in email_log.EMAIL_KINDS.items() if ok}
    both = email_log.CUSTOMER_DETAIL_KINDS & _WITHOUT_CUSTOMER_DETAILS
    assert not both, f"on both lists: {sorted(both)}"
    unsorted = again - email_log.CUSTOMER_DETAIL_KINDS - _WITHOUT_CUSTOMER_DETAILS
    assert not unsorted, f"read these emails and sort them: {sorted(unsorted)}"
    assert email_log.CUSTOMER_DETAIL_KINDS <= set(email_log.EMAIL_KINDS)
    assert _WITHOUT_CUSTOMER_DETAILS <= again
