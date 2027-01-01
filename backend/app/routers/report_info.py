"""
Module:   report_info
Purpose:  "מצאתן טעות בפרטים?" — let a visitor report wrong info on a
          producer page. Emails the admin and keeps a row for the screen
          «פניות»; no auth (MEH-1443, MEH-4467).
Touches:  Resend (admin notification email), contact_messages through
          services/request_inbox.py. Reads producers by slug/id.
Does NOT: store the reply address (it is only in the email, as /privacy says),
          or write the abuse-report table (routers/reports.py).
Related:  routers/reports.py:24 (abuse report, DB-persisted, auth'd),
          services/auth_emails.py:40-73 (RTL email skeleton mirrored here),
          schemas/schemas.py ProducerInfoReportCreate.
History:  MEH-1443 (creation). MEH-3260: POST /reports/review — a visitor
          reports one review; same email-only shape, its own route (the
          wrong-info body requires a free-text message, a review report a
          reason), email built in services/review_reports.py.
"""

from html import escape as html_escape
from uuid import UUID
from datetime import datetime
from typing import cast

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.services.email_branding import BRAND, CARD_BORDER, MUTED, TEXT
from app.services.producer_queries import business_not_found
from app.auth import get_current_user_optional
from app.config import settings
from app.database import get_db
from app.models import Producer, ProducerReview, User
from app.rate_limit import get_real_client_ip, limiter
from app.schemas.schemas import ProducerInfoReportCreate, ReviewReportCreate
from app.services import request_inbox, review_reports
from app.services.email import send_email
from app.services.human_check import require_human  # MEH-4467
from app.services.email_layout import frame

router = APIRouter(tags=["reports"])


def _resolve_producer(db: Session, identifier: str) -> Producer | None:
    """Match a custom slug first; fall back to the UUID id path so producers
    without a slug (reported via /producer/<uuid>) still resolve.

    MEH-2465: business pages only — an organizer row never resolves (ADR-036).
    """
    businesses = db.query(Producer).filter(Producer.kind == "producer")
    producer = businesses.filter(Producer.slug == identifier).first()
    if producer:
        return producer
    try:
        pid = UUID(identifier)
    except (ValueError, AttributeError):
        return None
    return businesses.filter(Producer.id == pid).first()


@router.post("/reports/producer-info", status_code=204)
@limiter.limit("5/day")
def report_producer_info(
    request: Request,  # first param — slowapi reads it via introspection
    data: ProducerInfoReportCreate,
    db: Session = Depends(get_db),
) -> Response:
    """Email the admin about wrong info on a producer page. Returns 204."""
    require_human(request, "report")
    producer = _resolve_producer(db, data.producer_slug)
    if not producer:
        raise business_not_found()

    # MEH-653 idiom: public-facing recipient falls back to admin_email.
    recipient = settings.contact_email or settings.admin_email

    reply_line = (
        f"מייל לחזרה: {data.reporter_email}"
        if data.reporter_email
        else "לא צוין מייל לחזרה"
    )
    subject = f"מהמקור - דיווח על פרטים שגויים: {producer.name}"
    text_body = (
        "דיווח על מידע שגוי בעמוד בית עסק.\n\n"
        f"בית עסק: {producer.name}\n"
        f"מזהה: {data.producer_slug}\n"
        f"{reply_line}\n\n"
        "ההודעה:\n"
        f"{data.message}"
    )

    # MEH-1401: RTL HTML template so the mail renders right in Gmail. Message
    # is HTML-escaped (untrusted visitor input); newlines → <br>.
    name_html = html_escape(producer.name or "")  # type: ignore[arg-type]
    slug_html = html_escape(data.producer_slug)
    message_html = html_escape(data.message).replace("\n", "<br>")
    reply_html = (
        f'מייל לחזרה: <a href="mailto:{html_escape(data.reporter_email)}" '
        f'style="color:{BRAND};">{html_escape(data.reporter_email)}</a>'
        if data.reporter_email
        else "לא צוין מייל לחזרה"
    )
    html_body = frame(
        "דיווח על פרטים שגויים",
        f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 8px;">בית עסק: <strong>{name_html}</strong></p>
            <p style="color:{MUTED};font-size:13px;line-height:1.7;margin:0 0 4px;">מזהה: {slug_html}</p>
            <p style="color:{MUTED};font-size:13px;line-height:1.7;margin:0 0 20px;">{reply_html}</p>
            <hr style="border:none;border-top:1px solid {CARD_BORDER};margin:0 0 16px;">
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0;">{message_html}</p>
        """,
    )

    # MEH-2952: a report about a seeded test business is not mailed.
    send_email(
        recipient,
        subject,
        text_body,
        html=html_body,
        reply_to=data.reporter_email,
        test_cause=bool(producer.is_test),
        kind="admin_report",
    )
    request_inbox.keep_request(
        db, "wrong_info", message=data.message, producer_id=producer.id
    )
    return Response(status_code=204)


@router.post("/reports/review", status_code=204)
@limiter.limit("5/day")  # MEH-3260: same budget as the wrong-info report
def report_review(
    request: Request,  # first param — slowapi reads it via introspection
    data: ReviewReportCreate,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Response:
    """MEH-3260: email the admin about one review. 204, no automatic action.

    404 «ביקורת לא נמצאה» when the review is not a visible review of this
    business (wrong business, hidden, deleted). A repeat of the same report
    from the same IP within 24 h answers 204 and sends nothing."""
    require_human(request, "report")
    producer = _resolve_producer(db, data.producer_slug)
    if not producer:
        raise business_not_found()
    review = (
        db.query(ProducerReview)
        .filter(
            ProducerReview.id == data.review_id,
            ProducerReview.producer_id == producer.id,
            ProducerReview.is_hidden.is_(False),
        )
        .first()
    )
    if not review:
        raise HTTPException(status_code=404, detail="ביקורת לא נמצאה")

    if review_reports.is_repeat(get_real_client_ip(request), str(review.id)):
        return Response(status_code=204)

    if user is None:
        reporter = "guest"
    elif user.producer_id is not None and str(user.producer_id) == str(producer.id):
        reporter = "owner"
    else:
        reporter = "user"

    author = db.query(User).filter(User.id == review.user_id).first()
    subject, text_body, html_body = review_reports.build_email(
        review_reports.ReviewReportMail(
            business=producer.name or "",  # type: ignore[arg-type]
            slug=data.producer_slug,
            reason=data.reason,
            reporter=reporter,
            reporter_email=data.reporter_email,
            details=data.details,
            review_author=(author.name if author and author.name else "—"),  # type: ignore[arg-type]
            review_stars=int(review.stars),
            review_body=review.body or "",  # type: ignore[arg-type]
            admin_url=f"{settings.frontend_url.rstrip('/')}/admin/reviews",
            review_id=str(review.id),
        )
    )
    send_email(
        settings.contact_email or settings.admin_email,
        subject,
        text_body,
        html=html_body,
        reply_to=data.reporter_email,
        test_cause=bool(producer.is_test),
        kind="admin_report",
    )
    # Which review, without its text: the text goes when the review is deleted.
    request_inbox.keep_request(
        db,
        "review_report",
        message=review_reports.inbox_text(
            data.reason,
            data.details,
            int(review.stars),
            cast(datetime, review.created_at),
        ),
        producer_id=producer.id,
    )
    return Response(status_code=204)
