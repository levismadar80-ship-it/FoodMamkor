"""
Module:   admin_holiday_campaigns
Purpose:  Admin routes to write, approve and cancel a holiday email campaign
          (MEH-4210), and to see how many subscribers have proven consent.
          Approval is the only switch: nothing is sent without it.
Touches:  holiday_campaigns. Reads newsletter_subscribers (counts only).
Does NOT: send: services/holiday_campaigns.send_due does, from the hourly job.
Related:  app/models/holiday_campaigns.py, app/schemas/holiday_campaigns.py
History:  MEH-4210 (creation, 04/12/2026)
"""

from typing import Any
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.models import User
from app.models.holiday_campaigns import HolidayCampaign
from app.models.utc_datetime import as_utc
from app.rate_limit import limiter
from app.schemas.holiday_campaigns import (
    HolidayCampaignAudienceOut,
    HolidayCampaignIn,
    HolidayCampaignOut,
)
from app.services.holiday_campaigns import audience_counts, in_rest_window
from app.utils.clock import utc_now

router = APIRouter(prefix="/admin/holiday-campaigns", tags=["admin-holiday-campaigns"])


def _campaign_naive_utc(value: datetime) -> datetime:
    # MEH-4443 C3: aware UTC now; a naive value is taken as UTC.
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _get(db: Session, campaign_id: UUID) -> HolidayCampaign:
    campaign = db.get(HolidayCampaign, campaign_id)
    if campaign is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("campaign_not_found", "הקמפיין לא נמצא"),
        )
    return campaign


def _check_send_at(send_at: datetime) -> None:
    send_at = as_utc(send_at)
    if send_at <= utc_now():
        raise HTTPException(
            status_code=422,
            detail=api_error_detail("campaign_send_at_past", "מועד השליחה כבר עבר"),
        )
    if in_rest_window(send_at):
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "campaign_send_at_rest",
                "מועד השליחה נופל בשבת או בחג. צריך לבחור מועד אחר",
            ),
        )


@router.get("", response_model=list[HolidayCampaignOut])
@limiter.limit("60/minute")
def list_campaigns(
    request: Request,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[HolidayCampaign]:
    return (
        db.query(HolidayCampaign)
        .order_by(HolidayCampaign.send_at.desc())
        .limit(100)
        .all()
    )


@router.get("/audience", response_model=HolidayCampaignAudienceOut)
@limiter.limit("60/minute")
def audience(
    request: Request,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    return audience_counts(db)


@router.post("", response_model=HolidayCampaignOut, status_code=201)
@limiter.limit("30/minute")
def create_campaign(
    request: Request,
    body: HolidayCampaignIn,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> HolidayCampaign:
    data = body.model_dump()
    data["send_at"] = _campaign_naive_utc(body.send_at)
    campaign = HolidayCampaign(**data, status="draft")
    db.add(campaign)
    db.commit()
    db.refresh(campaign)
    return campaign


@router.put("/{campaign_id}", response_model=HolidayCampaignOut)
@limiter.limit("30/minute")
def update_campaign(
    request: Request,
    campaign_id: UUID,
    body: HolidayCampaignIn,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> HolidayCampaign:
    campaign = _get(db, campaign_id)
    if campaign.status != "draft":
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "campaign_not_draft", "אפשר לשנות רק קמפיין בטיוטה"
            ),
        )
    for key, value in body.model_dump().items():
        setattr(campaign, key, value)
    campaign.send_at = _campaign_naive_utc(body.send_at)  # type: ignore[assignment]
    db.commit()
    db.refresh(campaign)
    return campaign


@router.post("/{campaign_id}/approve", response_model=HolidayCampaignOut)
@limiter.limit("30/minute")
def approve_campaign(
    request: Request,
    campaign_id: UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> HolidayCampaign:
    campaign = _get(db, campaign_id)
    if campaign.status != "draft":
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "campaign_not_draft", "אפשר לשנות רק קמפיין בטיוטה"
            ),
        )
    _check_send_at(campaign.send_at)  # type: ignore[arg-type]
    values = {"status": "approved", "approved_at": utc_now(), "approved_by": admin.id}
    if not _transition(db, campaign_id, ("draft",), values):
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "campaign_not_draft", "אפשר לשנות רק קמפיין בטיוטה"
            ),
        )
    db.refresh(campaign)
    return campaign


@router.post("/{campaign_id}/cancel", response_model=HolidayCampaignOut)
@limiter.limit("30/minute")
def cancel_campaign(
    request: Request,
    campaign_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> HolidayCampaign:
    campaign = _get(db, campaign_id)
    if campaign.status not in ("draft", "approved"):
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "campaign_not_cancellable", "אי אפשר לבטל קמפיין שכבר נשלח"
            ),
        )
    if not _transition(db, campaign_id, ("draft", "approved"), {"status": "cancelled"}):
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "campaign_not_cancellable", "אי אפשר לבטל קמפיין שכבר נשלח"
            ),
        )
    db.refresh(campaign)
    return campaign


def _transition(
    db: Session,
    campaign_id: UUID,
    from_states: tuple[str, ...],
    values: dict[Any, Any],
) -> bool:
    """A conditional UPDATE: the hourly job may claim the row between our
    read and our write, and an unconditional write would then mark a sent
    campaign cancelled (MEH-4210 review). False when the row had moved."""
    moved = (
        db.query(HolidayCampaign)
        .filter(
            HolidayCampaign.id == campaign_id,
            HolidayCampaign.status.in_(from_states),
        )
        .update(values, synchronize_session=False)
    )
    db.commit()
    return bool(moved)
