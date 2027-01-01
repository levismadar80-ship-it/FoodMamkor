"""MEH-51: Admin endpoints for kashrut badge review + ambassador toggle."""

from typing import Any
from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.services.business_owner import owner_account, owner_email
from app.api_errors import api_error_detail
from app.services.producer_queries import get_producer_or_404
from app.auth import require_admin
from app.database import get_db
from app.kashrut_supervisors import ALL_SUPERVISOR_CODES, SUPERVISOR_NAMES
from app.models.models import KashrutBadgeRequest, Producer
from app.models import User
from app.rate_limit import limiter
from app.schemas.schemas import (
    KashrutExpiryReminderOut,
    KashrutExpiryReminderRow,
    AdminKashrutGrantIn,
    KashrutApproveIn,
    KashrutRequestOut,
    KashrutRejectIn,
    KashrutRevokeIn,
)
from app.schemas.admin_review import (
    KASHRUT_EXPIRY_MAX_DAYS,
    KashrutCertReadIn,
    KashrutCertReadOut,
)
from app.sentry import capture_background_exception
from app.services.cert_badges import attach_cert_badges, shown_certificates
from app.services.content_notifications import (
    notify_kashrut_approved,
    notify_kashrut_rejected,
)
from app.services.image_ownership import assert_own_new_images, fixed_upload_pid
from app.services.kashrut_cert_reader import fetch_cert_image, read_certificate
from app.services.kashrut_grant import (
    apply_badge,
    needs_rabbinate,
    printed_expiries,
    remove_badge,
)
from app.services.owner_notices import (
    certificate_approved,
    certificate_rejected,
    certificate_removed,
    kashrut_removed,
    mail_owner_after,
    supervisor_approved,
    supervisor_rejected,
    supervisor_removed,
)
from app.services.producer_listing import is_live_owner_row
from app.services.trust_tier import (
    CERT_BADGE_CODES,
    RABBINATE_CODE,
    REQUESTABLE_BADGE_CODES,
    STANDALONE_CODES,
    VALID_BADGE_CODES,
)
from app.services.whatsapp import send_template
from app.services.whatsapp_templates import KashrutExpiryReminderV2
from app.utils.pii import mask_phone
from app.utils.phone import whatsapp_destination
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from app.models.utc_datetime import as_utc

router = APIRouter(prefix="/admin", tags=["admin-kashrut"])

# MEH-1673: how far ahead the reminder looks. One constant, not a query
# param — a caller-chosen window would let a mistyped value blast every
# business on file, and the ticket scopes this to 30 days.
EXPIRY_REMINDER_WINDOW_DAYS = 30
# Notifications audit 10/12: a second press of the button within this many
# days does not WhatsApp the same business again.
REMINDER_RESEND_DAYS = 7


@router.get("/kashrut", response_model=list[KashrutRequestOut])
@limiter.limit("60/minute")
def list_kashrut_requests(
    request: Request,
    status: str = "pending",
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[KashrutRequestOut]:
    rows = (
        db.query(KashrutBadgeRequest)
        .options(joinedload(KashrutBadgeRequest.producer))
        .filter(KashrutBadgeRequest.status == status)
        .order_by(KashrutBadgeRequest.created_at.asc())
        .all()
    )
    results = []
    for r in rows:
        out = KashrutRequestOut.model_validate(r)
        out.producer_name = r.producer.name if r.producer else None
        results.append(out)
    return results


@router.post("/kashrut/read-cert", response_model=KashrutCertReadOut)
@limiter.limit("20/minute")
def read_kashrut_cert(
    request: Request,
    body: KashrutCertReadIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> KashrutCertReadOut:
    """MEH-4238: what the AI reads on a certificate, for the approval dialog.

    Advisory only: nothing is stored and no badge moves. 404 when the
    business is gone, 422 when the image cannot be fetched (not Cloudinary,
    not an image), 503 when the AI cannot read it (fail-open: the admin
    types the date herself)."""
    producer = db.query(Producer).filter(Producer.id == body.producer_id).first()
    if not producer:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail(
                "kashrut_cert_business_missing", "לא מצאנו את בית העסק"
            ),
        )
    business_name = str(producer.name or "")
    # The fetch (15 s) and the read (45 s) need no database: give the pooled
    # connection back before them.
    db.close()
    image = fetch_cert_image(body.cert_url)
    if image is None:
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "kashrut_cert_image_unreadable", "לא הצלחנו לפתוח את התמונה של התעודה"
            ),
        )
    reading = read_certificate(image, business_name)
    if reading is None:
        raise HTTPException(
            status_code=503,
            detail=api_error_detail(
                "kashrut_cert_reader_unavailable",
                "הקריאה האוטומטית לא זמינה כרגע, אפשר להקליד את התאריך",
            ),
        )
    today = israel_today()
    expires_on = reading.get("expires_on")
    expired = expires_on is not None and expires_on <= today
    in_range = expires_on is not None and (
        today < expires_on <= today + timedelta(days=KASHRUT_EXPIRY_MAX_DAYS)
    )
    return KashrutCertReadOut(**reading, expired=expired, expiry_in_range=in_range)


def _turn_on(
    db: Session, producer: Producer, badge_code: str, expires_on: date
) -> None:
    """Turn a kashrut badge on, unless it lacks the rabbinate certificate."""
    now = utc_now()
    printed = printed_expiries(db, producer.id)  # type: ignore[arg-type]
    if needs_rabbinate(producer, badge_code, printed, now):
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "kashrut_needs_rabbinate",
                "קודם מאשרים את התג «כשר מרבנות». בלעדיו אסור להציג את בית העסק ככשר.",
            ),
        )
    apply_badge(producer, badge_code, expires_on, printed, now)


def _shown_badges(db: Session, producer: Producer) -> list[str]:
    """Every badge the business's documents earn it today, kashrut and other."""
    until = producer.kashrut_expires_at
    valid = until is None or as_utc(until) >= as_utc(utc_now())  # type: ignore[arg-type]  # `until is None or` comes first, so as_utc gets a datetime; mypy cannot narrow a Column[datetime]
    kashrut = [str(c) for c in producer.kashrut_badges or []] if valid else []  # type: ignore[union-attr]  # `or []` covers a NULL array; mypy sees Column[list[str]] and not the list it holds
    return kashrut + shown_certificates(db, producer.id)


def _locked_decision(
    db: Session, request_id: UUID
) -> tuple[KashrutBadgeRequest, Producer]:
    """The request and its business, held until the commit (MEH-4467). A second
    decision made in the same moment waits here and sees the first; the badges
    are one list on the business, rewritten whole. The business is locked
    first: a revoke writes sister requests too, and two of them, each holding
    one, would block each other."""
    asked = db.query(KashrutBadgeRequest).filter(KashrutBadgeRequest.id == request_id)
    producer_id = asked.with_entities(KashrutBadgeRequest.producer_id).scalar()
    producer = get_producer_or_404(db, producer_id, lock=True) if producer_id else None
    req = asked.with_for_update().first() if producer else None
    if not (req and producer):
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("kashrut_request_not_found", "בקשה לא נמצאה"),
        )
    return req, producer


def _body_name(req: KashrutBadgeRequest) -> str:
    """The supervising body as the page names it: typed, or from the list."""
    return str(req.supervisor_name or SUPERVISOR_NAMES.get(str(req.badge_code), ""))


def _tell_owner_approved(
    db: Session,
    background_tasks: BackgroundTasks,
    producer: Producer,
    req: KashrutBadgeRequest,
) -> None:
    """MEH-2602: the owner learns her badge is live (and until when)."""
    path = f"/p/{producer.slug}" if producer.slug else f"/producer/{producer.id}"
    code = str(req.badge_code)
    if code in CERT_BADGE_CODES:
        shown = is_live_owner_row(producer) and code in shown_certificates(
            db, producer.id
        )
        mail = certificate_approved(
            str(producer.name),
            code,
            req.expires_on,  # type: ignore[arg-type]  # set just above from KashrutApproveIn.expires_on, a required date; mypy sees Column[date]
            path if shown else None,
        )
        mail_owner_after(db, background_tasks, producer, mail)
        return
    if code in ALL_SUPERVISOR_CODES:
        page = attach_cert_badges([producer], db)[0].kashrut_supervision
        mail = supervisor_approved(
            str(producer.name),
            _body_name(req),
            req.expires_on,  # type: ignore[arg-type]  # set just above from KashrutApproveIn.expires_on, a required date; mypy sees Column[date]
            path if page and is_live_owner_row(producer) else None,
            no_rabbinate=bool(page) and not page["kosher_shown"],
        )
        mail_owner_after(db, background_tasks, producer, mail)
        return
    email = owner_email(db, producer.id)
    if not email:
        return
    background_tasks.add_task(
        notify_kashrut_approved,
        email,
        producer.name,  # type: ignore[arg-type]
        # The stored expiry (may be an earlier live badge's — MEH-2518),
        # read back as the Israeli calendar day the public page shows.
        as_utc(producer.kashrut_expires_at)  # type: ignore[arg-type]  # legacy Column annotation
        .astimezone(ISRAEL_TZ)
        .strftime("%d.%m.%Y"),
        path if is_live_owner_row(producer) else None,
        test_cause=bool(producer.is_test),  # MEH-2952
    )


@router.post("/kashrut/{request_id}/approve", response_model=None)
@limiter.limit("60/minute")
def approve_kashrut_request(  # noqa: PLR0913 — all 6 args are FastAPI-injected (slowapi request, path id, body, BackgroundTasks, auth dep, db dep); MEH-2602 added the owner mail
    request: Request,
    request_id: UUID,
    body: KashrutApproveIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req, producer = _locked_decision(db, request_id)
    if req.status != "pending":
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "kashrut_request_already_handled", "הבקשה כבר טופלה"
            ),
        )

    if str(req.badge_code) not in REQUESTABLE_BADGE_CODES:
        # A request filed before its code was retired can only be rejected.
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "badge_code_retired",
                "התג הזה כבר לא קיים באתר. אפשר רק לדחות את הבקשה.",
            ),
        )
    is_cert = str(req.badge_code) in STANDALONE_CODES
    # A request filed before MEH-4899 may name a photo on another host, or one
    # that a new upload replaces.
    if fixed_upload_pid(req.cert_url) is None:
        # Terms §4: the badge says a document was checked. MEH-4467: a kashrut
        # badge too, the page says «הציג תעודת כשרות».
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "badge_approval_needs_photo",
                "אין צילום של התעודה, אז אי אפשר לאשר את הבקשה. אפשר לדחות אותה ולבקש צילום.",
            ),
        )
    # MEH-4159: a certificate badge never touches the business's kashrut fields.
    if not is_cert:
        _turn_on(db, producer, str(req.badge_code), body.expires_on)
    # The printed expiry stays on the row, for both kinds (MEH-4467).
    req.expires_on = body.expires_on  # type: ignore[assignment]

    req.status = "approved"  # type: ignore[assignment]
    req.reviewed_by = user.id
    db.commit()
    _tell_owner_approved(db, background_tasks, producer, req)
    return {"detail": "badge אושר"}


@router.post(
    "/producers/{producer_id}/kashrut",
    response_model=KashrutRequestOut,
    status_code=201,
)
@limiter.limit("60/minute")
def grant_kashrut_badge(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    producer_id: UUID,
    body: AdminKashrutGrantIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> KashrutRequestOut:
    """MEH-3081: the admin attaches a certificate the business sent her and
    turns the badge on at once. Most admin-built pages have no owner account,
    so `POST /producers/me/kashrut-request` is out of their reach. The row is
    stored as an approved request reviewed by this admin, so the public cert
    proxy and the «אושרו» queue see it like any other."""
    if body.badge_code not in REQUESTABLE_BADGE_CODES:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("kashrut_badge_code_invalid", "קוד תג לא תקין"),
        )
    producer = get_producer_or_404(db, producer_id, lock=True)
    # ADR-036: the public cert proxy never serves an organizer's certificate,
    # so a badge here would be one with no certificate behind it.
    if producer.kind == "organizer":
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "kashrut_organizer_no_badge", "מארגן שווקים ואירועים לא מקבל תג כשרות"
            ),
        )

    # MEH-3247: the same ownership call every image-storing route makes (an
    # admin passes it; kept so the route walk needs no exemption).
    assert_own_new_images(user, body.cert_url)
    is_cert = body.badge_code in STANDALONE_CODES
    if not is_cert:  # MEH-4159: a certificate badge keeps its own expiry
        _turn_on(db, producer, body.badge_code, body.expires_on)
    req = KashrutBadgeRequest(
        producer_id=producer.id,
        badge_code=body.badge_code,
        supervisor_name=body.supervisor_name,
        cert_url=body.cert_url,
        expires_on=body.expires_on,
        status="approved",
        reviewed_by=user.id,
        notes="צורף על ידי אדמין",
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    _tell_owner_approved(db, background_tasks, producer, req)
    out = KashrutRequestOut.model_validate(req)
    out.producer_name = producer.name  # type: ignore[assignment]
    return out


@router.post("/kashrut/{request_id}/reject", response_model=None)
def reject_kashrut_request(
    request_id: UUID,
    body: KashrutRejectIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req, producer = _locked_decision(db, request_id)
    if req.status != "pending":
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "kashrut_request_already_handled", "הבקשה כבר טופלה"
            ),
        )

    req.status = "rejected"  # type: ignore[assignment]
    req.reviewed_by = user.id
    req.notes = body.notes  # type: ignore[assignment]
    db.commit()

    # MEH-2602: the owner learns why, instead of finding out in the dashboard.
    owner = owner_account(db, req.producer_id)
    code = str(req.badge_code)
    if code in CERT_BADGE_CODES:
        mail = certificate_rejected(str(producer.name), code, body.notes)
        mail_owner_after(db, background_tasks, producer, mail)
    elif code in ALL_SUPERVISOR_CODES:
        mail = supervisor_rejected(str(producer.name), _body_name(req), body.notes)
        mail_owner_after(db, background_tasks, producer, mail)
    elif owner and owner.email:
        background_tasks.add_task(
            notify_kashrut_rejected,
            owner.email,  # type: ignore[arg-type]
            producer.name,  # type: ignore[arg-type]
            body.notes,
            test_cause=bool(producer.is_test),  # MEH-2952
        )
    return {"detail": "בקשה נדחתה"}


@router.post("/kashrut/{request_id}/revoke", response_model=None)
@limiter.limit("60/minute")
def revoke_kashrut_badge(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    request_id: UUID,
    body: KashrutRevokeIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-2518: take an approved kashrut badge down (e.g. the certificate was
    withdrawn). Before this the only way was SQL. Revokes every approved
    request for that badge code on the business — a renewal leaves two — and
    when no badge is left clears the verified/expiry pair, so the «כשר» header
    line, the ?kosher filter and the certificate proxy all stop at once."""
    req, producer = _locked_decision(db, request_id)
    if req.status != "approved":
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "kashrut_only_approved_badge_revocable", "אפשר לבטל רק תג שאושר"
            ),
        )

    others = [
        code
        for code in (producer.kashrut_badges or [])  # type: ignore[union-attr]
        if code != RABBINATE_CODE
    ]
    if (
        req.badge_code == RABBINATE_CODE
        and db.query(KashrutBadgeRequest.id)
        .filter(
            KashrutBadgeRequest.producer_id == req.producer_id,
            KashrutBadgeRequest.badge_code.in_(others),
            KashrutBadgeRequest.status == "approved",
        )
        .first()
    ):
        # MEH-4467: the others stand on it, so they come down first. One with
        # no approved row cannot be revoked; remove_badge takes it along.
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "kashrut_revoke_others_first",
                "קודם מבטלים את שאר תגי הכשרות, ורק אז את «כשר מרבנות».",
            ),
        )

    code = str(req.badge_code)
    shown_before = _shown_badges(db, producer)
    body_shown = False
    for sibling in (
        db.query(KashrutBadgeRequest)
        .filter(
            KashrutBadgeRequest.producer_id == req.producer_id,
            KashrutBadgeRequest.badge_code == req.badge_code,
            # Another body that is not on the list stays (MEH-4467).
            KashrutBadgeRequest.supervisor_name.is_not_distinct_from(
                req.supervisor_name
            ),
            KashrutBadgeRequest.status == "approved",
        )
        .all()
    ):
        # A lapsed document already took the name off the page.
        body_shown |= bool(
            code in ALL_SUPERVISOR_CODES
            and sibling.expires_on
            and sibling.expires_on >= israel_today()
        )
        sibling.status = "revoked"  # type: ignore[assignment]
        sibling.reviewed_by = user.id
        sibling.notes = body.notes  # type: ignore[assignment]

    # MEH-4159: a certificate badge never entered producers.kashrut_*, so its
    # revoke must not touch them (it would clear a business's «כשר»).
    if req.badge_code not in STANDALONE_CODES:
        remove_badge(
            producer,
            str(req.badge_code),
            printed_expiries(db, producer.id),  # type: ignore[arg-type]
        )
    db.commit()
    shown_after = _shown_badges(db, producer)
    if code in shown_before and code not in shown_after:
        name = str(producer.name)
        mail = (
            certificate_removed(name, code, body.notes)
            if code in CERT_BADGE_CODES
            else kashrut_removed(
                name, code, bool(set(shown_after) & VALID_BADGE_CODES), body.notes
            )
        )
        mail_owner_after(db, background_tasks, producer, mail)
    if body_shown:
        mail = supervisor_removed(str(producer.name), _body_name(req), body.notes)
        mail_owner_after(db, background_tasks, producer, mail)
    return {"detail": "התג בוטל"}


# MEH-4449: one helper for every WhatsApp send (utils/phone.py).
_normalize_il_phone = whatsapp_destination


@router.post("/kashrut/expiry-reminders", response_model=KashrutExpiryReminderOut)
@limiter.limit("10/hour")
def kashrut_expiry_reminders(
    request: Request,
    dry_run: bool = True,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> KashrutExpiryReminderOut:
    """MEH-1673: WhatsApp reminder to businesses whose kashrut cert expires soon.

    `dry_run` defaults to **True** — the dangerous direction has to be asked
    for explicitly, so a bare POST can never send. In dry-run the rows are
    returned and `send_template` is not called even once.

    Selection: `kashrut_expires_at` between now and now+30d, producer
    approved, at least one active badge, and a phone on file. An expiry
    already in the past is NOT included — that reminder is too late to keep
    the badge continuous, which is the whole point.

    Per-business failures are isolated: one bad send is recorded on its own
    row and the batch continues. Every exception is reported to Sentry
    explicitly via `capture_background_exception` — a batch loop that
    swallows exceptions is exactly the blindness MEH-1533 documented.
    """
    now = utc_now()
    horizon = now + timedelta(days=EXPIRY_REMINDER_WINDOW_DAYS)
    producers = (
        db.query(Producer)
        .filter(
            Producer.kashrut_expires_at.isnot(None),
            Producer.kashrut_expires_at >= now,
            Producer.kashrut_expires_at <= horizon,
            Producer.status == "approved",
            Producer.phone.isnot(None),
            Producer.phone != "",
            # MEH-2952: a seeded test business gets no reminder and is not a
            # row in the report — a dropped send would otherwise read as
            # "template may not be approved" and inflate failed_count.
            Producer.is_test.is_(False),
            or_(
                Producer.kashrut_reminder_sent_at.is_(None),
                Producer.kashrut_reminder_sent_at
                < now - timedelta(days=REMINDER_RESEND_DAYS),
            ),
        )
        .order_by(Producer.kashrut_expires_at.asc())
        .all()
    )
    # kashrut_badges is an ARRAY column; an empty list means the badge is not
    # active, so there is nothing for the owner to keep continuous. Filtered
    # in Python rather than SQL to keep the query portable across the
    # array-emptiness dialects.
    producers = [p for p in producers if p.kashrut_badges]

    rows: list[KashrutExpiryReminderRow] = []
    sent_count = 0
    failed_count = 0

    for producer in producers:
        row = KashrutExpiryReminderRow(
            producer_id=producer.id,
            name=producer.name,
            phone_masked=mask_phone(producer.phone),  # type: ignore[arg-type]
            expires_at=producer.kashrut_expires_at,
        )
        if dry_run:
            rows.append(row)
            continue

        try:
            ok = send_template(
                _normalize_il_phone(producer.phone),  # type: ignore[arg-type]
                KashrutExpiryReminderV2(
                    owner_name=producer.contact_name or producer.name,
                    expires_at=producer.kashrut_expires_at.strftime("%d/%m/%Y"),
                ),
                test_cause=bool(producer.is_test),  # MEH-2952
            )
        except Exception as exc:  # noqa: BLE001 — one bad send must not stop the batch
            capture_background_exception(exc, task="kashrut_expiry_reminders")
            row.sent = False
            # The masked phone is already on the row; keep the exception text
            # out of the response so a Meta payload can't leak a full number.
            row.error = "שגיאה בשליחה"
            failed_count += 1
            rows.append(row)
            continue

        row.sent = ok
        if ok:
            sent_count += 1
            try:
                producer.kashrut_reminder_sent_at = now  # type: ignore[assignment]
                db.commit()
            except Exception as exc:  # noqa: BLE001 — the WhatsApp went; the batch goes on
                db.rollback()
                capture_background_exception(exc, task="kashrut_reminder_stamp")
        else:
            # send_template is fail-open and returns False on a Meta error —
            # including 132001 (template not approved yet), which is the
            # EXPECTED state until Meta approves `kashrut_expiry_reminder_v2`.
            row.error = "ההודעה לא נשלחה. ייתכן שה-template עדיין לא אושר"
            failed_count += 1
        rows.append(row)

    return KashrutExpiryReminderOut(
        dry_run=dry_run,
        window_days=EXPIRY_REMINDER_WINDOW_DAYS,
        total=len(rows),
        sent_count=sent_count,
        failed_count=failed_count,
        rows=rows,
    )
