"""MEH-2618 — «תודיעו לי כשתגיעו ל{עיר}»: the per-city delivery waitlist.

Module:   delivery_waitlist
Purpose:  The one owner of the waitlist's two writes — adding an entry
          (POST /producers/{id}/delivery-waitlist, routers/producers.py) and
          the once-only email fan-out when a business adds a city to its
          delivery areas (PUT /producers/me → BackgroundTasks → notify_cities).
          MEH-4467: notify_reached is the daily catch-up for every other way a
          city is reached (the page came back to the site, an admin's edit,
          nationwide delivery turned on); run_delivery_waitlist_catchup
          runs it at 10:20 Israel, never on Shabbat or a festival.
Touches:  delivery_waitlist rows; services.email.send_email (Resend, fail-open).
Does NOT: decide whether a business is live (that is `is_business()` from
          producer_listing, composed here exactly as the favorite alerts do —
          MEH-2513: a non-live business alerts no one), and does not know
          about favorites or WhatsApp: a signed-in visitor who also wants a
          WhatsApp ping uses the existing favorite-alert panel.
Related:  routers/alerts.py (the account-bound sibling), routers/marketing.py
          (the signed unsubscribe-token pattern this copies), app/data/cities
          (city_key — the ONE comparison form for city strings, MEH-2456).
History:  MEH-2618 (creation). Plan: claude.ai/artifact/2W4LNWVVxUDBSu8gMQQWsW.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from html import escape as html_escape
from typing import Any, Literal
from uuid import UUID

from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwk import OctKey
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.data.cities import city_key, city_variants, town_key
from app.data.site_languages import DEFAULT_LANGUAGE
from app.database import end_transaction
from app.market import MARKET
from app.models import DeliveryWaitlistEntry, Producer, User
from app.rate_limit import within_mailbox_budget
from app.sentry import capture_background_exception
from app.services.email_branding import MUTED
from app.services.booking_still_true import cause_ref
from app.services.email import send_email
from app.services.buyer_language import (
    CustomerEmail,
    booking_words,
    buyer_locale,
    email_language,
    language_frame,
    language_site_url,
    words_in,
)
from app.services.email_layout import MAX_LABEL
from app.services.registration_emails import _button, customer_shell
from app.services.listing_delivery_filters import _delivery_city_condition
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.producer_listing import is_business
from app.services.signup_race import canonical_email
from app.utils.clock import utc_now
from app.models.utc_datetime import as_utc

logger = logging.getLogger(__name__)

__all__ = [
    "add_entry",
    "city_key",
    "create_host_confirm_token",
    "create_unsubscribe_token",
    "decode_unsubscribe_token",
    "inspect_host_confirm_token",
    "claim_host_confirm_send",
    "send_host_confirmation",
    "find_entry",
    "notify_cities",
]

# Stateless signed token, same shape as marketing.py's newsletter one: no DB
# column, no raw email in a GET URL, scope-namespaced so an access/refresh
# token cannot unsubscribe and vice versa, no `exp` — the link in an email
# must keep working months later. `sub` is the ENTRY id, not the email, so the
# token removes exactly one (business, city, email) row and nothing else.
_UNSUBSCRIBE_SCOPE = "delivery_waitlist_unsubscribe"


def _key() -> OctKey:
    return OctKey.import_key(settings.secret_key.encode())


# MEH-2673: the «אשמח לארח נקודת מסירה» confirmation link. Same token shape,
# its own scope, so an unsubscribe link can never confirm hosting and a
# confirmation link can never delete the row.
_HOST_CONFIRM_SCOPE = "delivery_waitlist_host_confirm"
# Unlike the unsubscribe link, a consent link expires: an old mail found
# months later should not still hand the address to a business. 7 days is the
# upper end of the double-opt-in norm (48–72 h for account access, up to a
# week when no access is granted — customer.io / suped guidance, 05/11).
HOST_CONFIRM_TTL = timedelta(days=7)
# One confirmation mail per entry per window, whatever the per-IP limit lets
# through — a stranger re-submitting the form cannot flood the address.
HOST_CONFIRM_RESEND_COOLDOWN = timedelta(hours=24)
# MEH-2673: at most this many confirmation mails per ADDRESS per cooldown
# window, across every business and city. The per-entry cooldown above
# stops a re-submitted form from re-mailing one link; this cap stops a
# stranger from mailing the same inbox once per (business, city) combination.
HOST_CONFIRM_ADDRESS_CAP = 3


def _encode(entry_id: UUID, scope: str, ttl: timedelta | None = None) -> str:
    payload: dict[str, Any] = {"sub": str(entry_id), "scope": scope}
    if ttl is not None:
        payload["exp"] = int(as_utc(utc_now() + ttl).timestamp())
    return jose_jwt.encode({"alg": settings.algorithm}, payload, _key())


def create_unsubscribe_token(entry_id: UUID) -> str:
    return _encode(entry_id, _UNSUBSCRIBE_SCOPE)


def create_host_confirm_token(entry_id: UUID) -> str:
    return _encode(entry_id, _HOST_CONFIRM_SCOPE, HOST_CONFIRM_TTL)


def decode_unsubscribe_token(token: str) -> UUID | None:
    """Entry id for a valid token, else None. Never raises (mirrors
    marketing.decode_unsubscribe_token)."""
    entry_id, _ = _decode(token, _UNSUBSCRIBE_SCOPE)
    return entry_id


def inspect_host_confirm_token(token: str) -> tuple[UUID | None, str]:
    """MEH-2673: (entry id, "ok") · (entry id, "expired") · (None, "invalid").
    The expired case keeps the entry id, so the endpoint can mail a fresh
    link instead of a dead end (the double-opt-in UX norm); it never counts
    as consent."""
    return _decode(token, _HOST_CONFIRM_SCOPE)


def _decode(token: str, scope: str) -> tuple[UUID | None, str]:
    try:
        token_obj = jose_jwt.decode(token, _key(), algorithms=[settings.algorithm])
    except (JoseError, ValueError):
        return None, "invalid"
    if token_obj.claims.get("scope") != scope:
        return None, "invalid"
    # joserfc's decode does not check `exp`; a token that carries one is
    # checked here (unsubscribe tokens carry none and never expire).
    sub = token_obj.claims.get("sub")
    try:
        entry_id = UUID(str(sub))
    except (ValueError, TypeError):
        return None, "invalid"
    exp = token_obj.claims.get("exp")
    if exp is not None:
        # bool is an int subclass: `exp: true` is garbage, not "expired".
        if isinstance(exp, bool) or not isinstance(exp, int | float):
            return None, "invalid"
        if exp < as_utc(utc_now()).timestamp():
            return entry_id, "expired"
    return entry_id, "ok"


def _stored_keys(city: str) -> set[str]:
    """Every key a saved request for this town may hold: `town_key` since the
    everyday names are folded, the typed spelling's own key before that."""
    return {k for k in (town_key(city), *map(city_key, city_variants(city))) if k}


def find_entry(
    db: Session, producer_id: UUID, *, city: str, email: str
) -> DeliveryWaitlistEntry | None:
    return (
        db.query(DeliveryWaitlistEntry)
        .filter(
            DeliveryWaitlistEntry.producer_id == producer_id,
            DeliveryWaitlistEntry.city_key.in_(_stored_keys(city)),
            DeliveryWaitlistEntry.email == canonical_email(email),
        )
        .first()
    )


def add_entry(  # noqa: PLR0913 — what the visitor sent, by name
    db: Session,
    producer: Producer,
    *,
    email: str,
    city: str,
    user: User | None,
    locale: str | None = None,
) -> DeliveryWaitlistEntry:
    """Add (not commit) one waitlist row. The caller checks for the duplicate
    first (find_entry) so it can answer 200/exists instead of 201 — the UNIQUE
    constraint is the backstop, not the interface.

    A signed-in visitor with NO profile city gets this city written to her
    profile: it is the city the favorite-alert geo filter (MEH-1360) reads,
    and asking her again elsewhere is the friction this feature removes. An
    existing profile city is never overwritten — a recent explicit choice wins.
    """
    entry = DeliveryWaitlistEntry(
        producer_id=producer.id,
        city=city.strip(),
        city_key=town_key(city),
        email=canonical_email(email),
        user_id=user.id if user is not None else None,
        buyer_locale=locale,
    )
    db.add(entry)
    if user is not None and not (user.city or "").strip():
        user.city = city.strip()  # type: ignore[assignment]
    return entry


def _producer_url(producer_id: UUID, locale: str) -> str:
    # The UUID route, not the slug: it always resolves (retired slugs, renames).
    return f"{language_site_url(locale)}/producer/{producer_id}"


def _unsubscribe_url(entry_id: UUID, locale: str) -> str:
    return (
        f"{language_site_url(locale)}/delivery-waitlist/unsubscribe"
        f"?token={create_unsubscribe_token(entry_id)}"
    )


def _email_copy(
    producer_name: str,
    city: str,
    producer_id: UUID,
    entry_id: UUID,
    locale: str = DEFAULT_LANGUAGE,
) -> tuple[str, str, str]:
    """Subject, text and HTML."""
    # Copy approved by Sapir 30/10 («מאשרת הכל», thread «בירור הודעה כשקבוצת
    # רכש לא מגיעה לעיר»). {city} is the VISITOR's spelling — it is her city.
    # MEH-3594: no «צוות מהמקור» line here. The unsubscribe line follows it,
    # so text_to_html could not drop it, and the frame footer signed it again.
    words = booking_words(locale)
    facts = {"business": producer_name, "city": words_in(locale).town(city)}
    subject = words.DELIVERY_OPENED_SUBJECT.format(**facts)
    # MEH-4467: the button says where it goes, and the opt-out is a quiet link
    # under it, apart from the closing line.
    news = words.DELIVERY_OPENED.format(**facts)
    order = words.ORDER_FROM.format(**facts)
    order = order if len(order) <= MAX_LABEL else words.ORDER
    opt_out, about = words.STOP_UPDATES, words.ABOUT_MEHAMAKOR
    page, off = _producer_url(producer_id, locale), _unsubscribe_url(entry_id, locale)
    body = (
        f"{words.GREETING}\n\n{news}\n\n{order}: {page}\n\n{opt_out}: {off}\n\n{about}"
    )
    e = html_escape
    quiet = (
        f'<tr><td style="padding:6px 22px 24px;text-align:right;font-size:13px;color:{MUTED};line-height:1.7;">'
        f'<a href="{e(off)}" style="color:{MUTED};text-decoration:underline;">{e(opt_out)}</a>'
        f'<div style="margin:14px 0 0;">{e(about)}</div></td></tr>'
    )
    html = customer_shell(
        e(subject), e(news), _button(page, order) + quiet, lang=locale
    )
    return subject, body, html


def notify_cities(db: Session, producer_id: UUID, cities: list[str]) -> None:
    """Background-task entry point; releases the connection when done.

    MEH-2889: the session is the request's, and the early returns below (no
    live producer, no entries) left its read transaction open while later
    tasks ran. Ending the transaction returns the connection to the pool
    without detaching the caller's instances (see alerts.fire_alerts).
    """
    try:
        _notify_cities(db, producer_id, cities)
    finally:
        end_transaction(db)


def still_reached(db: Session, entry: DeliveryWaitlistEntry) -> bool:
    """The business is on the site and delivers to her town now."""
    return (
        db.query(Producer.id)
        .filter(
            Producer.id == entry.producer_id,
            is_business(),
            _delivery_city_condition(str(entry.city)),
        )
        .first()
        is not None
    )


def notify_reached(db: Session) -> int:
    """MEH-4467: mail everyone still waiting whose business is on the site and
    delivers to her town today. Returns how many (business, town) pairs were due.
    notify_cities hears only of a town the owner adds to a live page."""
    waiting = (
        db.query(DeliveryWaitlistEntry.producer_id, DeliveryWaitlistEntry.city)
        .join(Producer, Producer.id == DeliveryWaitlistEntry.producer_id)
        .filter(DeliveryWaitlistEntry.notified_at.is_(None), is_business())
        .distinct()
        .all()
    )
    reached = [
        (producer_id, city)
        for producer_id, city in waiting
        if db.query(Producer.id)
        .filter(Producer.id == producer_id, _delivery_city_condition(city))
        .first()
    ]
    for producer_id, city in reached:
        _notify_cities(db, producer_id, [city])
    return len(reached)


def _notify_cities(db: Session, producer_id: UUID, cities: list[str]) -> None:
    """Mail every not-yet-notified entry whose city_key is among `cities`.

    Runs as a FastAPI BackgroundTask after PUT /producers/me committed the new
    delivery areas (producer_me.py — the same hop the favorite `delivery_area`
    alert takes, with the same `new_cities` list). Delivery is BEST-EFFORT,
    like every other mail in the app: `send_email` is fail-open by contract
    (services/email.py: a missing key, an empty recipient or a Resend error
    is reported to Sentry and swallowed, it never raises), so `notified_at`
    means "handed to the mailer once", not "delivered". There is no retry;
    a delivery failure is visible in Sentry, not in this table. The
    `except` below is defence for a mailer that one day raises; in that case
    the row stays un-notified and the daily catch-up retries it.
    Nothing is sent for a business that is not live (MEH-2513: every link
    points at a page that is a 404 for the public); notify_reached mails her
    once the page is back.
    """
    keys = {k for c in cities for k in _stored_keys(c)}
    if not keys:
        return
    producer = (
        db.query(Producer).filter(Producer.id == producer_id, is_business()).first()
    )
    if producer is None:
        return
    waiting = (
        db.query(DeliveryWaitlistEntry.id)
        .filter(
            DeliveryWaitlistEntry.producer_id == producer_id,
            DeliveryWaitlistEntry.city_key.in_(keys),
            DeliveryWaitlistEntry.notified_at.is_(None),
        )
        .all()
    )
    for (entry_id,) in waiting:
        # MEH-4467: held until it is stamped, so the daily run and an owner's
        # save at the same minute never mail one person twice.
        entry = (
            db.query(DeliveryWaitlistEntry)
            .filter(
                DeliveryWaitlistEntry.id == entry_id,
                DeliveryWaitlistEntry.notified_at.is_(None),
            )
            .with_for_update(skip_locked=True)
            .populate_existing()
            .first()
        )
        if entry is None:
            db.commit()
            continue
        subject, body, html = _email_copy(
            producer.name,  # type: ignore[arg-type]
            entry.city,  # type: ignore[arg-type]
            producer.id,  # type: ignore[arg-type]
            entry.id,  # type: ignore[arg-type]
            buyer_locale(entry),
        )
        try:
            # MEH-2952: is_business() above already drops a test row; the
            # flag is the send layer's own guard for the same rule.
            send_email(
                entry.email,  # type: ignore[arg-type]
                subject,
                body,
                html=html,
                test_cause=bool(producer.is_test),
                kind="delivery_city_opened",
                about=cause_ref("delivery_waitlist", entry.id),
            )
        except Exception as exc:  # noqa: BLE001 — defence only; see docstring
            logger.warning(
                "delivery_waitlist: send failed for entry %s: %s", entry.id, exc
            )
            db.commit()  # lets the row go, still un-notified
            continue
        entry.notified_at = utc_now()  # type: ignore[assignment]
        db.commit()


def _host_confirm_copy(
    producer_name: str, city: str, entry_id: UUID, locale: str = DEFAULT_LANGUAGE
) -> tuple[str, str]:
    # MEH-2673 — copy approved word for word by Sapir 05/11 («מאשרת», thread
    # «בדיקת פתרון לניהול נקודות איסוף לבתי עסק»). Neutral reader address
    # per ADR-037.
    words = booking_words(locale)
    facts = {"business": producer_name, "city": words_in(locale).town(city)}
    url = (
        f"{language_site_url(locale)}/delivery-waitlist/host-confirm"
        f"?token={create_host_confirm_token(entry_id)}"
    )
    return (
        words.HOST_POINT_SUBJECT.format(**facts),
        words.HOST_POINT_BODY.format(**facts, url=url),
    )


def host_mail_args(
    entry: DeliveryWaitlistEntry, producer: Producer
) -> tuple[UUID, CustomerEmail, str, str]:
    """What `send_host_confirmation` needs, read before the commit that expires
    the row."""
    return (
        entry.id,  # type: ignore[return-value]
        CustomerEmail(entry.email, entry.buyer_locale),
        entry.city,
        producer.name,
    )


def send_host_confirmation(
    entry_id: UUID,
    email: str,
    city: str,
    producer_name: str,
    test_cause: bool = False,
) -> None:
    """MEH-2673: mail the «אשמח לארח» confirmation link to the address that
    ticked the box. Until the link is clicked `wants_to_host` stays False, so
    an address typed by someone else never reaches the business. Runs as a
    BackgroundTask and reads nothing from the DB — the caller passes what the
    copy needs (`email` carries the reader's language). Fail-open like every
    mail (send_email never raises)."""
    subject, body = _host_confirm_copy(
        producer_name, city, entry_id, email_language(email)
    )
    # MEH-2952: `test_cause` — the business or the signed-in visitor is a
    # seeded test row.
    send_email(
        email,
        subject,
        body,
        test_cause=test_cause,
        kind="delivery_host_confirm",
        **language_frame(email, subject, body),
    )


HostConfirmVerdict = Literal["send", "already_sent", "limit_reached"]


def claim_host_confirm_send(
    db: Session, entry: DeliveryWaitlistEntry
) -> HostConfirmVerdict:
    """MEH-2673: "send" (and stamps the entry) when a confirmation mail may
    go out now. Two guards, both per cooldown window, each with its own
    verdict so the form never says «check your inbox» for a mail that never
    went: "already_sent" = THIS entry was mailed within the window (a
    re-submitted form does not re-mail the same link — the link is in the
    inbox); "limit_reached" = the ADDRESS hit HOST_CONFIRM_ADDRESS_CAP across
    every business and city (one row per (business, city, email) would
    otherwise let a stranger mail the same inbox once per combination —
    nothing was sent for this entry). Each link confirms one entry only, so
    a second business within the window still gets its own mail. The caller
    commits.

    Serialised per address with a transaction-scoped advisory lock, so two
    simultaneous submits cannot both read "under the cap" and both mail —
    the lock is released at the caller's commit/rollback.

    Accepted limits (reviewed 05/11, MEH-2673): (a) a third party who knows
    an address can burn its cap with three other business/city combos, so
    the real request answers "limit_reached" for up to 24 h — the cost is a
    one-day delay on an opt-in, not data exposure, and the route's per-IP
    limit makes it manual work. Spellings of one inbox (a `+tag`, Gmail dots)
    share one budget, counted in memory beside the rows (MEH-4900)."""
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:email))"),
        {"email": entry.email},
    )
    now = utc_now()
    window_start = now - HOST_CONFIRM_RESEND_COOLDOWN
    if (
        entry.host_confirm_sent_at is not None
        and entry.host_confirm_sent_at > window_start
    ):
        return "already_sent"
    sent_to_address = (
        db.query(DeliveryWaitlistEntry.id)
        .filter(
            DeliveryWaitlistEntry.email == entry.email,
            DeliveryWaitlistEntry.host_confirm_sent_at > window_start,
        )
        .count()
    )
    if sent_to_address >= HOST_CONFIRM_ADDRESS_CAP or not within_mailbox_budget(
        f"{HOST_CONFIRM_ADDRESS_CAP}/day", "host-confirm", str(entry.email)
    ):
        return "limit_reached"
    entry.host_confirm_sent_at = now  # type: ignore[assignment]
    return "send"


# ---------- the daily catch-up (MEH-4467) ----------

WAITLIST_CATCHUP_CRON = "20 10 * * *"
WAITLIST_CATCHUP_TZ = MARKET.time_zone


# REUSES: app/services/document_expiry_email.py — heartbeat + fresh session,
# never raises into the scheduler thread.
@heartbeat(
    "delivery-waitlist-daily",
    cron_monitor_config(WAITLIST_CATCHUP_CRON, timezone=WAITLIST_CATCHUP_TZ),
)
def run_delivery_waitlist_catchup() -> None:
    from app.database import SessionLocal
    from app.services.hebrew_calendar import is_rest_day
    from app.utils.clock import israel_today

    if is_rest_day(israel_today()):
        return
    db = SessionLocal()
    try:
        due = notify_reached(db)
        logger.info("[DELIVERY-WAITLIST] run complete, %d due", due)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="delivery_waitlist_catchup")
        logger.error("[DELIVERY-WAITLIST] run crashed", exc_info=True)
    finally:
        db.close()


def register_delivery_waitlist_catchup(scheduler: Any) -> None:
    """MEH-4467: daily at 10:20 Israel."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_delivery_waitlist_catchup,
        CronTrigger.from_crontab(WAITLIST_CATCHUP_CRON, timezone=WAITLIST_CATCHUP_TZ),
        id="meh_4467_delivery_waitlist_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
