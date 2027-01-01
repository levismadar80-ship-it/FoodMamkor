"""
Module:   retention_purge
Purpose:  Enforce the retention windows the privacy policy promises (Sapir's
          ruling 05/09, wording live via #3457): raw business-page views and
          WhatsApp clicks are kept 90 days, alert-delivery log rows 30 days.
          MEH-2079 chunk C (MEH-2303).
Touches:  DB tables `producer_page_views`, `producer_whatsapp_clicks`,
          `alert_log` — DELETE only, in batches, committing per batch.
          MEH-2763: also `registrations`, 30 days after the item's date.
          MEH-3171: also `phone_otp_tokens`, one day after `expires_at`.
          MEH-3244: `producer_contact_clicks` past 90 days are UPDATEd —
          ip_hash and user_id set to NULL, the row kept.
          MEH-3225: also `rescue_no_show_tombstones`, 30 days after the
          bag's pickup_end (the no-show rule's own window).
          MEH-4467: also `product_order_no_show_tombstones`, 90 days after
          closed_at (the order rule's own window).
          MEH-3535: also `email_outbox`, 30 days after created_at.
          MEH-3839: also `email_events`, 30 days after created_at.
          MEH-3404: also `email_log`, 30 days after created_at.
          MEH-3896: also `share_links`, 90 days after expires_at.
          MEH-4569: also `producer_posts`, 90 days after expires_at.
          MEH-4232: also `order_handover_links`, once expires_at passed.
          Owner MCP: also `oauth_grants` that can never act again.
          MEH-4467: also `ended_sessions`, once expires_at passed.
          MEH-2638: `outreach_leads` declined or registered more than 180
          days ago are UPDATEd — the suggester's name, email and reason set
          to NULL, the lead kept; a second suggester's reason in `notes`
          is cut to the bare «המלצה נוספת» line.
          MEH-4841: people with no account. `product_orders` without an
          account, closed two years ago, lose the person (UPDATE; the order
          stays), and the business's note on that phone goes with the last
          such order (MEH-4876: 30 days after closing, a gift order loses the
          recipient, the address and the greeting); `outreach_leads` that are neither registered nor
          declined two years after the last move.
          MEH-4467: also `product_order_phone_codes`, one day after
          `expires_at` (a spent code when its 30-day device proof ends),
          and the seven tables of retention_messages.py.
          MEH-4467: also `newsletter_past_consents`, 7 years after ended_at.
          MEH-4467 (30/12/2026): `product_order_repeats` stopped two years ago
          lose the buyer's name and phone (UPDATE); a `producer_staff`
          invitation nobody accepted goes a year after its link expired.
          Reads the roll-up watermark through analytics_rollup — never
          the aggregate table directly (the MEH-2079 single-reader guard).
          MEH-4467 (27/12/2026): sign-ups, guest orders, stopped repeats, staff
          invitations, leads and their suggesters are left alone on a night that
          passes the ceiling (retention_messages.held_by_ceiling), and an ops
          alert goes out.
Does NOT: roll anything up (analytics_rollup.py owns that); decide WHEN to
          run (the CronTrigger in startup.py owns timing); touch the
          aggregate table, which is anonymous and kept unbounded.
Related:  backend/app/services/analytics_rollup.py (RAW_RETENTION_DAYS,
          rollup_watermark — property 3: the aggregate owns every day up to
          the watermark); backend/app/startup.py::_run_retention_purge_job;
          tests/test_meh2303_retention_purge.py.
History:  MEH-2303 (creation, 22/10). `top_cities` (producer_me.py) has no
          aggregate dimension, so after this job it reflects the last 90
          days — ruled 22/10 (option 1 on #3452).

THE ONE PROPERTY THAT MATTERS
-----------------------------
A raw day is deleted only when BOTH hold:
  1. it is older than the retention window (day < israel_today - 90), and
  2. the aggregate already owns it (day <= rollup watermark).
If the roll-up has stalled, (2) holds the raw rows back rather than losing
them — the owner's totals read raw rows above the watermark, so deleting an
un-rolled day would shrink her numbers permanently. No watermark (nothing
rolled up yet) means nothing is deleted.

The boundary is expressed as a naive-UTC timestamp — the start of the
boundary Israel day — so the DELETE filters on the indexed `created_at` /
`clicked_at` columns instead of a per-row timezone conversion. A row whose
timestamp is below that instant has an Israel day below the boundary day.

# DO NOT purge without the watermark guard — an un-rolled day is the only copy.
# DO NOT delete from the aggregate table here — it is the kept summary.
"""

from __future__ import annotations

from typing import Any, cast
import logging
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import (
    Date,
    ColumnElement,
    CursorResult,
    and_,
    delete,
    func,
    or_,
    select,
    update,
)
from sqlalchemy.orm import Session

from app.models.engagement import NewsletterPastConsent  # MEH-4467
from app.models.email_events import EmailEvent, EmailLog  # MEH-3839, MEH-3404
from app.models.oauth import EndedSession  # MEH-4467
from app.models.email_outbox import EmailOutbox  # MEH-3535
from app.models.share_links import ShareLink  # MEH-3896
from app.models.order_handover_links import OrderHandoverLink  # MEH-4232
from app.models.producer_posts import ProducerPost  # MEH-4569
from app.models.oauth import OAuthGrant  # owner MCP
from app.models.saved_carts import SavedCart  # Refs MEH-4069
from app.models.product_order_notes import ProducerCustomerNote  # MEH-4841
from app.models.producer_staff import ProducerStaff  # MEH-4467
from app.models.product_order_repeats import ProductOrderRepeat  # MEH-4467
from app.models.product_orders import ProductOrder, ProductOrderPhoneCode
from app.models.models import (
    AlertLog,
    OutreachLead,
    ContactClick,
    Event,
    Experience,
    PhoneOtpToken,
    UserPhoneOtpToken,
    ProducerPageView,
    ProducerWhatsAppClick,
    Registration,
    RescueNoShowTombstone,
)
from app.models.order_no_show_tombstones import ProductOrderNoShowTombstone
from app.services.alert_waiting import forget_what_waited_too_long  # MEH-4467
from app.services import billing_closing, billing_receipt_details  # MEH-3180
from app.services.product_order_device import REMEMBER_FOR
from app.services.product_order_no_show import NO_SHOW_WINDOW as ORDER_NO_SHOW_WINDOW
from app.services.product_order_privacy import (
    erase_buyer_details,
    erase_gift_recipient,
)
from app.services.product_order_state import (
    DELETED_BUYER_NAME,
    GIFT_RECIPIENT_RETENTION,
)
from app.services.rescue_no_show import NO_SHOW_WINDOW_DAYS
from app.services.retention_messages import (
    BATCH_SIZE,
    MessagesPurge,
    delete_where_in_batches,
    held_by_ceiling,
    purge_messages,
)
from app.services.analytics_rollup import RAW_RETENTION_DAYS, rollup_watermark
from app.utils.clock import ISRAEL_TZ, israel_today

logger = logging.getLogger(__name__)

#: Sapir's ruling 05/09 — internal alert logs keep 30 days.
ALERT_LOG_RETENTION_DAYS = 30
EMAIL_OUTBOX_RETENTION_DAYS = 30  # MEH-3535
EMAIL_EVENTS_RETENTION_DAYS = 30  # MEH-3839
EMAIL_LOG_RETENTION_DAYS = 30  # MEH-3404: the window /privacy promises
# Refs MEH-4069: a signed-in buyer's server cart. /privacy promises 14 days
# from her last change; the browser may send a cart up to 7 days after it (the
# tick on /cart), so 7 more here keep the promise. The reminder reads 3-48 h.
SAVED_CART_RETENTION_DAYS = 7
#: MEH-3896: a short link is dead at expires_at, but the «send me a new link»
#: request still reads it for PRODUCER_CLAIM_RENEW_GRACE_DAYS (90) after.
SHARE_LINK_RETENTION_AFTER_EXPIRY = timedelta(days=90)

#: MEH-2763 — the sign-up form promises «נמחקים 30 יום אחרי המועד»
#: (approved 6/11). Counted from the event's / experience's own date.
REGISTRATION_RETENTION_DAYS = 30
# MEH-4019 (card MEH-4018): an «אני רוצה להשתתף» on a workshop «בתיאום מראש»
# waits for a date, so it is kept 180 days from when it was left, not 30.
INTEREST_RETENTION_DAYS = 180
# MEH-3171: an OTP row is useless once it expires but carries a phone number
# (PII). Keep it one day past expiry (support can still see a failed attempt),
# then delete it.
OTP_RETENTION_AFTER_EXPIRY = timedelta(days=1)

# MEH-4569: page updates, like share_links — 90 days after expiry.
POST_RETENTION_AFTER_EXPIRY = timedelta(days=90)

# MEH-4841 (Sapir 25/12/2026, «לסגור את כולם»): people and businesses with no
# account have nothing to delete, so their details go by the clock. The same
# windows are written in /privacy (messages `privacy.sections`): change both.
# Messages, searches and waitlists: retention_messages.py.
#: MEH-4467: the proof that someone who left the list had agreed to it, for as
#: long as a claim can be filed (7 years). Written in /privacy too.
PAST_CONSENT_RETENTION = timedelta(days=7 * 365 + 2)
GUEST_ORDER_RETENTION = timedelta(days=730)
LEAD_RETENTION = timedelta(days=730)
# MEH-4467 (Sapir 30/12/2026): a stopped weekly repeat, and an invitation to
# handle orders that nobody accepted, counted from the day its link expired.
STOPPED_REPEAT_RETENTION = timedelta(days=730)
STAFF_INVITE_RETENTION = timedelta(days=365)
#: A registered lead is a business on the site. A declined one is the only
#: record that it asked not to be approached.
# DO NOT purge `declined`: the next search would find it and write to it again.
LEAD_KEPT_STATUSES = ("registered", "declined")
#: Orders are erased through the ORM (their lines too), so fewer at a time.
ORDER_BATCH_SIZE = 200


@dataclass(frozen=True)
class PurgeResult:
    """What one run did. `raw_boundary_day` is the first Israel day that was
    KEPT in the raw tables (None when nothing was eligible — no watermark)."""

    raw_boundary_day: date | None
    views_deleted: int
    clicks_deleted: int
    alerts_deleted: int
    registrations_deleted: int = 0
    otps_deleted: int = 0
    contact_clicks_anonymized: int = 0
    tombstones_deleted: int = 0
    email_outbox_deleted: int = 0
    email_events_deleted: int = 0
    email_log_deleted: int = 0
    share_links_deleted: int = 0
    oauth_grants_deleted: int = 0
    suggesters_erased: int = 0
    second_suggestions_erased: int = 0
    posts_deleted: int = 0
    saved_carts_deleted: int = 0
    handover_links_deleted: int = 0
    ended_sessions_deleted: int = 0
    past_consents_deleted: int = 0
    order_tombstones_deleted: int = 0
    guest_orders_erased: int = 0
    gift_recipients_erased: int = 0
    leads_deleted: int = 0
    billing_addresses_deleted: int = 0  # MEH-3180
    receipt_details_deleted: int = 0
    stopped_repeats_erased: int = 0
    staff_invites_deleted: int = 0
    messages: MessagesPurge = MessagesPurge()


def _israel_day_start_utc(day: date) -> datetime:
    """Naive-UTC instant at which Israel day `day` begins — the inverse of
    `israel_day_of` in analytics.py, DST-correct via zoneinfo."""
    local = datetime.combine(day, datetime.min.time(), tzinfo=ISRAEL_TZ)
    return local.astimezone(timezone.utc)


def raw_boundary_day(db: Session, today: date) -> date | None:
    """First Israel day the raw tables must keep, or None if nothing may go.

    min(retention boundary, watermark + 1): every day strictly below the
    result is both past retention and owned by the aggregate."""
    watermark = rollup_watermark(db)
    if watermark is None:
        return None
    retention_boundary = today - timedelta(days=RAW_RETENTION_DAYS)
    return min(retention_boundary, watermark + timedelta(days=1))


def _delete_in_batches(db: Session, model: Any, time_col: Any, cutoff: datetime) -> int:
    """Delete `model` rows with `time_col < cutoff`, BATCH_SIZE at a time,
    committing each batch. Rolls back and re-raises on failure, so the
    session stays usable for the caller (MEH-1824 invariant)."""
    return delete_where_in_batches(db, model, time_col < cutoff)


def last_day(model: Any) -> ColumnElement[date]:
    """The item's last day: a course's (MEH-3898) LAST meeting, else its date.

    Bug 1, 27/12: a course's event_date is its FIRST meeting, so comparing it
    purged the sign-ups of a long course while meetings were still ahead. The
    meetings are stored soonest first (course_meetings.normalise_meetings)."""
    if model is not Experience:
        return cast("ColumnElement[date]", model.event_date)
    last = func.cast(Experience.course_meetings[-1]["date"].astext, Date)
    return func.coalesce(last, Experience.event_date)


def _purge_registrations(db: Session, today: date) -> int:
    """MEH-2763: delete every sign-up whose item's date is more than
    REGISTRATION_RETENTION_DAYS behind `today` (Israel day), active or
    cancelled. Name, phone and email go with the row. Small table, one
    statement per item kind; rolls back and re-raises on failure."""
    boundary = today - timedelta(days=REGISTRATION_RETENTION_DAYS)
    total = 0
    for fk, model in (
        (Registration.event_id, Event),
        (Registration.experience_id, Experience),
    ):
        old_items = select(model.id).where(last_day(model) < boundary)
        if model is Experience:
            # MEH-3219 B12: a recurring experience's event_date is its FIRST
            # occasion and it stays open after it, so its date says nothing
            # about when a sign-up's occasion was. Those rows age out by their
            # own created_at instead; without this a sign-up made 30 days
            # after the first occasion was purged on the next run.
            old_items = old_items.where(Experience.is_recurring.isnot(True))
        stale: ColumnElement[bool] = fk.in_(old_items.scalar_subquery())
        if model is Experience:
            recurring = select(Experience.id).where(Experience.is_recurring.is_(True))
            # MEH-3441: a sign-up for a listed date ages out by that date —
            # dates open up to 12 weeks ahead, so created_at would purge a
            # sign-up before its date. Only an undated one uses created_at.
            stale = stale | (
                fk.in_(recurring.scalar_subquery())
                & or_(
                    Registration.session_date < boundary,
                    Registration.session_date.is_(None)
                    & (Registration.created_at < datetime.combine(boundary, time.min))
                    # MEH-4019: an interest ages out by its own rule below.
                    & (Registration.status != "interested"),
                )
            )
        if held_by_ceiling(db, Registration, stale):
            continue
        try:
            result = db.execute(
                delete(Registration)
                .where(stale)
                .execution_options(synchronize_session=False)
            )
            db.commit()
        except Exception:
            db.rollback()
            raise
        total += cast("CursorResult[Any]", result).rowcount or 0
    return total + _purge_interests(db, today)


def _purge_interests(db: Session, today: date) -> int:
    """MEH-4019: interested rows older than INTEREST_RETENTION_DAYS (Israel
    day of `today`), by created_at. Rolls back and re-raises on failure."""
    cutoff = datetime.combine(today - timedelta(days=INTEREST_RETENTION_DAYS), time.min)
    try:
        result = db.execute(
            delete(Registration)
            .where(
                Registration.status == "interested",
                Registration.created_at < cutoff,
            )
            .execution_options(synchronize_session=False)
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return cast("CursorResult[Any]", result).rowcount or 0


def _anonymize_contact_clicks(db: Session, today: date) -> int:
    """MEH-3244 (Sapir 14/11: «90 יום כמו וואטסאפ»): contact clicks older
    than RAW_RETENTION_DAYS lose `ip_hash` and `user_id`; the row stays.

    Not a DELETE: this table has no aggregate column (producer_me.py
    `windowed(ContactClick, …)` counts raw rows on every arm, `total` too), so
    deleting would shrink the owner's all-time count. Clearing the two
    identifying columns keeps the count and drops the personal data, which is
    why no watermark guard is needed here. Same side effect as the WhatsApp
    purge: past 90 days a click no longer proves contact for a review
    (reviews.py, the user_id lookup). Batched; rolls back and re-raises."""
    cutoff = _israel_day_start_utc(today - timedelta(days=RAW_RETENTION_DAYS))
    total = 0
    while True:
        ids = (
            select(ContactClick.id)
            .where(
                ContactClick.clicked_at < cutoff,
                or_(
                    ContactClick.ip_hash.is_not(None), ContactClick.user_id.is_not(None)
                ),
            )
            .limit(BATCH_SIZE)
        )
        try:
            result = db.execute(
                update(ContactClick)
                .where(ContactClick.id.in_(ids.scalar_subquery()))
                .values(ip_hash=None, user_id=None)
                .execution_options(synchronize_session=False)
            )
            db.commit()
        except Exception:
            db.rollback()
            raise
        changed = cast("CursorResult[Any]", result).rowcount or 0
        total += changed
        if changed < BATCH_SIZE:
            return total


# MEH-2638 (Sapir 03/11): a suggester's details live 180 days after the lead
# reaches one of these, then go. Open statuses keep them: the team may still
# need to thank the suggester.
SUGGESTER_RETENTION_DAYS = 180
SUGGESTER_TERMINAL_STATUSES = ("declined", "registered")


def _erase_old_suggesters(db: Session, today: date) -> int:
    """MEH-2638: leads that reached declined/registered before the start of
    the Israel day `today - 180` lose `suggested_by_name`,
    `suggested_by_email` and `suggestion_reason`; the lead itself stays (it
    is the team's record of the business). The clock is `status_changed_at`,
    never `updated_at`, which moves on every edit. A NULL clock is never
    erased: it means no move was recorded. `suggester_thanked_at` and
    `suggester_wants_update` stay (no personal data). A new suggestion that
    fills the empty slot of a lead closed 180+ days ago is erased the next
    night: accepted, the lead is closed. One small table, one statement;
    rolls back and re-raises."""
    cutoff = _israel_day_start_utc(today - timedelta(days=SUGGESTER_RETENTION_DAYS))
    old = and_(
        OutreachLead.status.in_(SUGGESTER_TERMINAL_STATUSES),
        OutreachLead.status_changed_at < cutoff,
        or_(
            OutreachLead.suggested_by_email.is_not(None),
            OutreachLead.suggested_by_name.is_not(None),
            OutreachLead.suggestion_reason.is_not(None),
        ),
    )
    if held_by_ceiling(db, OutreachLead, old):
        return 0
    try:
        result = db.execute(
            update(OutreachLead)
            .where(old)
            .values(
                suggested_by_email=None, suggested_by_name=None, suggestion_reason=None
            )
            .execution_options(synchronize_session=False)
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return cast("CursorResult[Any]", result).rowcount or 0


def _erase_old_second_suggestions(db: Session, today: date) -> int:
    """MEH-2638 follow-up: a second suggester's reason is appended to
    `notes` as «<prefix>: <reason>» (business_suggestions.py
    `_append_second_suggestion_note`). Same clock and statuses as
    `_erase_old_suggesters`; each such line becomes the bare prefix, so the
    team keeps the fact of a second suggestion, not the words. Every other
    line of `notes` is the team's and is kept (a team line that itself starts
    with the marker is cut too). Known gap: a reason saved with line breaks
    before the writer folded it (10/12/2026) keeps its 2nd+ lines, which
    cannot be told from the team's. A lead closed 180+ days ago
    is a few rows a night at most, so this reads them and writes back in
    Python. Returns the number of leads changed; rolls back and re-raises."""
    # Imported here: the router owns the prefix it writes, and importing it at
    # module level would load FastAPI routing into every purge import.
    from app.routers.business_suggestions import SECOND_SUGGESTION_PREFIX

    marker = f"{SECOND_SUGGESTION_PREFIX}: "
    cutoff = _israel_day_start_utc(today - timedelta(days=SUGGESTER_RETENTION_DAYS))
    changed = 0
    try:
        leads = db.scalars(
            select(OutreachLead).where(
                OutreachLead.status.in_(SUGGESTER_TERMINAL_STATUSES),
                OutreachLead.status_changed_at < cutoff,
                OutreachLead.notes.contains(marker),
            )
        ).all()
        for lead in leads:
            lines = str(lead.notes).split("\n")
            kept = [
                SECOND_SUGGESTION_PREFIX if line.startswith(marker) else line
                for line in lines
            ]
            if kept != lines:
                lead.notes = "\n".join(kept)  # type: ignore[assignment]
                changed += 1
        db.commit()
    except Exception:
        db.rollback()
        raise
    return changed


def _purge_dead_oauth_grants(db: Session, now: datetime) -> int:
    """Owner MCP: a connection whose refresh token has expired can never act
    again, nor can one whose code was never exchanged. Small table (one row
    per owner and AI app), one statement; rolls back and re-raises."""
    dead = (OAuthGrant.refresh_expires_at < now) | (
        OAuthGrant.access_token_hash.is_(None) & (OAuthGrant.code_expires_at < now)
    )
    try:
        result = db.execute(delete(OAuthGrant).where(dead))
        db.commit()
    except Exception:
        db.rollback()
        raise
    return cast("CursorResult[Any]", result).rowcount or 0


def _erase_guest_orders(db: Session, now: datetime) -> int:
    """MEH-4841: an order with no account behind it, closed longer ago than
    GUEST_ORDER_RETENTION, loses the person; the order itself stays, as on
    account deletion. An order the business typed in counts too: its buyer
    has no account either. An open order is never touched. The business's
    note on a phone goes when no order there carries that phone any more.
    A row someone else holds is skipped and taken the next night. Commits
    each batch; rolls back and re-raises."""
    old = and_(
        ProductOrder.user_id.is_(None),
        ProductOrder.closed_at < now - GUEST_ORDER_RETENTION,
        or_(
            ProductOrder.customer_name != DELETED_BUYER_NAME,
            ProductOrder.customer_phone != "",
        ),
    )
    if held_by_ceiling(db, ProductOrder, old):
        return 0
    total = 0
    while True:
        try:
            orders = db.scalars(
                select(ProductOrder)
                .where(old)
                .order_by(ProductOrder.closed_at)
                .limit(ORDER_BATCH_SIZE)
                .with_for_update(skip_locked=True, of=ProductOrder)
            ).all()
            known = {(o.producer_id, str(o.customer_phone)) for o in orders}
            for order in orders:
                erase_buyer_details(order)
            db.flush()
            for producer_id, phone in known:
                _delete_orphan_note(db, producer_id, phone)
            db.commit()
        except Exception:
            db.rollback()
            raise
        total += len(orders)
        if len(orders) < ORDER_BATCH_SIZE:
            return total


def _erase_stopped_repeats(db: Session, now: datetime) -> int:
    """MEH-4467: a weekly repeat stopped longer ago than
    STOPPED_REPEAT_RETENTION loses the buyer's name and phone (the address and
    notes went when it stopped). The row stays: her orders point at it. An
    active repeat is never touched, and a stopped one never starts again. One
    small table, one statement; rolls back and re-raises."""
    old = and_(
        ProductOrderRepeat.state == "stopped",
        ProductOrderRepeat.stopped_at < now - STOPPED_REPEAT_RETENTION,
        or_(
            ProductOrderRepeat.customer_name != DELETED_BUYER_NAME,
            ProductOrderRepeat.customer_phone != "",
        ),
    )
    if held_by_ceiling(db, ProductOrderRepeat, old):
        return 0
    try:
        result = db.execute(
            update(ProductOrderRepeat)
            .where(old)
            .values(customer_name=DELETED_BUYER_NAME, customer_phone="")
            .execution_options(synchronize_session=False)
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return cast("CursorResult[Any]", result).rowcount or 0


def _purge_staff_invites(db: Session, now: datetime) -> int:
    """MEH-4467: an invitation nobody accepted. Sending it again moves
    expires_at, so the year starts over. `active` and `revoked` rows are the
    record of who could see the orders, and stay."""
    old = and_(
        ProducerStaff.status == "pending",
        ProducerStaff.expires_at < now - STAFF_INVITE_RETENTION,
    )
    if held_by_ceiling(db, ProducerStaff, old):
        return 0
    return delete_where_in_batches(db, ProducerStaff, old)


def _erase_gift_recipients(db: Session, now: datetime) -> int:
    """MEH-4876: a gift order closed longer ago than GIFT_RECIPIENT_RETENTION
    forgets who received it; the buyer and the sale stay. One the business
    never closed counts from its slot, so nothing waits for a tap. Same batches
    and locks as _erase_guest_orders."""
    ended = func.coalesce(ProductOrder.closed_at, ProductOrder.slot_end)
    total = 0
    while True:
        try:
            orders = db.scalars(
                select(ProductOrder)
                .where(
                    ProductOrder.gift_recipient_name.is_not(None),
                    ended < now - GIFT_RECIPIENT_RETENTION,
                )
                .order_by(ended)
                .limit(ORDER_BATCH_SIZE)
                .with_for_update(skip_locked=True, of=ProductOrder)
            ).all()
            for order in orders:
                erase_gift_recipient(order)
            db.commit()
        except Exception:
            db.rollback()
            raise
        total += len(orders)
        if len(orders) < ORDER_BATCH_SIZE:
            return total


def _delete_orphan_note(db: Session, producer_id: Any, phone: str) -> None:
    """The business's private note on a customer none of its orders name."""
    still_a_customer = (
        select(ProductOrder.id)
        .where(
            ProductOrder.producer_id == producer_id,
            ProductOrder.customer_phone == phone,
        )
        .exists()
    )
    db.execute(
        delete(ProducerCustomerNote)
        .where(
            ProducerCustomerNote.producer_id == producer_id,
            ProducerCustomerNote.phone == phone,
            ~still_a_customer,
        )
        .execution_options(synchronize_session=False)
    )


def _purge_old_leads(db: Session, now: datetime) -> int:
    """MEH-4841: a lead that never joined. The clock is updated_at, not
    status_changed_at: a business that asks for its page on an old lead, or a
    note by the team, starts the two years again. The status column is
    nullable, and NOT IN skips a NULL: such a lead counts as open."""
    last_move = func.coalesce(OutreachLead.updated_at, OutreachLead.created_at)
    old = (last_move < now - LEAD_RETENTION) & func.coalesce(
        OutreachLead.status, "new"
    ).notin_(LEAD_KEPT_STATUSES)
    if held_by_ceiling(db, OutreachLead, old):
        return 0
    return delete_where_in_batches(db, OutreachLead, old)


def run_purge(
    db: Session, *, today: date | None = None, now: datetime | None = None
) -> PurgeResult:
    """One purge pass. `today` (Israel) and `now` (aware UTC) are injectable
    so tests do not depend on the wall clock."""
    today = today or israel_today()
    now = now or datetime.now(timezone.utc)

    views = clicks = 0
    boundary = raw_boundary_day(db, today)
    if boundary is not None:
        cutoff = _israel_day_start_utc(boundary)
        views = _delete_in_batches(
            db, ProducerPageView, ProducerPageView.created_at, cutoff
        )
        clicks = _delete_in_batches(
            db, ProducerWhatsAppClick, ProducerWhatsAppClick.clicked_at, cutoff
        )

    alerts = _delete_in_batches(
        db,
        AlertLog,
        AlertLog.sent_at,
        now - timedelta(days=ALERT_LOG_RETENTION_DAYS),
    )

    registrations = _purge_registrations(db, today)
    contacts = _anonymize_contact_clicks(db, today)

    otps = _delete_in_batches(
        db,
        PhoneOtpToken,
        PhoneOtpToken.expires_at,
        now - OTP_RETENTION_AFTER_EXPIRY,
    )
    # MEH-3302: user phone codes, same rule. Kept a full day past expiry
    # because the 3-per-day send caps count the last 24 h of rows.
    otps += _delete_in_batches(
        db,
        UserPhoneOtpToken,
        UserPhoneOtpToken.expires_at,
        now - OTP_RETENTION_AFTER_EXPIRY,
    )

    # MEH-4467: codes for an order's phone, same rule: the site-wide ceiling
    # counts the last 24 h of rows (product_order_phone._count_since). A spent
    # code is also the guest's device proof (product_order_device.proves reads
    # the row), so it stays until that proof has ended.
    otps += delete_where_in_batches(
        db,
        ProductOrderPhoneCode,
        (ProductOrderPhoneCode.expires_at < now - OTP_RETENTION_AFTER_EXPIRY)
        & (
            ProductOrderPhoneCode.used_at.is_(None)
            | (ProductOrderPhoneCode.used_at <= now - REMEMBER_FOR)
        ),
    )

    # MEH-3225: a deleted account's no-show stops counting after the window,
    # so its hashed row has no reason to stay.
    tombstones = _delete_in_batches(
        db,
        RescueNoShowTombstone,
        RescueNoShowTombstone.pickup_end,
        now - timedelta(days=NO_SHOW_WINDOW_DAYS),
    )

    # MEH-3535: the email queue. A finished row has no address or words left
    # (email_outbox._clear); the bare row goes after the same 30 days.
    outbox = _delete_in_batches(
        db,
        EmailOutbox,
        EmailOutbox.created_at,
        now - timedelta(days=EMAIL_OUTBOX_RETENTION_DAYS),
    )

    # MEH-3839: Resend delivery events — 30 days, the same as email_outbox:
    # the privacy page says an email's send record is deleted after 30 days.
    events = _delete_in_batches(
        db,
        EmailEvent,
        EmailEvent.created_at,
        now - timedelta(days=EMAIL_EVENTS_RETENTION_DAYS),
    )

    # MEH-3404: the row per sent email the admin screen lists, same window.
    sent_log = _delete_in_batches(
        db,
        EmailLog,
        EmailLog.created_at,
        now - timedelta(days=EMAIL_LOG_RETENTION_DAYS),
    )

    # MEH-3896: short preview / claim links, once even the renew window is over.
    share_links = _delete_in_batches(
        db,
        ShareLink,
        ShareLink.expires_at,
        now - SHARE_LINK_RETENTION_AFTER_EXPIRY,
    )

    # MEH-4569: a business's page update, 90 days after it stopped showing
    # (the owner's screen and the page show live ones only).
    posts = _delete_in_batches(
        db,
        ProducerPost,
        ProducerPost.expires_at,
        now - POST_RETENTION_AFTER_EXPIRY,
    )

    carts = _delete_in_batches(
        db,
        SavedCart,
        SavedCart.updated_at,
        now - timedelta(days=SAVED_CART_RETENTION_DAYS),
    )

    # MEH-4232: a link to one list of orders; nothing reads it once expired.
    handover_links = _delete_in_batches(
        db, OrderHandoverLink, OrderHandoverLink.expires_at, now
    )

    # MEH-4467: every token of the session has expired by itself.
    ended = _delete_in_batches(db, EndedSession, EndedSession.expires_at, now)

    grants = _purge_dead_oauth_grants(db, now)
    suggesters = _erase_old_suggesters(db, today)
    second_suggestions = _erase_old_second_suggestions(db, today)

    result = PurgeResult(
        boundary,
        views,
        clicks,
        alerts,
        registrations,
        otps,
        contacts,
        tombstones,
        outbox,
        events,
        sent_log,
        share_links,
        grants,
        suggesters,
        second_suggestions,
        posts,
        carts,
        handover_links,
        ended,
        past_consents_deleted=_delete_in_batches(
            db,
            NewsletterPastConsent,
            NewsletterPastConsent.ended_at,
            now - PAST_CONSENT_RETENTION,
        ),
        order_tombstones_deleted=_delete_in_batches(
            db,
            ProductOrderNoShowTombstone,
            ProductOrderNoShowTombstone.closed_at,
            now - ORDER_NO_SHOW_WINDOW,
        ),
        guest_orders_erased=_erase_guest_orders(db, now),
        gift_recipients_erased=_erase_gift_recipients(db, now),
        leads_deleted=_purge_old_leads(db, now),
        billing_addresses_deleted=billing_closing.forget_addresses(db, now),
        receipt_details_deleted=billing_receipt_details.forget_old(db, today),
        stopped_repeats_erased=_erase_stopped_repeats(db, now),
        staff_invites_deleted=_purge_staff_invites(db, now),
        messages=purge_messages(db, now),
    )
    forget_what_waited_too_long(db, now)
    logger.info("[RETENTION-PURGE] %s", result)
    return result
