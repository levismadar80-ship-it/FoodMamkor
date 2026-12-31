"""
Module:   billing (router)
Purpose:  Billing summaries (MEH-3181): a business sees what it got through the
          site this month; the admin sees who passed the results threshold.
          MEH-3180: the admin sends a business its written notice, and the
          business chooses a track and says where its receipts go. Nothing
          here charges anyone.
Touches:  billable_events, producers (read only, via services/billing_summary);
          the notice and the track via services/billing_notice; the receipt
          details via services/billing_receipt_details.
Does NOT: write the ledger (services/billing_ledger.py), take payment, or
          say who booked — counts and amounts only. The caller's own receipt
          name and address are returned to the caller alone.
Related:  app/schemas/billing.py · app/services/billing_summary.py
History:  MEH-3181 (creation, 2026-11-14) · MEH-3180 (the notice and the track,
          2026-12-23).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app import pricing
from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer, require_verified_producer
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.billing import (
    BillingAccountOut,
    BillingNoticeOut,
    BillingNoticesOut,
    BillingOverviewOut,
    BillingReceiptDetailsIn,
    BillingSignalsOut,
    BillingSummaryOut,
    BillingTrackIn,
)
from app.services import (
    billing_notice,
    billing_notice_reach,
    billing_receipt_details,
    billing_signals,
    billing_summary,
    billing_track,
    product_order_month,
)
from app.services.billing_statement import YEARLY_MONTHS, add_months
from app.services.billing_summary import Month
from app.services.capabilities import billing_state
from app.services.producer_queries import get_producer_or_404
from app.utils.clock import ISRAEL_TZ, israel_today

router = APIRouter(tags=["billing"])

_MONTH = Query(
    None, pattern=r"^[0-9]{4}-[0-9]{2}$", description="YYYY-MM (Israel month)"
)


def _month(text: str | None) -> Month:
    if text is None:
        return Month.current()
    try:
        return Month.parse(text)
    except ValueError:
        raise HTTPException(status_code=422, detail="חודש לא תקין") from None


@router.get("/producers/me/billing/summary", response_model=BillingSummaryOut)
@limiter.limit("60/minute")
def my_billing_summary(
    request: Request,
    month: str | None = _MONTH,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """The caller's own business only — the id comes from the session, never the URL."""
    producer_id: UUID | None = user.producer_id  # type: ignore[assignment]  # Column at type level, UUID on a loaded row
    if producer_id is None:
        raise HTTPException(status_code=404, detail="בית העסק לא נמצא")
    month_ = _month(month)
    # MEH-3980 · MEH-4320: a handed product order writes its own ledger row,
    # which the summary counts. month_product_orders adds only handed orders
    # with no row (handed before MEH-4320), so nothing is counted twice.
    return {
        **billing_summary.summarize(db, producer_id, month_),
        **product_order_month.month_product_orders(db, producer_id, month_),
    }


@router.get("/admin/billing/overview", response_model=BillingOverviewOut)
@limiter.limit("60/minute")
def admin_billing_overview(
    request: Request,
    month: str | None = _MONTH,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return billing_summary.overview(db, _month(month))


@router.get("/admin/billing/signals", response_model=BillingSignalsOut)
@limiter.limit("60/minute")
def admin_billing_signals(
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3180: what is worth a look. It binds nobody."""
    return billing_signals.signals(db)


# ---------- MEH-3180 stage 3: the notice and the track ----------


def _account(db: Session, producer: Any) -> dict[str, Any]:
    notice: Any = billing_track.open_notice(db, producer.id)
    row: Any = billing_track.running_track(db, producer.id)
    track, starts_on = billing_track.current_track(db, producer) or (None, None)
    prices = billing_track.price_list_for(db, producer.id, israel_today())
    stopped = None if notice else billing_track.stopped_since(db, producer)
    reduced = billing_track.at_reduced_rate(db, producer, notice)
    last: Any = billing_track.last_notice(db, producer.id) if stopped else None
    if notice:
        prices = pricing.PRICE_LISTS[notice.price_list_version]
    elif (
        row
        and row.track == "yearly"
        and israel_today() < add_months(row.starts_on, YEARLY_MONTHS)
    ):  # keeps the price it was bought at for the year that was paid
        prices = pricing.PRICE_LISTS[row.price_list_version]
    return {
        "state": billing_state(db, producer.id),
        "choose_until": notice.ends_on if notice else None,
        "stopped_since": stopped,
        "reduced_ended": bool(last) and last.kind == "joiner_end",
        "offered": (
            billing_track.offered_tracks(reduced=reduced) if notice or stopped else ()
        ),
        "approved": bool(notice) and billing_track.chosen_for(db, notice) is not None,
        "reduced_rate": reduced,
        "track": track,
        "track_starts_on": starts_on,
        "prices": vars(prices),
        "receipts_open": billing_receipt_details.asked_for(db, producer.id),
        "receipt_details": billing_receipt_details.shown(db, producer.id),
    }


@router.get("/producers/me/billing/account", response_model=BillingAccountOut)
@limiter.limit("60/minute")
def my_billing_account(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _account(db, get_producer_or_404(db, user.producer_id))


@router.post("/producers/me/billing/track", response_model=BillingAccountOut)
@limiter.limit("20/hour")
def choose_billing_track(
    request: Request,
    body: BillingTrackIn,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = get_producer_or_404(db, user.producer_id)
    user_id: Any = user.id
    try:
        billing_notice.record_choice(
            db, producer, body.track, body.price_list_version, user_id
        )
    except billing_track.NoOpenNotice:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "billing_no_open_notice", "אין כרגע בחירה פתוחה, או שהמועד שלה עבר."
            ),
        ) from None
    except billing_track.TrackNotOffered:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "billing_track_not_offered", "האפשרות הזאת לא זמינה לכם כרגע."
            ),
        ) from None
    except billing_track.PriceListChanged:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "billing_prices_changed",
                "המחירים השתנו מאז שהעמוד נפתח. רעננו אותו ובחרו שוב.",
            ),
        ) from None
    return _account(db, producer)


@router.post("/producers/me/billing/receipt-details", response_model=BillingAccountOut)
@limiter.limit("20/hour")
def save_billing_receipt_details(
    request: Request,
    body: BillingReceiptDetailsIn,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """On whose name the caller's receipts are issued and where they are sent."""
    producer = get_producer_or_404(db, user.producer_id)
    user_id: Any = user.id
    try:
        billing_receipt_details.save_receipt_details(db, producer, body, user_id)
    except billing_receipt_details.NotAskedYet:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "billing_receipt_details_closed",
                "עוד אי אפשר למלא פרטים לקבלות.",
            ),
        ) from None
    except billing_receipt_details.ConsentChanged:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "billing_receipt_consent_changed",
                "הנוסח השתנה מאז שהעמוד נפתח. רעננו אותו ונסו שוב.",
            ),
        ) from None
    db.commit()
    return _account(db, producer)


def _notice_refusal(exc: Exception) -> HTTPException:
    """Why the notice did not go out, in words for the admin."""
    if isinstance(exc, billing_notice.NoticesClosed):
        detail = api_error_detail(
            "billing_notices_closed", "שליחת הודעות על תחילת החיוב עדיין סגורה."
        )
    elif isinstance(exc, billing_notice.NotEligible):
        detail = api_error_detail(
            "billing_notice_not_eligible",
            "אפשר לשלוח רק לבית עסק שמופיע באתר ועוד לא התחיל בחיוב.",
        )
    elif isinstance(exc, billing_notice.NoOwnerEmail):
        detail = api_error_detail(
            "billing_notice_no_owner",
            "אין לבית העסק חשבון עם מייל מאומת, ולכן אין למי לשלוח.",
        )
    elif isinstance(exc, billing_notice.AlreadySent):
        detail = api_error_detail(
            "billing_notice_already_sent",
            "ההודעה כבר נשלחה לבית העסק, או שהיא נשלחת ברגע זה.",
        )
    else:
        return HTTPException(
            status_code=502,
            detail=api_error_detail(
                "billing_notice_not_delivered",
                "המייל לא יצא, וההודעה לא נרשמה. נסו שוב.",
            ),
        )
    return HTTPException(status_code=409, detail=detail)


@router.get("/admin/billing/notices", response_model=BillingNoticesOut)
@limiter.limit("60/minute")
def admin_billing_notices(
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Every live business, with or without a booking: who was told about the
    commission, who was not, and whose email did not arrive."""
    return {"rows": billing_notice_reach.everyone(db)}


@router.post(
    "/admin/producers/{producer_id}/billing/notice", response_model=BillingNoticeOut
)
@limiter.limit("60/hour")
def admin_send_billing_notice(
    request: Request,
    producer_id: UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Send one business the written notice of business terms §4. Once per business."""
    producer = get_producer_or_404(db, producer_id)
    try:
        notice: Any = billing_notice.send_start_notice(db, producer)
    except (
        billing_notice.NoticesClosed,
        billing_notice.NotEligible,
        billing_notice.NoOwnerEmail,
        billing_notice.AlreadySent,
        billing_notice.NotDelivered,
    ) as exc:
        raise _notice_refusal(exc) from None
    return {
        "sent_on": notice.sent_at.astimezone(ISRAEL_TZ).date(),
        "ends_on": notice.ends_on,
    }
