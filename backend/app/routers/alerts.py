"""MEH-54: Favorite alert preferences + push notification triggers.

Endpoints (all require auth):
  GET  /users/me/favorites/{producer_id}/alerts  — get current prefs
  PUT  /users/me/favorites/{producer_id}/alerts  — upsert prefs + optional push sub

Exported helper:
  fire_alerts(db, producer_id, alert_type, content, target_cities=None)
    alert_type: "new_event" | "new_product" | "delivery_area" | "new_recipe"
    content: AlertContent(title, body, url)
    target_cities: optional list[str] — when provided (delivery_area), only
      users whose User.city normalizes to one of them receive the alert
      (MEH-1360); "{cities}" in content.body is replaced per-recipient with
      their matched cities only.
    Called from events.py + producer_me.py via FastAPI BackgroundTasks.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, cast
import logging
import re
from datetime import datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import and_, null, or_
from sqlalchemy.orm import Session, joinedload

from app.rate_limit import limiter
from app.auth import get_current_user
from app.data.cities import town_key
from app.database import end_transaction, get_db, rollback_or_log
from app.models import AlertLog, Favorite, FavoriteAlert, Producer, User
from app.services.producer_listing import is_business
from app.services import (
    alert_late_refusal,
    alert_waiting,
    marketing_whatsapp,
    user_phone_verify,  # MEH-3302
)
from app.services.whatsapp import send_template, send_text
from app.services.whatsapp_templates import (
    FavoriteAlertHeV1,
    FavoriteAlertHeV2,
    flatten_wa_param,
)

# MEH-460 Pkg 4: schemas relocated to app.schemas.schemas per ADR-006 R1.
# AlertContent is re-exported here so existing
# `from app.routers.alerts import AlertContent` callers
# (events.py, producer_me.py) keep working without scope creep.
from app.schemas.schemas import AlertContent as AlertContent
from app.schemas.schemas import AlertPrefsIn, AlertPrefsOut
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

log = logging.getLogger(__name__)

router = APIRouter(prefix="/users/me/favorites", tags=["alerts"])


# ============================================================
# Endpoints
# ============================================================


@router.get("/{producer_id}/alerts", response_model=AlertPrefsOut)
def get_alert_prefs(
    producer_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AlertPrefsOut:
    alert = (
        db.query(FavoriteAlert)
        .filter(
            FavoriteAlert.user_id == user.id,
            FavoriteAlert.producer_id == producer_id,
        )
        .first()
    )
    if not alert:
        return AlertPrefsOut(
            enabled=False,
            notify_new_product=False,
            notify_new_event=False,
            notify_delivery_area=False,
            notify_new_recipe=False,
            notify_new_group_buy=False,
            notify_new_rescue=False,
            notify_new_post=False,
            whatsapp_opt_in=False,
            has_push=False,
        )
    return AlertPrefsOut(
        enabled=True,
        notify_new_product=bool(alert.notify_new_product),
        notify_new_event=bool(alert.notify_new_event),
        notify_delivery_area=bool(alert.notify_delivery_area),
        notify_new_recipe=bool(alert.notify_new_recipe),
        notify_new_group_buy=_pref_on(alert.notify_new_group_buy),  # type: ignore[arg-type]
        notify_new_rescue=_pref_on(alert.notify_new_rescue),  # type: ignore[arg-type]
        notify_new_post=bool(alert.notify_new_post),
        whatsapp_opt_in=bool(alert.whatsapp_opt_in),
        has_push=bool(alert.push_subscription),
    )


@router.put("/{producer_id}/alerts", response_model=AlertPrefsOut)
@limiter.limit("60/minute")  # MEH-3022
def upsert_alert_prefs(
    request: Request,  # required by slowapi (MEH-3022)
    producer_id: UUID,
    data: AlertPrefsIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AlertPrefsOut:
    fav = (
        db.query(Favorite)
        .filter(
            Favorite.user_id == user.id,
            Favorite.producer_id == producer_id,
        )
        .first()
    )
    if not fav:
        raise HTTPException(
            status_code=400, detail="יש לשמור את בית העסק במועדפים תחילה"
        )

    # MEH-1191: defense-in-depth. Refuse to persist whatsapp_opt_in=true when the
    # user has no phone on file — otherwise fire_alerts (:194) skips the WhatsApp
    # branch silently and the toggle promises a delivery it can never make. The
    # :194 guard STAYS (correct last-line defense); this is the first line.
    if data.whatsapp_opt_in and not (user.phone and user.phone.strip()):
        raise HTTPException(
            status_code=422,
            detail="יש להזין מספר טלפון כדי להפעיל עדכונים בוואטסאפ",
        )

    alert = (
        db.query(FavoriteAlert)
        .filter(
            FavoriteAlert.user_id == user.id,
            FavoriteAlert.producer_id == producer_id,
        )
        .first()
    )

    if alert:
        alert.notify_new_product = data.notify_new_product  # type: ignore[assignment]
        alert.notify_new_event = data.notify_new_event  # type: ignore[assignment]
        alert.notify_delivery_area = data.notify_delivery_area  # type: ignore[assignment]
        alert.notify_new_recipe = data.notify_new_recipe  # type: ignore[assignment]
        alert.notify_new_group_buy = data.notify_new_group_buy  # type: ignore[assignment]
        alert.notify_new_rescue = data.notify_new_rescue  # type: ignore[assignment]
        alert.notify_new_post = data.notify_new_post  # type: ignore[assignment]
        alert.whatsapp_opt_in = data.whatsapp_opt_in  # type: ignore[assignment]
        if data.push_subscription is not None:
            alert.push_subscription = data.push_subscription  # type: ignore[assignment]
    else:
        alert = FavoriteAlert(
            user_id=user.id,
            producer_id=producer_id,
            notify_new_product=data.notify_new_product,
            notify_new_event=data.notify_new_event,
            notify_delivery_area=data.notify_delivery_area,
            notify_new_recipe=data.notify_new_recipe,
            notify_new_group_buy=data.notify_new_group_buy,
            notify_new_rescue=data.notify_new_rescue,
            notify_new_post=data.notify_new_post,
            whatsapp_opt_in=data.whatsapp_opt_in,
            push_subscription=data.push_subscription,
        )
        db.add(alert)

    db.commit()
    db.refresh(alert)
    return AlertPrefsOut(
        enabled=True,
        notify_new_product=bool(alert.notify_new_product),
        notify_new_event=bool(alert.notify_new_event),
        notify_delivery_area=bool(alert.notify_delivery_area),
        notify_new_recipe=bool(alert.notify_new_recipe),
        notify_new_group_buy=_pref_on(alert.notify_new_group_buy),  # type: ignore[arg-type]
        notify_new_rescue=_pref_on(alert.notify_new_rescue),  # type: ignore[arg-type]
        notify_new_post=bool(alert.notify_new_post),
        whatsapp_opt_in=bool(alert.whatsapp_opt_in),
        has_push=bool(alert.push_subscription),
    )


# ============================================================
# Alert firing helper (called via BackgroundTasks from other routers)
# ============================================================

_ALERT_COL = {
    "new_event": "notify_new_event",
    "new_product": "notify_new_product",
    "delivery_area": "notify_delivery_area",
    # MEH-1361: fired from admin_recipes.approve_recipe at the moment a
    # recipe first becomes publicly visible (published AND approved).
    "new_recipe": "notify_new_recipe",
    # MEH-2828: fired from group_buys.create_group_buy once the group buy is
    # committed (status open) — not on edit, funded or cancel.
    "new_group_buy": "notify_new_group_buy",
    # MEH-3117: fired from rescue.create_offer once an offer dated TODAY is
    # committed — not for a later date, not on cancel or reservation.
    "new_rescue": "notify_new_rescue",
    # MEH-4569: fired from producer_posts.create_my_post once the post is
    # committed and public (an approved business) — not on delete.
    "new_post": "notify_new_post",
}


def _pref_on(value: bool | None) -> bool:
    """A NULL-is-ON preference read: only an explicit False is off."""
    return value is not False


# MEH-1338: frequency cap — at most one message per (user, producer) in a
# rolling 24h window (a producer adding 5 products in a row sends ONE message,
# not 5). Until MEH-4467 it was one per channel, so a person with both a
# browser and WhatsApp heard the same news twice. alert_type is not part of
# this 24h key (but see _TYPE_CAP_WINDOWS below for the types with their own
# week). Blocked alerts are dropped in v1 — a digest is a follow-up.
_CAP_WINDOW = timedelta(hours=24)
# «טוב שנשאר» (Sapir 13/12): a follower hears about a business's rescue bags
# and leftover items at most once a week, on top of the 24h cap above. Keyed
# on the alert type, so a new product the same week still gets through.
# MEH-4467: the same week for the business's own updates (Sapir 30/12).
# A week less two hours for updates: a business that posts every Monday night
# has its alerts out at 08:00 and a few seconds, and the next check runs at
# 08:00, an hour sooner in the week the clock moves forward.
_TYPE_CAP_WINDOWS = {
    "new_rescue": timedelta(days=7),
    "new_post": timedelta(days=7) - timedelta(hours=2),
}
_CHANNEL_PUSH = "push"
_CHANNEL_WHATSAPP = "whatsapp"


def _recently_told(
    db: Session, user_id: UUID, producer_id: UUID, alert_type: str
) -> bool:
    """True if this person already heard from this business, on any channel,
    within 24h, or, for an alert type with its own longer window
    (`_TYPE_CAP_WINDOWS`), got an alert of that type within that window."""
    now = utc_now()
    query = db.query(AlertLog).filter(
        AlertLog.user_id == user_id,
        AlertLog.producer_id == producer_id,
        _in_cap_window(alert_type, now),
    )
    return cast(bool, db.query(query.exists()).scalar())


def _in_cap_window(alert_type: str, now: datetime) -> Any:
    """The ledger rows that stop an `alert_type` alert now. One rule for the
    send and for the number the owner is shown. Only a follower's alert counts:
    the owner's codes digest has a channel of its own (services/rescue_digest.py)."""
    return and_(
        AlertLog.channel.in_((_CHANNEL_PUSH, _CHANNEL_WHATSAPP)),
        or_(
            AlertLog.sent_at >= now - _CAP_WINDOW,
            and_(
                AlertLog.alert_type == alert_type,
                AlertLog.sent_at
                >= now - _TYPE_CAP_WINDOWS.get(alert_type, _CAP_WINDOW),
            ),
        ),
    )


def _record_alert_send(  # noqa: PLR0913 — one argument per ledger column
    db: Session,
    user_id: UUID,
    producer_id: UUID,
    channel: str,
    alert_type: str,
    post_id: UUID | None = None,
    push_fallback: dict[str, str] | None = None,
) -> UUID:
    """Append an AlertLog row so the next event within 24h is capped."""
    row = AlertLog(
        user_id=user_id,
        producer_id=producer_id,
        channel=channel,
        alert_type=alert_type,
        post_id=post_id,
        push_fallback=push_fallback,
    )
    db.add(row)
    db.flush()
    row_id = cast(UUID, row.id)
    db.commit()
    return row_id


# MEH-1360: geographic targeting for delivery_area alerts. City strings come
# from two unvalidated sources (User.city free text vs the producer's city
# picker), so equality must survive the notation drift the cities data already
# carries: surrounding whitespace, letter case (latin entries), and the
# hyphen/maqaf/en-dash family ("תל אביב-יפו" vs "תל אביב – יפו"). Hebrew
# geresh/gershayim are mapped to their ASCII lookalikes for the same reason.
def _normalize_city(value: str | None) -> str:
    """Collapse a city string to a comparison form; "" when unusable.

    MEH-2456: the rule lives in app.data.cities (town_key), shared with the
    site's filters, so a town's everyday name matches its official one.
    """
    return town_key(value)


def _matched_target_cities(
    user: User | None, targets: list[tuple[str, str]]
) -> list[str]:
    """The original target-city strings whose normalized form equals the
    user's normalized city; [] when the user has no usable city or no match."""
    norm = _normalize_city(user.city if user else None)  # type: ignore[arg-type]
    if not norm:
        return []
    return [orig for norm_t, orig in targets if norm_t == norm]


def _normalize_targets(target_cities: list[str] | None) -> list[tuple[str, str]] | None:
    """(normalized, original) pairs; None passes through (targeting off).
    Entries that normalize to "" are dropped — they can never match a city."""
    if target_cities is None:
        return None
    return [(_normalize_city(c), c) for c in target_cities if _normalize_city(c)]


def _recipient_body(
    alert: FavoriteAlert, content: AlertContent, targets: list[tuple[str, str]] | None
) -> str | None:
    """The per-recipient push body, or None when the recipient is geo-filtered.

    MEH-1360: with targeting on, a non-matching (or city-less) user returns
    None — the caller skips them BEFORE the MEH-1338 cap check, so a
    suppressed alert never writes an AlertLog row (which would silently cap
    a future, genuinely relevant one). "{cities}" is filled with only the
    recipient's matched cities.
    """
    if targets is None:
        return content.body
    matched = _matched_target_cities(alert.user, targets)
    if not matched:
        return None
    return content.body.replace("{cities}", ", ".join(matched))


def fire_alerts(
    db: Session,
    producer_id: UUID,
    alert_type: str,
    content: AlertContent,
    target_cities: list[str] | None = None,
) -> bool:
    """Background-task entry point: fan out, then give the connection back.

    MEH-4467: True only when it is certain that nobody got a message: there was
    no one to tell. A failed read, send or write is not certain, so it is False.

    MEH-2889: callers hand this the REQUEST's session. The fan-out opens a
    transaction with its query and commits only inside `_record_alert_send`,
    so with nothing to send it returned with the transaction still open, and
    the connection stayed checked out through every later task of the same
    request (Resend sends included). Ending the transaction here returns it.
    Not `db.close()`: that would detach every instance the caller still holds
    (a test, or a later task reading `producer.id`).
    """
    try:
        return _fan_out_alerts(db, producer_id, alert_type, content, target_cities)
    finally:
        end_transaction(db)


def _fan_out_alerts(
    db: Session,
    producer_id: UUID,
    alert_type: str,
    content: AlertContent,
    target_cities: list[str] | None = None,
) -> bool:
    """Fan-out notifications to all users who opted in for alert_type on producer_id.

    Sends:
      - WhatsApp (if whatsapp_opt_in and a verified user.phone)
      - else Web Push (if push_subscription set and VAPID configured)
    One message per person, never both (`_send_once`, MEH-4467).

    MEH-1338: at most one message per (user, producer) in a rolling 24h window
    (AlertLog ledger).

    MEH-1360: when target_cities is provided, only users whose User.city
    normalizes to one of them are considered at all — a geo-filtered user is
    skipped BEFORE the cap check, so no AlertLog row is written for an alert
    that was never sent. "{cities}" in content.body is replaced per recipient
    with only THEIR matched cities. target_cities=None → behavior unchanged.

    Fail-open: exceptions are logged but never re-raised so the background
    task never crashes the request that triggered it.
    """
    col_name = _ALERT_COL.get(alert_type)
    if not col_name:
        log.warning("fire_alerts: unknown alert_type=%s", alert_type)
        return False

    try:
        alerts = opted_in_alerts(db, producer_id, col_name)
    except Exception as exc:
        log.error("fire_alerts: DB query failed: %s", exc)
        return False

    return _send_to_each(db, producer_id, alert_type, content, alerts, target_cities)


def opted_in_alerts(
    db: Session, producer_id: UUID, col_name: str, user_id: UUID | None = None
) -> list[FavoriteAlert]:
    """Every alert row that has `col_name` switched on for a live business,
    or only the one of `user_id`.

    MEH-4281: shared by the fan-out and by `alert_reach`, so the number an
    owner is shown and the people who get the message can't drift apart.
    """
    query = (
        db.query(FavoriteAlert)
        .options(
            joinedload(FavoriteAlert.user),
            joinedload(FavoriteAlert.producer),
        )
        # MEH-2513: a business that is not live (suspended, rejected,
        # draft, pending) alerts no one — every alert links to its page,
        # which is a 404 for the public. One gate here covers every
        # caller (new product / event / delivery area / recipe).
        .join(Producer, Producer.id == FavoriteAlert.producer_id)
        .filter(
            FavoriteAlert.producer_id == producer_id,
            # MEH-4443 C2: every flag is NOT NULL, so only TRUE fires.
            getattr(FavoriteAlert, col_name).is_(True),
            is_business(),
        )
    )
    if user_id is not None:
        query = query.filter(FavoriteAlert.user_id == user_id)
    return query.all()


def _alert_whatsapp_reachable(alert: FavoriteAlert) -> bool:
    """A WhatsApp alert can go to this row: opted in, a phone, and consent."""
    return bool(
        alert.whatsapp_opt_in
        and alert.user
        and alert.user.phone
        # MEH-3302 (D14): only a verified phone with standing consent. The
        # opt-in flag is kept, so verifying resumes alerts.
        and user_phone_verify.can_get_whatsapp(alert.user)
    )


def alert_reach(db: Session, producer_id: UUID, alert_type: str) -> int:
    """MEH-4281: how many customers an `alert_type` alert would reach right now.

    Counts the rows `_fan_out_alerts` sends to on at least one channel (push,
    or WhatsApp to a verified phone). Ignores the 24h cap and the city filter:
    the owner is told "up to one message a day", and delivery-area alerts are
    not counted here.
    """
    col_name = _ALERT_COL[alert_type]
    return sum(
        1
        for alert in opted_in_alerts(db, producer_id, col_name)
        if _alert_has_channel(alert)
    )


def _alert_has_channel(alert: FavoriteAlert) -> bool:
    """A message to this row has a way to go out, caps aside."""
    return bool(alert.push_subscription) or _alert_whatsapp_reachable(alert)


def alert_reach_now(
    db: Session, producer_id: UUID, alert_type: str, at: datetime | None = None
) -> int:
    """MEH-4467: of `alert_reach`, the people a message sent this minute, or
    at the morning `at` it is held for, would really go to: not capped. One
    query for the whole ledger window and not one per person; `_in_cap_window`
    is the rule of the send itself."""
    told = {
        user_id
        for (user_id,) in db.query(AlertLog.user_id).filter(
            AlertLog.producer_id == producer_id,
            _in_cap_window(alert_type, at or utc_now()),
        )
    }
    return sum(
        1
        for alert in opted_in_alerts(db, producer_id, _ALERT_COL[alert_type])
        if alert.user_id not in told and _alert_has_channel(alert)
    )


def _send_to_each(  # noqa: PLR0913 — the fan-out's own arguments, split out unchanged (MEH-4281)
    db: Session,
    producer_id: UUID,
    alert_type: str,
    content: AlertContent,
    alerts: list[FavoriteAlert],
    target_cities: list[str] | None,
) -> bool:
    """True only when nobody had a message to get (see `fire_alerts`)."""
    targets = _normalize_targets(target_cities)

    # Read before the first send: each one ends a transaction, and a person who
    # leaves the business in the middle has no row left to read.
    people = [(cast(UUID, alert.user_id), alert) for alert in alerts]
    nobody = True
    for user_id, alert in people:
        try:
            # MEH-1360: None → geo-filtered, skip this recipient entirely
            # (before the cap check — rationale in _recipient_body).
            body = _recipient_body(alert, content, targets)
            # MEH-1373: the cap check and the AlertLog write are NOT atomic —
            # safe only while the backend runs a single replica (true on
            # Railway today). Scale-out lets two workers pass _recently_told
            # concurrently and double-send; closing it needs a unique
            # constraint on (user_id, producer_id, window-bucket) or an
            # advisory lock.
            if body is None or _recently_told(db, user_id, producer_id, alert_type):
                continue
            if tell_one(db, alert, alert_type, content, body):
                nobody = False
            elif _alert_has_channel(alert):
                nobody = False  # tried, and a refusal may be a late answer
        except Exception as exc:
            # Without the rollback one failed write refuses every query after
            # it, and nobody further down the list is told.
            nobody = False
            rollback_or_log(db, "alert fan-out")
            log.warning("alert failed for user %s: %s", user_id, exc)
    return nobody


def tell_one(
    db: Session, alert: FavoriteAlert, alert_type: str, content: AlertContent, body: str
) -> str | None:
    """Send one person one alert and write it down; the channel it went out on,
    `alert_waiting.WAITING` for one that waits for a free day, or None."""
    # Read before the send, which ends the transaction.
    user_id, producer_id = cast(UUID, alert.user_id), cast(UUID, alert.producer_id)
    producer_name = alert.producer.name if alert.producer else ""
    queued: list[str] = []  # the WhatsApp message id, once Meta took it
    channel = _send_once(
        db, alert, alert_type, content, body, producer_name, queued.append
    )
    # Only a message that really went out is recorded (MEH-4467): a failed or a
    # waiting one must not use up the business's week or be counted to the owner.
    if channel is None or channel == alert_waiting.WAITING:
        return channel
    row_id = _record_alert_send(
        db,
        user_id,
        producer_id,
        channel,
        alert_type,
        content.post_id,
        alert_late_refusal.fallback(content, body) if queued else None,
    )
    if queued:
        alert_late_refusal.watch(db, queued[0], row_id)
    return channel


def _send_once(  # noqa: PLR0913 — one recipient's row and message
    db: Session,
    alert: FavoriteAlert,
    alert_type: str,
    content: AlertContent,
    body: str,
    producer_name: str,
    on_accepted: Callable[[str], None],
) -> str | None:
    """One message to one person; the channel it went out on, or None.

    MEH-4467: WhatsApp first for a person who switched it on for this business
    (she verified a phone for it, and a push that "went out" may never be
    seen); the browser for everyone else, and when WhatsApp did not take it.
    A phone gets one marketing WhatsApp a day from all businesses together:
    after it, the browser, and with no browser the alert waits for a morning.
    """
    on_whatsapp = _alert_whatsapp_reachable(alert)
    phone = str(alert.user.phone) if on_whatsapp else None
    user_id = alert.user_id  # a row deleted meanwhile can't be read after a commit
    day_is_free = on_whatsapp and marketing_whatsapp.take_marketing_day(
        db, phone, alert_type
    )
    if day_is_free:
        try:
            if _send_whatsapp_alert(
                alert.user.phone,
                producer_name,
                content,
                # MEH-2952: is_business() already drops a test business;
                # a test recipient account is dropped at the send layer.
                test_cause=bool(
                    alert.user.is_test
                    or (alert.producer is not None and alert.producer.is_test)
                ),
                alert_id=cast(UUID, alert.id),
                on_accepted=on_accepted,
            ):
                return _CHANNEL_WHATSAPP
        except Exception as exc:
            log.warning("whatsapp alert failed for user %s: %s", user_id, exc)
        marketing_whatsapp.release_marketing_day(db, phone)
    if alert.push_subscription and push_alert(db, alert, alert_type, content, body):
        return _CHANNEL_PUSH
    if on_whatsapp and not day_is_free:
        if alert_waiting.hold_for_morning(db, alert, alert_type, content, body):
            return alert_waiting.WAITING
    return None


# MEH-4467: how long the push service keeps an alert for a phone that is off or
# asleep. With 0 (the default) such a phone never got it. A rescue bag is
# picked up today, so its alert is never delivered late.
_PUSH_TTL_S = int(timedelta(hours=12).total_seconds())
_PUSH_NOW_OR_NEVER = frozenset({"new_rescue"})


def push_alert(
    db: Session,
    alert: FavoriteAlert,
    alert_type: str,
    content: AlertContent,
    body: str,
) -> bool:
    """One browser alert; True only when the push service took it. A browser
    it says no longer exists is forgotten, as the order push does (MEH-4650)."""
    from app.services.push import PUSH_GONE, PUSH_SENT, send_push_notification

    outcome = send_push_notification(
        cast(dict[str, Any], alert.push_subscription),
        title=content.title,
        body=body,
        url=content.url,
        ttl=0 if alert_type in _PUSH_NOW_OR_NEVER else _PUSH_TTL_S,
    )
    if outcome == PUSH_GONE:
        alert.push_subscription = null()  # type: ignore[assignment]  # an untyped Column
        db.commit()
    return outcome == PUSH_SENT


# MEH-1329: Meta template parameters reject newline / tab / 4+ consecutive
# spaces, and a leading emoji weakens the UTILITY-category classification.
# Strip a leading emoji/symbol run, then collapse every whitespace run to a
# single space.
# MEH-1373: ZWJ + VS16 as explicit escapes — the first version carried them
# as INVISIBLE literals inside the character class, a trap for the next
# editor (copy-paste, linter, merge all silently drop or duplicate them).
_ZWJ = "\u200d"  # zero-width joiner
_VS16 = "\ufe0f"  # variation selector-16 (emoji presentation)
_LEADING_EMOJI = re.compile(
    "^[\\s" + _ZWJ + _VS16 + "\U0001f300-\U0001faff"
    "\U00002600-\U000027bf"
    "\U0001f1e6-\U0001f1ff"
    "]+"
)


def _sanitize_wa_param(text: str) -> str:
    """Emoji-strip + single-line a WhatsApp template body parameter.
    MEH-4443: flattening and the cap are `flatten_wa_param`'s."""
    return flatten_wa_param(_LEADING_EMOJI.sub("", text))


# MEH-4467: on only after Meta approved favorite_alert_he_v2 and Sapir got one
# real message from it. Until then v1 goes out; a tap is handled either way.
FAVORITE_STOP_LIVE = False
_STOP_PREFIX = "stop-updates:"
_RESUME_PREFIX = "resume-updates:"


def _tapped_alert(
    db: Session, message: dict[str, Any], payload: str, prefix: str
) -> FavoriteAlert | str:
    """The alert row a tapped button names, or why it is none of ours."""
    if not payload.startswith(prefix):
        return "not_ours"
    try:
        alert_id = UUID(payload[len(prefix) :])
    except ValueError:
        return "not_ours"
    alert = db.get(FavoriteAlert, alert_id)
    if alert is None:  # the business is no longer in the person's favourites
        return "unknown"
    # DO NOT drop the phone check: the payload is only a row id, and a tap
    # must come from the phone the update went to.
    sender = canonical_il_msisdn(message.get("from"))
    if sender is None or sender != canonical_il_msisdn(alert.user.phone):
        return "wrong_phone"
    return alert


def stop_from_tap(db: Session, message: dict[str, Any]) -> str:
    """A tap on «הפסקת עדכונים מבית העסק»: this business sends that person
    nothing more, on WhatsApp or in the browser. Other businesses and order
    messages go on. Returns what happened, for logs and tests."""
    payload = str((message.get("button") or {}).get("payload") or "")
    alert = _tapped_alert(db, message, payload, _STOP_PREFIX)
    if isinstance(alert, str):
        return alert
    sender = canonical_il_msisdn(message.get("from"))
    name = _sanitize_wa_param(str(alert.producer.name or ""))
    # Two accounts can share a phone; each would go on sending to it.
    for row in db.query(FavoriteAlert).filter(
        FavoriteAlert.producer_id == alert.producer_id,
        FavoriteAlert.whatsapp_opt_in.is_(True) | (FavoriteAlert.id == alert.id),
    ):
        if canonical_il_msisdn(row.user.phone) != sender:
            continue
        # Both, or the browser would take over from WhatsApp (`_send_once`).
        # What the person chose to hear about stays, for the day it is
        # switched on again.
        row.whatsapp_opt_in = False  # type: ignore[assignment]  # an untyped Column
        row.push_subscription = null()  # type: ignore[assignment]  # an untyped Column
    db.commit()
    send_text(
        str(message.get("from")),
        _STOPPED_ONE.format(name=name),
        test_cause=bool(alert.user.is_test or alert.producer.is_test),
        reply_button=(f"{_RESUME_PREFIX}{alert.id}", _RESUME_LABEL),
    )
    return "stopped"


def resume_from_tap(db: Session, message: dict[str, Any]) -> str:
    """A tap on «להחזיר את העדכונים» under the answer to a stop. WhatsApp draws
    every button the same size, so a stop can be pressed by mistake (Sapir
    30/12). Only the account the update went to is switched back on: the stop
    may have reached a second account that never asked for WhatsApp."""
    reply = (message.get("interactive") or {}).get("button_reply") or {}
    alert = _tapped_alert(db, message, str(reply.get("id") or ""), _RESUME_PREFIX)
    if isinstance(alert, str):
        return alert
    sender = str(canonical_il_msisdn(message.get("from")))
    # «הסר» came after the stop: an old button does not take it back.
    blocked = user_phone_verify.is_opted_out(
        db, sender
    ) or not user_phone_verify.can_get_whatsapp(alert.user)
    if not blocked:
        alert.whatsapp_opt_in = True  # type: ignore[assignment]  # an untyped Column
        db.commit()
    name = _sanitize_wa_param(str(alert.producer.name or ""))
    send_text(
        str(message.get("from")),
        _STILL_OFF if blocked else _RESUMED_ONE.format(name=name),
        test_cause=bool(alert.user.is_test or alert.producer.is_test),
    )
    return "blocked" if blocked else "resumed"


_STOPPED_ONE = "הפסקנו את העדכונים מ{name}. לחצתם בטעות? אפשר להחזיר אותם כאן."
_RESUME_LABEL = "להחזיר את העדכונים"  # Meta: 20 characters at most
_RESUMED_ONE = "העדכונים מ{name} חזרו."
_STILL_OFF = (
    "ביקשתם להפסיק את כל ההודעות בוואטסאפ, ולכן העדכונים לא חזרו. "
    "אפשר להפעיל אותם באתר, בעמוד «המועדפים שלי»."
)


def _send_whatsapp_alert(  # noqa: PLR0913 — one alert, its recipient and its two ids
    to: str,
    producer_name: str,
    content: AlertContent,
    test_cause: bool = False,
    alert_id: UUID | None = None,
    on_accepted: Callable[[str], None] | None = None,
) -> bool:
    """True only when Meta took the message (MEH-4467)."""
    # MEH-1329: business-initiated, so send the approved utility template
    # favorite_alert_he_v1 (not a free-form text message). {{1}} = business name,
    # {{2}} = the sanitized headline; content.body carries a newline and is
    # NOT sent over WhatsApp (Meta rejects newline params) — the push channel
    # still gets title+body unchanged. url_path is the leading-"/" path; the
    # domain lives on the Meta template button, not concatenated here.
    # send_template fail-opens on missing config / HTTP errors; fire_alerts()
    # also wraps this call so a transient failure can't break the loop.
    #
    # Both body params run through the sanitizer — a producer name/title with a
    # newline / tab / 4+ spaces (both are unvalidated free text) would otherwise
    # trip Meta 131008. Sanitizing can also collapse an all-emoji value to "" —
    # an empty Meta param is itself a 131008. Skip loudly rather than fire a
    # doomed template (which would only be generically logged by the transport).
    name = _sanitize_wa_param(producer_name)
    # An update whose first line is only emoji still goes out, by its title.
    update_line = _sanitize_wa_param(content.whatsapp_line or "") or _sanitize_wa_param(
        content.title
    )
    if not name or not update_line:
        log.warning(
            "whatsapp alert skipped — empty template param after sanitize "
            "(producer_name=%r, title=%r)",
            producer_name,
            content.title,
        )
        return False
    template = FavoriteAlertHeV1(
        producer_name=name, update_line=update_line, url_path=content.url
    )
    if FAVORITE_STOP_LIVE and alert_id is not None:
        template = FavoriteAlertHeV2(
            **template.model_dump(), payload=f"{_STOP_PREFIX}{alert_id}"
        )
    return send_template(to, template, test_cause=test_cause, on_accepted=on_accepted)
