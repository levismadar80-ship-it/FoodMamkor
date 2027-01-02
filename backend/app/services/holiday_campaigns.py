"""
Module:   holiday_campaigns
Purpose:  Send an approved holiday campaign (MEH-4210) by email to every
          newsletter subscriber who agreed to advertising, once, at its time,
          never on Shabbat or a festival, and at most twice in 30 days.
Touches:  holiday_campaigns (status, sent_at, recipients_count), Resend via
          services/email.send_email_result. Reads newsletter_subscribers.
Does NOT: decide what to send or when: the calendar writes and approves the
          row (services/holiday_campaign_auto.py) and an admin may change or
          cancel it (services/holiday_campaign_admin.py). Does NOT send push or
          WhatsApp. Does NOT target by city: subscribers have none yet.
Related:  app/models/holiday_campaigns.py, app/routers/marketing.py
          (NEWSLETTER_CONSENT_VERSION, create_unsubscribe_token),
          app/services/product_order_clock.rest_end_if_inside,
          app/services/holiday_campaigns_job.py (the hourly run)
History:  MEH-4210 (creation, 04/12/2026)
"""

import html
import logging
import os
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from sqlalchemy.orm import Session

from app.config import settings
from app.models.engagement import NewsletterSubscriber
from app.models.holiday_campaigns import HolidayCampaign
from app.models.utc_datetime import as_utc
from app.services.email_branding import MUTED
from app.services.advertising_mail import (
    ADVERTISING_PREFIX,
    ADVERTISING_REPLY_TO,
    NEWSLETTER_ADVERTISING_VERSIONS,
    SENDER_LINE,
    sender_line_html,
)
from app.services.email import send_email_result
from app.services.email_layout import frame
from app.services.email_one_a_day import got_one_today
from app.services.product_order_clock import rest_end_if_inside
from app.services.email_link_token import one_click_headers
from app.services.holiday_campaign_auto import leads_to_thin_page
from app.utils.clock import ISRAEL_TZ, utc_now

log = logging.getLogger(__name__)

MAX_SENT_PER_30_DAYS = 2
EMAIL_KIND = "campaign"
# A campaign still unsent this long after its time is about a holiday that
# has passed: it is cancelled, never sent late (MEH-4210 review).
STALE_AFTER = timedelta(hours=48)
# A run that died mid-send leaves "sending"; after this long it is closed as
# sent (some got it, re-sending would double), never re-sent.
STUCK_AFTER = timedelta(hours=2)
# The hours of holiday_campaigns_job.CAMPAIGN_CRON, for expected_send; a test
# holds the two together.
RUN_MINUTE = 5
RUN_HOURS = range(10, 20)
# Counted against the cap: a campaign being sent is as good as sent.
_COUNTED = ("sending", "sent")
# The RFC 8058 target (routers/newsletter_one_click.py), via the frontend's
# /api rewrite so the header carries our own domain.
ONE_CLICK_PATH = "/newsletter/unsubscribe/one-click"


def full_subject(campaign: HolidayCampaign) -> str:
    return f"{ADVERTISING_PREFIX}{campaign.subject}"


def in_rest_window(when_utc: datetime) -> bool:
    """Whether a naive-UTC moment falls in a Shabbat or festival window on the
    Israel clock."""
    # REUSES: services/product_order_clock.py rest_end_if_inside — one owner
    # of «is this moment inside a rest window».
    return rest_end_if_inside(when_utc) is not None


def expected_send(send_at: datetime, now: datetime | None = None) -> datetime | None:
    """When the hourly job will really send a campaign due at `send_at`: its
    first run from then on (from `now` on, when that is later) outside Shabbat
    and festivals. None when no such run is left before STALE_AFTER, because
    the campaign is then cancelled."""
    due = as_utc(send_at)
    start = due if now is None else max(due, as_utc(now))
    run = start.astimezone(ISRAEL_TZ).replace(
        minute=RUN_MINUTE, second=0, microsecond=0
    )
    while (at := run.astimezone(timezone.utc)) <= due + STALE_AFTER:
        if at >= start and run.hour in RUN_HOURS and not in_rest_window(at):
            return at
        run = (at + timedelta(hours=1)).astimezone(ISRAEL_TZ)
    return None


def recipients(db: Session) -> list[str]:
    """Only rows whose consent is proven (MEH-4210 part A) and was given to a
    wording that says «פרסומת» (MEH-4467)."""
    rows = (
        db.query(NewsletterSubscriber.email)
        .filter(
            NewsletterSubscriber.consent_version.in_(NEWSLETTER_ADVERTISING_VERSIONS)
        )
        .order_by(NewsletterSubscriber.email)
        .all()
    )
    return [r[0] for r in rows]


def sent_in_last_30_days(db: Session, now: datetime) -> int:
    return (
        db.query(HolidayCampaign)
        .filter(
            HolidayCampaign.status.in_(_COUNTED),
            HolidayCampaign.sent_at >= now - timedelta(days=30),
        )
        .count()
    )


def cta_url(campaign: HolidayCampaign) -> str:
    query = urlencode(
        {
            "utm_source": "newsletter",
            "utm_medium": "email",
            "utm_campaign": f"holiday-{campaign.holiday_key}",
        }
    )
    sep = "&" if "?" in campaign.cta_path else "?"
    return f"{settings.frontend_url}{campaign.cta_path}{sep}{query}"


def render(campaign: HolidayCampaign, unsubscribe_url: str) -> tuple[str, str]:
    """(plain, html). The body is the admin's plain text, escaped; blank lines
    split paragraphs. The footer reuses the welcome email's approved words."""
    paragraphs = [p.strip() for p in str(campaign.body).split("\n\n") if p.strip()]
    link = cta_url(campaign)
    rows = "".join(
        f'<p style="margin:0 0 16px;">{html.escape(p).replace(chr(10), "<br>")}</p>'
        for p in paragraphs
    )
    rows += f'<p style="margin:0 0 16px;"><a href="{html.escape(link)}">{html.escape(link)}</a></p>'
    footer = (
        "מהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.<br>"
        f"{sender_line_html()}<br>"
        f'<a href="{html.escape(unsubscribe_url)}" style="color:{MUTED};text-decoration:underline;">לבטל הרשמה</a>'
    )
    html_body = frame(html.escape(str(campaign.subject)), rows, footer_html=footer)
    plain = "\n\n".join(
        [
            full_subject(campaign),
            *paragraphs,
            link,
            "מהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.",
            SENDER_LINE,
            f"לבטל הרשמה: {unsubscribe_url}",
        ]
    )
    return plain, html_body


def campaign_sender() -> str | None:
    """The address campaigns go out from (Refs MEH-4467), or None for the
    site's usual one. Bulk mail has its own subdomain («news.»), so
    spam complaints about it do not reach the mail about orders and passwords.

    Set the variable only once the domain is Verified in Resend: a send from
    an unverified domain is refused. A campaign is never re-sent, so
    _send_campaign falls back to the usual address when the first one fails.
    """
    # Read from the environment, not Settings: one optional value with one
    # reader, like services/page_revalidate.py _secret.
    return os.getenv("EMAIL_MARKETING_FROM_ADDRESS", "").strip() or None


def _send_one(campaign: HolidayCampaign, email: str, sender: str | None = None) -> str:
    """Resend's outcome for one address ("sent", "failed", "skipped", …)."""
    from app.services.unsubscribe_links import create_unsubscribe_token

    token = create_unsubscribe_token(email)
    unsubscribe_url = f"{settings.frontend_url}/newsletter/unsubscribe?token={token}"
    plain, html_body = render(campaign, unsubscribe_url)
    return send_email_result(
        email,
        full_subject(campaign),
        plain,
        html=html_body,
        kind=EMAIL_KIND,
        headers=one_click_headers(ONE_CLICK_PATH, token),
        sender=sender,
        reply_to=ADVERTISING_REPLY_TO,
    )


def _claim_campaign(db: Session, campaign_id: object, now: datetime) -> bool:
    """approved → sending, atomically, so two runs never send one campaign,
    and one an admin moved to a later time since it was read stays where it is.
    sent_at is stamped at the claim: the cap counts it from here, and a run
    that dies mid-send is found by it (_close_stuck)."""
    claimed = (
        db.query(HolidayCampaign)
        .filter(
            HolidayCampaign.id == campaign_id,
            HolidayCampaign.status == "approved",
            HolidayCampaign.send_at <= now,
        )
        .update({"status": "sending", "sent_at": now}, synchronize_session=False)
    )
    db.commit()
    return bool(claimed)


def _close_stuck(db: Session, now: datetime) -> int:
    """sending → sent for a run that died mid-send. Never re-sent: part of
    the list already has it. recipients_count stays NULL = unknown."""
    n = (
        db.query(HolidayCampaign)
        .filter(
            HolidayCampaign.status == "sending",
            HolidayCampaign.sent_at < now - STUCK_AFTER,
        )
        .update({"status": "sent"}, synchronize_session=False)
    )
    db.commit()
    if n:
        log.error("[CAMPAIGN] %d campaign(s) stuck in sending closed as sent", n)
    return int(n)


def _cancel_stale(db: Session, now: datetime) -> int:
    """approved → cancelled once the holiday has passed (send_at + 48 h)."""
    n = (
        db.query(HolidayCampaign)
        .filter(
            HolidayCampaign.status == "approved",
            HolidayCampaign.send_at < now - STALE_AFTER,
        )
        .update({"status": "cancelled"}, synchronize_session=False)
    )
    db.commit()
    if n:
        log.warning("[CAMPAIGN] %d approved campaign(s) too late, cancelled", n)
    return int(n)


def _had_one_today(db: Session, email: str, now: datetime) -> bool:
    """The daily cap (MEH-4069). A check that fails lets the email out: this
    campaign is never sent again, so a broken check must not empty it."""
    try:
        had_one = got_one_today(db, email, now)
        db.commit()  # MEH-4443: closed again before the send
    except Exception:  # noqa: BLE001 — said above
        db.rollback()
        log.exception("[CAMPAIGN] the one-a-day check raised")
        return False
    return had_one


def _send_campaign(db: Session, campaign: HolidayCampaign, now: datetime) -> int:
    """Send to every proven subscriber, except one who already got an email
    that can wait today (MEH-4069: a holiday's date is fixed, so it is skipped,
    not put off). Always finish the row, even when a send raises. Returns how
    many Resend accepted."""
    delivered = held = 0
    sender = campaign_sender()
    emails = recipients(db)
    campaign_id = campaign.id
    # MEH-4443: no DB transaction stays open across the sends (each can take
    # ~20 s, Resend's timeout). Load the row, detach it so reading it in
    # render() opens nothing, and end the transaction the query began.
    db.refresh(campaign)
    db.expunge(campaign)
    db.commit()
    try:
        for email in emails:
            try:
                if _had_one_today(db, email, now):
                    held += 1
                    continue
                outcome = _send_one(campaign, email, sender)
                if outcome == "failed" and sender and not delivered:
                    # A mistyped or unverified address refuses every send.
                    log.error("[CAMPAIGN] separate sender failed, using the usual one")
                    sender = None
                    outcome = _send_one(campaign, email)
                if outcome == "sent":
                    delivered += 1
            except Exception:  # noqa: BLE001 — one address never stops the rest
                log.exception("[CAMPAIGN] %s: one send raised", campaign.id)
    finally:
        db.query(HolidayCampaign).filter(HolidayCampaign.id == campaign_id).update(
            {"status": "sent", "recipients_count": delivered},
            synchronize_session=False,
        )
        db.commit()
        db.add(campaign)  # back in the session for the caller; expires on next commit
    log.info(
        "[CAMPAIGN] %s sent: %d of %d, %d already had an email today",
        campaign.id,
        delivered,
        len(emails),
        held,
    )
    return delivered


def send_due(db: Session, now: datetime | None = None) -> dict[str, int]:
    """One pass: send every approved campaign whose time has come. A campaign
    that hits Shabbat, the 30-day cap or a holiday page with too few
    businesses (an admin may have saved it weeks ahead) stays approved and is retried on the
    next run, until 48 h after its time, when it is cancelled."""
    now = now or utc_now()
    counters = {"sent": 0, "rest": 0, "capped": 0, "stuck": 0, "stale": 0, "thin": 0}
    counters["stuck"] = _close_stuck(db, now)
    counters["stale"] = _cancel_stale(db, now)
    if in_rest_window(now):
        counters["rest"] = 1
        return counters
    due = (
        db.query(HolidayCampaign)
        .filter(HolidayCampaign.status == "approved", HolidayCampaign.send_at <= now)
        .order_by(HolidayCampaign.send_at)
        .all()
    )
    for campaign in due:
        if sent_in_last_30_days(db, now) >= MAX_SENT_PER_30_DAYS:
            counters["capped"] += 1
            log.warning("[CAMPAIGN] %s held: 30-day cap reached", campaign.id)
            continue
        if leads_to_thin_page(db, campaign):
            counters["thin"] += 1
            log.warning("[CAMPAIGN] %s held: too few businesses", campaign.id)
            continue
        if not _claim_campaign(db, campaign.id, now):
            continue
        _send_campaign(db, campaign, now)
        counters["sent"] += 1
    return counters
