"""
Module:   holiday_campaigns
Purpose:  Send an approved holiday campaign (MEH-4210) by email to every
          newsletter subscriber whose consent is recorded, once, at its time,
          never on Shabbat or a festival, and at most twice in 30 days.
Touches:  holiday_campaigns (status, sent_at, recipients_count), Resend via
          services/email.send_email. Reads newsletter_subscribers.
Does NOT: decide what to send or when: an admin writes and approves the row
          (routers/admin_holiday_campaigns.py). Does NOT send push or
          WhatsApp. Does NOT target by city: subscribers have none yet.
Related:  app/models/holiday_campaigns.py, app/routers/marketing.py
          (NEWSLETTER_CONSENT_VERSION, create_unsubscribe_token),
          app/services/hebrew_calendar.rest_windows,
          app/services/holiday_campaigns_job.py (the hourly run)
History:  MEH-4210 (creation, 04/12/2026)
"""

import html
import logging
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from sqlalchemy.orm import Session

from app.config import settings
from app.models.engagement import NewsletterSubscriber
from app.models.holiday_campaigns import HolidayCampaign
from app.services.email import send_email
from app.services.email_layout import frame
from app.services.hebrew_calendar import rest_windows
from app.utils.clock import ISRAEL_TZ, utc_now

log = logging.getLogger(__name__)

# s.30A(e): a commercial message says «פרסומת» at the start of its subject.
# DO NOT make this optional — the subject column holds the text after it.
ADVERTISING_PREFIX = "פרסומת: "
MAX_SENT_PER_30_DAYS = 2
EMAIL_KIND = "campaign"


def full_subject(campaign: HolidayCampaign) -> str:
    return f"{ADVERTISING_PREFIX}{campaign.subject}"


def is_rest_time(when_utc: datetime) -> bool:
    """Whether a naive-UTC moment falls in a Shabbat or festival window on the
    Israel clock (14:00 on the eve to 21:00 on the day)."""
    local = (
        when_utc.replace(tzinfo=timezone.utc).astimezone(ISRAEL_TZ).replace(tzinfo=None)
    )
    return any(
        opens <= local < closes
        for opens, closes in rest_windows(local.date(), local.date())
    )


def recipients(db: Session) -> list[str]:
    """Only rows whose consent is proven (MEH-4210 part A)."""
    rows = (
        db.query(NewsletterSubscriber.email)
        .filter(NewsletterSubscriber.consent_version.isnot(None))
        .order_by(NewsletterSubscriber.email)
        .all()
    )
    return [r[0] for r in rows]


def audience_counts(db: Session) -> dict[str, int]:
    total = db.query(NewsletterSubscriber).count()
    proven = len(recipients(db))
    return {"proven": proven, "unproven": total - proven}


def sent_in_last_30_days(db: Session, now: datetime) -> int:
    return (
        db.query(HolidayCampaign)
        .filter(
            HolidayCampaign.status == "sent",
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
        "מהמקור — אוכל מבתי עסק מקומיים קרוב לבית, במקום אחד.<br>"
        f'<a href="{html.escape(unsubscribe_url)}" style="color:#5C584F;text-decoration:underline;">לבטל הרשמה</a>'
    )
    html_body = frame(html.escape(str(campaign.subject)), rows, footer_html=footer)
    plain = "\n\n".join(
        [
            full_subject(campaign),
            *paragraphs,
            link,
            "מהמקור — אוכל מבתי עסק מקומיים קרוב לבית, במקום אחד.",
            f"לבטל הרשמה: {unsubscribe_url}",
        ]
    )
    return plain, html_body


def _send_one(campaign: HolidayCampaign, email: str) -> None:
    from app.routers.marketing import create_unsubscribe_token

    token = create_unsubscribe_token(email)
    unsubscribe_url = f"{settings.frontend_url}/newsletter/unsubscribe?token={token}"
    plain, html_body = render(campaign, unsubscribe_url)
    send_email(
        email,
        full_subject(campaign),
        plain,
        html=html_body,
        headers={"List-Unsubscribe": f"<{unsubscribe_url}>"},
        kind=EMAIL_KIND,
    )


def _claim(db: Session, campaign_id: object) -> bool:
    """approved → sending, atomically, so two runs never send one campaign."""
    claimed = (
        db.query(HolidayCampaign)
        .filter(HolidayCampaign.id == campaign_id, HolidayCampaign.status == "approved")
        .update({"status": "sending"}, synchronize_session=False)
    )
    db.commit()
    return bool(claimed)


def send_due(db: Session, now: datetime | None = None) -> dict[str, int]:
    """One pass: send every approved campaign whose time has come. A campaign
    that hits Shabbat or the 30-day cap stays approved and is retried on the
    next run; the admin sees it in the list."""
    now = now or utc_now()
    counters = {"sent": 0, "rest": 0, "capped": 0}
    if is_rest_time(now):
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
        if not _claim(db, campaign.id):
            continue
        emails = recipients(db)
        for email in emails:
            _send_one(campaign, email)
        campaign.status = "sent"  # type: ignore[assignment]
        campaign.sent_at = now  # type: ignore[assignment]
        campaign.recipients_count = len(emails)  # type: ignore[assignment]
        db.commit()
        counters["sent"] += 1
        log.info("[CAMPAIGN] %s sent to %d", campaign.id, len(emails))
    return counters
