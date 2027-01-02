"""MEH-4467: an email that waited in the queue is checked again before it goes
out (app/services/email_still_true.py).

Each case plays the real thing: the email is written by the site's own code,
its first send fails, something happens, and the queue gets another turn.
"""

from datetime import timedelta

import pytest
from app.models import DeliveryArea
from app.models.email_outbox import EmailOutbox
from app.models.models import (
    DeliveryWaitlistEntry,
    GroupBuy,
    GroupBuyCommit,
    GroupBuyWaitlist,
    Registration,
    RescueOrder,
    User,
)
from app.services import (
    delivery_waitlist,
    email,
    email_outbox,
    email_still_true,
    group_buy_notifications,
    registration_reminders,
    registration_waitlist,
    rescue_reminders,
)
from app.services.email_log import EMAIL_KINDS
from app.services.group_buy_pickup_text import pickup_lines
from app.utils.clock import israel_today, utc_now

from tests.conftest import auth_header, make_submit_ready_producer, make_user
from tests.test_email_quota_wait import DOWN, QUOTA, resend  # noqa: F401 — a fixture
from tests.test_meh3227_delist_cascade import _business, _event, _signup
from tests.test_meh3610_group_buy_bag_parity import _make_group_buy, _producer_user
from tests.test_meh4019_by_arrangement import _join as _interest
from tests.test_meh4019_by_arrangement import _put, _s, _workshop
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401, F811 — fixtures

HER = "her@gmail.com"

# Every email kind that has no check, and why. A new kind fails the test below
# until it gets a check in email_still_true.CHECKS or a line here.
NO_CHECK = {
    "a fact that stays true": """
        registration_cancelled registration_dropped rescue_cancelled prepay_refund
        group_buy_cancelled group_buy_expired group_buy_closed_business welcome
        page_merged owner_detach review_reply suggester_thanks contact_message
        brand_post_live brand_post_failed access_request blocked_orders_customer
        blocked_orders_business order_repeat_skipped_business
        order_repeat_skipped_buyer order_repeat_stopped_business
        order_repeat_stopped_buyer rescue_released signup_cancel_confirmed
        group_buy_left group_buy_waitlist_closed
        group_buy_final_price_business category_request_answered post_removed
        reply_removed staff_news staff_invite_expired order_copies_stopped
        billing_report_answer""",
    "says what changed in a pickup, half an hour late at most": "pickup_updated",
    "a secret or an account notice; never waits in the queue": """
        verify_email password_reset password_changed passkey_changed email_changed
        duplicate_signup account_deleted admin_app_connected staff_invite
        owner_invite owner_invite_code order_destination_verify
        delivery_host_confirm newsletter_confirm""",
    "a mailing or a nudge; never waits in the queue": """
        holiday_hours page_freshness pending_nudge submit_nudge changes_reminder
        weekly_summary
        onboarding_2 onboarding_3 onboarding_4 onboarding_5 review_new
        review_request cart_reminder newsletter_welcome campaign order_sample
        name_change_approved name_change_rejected registration_review_request
        workshop_below_minimum""",
    "an order's message: product_order_news.still_relevant": """
        order_new_order order_copy order_business_reminder order_buyer_cancelled
        order_buyer_cant_come order_change_accepted order_buyer_thanks
        order_expired order_change_unanswered order_change order_received
        order_confirmed order_ready order_closed order_no_show
        order_items_removed order_late order_edited order_shipped
        order_change_asked order_answered""",
    "true on its day only: email_outbox.SAME_DAY_KINDS": "owner_orders_tomorrow",
    "to the admin": """
        admin_report admin_new_business admin_business_ready
        admin_business_resubmitted admin_sensitive_edit admin_claim_link_request
        admin_shop_connected admin_shop_request
        admin_ops_alert admin_stale_pages admin_digest whatsapp_template_alert""",
    "not decided yet: a late one can still contradict what happened since": """
        owner_document_expiry recipe_approved recipe_changes recipe_rejected
        experience_approved experience_changes experience_rejected
        kashrut_approved kashrut_rejected video_approved video_rejected
        slot_freed back_in_stock experience_taken_down kashrut_removed
        certificate_approved certificate_rejected certificate_removed
        stamp_approved stamp_rejected supervisor_approved supervisor_rejected
        supervisor_removed testimonial_decided verified_given verified_removed
        video_removed review_visibility staff_access""",
    "not decided yet, and billing is off: decide before it is switched on": """
        billing_bill billing_bill_reminder billing_last_month billing_month
        billing_notice billing_notice_reminder billing_stopped billing_track
        billing_unmarked_orders""",
}


def test_every_kind_has_a_check_or_a_reason():
    listed = [kind for kinds in NO_CHECK.values() for kind in kinds.split()]
    assert len(listed) == len(set(listed)), "a kind is listed twice"
    both = set(listed) & set(email_still_true.CHECKS)
    assert not both, f"has a check, so it needs no reason: {both}"
    assert set(listed) | set(email_still_true.CHECKS) == set(EMAIL_KINDS)


# ---------- the queue and the check ----------


@pytest.fixture()
def out(monkeypatch, resend):  # noqa: F811 — the fixture
    """[(kind, text)] of what really left, in order. `resend["answers"]` first."""
    left = []
    real = email._call_resend

    def call(client, params):
        answer = real(client, params)
        left.append((params["tags"][0]["value"], params["text"]))
        return answer

    monkeypatch.setattr(email, "_call_resend", call)
    return left


def _later(db, **after):
    """The queue's next turn; twice, for an email queued by the first."""
    db.expire_all()
    now = utc_now() + timedelta(**(after or {"minutes": 3}))
    email_outbox.dispatch_due(db, now=now)
    email_outbox.dispatch_due(db, now=now)
    return [
        (r.kind, r.last_error)
        for r in db.query(EmailOutbox).filter(EmailOutbox.outcome == "skipped")
    ]


def _kinds(out):
    return [kind for kind, _ in out]


def _site_event(db, **over):
    producer, owner = _business(db)
    event = _event(db, producer, **over)
    event.registration_method = "site_form"
    db.commit()
    return event, owner


def _sign_up(client, event, email_address=HER, **more):
    body = {
        "name": "דנה כהן",
        "phone": "0501234567",
        "email": email_address,
        "party_size": 1,
        "consent": True,
    }
    r = client.post(f"/events/{event.id}/registrations", json=body | more)
    assert r.status_code == 201, r.text


def _quota_day(db, resend):  # noqa: F811
    """Everything queued now meets the quota and waits."""
    db.expire_all()
    for _ in range(db.query(EmailOutbox).filter_by(outcome="pending").count()):
        resend["answers"] = [QUOTA]
        email_outbox.dispatch_due(db, now=utc_now() + timedelta(seconds=5), limit=1)


def test_a_check_that_breaks_never_costs_the_email(db, resend, out, monkeypatch):  # noqa: F811
    def broken(db, _row, _now):
        db.execute(email_outbox.EmailOutbox.__table__.select().where("nonsense"))

    safety = "group_buy_allergens_changed"
    for kind in ("visitor_confirmation", safety):
        monkeypatch.setitem(email_still_true.CHECKS, kind, broken)
        email_outbox.enqueue_email(db, kind, HER, "נושא", "גוף")
    db.commit()
    _later(db)
    # The check gets a second chance to answer; what is about her safety does
    # not wait for it.
    assert _kinds(out) == [safety]
    _later(db, minutes=6)
    assert _kinds(out) == [safety, "visitor_confirmation"]


def test_a_check_that_answers_the_second_time_is_obeyed(db, resend, out, monkeypatch):  # noqa: F811
    answers = [ValueError("a blip"), False]

    def check(_db, _row, _now):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setitem(email_still_true.CHECKS, "visitor_confirmation", check)
    email_outbox.enqueue_email(db, "visitor_confirmation", HER, "נושא", "גוף")
    db.commit()
    _later(db)
    assert _later(db, minutes=6) == [("visitor_confirmation", "not_relevant")]
    assert _kinds(out) == []


@pytest.mark.parametrize("kind", sorted(email_still_true.CHECKS))
def test_an_email_queued_before_the_column_goes_out(db, resend, out, kind):  # noqa: F811
    email_outbox.enqueue_email(db, kind, HER, "נושא", "גוף")
    db.commit()
    _later(db)
    assert _kinds(out) == [kind]


@pytest.mark.parametrize("kind", sorted(email_still_true.CHECKS))
def test_the_cause_was_deleted(db, resend, out, kind):  # noqa: F811
    causes = ("registration", "rescue_order", "group_buy", "group_buy_commit")
    for what in (*causes, "delivery_waitlist", "producer", "order"):
        about = f"{what}:00000000-0000-4000-8000-000000000000"
        email_outbox.enqueue_email(db, kind, HER, "נושא", "גוף", about=about)
    db.commit()
    _later(db)
    dropped = _later(db, minutes=6)  # a check that raised is asked once more
    if kind == "page_hidden":  # «your page was removed» is true of a deleted one
        assert not dropped and len(out) == 7
        return
    # One cause is this kind's own; about any other the check raises, and the
    # email goes out (test_a_check_that_breaks_never_costs_the_email).
    assert dropped == [(kind, "not_relevant")]


# ---------- sign-ups ----------


def test_she_cancelled_before_her_confirmation_left(client, db, resend, out):  # noqa: F811
    event, _ = _site_event(db)
    _sign_up(client, event)
    _quota_day(db, resend)
    token = db.query(Registration).one().cancel_token
    assert client.post(f"/registrations/{token}/cancel").status_code == 200
    dropped = _later(db, hours=2)
    assert _kinds(out) == ["registration_cancelled", "signup_cancel_confirmed"]
    assert sorted(dropped) == [
        ("owner_new_registration", "not_relevant"),
        ("visitor_confirmation", "not_relevant"),
    ]


def test_nothing_happened_and_both_leave(client, db, resend, out):  # noqa: F811
    event, _ = _site_event(db)
    _sign_up(client, event)
    _quota_day(db, resend)
    assert _later(db, hours=2) == []
    assert sorted(_kinds(out)) == ["owner_new_registration", "visitor_confirmation"]


@pytest.mark.parametrize(
    "edit",
    [
        {"event_date": 20},
        {"event_time": "21:45"},
        {"location": "הברוש 9"},
        {"location": "הרצל 1"},
    ],
    ids=["date", "hour", "place", "place, the start of the old one"],
)
def test_the_event_moved_before_her_confirmation_left(client, db, resend, out, edit):  # noqa: F811
    if "event_date" in edit:  # days from the day the test runs
        edit = {"event_date": (israel_today() + timedelta(days=20)).isoformat()}
    event, owner = _site_event(db, location="הרצל 12")
    _sign_up(client, event)
    _quota_day(db, resend)
    r = client.put(f"/events/{event.id}", json=edit, headers=auth_header(owner))
    assert r.status_code == 200, r.text
    told = _kinds(out)
    assert told in (["registration_moved"], ["registration_updated"])
    _later(db, hours=2)
    # Her confirmation follows with what is true now; the old fact never does.
    [text] = [text for kind, text in out if kind == "visitor_confirmation"]
    new = str(next(iter(edit.values())))
    new = (
        f"{israel_today() + timedelta(days=20):%d.%m.%Y}"
        if "event_date" in edit
        else new
    )
    assert f"{new}\n" in text or f"{new}, " in text
    assert "הרצל 12" not in text or "location" not in edit


def _edit(client, event, owner, **edit):
    r = client.put(f"/events/{event.id}", json=edit, headers=auth_header(owner))
    assert r.status_code == 200, r.text


@pytest.mark.parametrize("why", [DOWN, QUOTA], ids=["outage", "quota"])
def test_a_second_change_does_not_cost_her_the_first(client, db, resend, out, why):  # noqa: F811
    """The second email names only what the second edit changed."""
    event, owner = _site_event(db, location="הרצל 12")
    _signup(db, event, HER)
    day = israel_today() + timedelta(days=20)
    resend["answers"] = [why]
    _edit(client, event, owner, event_date=day.isoformat())
    _edit(client, event, owner, location="הברוש 9")
    _later(db, hours=2)
    texts = dict(out)
    assert set(texts) == {"registration_moved", "registration_updated"}
    assert f"{day:%d.%m.%Y}" in texts["registration_moved"]
    assert "הברוש 9" in texts["registration_moved"]
    assert "הרצל 12" not in texts["registration_moved"]


def test_both_parts_of_the_email_are_put_right(client, db, resend, out):  # noqa: F811
    event, owner = _site_event(db, location="הרצל 12")
    _sign_up(client, event)
    _edit(client, event, owner, location='בית "הברוש" 9')
    db.expire_all()
    row = db.query(EmailOutbox).filter_by(kind="visitor_confirmation").one()
    assert email_still_true.still_true(db, row, utc_now())
    for part, place in (
        (row.body, 'בית "הברוש" 9'),
        (row.html, "בית &quot;הברוש&quot; 9"),
    ):
        assert place in part and "הרצל 12" not in part


def test_she_changed_her_language_meanwhile(client, db, resend, out):  # noqa: F811
    event, owner = _site_event(db, location="הרצל 12")
    _sign_up(client, event)
    db.query(Registration).one().buyer_locale = "en"
    _edit(client, event, owner, location="הברוש 9")
    _later(db)
    [text] = [text for kind, text in out if kind == "visitor_confirmation"]
    assert "הברוש 9" in text and "הרצל 12" not in text


@pytest.mark.parametrize("edit", ["date", "place"])
def test_tomorrow_is_said_only_of_tomorrow(client, db, resend, out, edit):  # noqa: F811
    producer, owner = _business(db)
    event = _event(db, producer, days=1)
    _signup(db, event, HER)
    resend["answers"] = [DOWN]
    assert registration_reminders.send_registration_reminders(db) == 1
    if edit == "date":
        event.event_date += timedelta(days=9)
    else:
        event.location = "הברוש 9"
    db.commit()
    _later(db)
    assert _kinds(out) == ([] if edit == "date" else ["registration_reminder"])
    assert edit == "date" or "הברוש 9" in out[0][1]


def test_the_reminder_after_she_cancelled(db, resend, out):  # noqa: F811
    producer, _ = _business(db)
    reg = _signup(db, _event(db, producer, days=1), HER)
    resend["answers"] = [DOWN]
    assert registration_reminders.send_registration_reminders(db) == 1
    reg.status = "cancelled"
    db.commit()
    assert _later(db) == [("registration_reminder", "not_relevant")]
    assert out == []


@pytest.mark.parametrize("taken", [True, False])
def test_the_offered_place_was_taken(client, db, resend, out, taken):  # noqa: F811
    event, _ = _site_event(db, max_participants=1)
    waiting = _signup(db, event, HER)
    waiting.status = "waitlisted"
    db.commit()
    offers = registration_waitlist.offer_open_places(db, event)
    db.commit()
    assert len(offers) == 1
    resend["answers"] = [DOWN]
    to, message, url, test_cause = offers[0]
    registration_waitlist.send_waitlist_offer(to, message, url, test_cause=test_cause)
    if taken:
        _signup(db, event, "other@gmail.com")
    _later(db)
    assert _kinds(out) == ([] if taken else ["waitlist_offer"])


def test_a_date_that_closed_gives_her_the_next_one(client, db, resend, out):  # noqa: F811
    host, ex = _workshop(db)
    assert _interest(client, ex, HER).status_code == 201
    _later(db)
    out.clear()
    first, second = (israel_today() + timedelta(days=d) for d in (9, 16))
    r = _put(client, host, ex, sessions=[_s(first)])
    assert r.status_code == 200, r.text
    _quota_day(db, resend)
    r = _put(client, host, ex, sessions=[_s(second)])
    assert r.status_code == 200, r.text
    _later(db, hours=2)
    assert _kinds(out) == ["interest_date_opened"]
    assert f"{second:%d.%m.%Y}" in out[0][1]


# ---------- surprise bags ----------


@pytest.mark.parametrize("cancels", [True, False])
def test_the_pickup_code_after_a_cancel(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    resend,  # noqa: F811
    out,
    cancels,
):
    offer = _seed_offer(db, shop["location"])
    user = make_user(db, email=HER)
    db.commit()
    resend["answers"] = [DOWN, DOWN]
    r = client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(user),
    )
    assert r.status_code == 201, r.text
    order = db.query(RescueOrder).one()
    if cancels:
        r = client.post(f"/rescue/orders/{order.id}/cancel", headers=auth_header(user))
        assert r.status_code == 200, r.text
    _later(db)
    late = {"rescue_reserved"} & set(_kinds(out))
    assert late == (set() if cancels else {"rescue_reserved"})
    assert "rescue_business" not in _kinds(out) or not cancels


def test_the_bag_reminder_after_the_pickup_ended(db, shop, resend, out):  # noqa: F811
    offer = _seed_offer(db, shop["location"])
    user = make_user(db, email=HER)
    order = RescueOrder(offer_id=offer.id, user_id=user.id, qty=1, pickup_code="1234")
    db.add(order)
    db.commit()
    rescue_reminders._queue(
        db, "rescue_reminder", [order], utc_now(), "BAG_TODAY_SUBJECT"
    )
    offer.pickup_start = utc_now() - timedelta(hours=1)
    offer.pickup_end = utc_now() + timedelta(minutes=1)
    db.commit()
    assert _later(db) == [("rescue_reminder", "not_relevant")]


# ---------- group buys ----------


@pytest.fixture()
def group(db):
    producer, _ = _producer_user(db, email="gb-owner@gmail.com")
    gb = _make_group_buy(
        db, producer, status="funded", deadline=utc_now() + timedelta(days=3)
    )
    gb.pickup_starts_at = utc_now() + timedelta(days=5)
    gb.pickup_ends_at = gb.pickup_starts_at + timedelta(hours=3)
    user = make_user(db, email=HER)
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=1))
    db.commit()
    return gb


def _tell_goal(gb):
    window = pickup_lines(gb.pickup_starts_at, gb.pickup_ends_at, None, None)
    group_buy_notifications.notify_participant_funded(
        HER, str(gb.title), "מאפייה", str(gb.id), "", pickup=window
    )


def _leave(db, gb):
    db.query(GroupBuyCommit).delete()


def _below(db, gb):
    db.get(GroupBuy, gb.id).status = "open"


def _move_pickup(db, gb):
    gb = db.get(GroupBuy, gb.id)
    gb.pickup_starts_at += timedelta(days=1)
    gb.pickup_ends_at += timedelta(days=1)


@pytest.mark.parametrize("happened", [None, _leave, _below, _move_pickup])
def test_the_group_reached_its_goal(db, group, resend, out, happened):  # noqa: F811
    resend["answers"] = [QUOTA]
    _tell_goal(group)
    if happened:
        happened(db, group)
    db.commit()
    _later(db, hours=2)
    # A pickup that moved is corrected: that the group goes ahead is still news.
    goes = happened in (None, _move_pickup)
    assert _kinds(out) == (["group_buy_goal_reached"] if goes else [])
    if goes:
        gb = db.get(GroupBuy, group.id)
        now = pickup_lines(gb.pickup_starts_at, gb.pickup_ends_at, None, None)
        # Up to the hours, which are marked left to right as they leave.
        assert str(now).splitlines()[0].rpartition(", ")[0] in out[0][1]


def test_changed_allergens_reach_a_new_address(db, group, resend, out):  # noqa: F811
    about = f"group_buy:{group.id}"
    kind = "group_buy_allergens_changed"
    email_outbox.enqueue_email(db, kind, HER, "נושא", "גוף", about=about)
    db.query(User).filter_by(email=HER).one().email = "her.new@gmail.com"
    db.commit()
    _later(db)
    assert _kinds(out) == [kind]


@pytest.mark.parametrize("full", [True, False])
def test_a_freed_place_in_a_group(db, group, resend, out, full):  # noqa: F811
    member = db.query(GroupBuyCommit).one()
    db.add(GroupBuyWaitlist(group_buy_id=group.id, user_id=member.user_id))
    group.max_participants = 1 if full else 2
    db.commit()
    resend["answers"] = [DOWN]
    group_buy_notifications.send_waitlist_place(HER, str(group.title), str(group.id))
    _later(db)
    assert _kinds(out) == ([] if full else ["group_buy_waitlist_place"])


# ---------- the delivery waiting list ----------


@pytest.mark.parametrize("happened", ["nothing", "she left", "town closed"])
def test_the_business_delivers_to_her_town(db, resend, out, happened):  # noqa: F811
    producer, _ = _business(db)
    area = DeliveryArea(producer_id=producer.id, city="חיפה")
    db.add(area)
    producer.offers_delivery = True
    delivery_waitlist.add_entry(db, producer, email=HER, city="חיפה", user=None)
    db.commit()
    resend["answers"] = [DOWN]
    delivery_waitlist.notify_cities(db, producer.id, ["חיפה"])
    assert out == [] and db.query(EmailOutbox).count() == 1
    if happened == "she left":
        db.query(DeliveryWaitlistEntry).delete()
    if happened == "town closed":
        db.delete(db.merge(area))
    db.commit()
    _later(db)
    assert _kinds(out) == (["delivery_city_opened"] if happened == "nothing" else [])
    if happened == "town closed":
        # She is told once: the once is still hers when the town is back.
        db.add(DeliveryArea(producer_id=producer.id, city="חיפה"))
        db.commit()
        delivery_waitlist.notify_reached(db)
        assert _kinds(out) == ["delivery_city_opened"]


# ---------- a business's page ----------


@pytest.fixture()
def decide(client, db, monkeypatch):
    """The admin decides about one business through the real routes."""
    monkeypatch.setattr(
        "app.routers.admin_decisions.notify_producer_approved", lambda *a, **k: True
    )
    monkeypatch.setattr(
        "app.routers.admin_decisions.notify_producer_changes_requested",
        lambda *a, **k: True,
    )
    producer, owner = make_submit_ready_producer(db, status="pending")
    admin = make_user(db, role="admin")

    def act(action, by=None, **sent):
        url = f"/admin/producers/{producer.id}/{action}" if by is None else action
        r = client.post(url, headers=auth_header(by or admin), **sent)
        assert r.status_code == 200, r.text

    act.owner = owner
    return act


REFUSE = ("reject", {"json": {"reason": "חסרה תמונה"}})
REFUSE_OTHER = ("reject", {"json": {"reason": "חסרה תמונה ברורה"}})
APPROVE = ("approve", {"params": {"slug": "sample-farm"}})
ASK = ("request-changes", {"json": {"feedback": "חסרה תמונה"}})
ASK_OTHER = ("request-changes", {"json": {"feedback": "חסרים מחירים"}})
PAUSE = ("toggle-status", {})
AGAIN = "/producers/me/request-review"


@pytest.mark.parametrize(
    ("moves", "left"),
    [
        ([REFUSE], ["producer_rejected"]),
        ([REFUSE, APPROVE], ["producer_approved"]),
        ([REFUSE, REFUSE_OTHER], ["producer_rejected"]),
        ([ASK], ["producer_changes_requested"]),
        ([ASK, APPROVE], ["producer_approved"]),
        ([ASK, REFUSE], ["producer_rejected"]),
        ([ASK, ASK_OTHER], ["producer_changes_requested"]),
        # She saw the request on the dashboard and answered before the email came.
        ([ASK, AGAIN], []),
        ([ASK, AGAIN, ASK_OTHER], ["producer_changes_requested"]),
        ([APPROVE], ["producer_approved"]),
        ([APPROVE, REFUSE], ["producer_rejected"]),
        ([REFUSE, AGAIN], ["submission_received"]),
        ([REFUSE, AGAIN, ASK], ["producer_changes_requested"]),
        ([REFUSE, AGAIN, APPROVE], ["producer_approved"]),
        # Decided the same way twice while the mail was down: one email.
        ([APPROVE, REFUSE, APPROVE], ["producer_approved"]),
        ([REFUSE, AGAIN, REFUSE], ["producer_rejected"]),
        ([APPROVE, PAUSE], ["page_hidden"]),
        # Paused by mistake and brought back: she hears only the approval.
        ([APPROVE, PAUSE, PAUSE], ["producer_approved"]),
    ],
)
def test_only_the_decision_that_stands_leaves(db, resend, out, decide, moves, left):  # noqa: F811
    for move in moves:
        resend["answers"] = [DOWN]  # what the site sends at once also fails
        if move == AGAIN:
            decide(AGAIN, by=decide.owner)
        else:
            decide(move[0], **move[1])
    resend["answers"] = []
    out.clear()
    _later(db)
    # The admin's own email about the repeated request is not the owner's.
    assert [k for k in _kinds(out) if not k.startswith("admin_")] == left
    text = "".join(text for _, text in out)
    assert "חסרה תמונה ברורה" in text or REFUSE_OTHER not in moves
    assert "חסרים מחירים" in text or ASK_OTHER not in moves
