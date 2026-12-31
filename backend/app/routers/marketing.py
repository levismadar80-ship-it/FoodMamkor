"""Marketing-facing endpoints: homepage stats, newsletter signup, contact form.

These are used by the public site (hero social-proof bar, footer newsletter,
about page contact form). All endpoints are anonymous — no auth required.
"""

from datetime import datetime, timedelta, timezone
from html import escape
from typing import Any
import logging

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwk import OctKey
from joserfc.jwt import JWTClaimsRegistry
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.utils.clock import utc_now
from app.services.email_branding import CARD_BORDER, MUTED, TEXT
from app.services.advertising_mail import NEWSLETTER_ADVERTISING_VERSIONS
from app.services import admin_digest, day_cap  # MEH-4900
from app.services.whatsapp_templates import flatten_wa_param
from app.services.email_layout import button, frame, note_row
from app.services.email import send_email
from app.services.email_link_token import one_click_headers, read_link, sign_link
from app.services.holiday_campaigns import ONE_CLICK_PATH
from app.services.human_check import require_human  # MEH-4467
from app.services.newsletter_consents import end_subscription
from app.services.newsletter_sync import sync_subscribe, sync_unsubscribe
from app.services.offer_supply import opportunities_tab_shown
from app.services.weekly_owner_summary import (
    decode_unsubscribe_token as decode_weekly_unsubscribe_token,
)
from app.services.producer_listing import (
    catalog_default_availability_condition,
    is_business,  # MEH-2459
)
from app.database import get_db
from app.models import (
    Category,
    ContactMessage,
    NewsletterSubscriber,
    Producer,
)
from app.rate_limit import email_from_body, limiter, public_read_key
from app.sentry import capture_background_exception

# MEH-460 Pkg 5 (FINAL): schemas relocated to app.schemas.schemas per ADR-006 R1.
from app.schemas.schemas import (
    CONTACT_TOPIC_LABELS,
    ContactIn,
    NewsletterConfirmIn,
    NewsletterIn,
    NewsletterUnsubscribeIn,
    OpportunitiesTabOut,
    WeeklySummaryUnsubscribeIn,
    StatsOut,
)
from app.services.signup_race import canonical_email

logger = logging.getLogger(__name__)

router = APIRouter(tags=["marketing"])


# ============================================================
# NEWSLETTER UNSUBSCRIBE TOKEN (MEH-1330)
# ============================================================
# Stateless signed token so the unsubscribe link needs no DB column and never
# puts a raw (forgeable) email in a GET URL. Reuses the existing joserfc/JWT
# util + SECRET_KEY (same key derivation as app/auth.py:_jwt_key) — no new
# dependency. Scope-namespaced so an access/refresh token can't unsubscribe,
# and vice-versa. No `exp`: unsubscribe links must keep working months later
# (compliance) — the token only ever authorizes removing its own address.
_UNSUBSCRIBE_SCOPE = "newsletter_unsubscribe"


def _unsubscribe_key() -> OctKey:
    return OctKey.import_key(settings.secret_key.encode())


def create_unsubscribe_token(email: str) -> str:
    return sign_link(_UNSUBSCRIBE_SCOPE, email)


def decode_unsubscribe_token(token: str) -> str | None:
    """Return the subscriber email for a valid unsubscribe token, else None.

    Never raises — mirrors app/auth.py:decode_refresh_token. Any failure
    (bad signature, wrong/absent scope, malformed) resolves to None so the
    endpoint returns a calm error state instead of a 500.
    """
    return read_link(_UNSUBSCRIBE_SCOPE, token) or None


# ============================================================
# NEWSLETTER CONFIRM TOKEN (MEH-3300 / D13 — double opt-in)
# ============================================================
# Same key and shape as the unsubscribe token, but its own scope (so neither
# link can do the other's job) and an `exp` 48 h out, which is required: a
# token without one is refused. `_utcnow` is a seam for the expiry tests.
_CONFIRM_SCOPE = "newsletter_confirm"

# MEH-4210: names the wording a subscriber saw when she consented, stored in
# newsletter_subscribers.consent_version. The wording behind this key: the
# footer form (he.json nav.footer.newsletter_*) and the confirm page and email
# «אישור הרשמה למיילים של מהמקור, ובהם פרסומת». A new wording gets a new key, so every row
# keeps pointing at what its subscriber actually read:
# tests/test_meh4210_consent_wording_pinned.py fails when the wording changes
# under an unchanged key.
# MEH-4359: v2 = the welcome email without the emoji and the «!»; same words.
# MEH-4779: v3 = the confirm and welcome emails describe the site in the approved words.
# MEH-3652: v4 = the same words with commas and colons instead of long dashes.
# MEH-4467: v5 = the same words, the small grey text is darker.
# MEH-4467: v6 = the form, the confirm email and the confirm page say the mail
# includes advertising. The
# versions that said so are in services/advertising_mail.py: a new key whose
# wording still does joins them, or its subscribers get no holiday email.
# MEH-4467: v7 = the same consent; the field is named «עדכונים במייל» and the
# privacy link has a text of its own.
# MEH-4467: v8 = the same consent in a shorter line under the form, and what the
# mail brings (businesses before a holiday) above it (Sapir 26/12).
# MEH-4467: v9 = v8's words, joined with another branch's.
# MEH-4467: v10 = the same consent; the line above the form says that an email
# comes before the holidays (Sapir 28/12).
# MEH-4467: v11 = v10's words; the two emails are set in 16px, not 15.
NEWSLETTER_CONSENT_VERSION = "2026-12-footer-v11"
# What a confirm link without `cv` agreed to: links mailed before `cv` existed.
_LINK_BEFORE_CV = "2026-12-footer-v4"
CONFIRM_TTL = timedelta(hours=48)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def create_confirm_token(email: str) -> str:
    exp = int((_utcnow() + CONFIRM_TTL).timestamp())
    # cv = the wording she saw. The link lives 48 h, so a click can come after
    # the wording changed, and must record what she read (MEH-4467).
    payload = {
        "sub": email,
        "scope": _CONFIRM_SCOPE,
        "exp": exp,
        "cv": NEWSLETTER_CONSENT_VERSION,
    }
    return jose_jwt.encode({"alg": settings.algorithm}, payload, _unsubscribe_key())


def decode_confirm_token(token: str) -> str | None:
    """Return the email for a valid, unexpired confirm token, else None. Never raises."""
    read = _read_confirm_token(token)
    return read[0] if read else None


def _read_confirm_token(token: str) -> tuple[str, str] | None:
    """(email, the wording she saw), or None. Never raises."""
    try:
        token_obj = jose_jwt.decode(
            token, _unsubscribe_key(), algorithms=[settings.algorithm]
        )
        JWTClaimsRegistry(
            now=int(_utcnow().timestamp()), leeway=0, exp={"essential": True}
        ).validate(token_obj.claims)
    except (JoseError, ValueError):
        return None
    if token_obj.claims.get("scope") != _CONFIRM_SCOPE:
        return None
    sub = token_obj.claims.get("sub")
    if not isinstance(sub, str) or not sub:
        return None
    return sub, str(token_obj.claims.get("cv") or _LINK_BEFORE_CV)


# ============================================================
# STATS — GET /stats
# ============================================================


@router.get("/stats", response_model=StatsOut)
@limiter.limit("60/minute", key_func=public_read_key)
def get_stats(request: Request, db: Session = Depends(get_db)) -> StatsOut:
    # MEH-1986: same default-hide rule as the catalog. This is the count the
    # home page publishes as "how many businesses are on the site"
    # (use-home-page.js:258), so it has to be the number a visitor can then
    # actually browse to. Converting /producers/count without this one would
    # not have fixed the disagreement, only moved it between the two.
    producers_count = (
        db.query(func.count(Producer.id))
        .filter(
            is_business(),  # MEH-2459
            catalog_default_availability_condition(),
        )
        .scalar()
        or 0
    )
    categories_count = db.query(func.count(Category.id)).scalar() or 0
    return StatsOut(
        producers_count=int(producers_count),
        categories_count=int(categories_count),
    )


@router.get("/opportunities-tab", response_model=OpportunitiesTabOut)
@limiter.limit("60/minute", key_func=public_read_key)
def get_opportunities_tab(
    request: Request, db: Session = Depends(get_db)
) -> OpportunitiesTabOut:
    """Whether the phone's bottom bar has «הזדמנויות» (28/12/2026)."""
    return OpportunitiesTabOut(shown=opportunities_tab_shown(db))


# MEH-4900: the mail plan is 100 a day (email_day_warning.DAILY_LIMIT), and
# verification and password mails come out of the same 100. These two forms are
# open to anyone, so together they stop below it: a confirmation can bring one
# welcome mail, so 2 x 25 + 20 = 70 at most.
NEWSLETTER_CONFIRMS_PER_DAY = 25
CONTACT_MAILS_PER_DAY = 20
NEWSLETTER_FULL_DETAIL = api_error_detail(
    "newsletter_full", "לא הצלחנו לשלוח היום מייל אישור. אפשר לנסות שוב מחר."
)
# How much of a message past the count goes into the morning email.
CONTACT_DIGEST_CHARS = 300

# ============================================================
# NEWSLETTER — POST /newsletter
# ============================================================


@router.post("/newsletter", status_code=201, response_model=None)
@limiter.limit("5/hour")  # SECURITY FIX #2: prevent mailbombing
@limiter.limit("3/hour", key_func=email_from_body)  # MEH-3300: per address
@limiter.limit("5/day", key_func=email_from_body)  # ...and per day, any IP
def subscribe_newsletter(
    request: Request,
    data: NewsletterIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3300 (D13): double opt-in. Nothing is written here.

    A new address gets a confirmation email; the row, the Resend sync and the
    welcome email wait for POST /newsletter/confirm. An address on the list
    that already agreed to advertising gets no email; one that agreed to an
    older wording gets the confirmation, the only way it can agree to this one
    (MEH-4467). The answer is the same for all, so it never reveals who is
    subscribed.
    """
    require_human(request, "newsletter")  # MEH-4467
    # MEH-4900: before the lookup, so a full day answers every address alike.
    if not day_cap.take("newsletter-confirm", NEWSLETTER_CONFIRMS_PER_DAY):
        raise HTTPException(status_code=429, detail=NEWSLETTER_FULL_DETAIL)
    email = canonical_email(data.email)
    existing = (
        db.query(NewsletterSubscriber)
        .filter(NewsletterSubscriber.email == email)
        .first()
    )
    if existing:
        # MEH-2611: a row that predates the Resend sync still reaches Resend;
        # sync_subscribe never clears an existing opt-out.
        background_tasks.add_task(sync_subscribe, email)
    if (
        existing is None
        or existing.consent_version not in NEWSLETTER_ADVERTISING_VERSIONS
    ):
        # Background, like the existing-row branch, so the response time does
        # not tell a new address from a subscribed one (reviewer, PR #4636).
        background_tasks.add_task(_send_newsletter_confirm, email)
    return {"detail": "שלחנו מייל לאישור. ההרשמה תושלם אחרי לחיצה על הקישור שבו."}


@router.post("/newsletter/confirm", status_code=200, response_model=None)
@limiter.limit("20/hour")
def confirm_newsletter(
    request: Request,
    data: NewsletterConfirmIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3300: the confirm page POSTs the token from a button click (a GET
    from a mail scanner confirms nothing). Idempotent: a second click is 200
    and sends no second welcome."""
    read = _read_confirm_token(data.token)
    if read is None:
        raise HTTPException(status_code=400, detail="הקישור אינו תקין או שפג תוקפו.")
    email, version = canonical_email(read[0]), read[1]
    exists: Any = (
        db.query(NewsletterSubscriber)
        .filter(NewsletterSubscriber.email == email)
        .first()
    )
    created = False
    if exists and (
        exists.consented_at is None
        or (
            version in NEWSLETTER_ADVERTISING_VERSIONS
            and exists.consent_version not in NEWSLETTER_ADVERTISING_VERSIONS
        )
    ):
        # MEH-4210: a row from before the consent record proves it now, once.
        # MEH-4467: and one that agreed to «updates» only can agree to
        # advertising too. Otherwise a row keeps its first consent.
        if exists.consented_at is not None:
            exists.earlier_consented_at = exists.consented_at
            exists.earlier_consent_version = exists.consent_version
        exists.consented_at = utc_now()
        exists.consent_version = version
        db.commit()
    if not exists:
        # MEH-4210: the click is the consent; record when and on which wording.
        db.add(
            NewsletterSubscriber(
                email=email,
                consented_at=utc_now(),
                consent_version=version,
            )
        )
        try:
            db.commit()
            created = True
        except IntegrityError:  # a parallel click won the insert
            db.rollback()
    background_tasks.add_task(sync_subscribe, email, resubscribe=True)
    if created:
        background_tasks.add_task(_send_newsletter_welcome, email)
    return {"detail": "ההרשמה אושרה. נכתוב כשיש משהו ששווה לספר."}


def _send_newsletter_confirm(email: str) -> None:
    """Says what she agrees to; the consent is the click on the page it opens
    (MEH-3300, MEH-4467). No offer in it: it answers a request, it is not
    advertising. Fail-open like every send_email call."""
    token = create_confirm_token(email)
    confirm_url = f"{settings.frontend_url}/newsletter/confirm?token={token}"
    subject = "אישור הרשמה למיילים של מהמקור, ובהם פרסומת"
    body = (
        "קיבלנו בקשה לשלוח לכתובת הזאת מיילים של מהמקור: עדכונים ופרסומת לאתר ולבתי העסק שבו, "
        "למשל לקראת חגים. כדי להסכים, לחצו על הכפתור ואשרו בעמוד שייפתח. אפשר לבטל בקישור שבכל מייל. "
        "הקישור תקף ל-48 שעות. לא ביקשתם? אפשר להתעלם מהמייל, ולא ישתנה דבר."
    )
    html_body = frame(
        subject,
        f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.8;margin:0 0 24px;">{body}</p>
        """,
        button(confirm_url, "להמשך לאישור")
        + note_row(
            f"""\
            <hr style="border:none;border-top:1px solid {CARD_BORDER};margin:0 0 20px;">
            <p style="color:{MUTED};font-size:12px;line-height:1.6;margin:0;">
            מהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.
            </p>
            """
        ),
    )
    plain = f"{subject}\n\n{body}\n\nלהמשך לאישור: {confirm_url}\n\nמהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק."
    send_email(email, subject, plain, html=html_body, kind="newsletter_confirm")


def _send_newsletter_welcome(email: str) -> None:
    """Send a welcome email to new newsletter subscribers. Fail-open."""
    # MEH-1322: derive the host from the single backend URL constant
    # (settings.frontend_url, canonical mehamakor.co.il) instead of hardcoding.
    # MEH-1330: /newsletter/unsubscribe is now a real route carrying a signed
    # token so one click removes the address (RFC-8058-style one-click).
    token = create_unsubscribe_token(email)
    unsubscribe_url = f"{settings.frontend_url}/newsletter/unsubscribe?token={token}"
    html_body = frame(
        "ברוכים הבאים למהמקור",
        f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.8;margin:0 0 20px;">תודה שהצטרפתם.</p>
            <p style="color:{TEXT};font-size:16px;line-height:1.8;margin:0 0 24px;">
            נכתוב כשיש משהו ששווה לספר: בית עסק חדש, אירוע קרוב או מתכון של העונה. בלי ספאם, ואפשר לבטל בכל רגע.
            </p>
            <hr style="border:none;border-top:1px solid {CARD_BORDER};margin:0 0 20px;">
            <p style="color:{MUTED};font-size:12px;line-height:1.6;margin:0;">
            מהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.<br>
            <a href="{unsubscribe_url}" style="color:{MUTED};text-decoration:underline;">לבטל הרשמה</a>
            </p>
        """,
    )
    plain = (
        "ברוכים הבאים למהמקור\n\n"
        "תודה שהצטרפתם.\n\n"
        "נכתוב כשיש משהו ששווה לספר: בית עסק חדש, אירוע קרוב או מתכון של העונה. "
        "בלי ספאם, ואפשר לבטל בכל רגע.\n\n"
        "צוות מהמקור\n\n"
        f"לבטל הרשמה: {unsubscribe_url}\n"
        "מהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק."
    )
    send_email(
        email,
        "ברוכים הבאים למהמקור",
        plain,
        html=html_body,
        headers=one_click_headers(ONE_CLICK_PATH, token),
        kind="newsletter_welcome",
    )


def end_by_token(db: Session, token: str, background_tasks: BackgroundTasks) -> bool:
    """Take the address the token names off the list, here and at Resend.
    False = a bad token. Used by the page's POST below and by the mail
    client's own button (routers/newsletter_one_click.py)."""
    email = decode_unsubscribe_token(token)
    if not email:
        return False
    address = canonical_email(email)
    end_subscription(db, address)
    db.commit()
    background_tasks.add_task(sync_unsubscribe, address)
    return True


@router.post("/newsletter/unsubscribe", status_code=200, response_model=None)
@limiter.limit("20/hour")
def unsubscribe_newsletter(
    request: Request,
    data: NewsletterUnsubscribeIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """One-click newsletter unsubscribe via the signed token in the email link.

    Idempotent: a valid token whose address is already gone still returns 200
    (the desired end-state — not subscribed — is reached either way). An
    invalid/expired/wrong-scope token returns 400 with a gentle Hebrew message
    and no stack trace. Never reveals whether the address existed.
    """
    if not end_by_token(db, data.token, background_tasks):
        raise HTTPException(status_code=400, detail="הקישור אינו תקין או שפג תוקפו.")
    return {"detail": "הוסרת מרשימת התפוצה."}


# ============================================================
# WEEKLY OWNER SUMMARY UNSUBSCRIBE (MEH-3079)
# ============================================================


@router.post("/weekly-summary/unsubscribe", status_code=200)
@limiter.limit("20/hour")
def unsubscribe_weekly_summary(
    request: Request,
    data: WeeklySummaryUnsubscribeIn,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Stop the weekly summary email for the business named in the token.

    The token is the authorization (subject = producer id, scope
    `weekly_summary_unsubscribe`), so the link works from the email without
    logging in and can only opt out its own business. Idempotent.
    """
    # REUSES: unsubscribe_newsletter above — signed token, idempotent 200,
    # gentle Hebrew 400, never reveals whether the business exists.
    producer_id = decode_weekly_unsubscribe_token(data.token)
    if producer_id is None:
        raise HTTPException(status_code=400, detail="הקישור אינו תקין או שפג תוקפו.")
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is not None and not producer.weekly_summary_opt_out:
        producer.weekly_summary_opt_out = True  # type: ignore[assignment]
        db.commit()
    return {"detail": "הסיכום השבועי לא יישלח עוד."}


# MEH-1349: the duplicate GET /cities that lived here (producer ∪ delivery-area
# union) was DEAD CODE — routers/cities.py registers first in router_registry.py,
# so this route never matched. Removed per the single-authority rule
# (.claude/rules/db.md § two parallel mechanisms). The live endpoint is
# backend/app/routers/cities.py.


@router.post("/contact", status_code=200, response_model=None)
@limiter.limit("5/hour")  # SECURITY FIX #2: cap contact form abuse
def submit_contact(
    request: Request, data: ContactIn, db: Session = Depends(get_db)
) -> dict[str, Any]:
    require_human(request, "contact")  # MEH-4467
    # MEH-1113: unify inbound routing — every submission carries a topic
    # (None → "general"). No DB column: the Hebrew label is prepended to the
    # stored message and used in the email subject so admins can eyeball the
    # topic without a schema migration.
    label = CONTACT_TOPIC_LABELS[data.topic or "general"]
    stored_message = f"נושא: {label}\n\n{data.message.strip()}"
    msg = ContactMessage(
        name=data.name.strip(),
        email=canonical_email(data.email),
        message=stored_message,
        source="contact",
    )
    db.add(msg)
    db.commit()

    # Always log, so a message is noticed even if the email about it fails. The
    # row has who wrote and what; the log only says that somebody did.
    logger.info("New contact message: id=%s topic=%s", msg.id, label)

    # Send an email to CONTACT_EMAIL (or fall back to ADMIN_EMAIL when
    # unset). Fail-open per CLAUDE.md: the DB row is the source of truth,
    # so Resend errors must never break the public form.
    # MEH-1588: the guard lives HERE, at the call site, not only inside the
    # helper — it must cover everything the helper does, not just the send. The
    # visitor has already been promised a reply and the row is already
    # committed, so no notification failure may turn a saved submission into an
    # error response.
    try:
        # MEH-4900: a day of messages must not use up the mail that sign-up and
        # passwords need. Past the count they come together in the admin's
        # morning email, so each is still read.
        if day_cap.take("contact-mail", CONTACT_MAILS_PER_DAY):
            _send_contact_email(msg, label)
        else:
            admin_digest.defer(
                admin_digest.CHECK,
                "פנייה מהאתר: "
                + flatten_wa_param(
                    f"{msg.name}, {msg.email}. {msg.message}", CONTACT_DIGEST_CHARS
                ),
            )
    except Exception as exc:  # noqa: BLE001 — fail-open, submission already saved
        # REUSES: app/sentry.py:73 capture_background_exception — fail-open,
        # no-ops when the SDK is absent or BACKEND_SENTRY_DSN is unset, and
        # never raises. Called BEFORE the log line per the docstring there
        # (getsentry/sentry-python#1468: a capture following a logging call can
        # be dropped by event deduplication).
        capture_background_exception(exc, task="contact_email")
        logger.error(
            "[CONTACT EMAIL] Notification failed for submission %s — row saved, "
            "admin NOT notified: %s",
            msg.id,
            exc,
        )

    # MEH-1588: states the same 3-business-day SLA as the frontend
    # (messages/he.json:2882 "response_time_inline", :2884 "response_sla").
    # The previous string was vague where the frontend is numeric, and
    # plural-addressed where the brand voice is feminine singular (ADR-014).
    # No emoji: this renders as a UI toast, outside the email/WhatsApp/share
    # carve-out in docs/BRAND.md:70-72.
    # No en variant exists because the backend has NO i18n mechanism at all
    # (nothing reads Accept-Language); every response string is hardcoded and
    # the locale split lives entirely in the frontend dictionaries.
    return {"detail": "תודה, נחזור אליכם תוך 3 ימי עסקים"}


def _send_contact_email(msg: ContactMessage, label: str) -> None:
    """Deliver a contact-form submission to the admin inbox.

    The DB row is the source of truth — email failure must never break the
    public form (fail-open contract from send_email). `label` is the Hebrew
    topic label (MEH-1113) surfaced in the subject line.

    MEH-1588: fail-open is preserved, but no longer SILENT. The form now
    promises a 3-business-day reply, and a promise nobody is alerted about is
    the actual defect: the row lands in `contact_messages` and no one reads it.
    The no-recipient path below reports the row id so a dropped submission is
    recoverable by primary key; anything that raises is caught and reported at
    the call site in `submit_contact`.

    KNOWN GAP (deliberately not closed here): a Resend-side failure is still
    invisible. `send_email` catches Exception internally and logs a warning
    (app/services/email.py:56-57), returning None either way, so no caller can
    observe it — the call-site guard in `submit_contact` cannot see it either.
    Closing that needs `send_email` to signal failure to its ~20 callers, a
    contract change well outside this ticket. What IS closed here is the
    no-recipient path, which was a live silent failure: with neither
    CONTACT_EMAIL nor ADMIN_EMAIL set, every submission was dropped at INFO.
    """
    recipient = settings.contact_email or settings.admin_email
    if not recipient:
        # Escalated INFO -> ERROR (MEH-1588): this is a total notification
        # outage, not routine information. Nobody is emailed, ever, and the
        # visitor has been told we will reply within 3 business days.
        logger.error(
            "[CONTACT EMAIL] No recipient configured (CONTACT_EMAIL and "
            "ADMIN_EMAIL both unset) — submission %s saved but NOT delivered",
            msg.id,
        )
        return
    body = f"שם: {msg.name}\nמייל: {msg.email}\n\n{msg.message}"
    send_email(
        recipient,
        f"מהמקור: פנייה חדשה ({label}) מ-{msg.name}",
        body,
        # The visitor's words as they were typed: escaped, and never turned
        # into our links or buttons (MEH-4900).
        html=frame(
            f"פנייה חדשה ({escape(label)})",
            f'<div style="font-size:16px;line-height:1.8;white-space:pre-wrap;">'
            f"{escape(body)}</div>",
        ),
        reply_to=msg.email,  # type: ignore[arg-type]
        kind="contact_message",
    )
