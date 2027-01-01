"""
Module:   reports
Purpose:  A visitor reports a business (MEH-1266), with or without an account,
          or a signed-in one reports one of its items — a recipe, an
          experience, an event or a group buy (MEH-4182) — and the admin works
          the open reports at /admin/reports.
Touches:  reports table; Resend via report_notifications (admin email).
Does NOT: report a review or wrong details — those are email-only, no row
          (routers/report_info.py, MEH-3260 / MEH-1443).
Related:  models/engagement.py Report + REPORT_TARGETS; the public gates
          reused per kind: saved_items._visible_recipes / _visible_events,
          visible_experiences_query, public_group_buys_query.
History:  MEH-1266; MEH-773 (409 + race backstop); MEH-3223 (admin email);
          MEH-4182 (item reports); 27/12/2026 a business report is open to
          guests, with a category (Sapir 26/12: food safety).
"""

from collections.abc import Callable
from datetime import timedelta
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import get_current_user, get_current_user_optional, require_admin
from app.database import get_db
from app.models import Event, Experience, Producer, ProducerRecipe, Report, User
from app.models.models import GroupBuy
from app.rate_limit import limiter
from app.services.offer_supply import visible_experiences_query
from app.services.offer_supply import public_group_buys_query
from app.routers.saved_items import _visible_events, _visible_recipes
from app.schemas.schemas import BusinessReportCreate, ReportCreate
from app.services.human_check import require_human
from app.services.producer_queries import business_not_found, get_producer_or_404
from app.services.report_notifications import notify_admin_new_report
from app.utils.clock import utc_now

router = APIRouter(tags=["reports"])

# MEH-1266: reports that admins still need to act on. Closed reports
# (resolved|dismissed) drop out of /admin/reports and every dashboard counter.
OPEN_STATUS = "open"
# A guest's second press of the same words. Short on purpose: two people who
# got sick from one dish may both write «הרעלת מזון» on the same day.
GUEST_RESEND = timedelta(minutes=10)
# >=3 open reports auto-flags a producer for the red "3+" treatment.
AUTO_FLAG_THRESHOLD = 3


@router.post("/producers/{producer_id}/report", status_code=201, response_model=None)
@limiter.limit("5/hour;10/day")
def report_producer(  # noqa: PLR0913 — all args are FastAPI-injected; MEH-3223 added background_tasks
    request: Request,
    producer_id: UUID,
    data: BusinessReportCreate,
    background_tasks: BackgroundTasks,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Anyone may report a business. What an account used to give (one report per
    person) is replaced for a guest by the robot check, the per-address limit
    and dropping a resend of the same words; her report never moves the 3+ flag
    or the public count, and nothing here hides a page."""
    if user is None:
        require_human(request, "report")
    producer = get_producer_or_404(db, producer_id)
    # A guest reaches only a public page, so this never tells that a hidden id
    # exists. A demo business is public too, by its address (producer_detail).
    public = producer.status == "approved" and producer.kind == "producer"
    if user is None and not public:
        raise business_not_found()

    if user is None and _guest_resend(db, producer_id, data):
        return {"detail": "Report submitted", "flagged_for_review": False}

    # Check if user already reported this producer
    existing = user is not None and (
        db.query(Report)
        .filter(
            Report.reporter_id == user.id,
            Report.producer_id == producer_id,
            Report.target_kind == "business",  # MEH-4182: item reports apart
        )
        .first()
    )
    if existing:
        # MEH-773: 409 + Hebrew, unified with the IntegrityError race
        # backstop below so a duplicate report has one behavior.
        raise HTTPException(status_code=409, detail="כבר דיווחתם על בית עסק זה")

    report = Report(
        reporter_id=user.id if user is not None else None,
        producer_id=producer_id,
        reason=data.reason,
        category=data.category,
    )
    db.add(report)
    # MEH-773: the unique index backstops the check-then-act (MEH-4182: now
    # uq_report_business, partial on target_kind = 'business')
    # race above — a concurrent duplicate raises IntegrityError instead of
    # inserting a second row; convert it to the same 409 the pre-check uses.
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="כבר דיווחתם על בית עסק זה")

    flagged = _open_reporters(db, producer_id) >= AUTO_FLAG_THRESHOLD
    count = _open_rows(db, producer_id)
    # MEH-3223 (D12): the admin hears about every report, by email. Queued only
    # here, after the commit — a duplicate (409) above never reaches it. Plain
    # values only: the task runs after the Session closes.
    background_tasks.add_task(
        notify_admin_new_report,
        str(producer.name or ""),
        str(data.reason),
        int(count or 0),
        test_cause=bool(producer.is_test),  # MEH-2952
        category=data.category,
        guest=user is None,
        reporter_email=data.reporter_email,
    )

    return {
        "detail": "Report submitted",
        # Whether others reported this business is not a guest's to learn.
        "flagged_for_review": flagged and user is not None,
    }


def _guest_resend(db: Session, producer_id: UUID, data: BusinessReportCreate) -> bool:
    """The same words about the same business minutes ago: a second press. Read
    from the rows, not from memory, so a send that failed half way is not
    mistaken for one that arrived. One that brings an email is never dropped:
    the address lives only in the admin's mail."""
    if data.reporter_email:
        return False
    return (
        db.query(Report.id)
        .filter(
            Report.producer_id == producer_id,
            Report.reporter_id.is_(None),
            Report.reason == data.reason,
            Report.category.is_not_distinct_from(data.category),
            Report.created_at > utc_now() - GUEST_RESEND,
        )
        .first()
        is not None
    )


def _open_reporters(db: Session, producer_id: Any) -> int:
    """How many people have an OPEN report on this business or its items
    (MEH-1266: closed reports drop out). MEH-4182: people, not rows — one
    visitor reporting four items must not reach the 3+ flag alone. COUNT
    DISTINCT skips NULL, so guests, who cannot be told apart, do not count."""
    return int(
        db.query(func.count(func.distinct(Report.reporter_id)))
        .filter(Report.producer_id == producer_id, Report.status == OPEN_STATUS)
        .scalar()
        or 0
    )


def _open_rows(db: Session, producer_id: Any) -> int:
    """Open report rows on the business and its items (the admin email's
    «דיווחים פתוחים» count)."""
    return int(
        db.query(func.count(Report.id))
        .filter(Report.producer_id == producer_id, Report.status == OPEN_STATUS)
        .scalar()
        or 0
    )


# MEH-4182: what a visitor may report besides the business itself.
ItemKind = Literal["recipe", "experience", "event", "group_buy"]

# kind → (the ONE public query of that kind, its model, Hebrew noun).
_ITEM_KINDS: dict[str, tuple[Callable[[Session], Any], Any, str]] = {
    "recipe": (_visible_recipes, ProducerRecipe, "מתכון"),
    "experience": (visible_experiences_query, Experience, "חוויה"),
    "event": (_visible_events, Event, "אירוע"),
    "group_buy": (public_group_buys_query, GroupBuy, "קבוצת רכישה"),
}

# MEH-1943 coded errors; the same words live in he.json error.api.<code>.
# Approved 02/12 (Sapir: «מאשרת הכל»); «קבוצת רכישה» is the locked term
# (docs/features/group-buys.md).
_DUPLICATE = {
    "recipe": api_error_detail("report_duplicate_recipe", "כבר דיווחתם על המתכון הזה"),
    "experience": api_error_detail(
        "report_duplicate_experience", "כבר דיווחתם על החוויה הזו"
    ),
    "event": api_error_detail("report_duplicate_event", "כבר דיווחתם על האירוע הזה"),
    "group_buy": api_error_detail(
        "report_duplicate_group_buy", "כבר דיווחתם על קבוצת הרכישה הזו"
    ),
}
_NOT_FOUND = api_error_detail("report_item_not_found", "לא מצאנו את הפריט הזה")


def _item_owner(kind: str, item: Any) -> Producer | None:
    if kind == "experience":  # keyed on the host User (models/events.py:97)
        host = item.host
        return host.producer if host is not None else None
    return item.producer  # type: ignore[no-any-return]


def item_path(kind: str, item_id: Any, producer: Producer | None) -> str | None:
    """The item's public page, for the admin list (frontend routes)."""
    if kind == "recipe":
        # The recipe page is slug-keyed; a slug-less business has no
        # addressable recipe page, so no link (same rule as
        # services/content_publish.py:_recipe_path).
        if producer is None or not producer.slug:
            return None
        return f"/{producer.slug}/recipes/{item_id}"
    return {
        "experience": f"/experiences/{item_id}",
        "event": f"/events/{item_id}",
        "group_buy": f"/group-buys/{item_id}",
    }[kind]


@router.post("/reports/{kind}/{item_id}", status_code=201, response_model=None)
@limiter.limit("5/hour")
def report_item(  # noqa: PLR0913 — all args are FastAPI-injected
    request: Request,
    kind: ItemKind,
    item_id: UUID,
    data: ReportCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-4182: report one public item. Only an item a stranger can see is
    reportable — a hidden one answers the page's own 404, so the route does
    not reveal that a hidden id exists. The business is derived here, never
    taken from the body."""
    build, model, noun = _ITEM_KINDS[kind]
    item = build(db).filter(model.id == item_id).first()
    producer = _item_owner(kind, item) if item is not None else None
    if item is None or producer is None:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    column = f"{kind}_id"
    if (
        db.query(Report.id)
        .filter(Report.reporter_id == user.id, getattr(Report, column) == item_id)
        .first()
    ):
        raise HTTPException(status_code=409, detail=_DUPLICATE[kind])
    title = str(getattr(item, "title", "") or "")
    db.add(
        Report(
            reporter_id=user.id,
            producer_id=producer.id,
            reason=data.reason,
            category=data.category,
            target_kind=kind,
            target_title=title,
            **{column: item_id},
        )
    )
    try:  # uq_report_<kind> backstops the race, same as MEH-773
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=_DUPLICATE[kind])
    flagged = _open_reporters(db, producer.id) >= AUTO_FLAG_THRESHOLD
    count = _open_rows(db, producer.id)
    background_tasks.add_task(
        notify_admin_new_report,
        str(producer.name or ""),
        str(data.reason),
        count,
        test_cause=bool(producer.is_test),  # MEH-2952
        item=f"{noun} «{title}»",
        category=data.category,
    )
    return {"detail": "Report submitted", "flagged_for_review": flagged}


@router.get("/admin/reports", response_model=list[dict[str, Any]])
def get_flagged_producers(
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """MEH-1266: every producer with >=1 OPEN report (not only 3+).

    Each group carries `report_count` (open only) and `auto_flagged`
    (>=3 open reports). Closed reports (resolved|dismissed) are excluded.
    """
    results = (
        db.query(
            Report.producer_id,
            func.count(Report.id).label("report_count"),
        )
        .filter(Report.status == OPEN_STATUS)
        .group_by(Report.producer_id)
        .having(func.count(Report.id) >= 1)
        .all()
    )
    flagged = []
    for producer_id, report_count in results:
        producer = db.query(Producer).filter(Producer.id == producer_id).first()
        reports = (
            db.query(Report)
            .filter(
                Report.producer_id == producer_id,
                Report.status == OPEN_STATUS,
            )
            .order_by(Report.created_at.desc())
            .all()
        )
        flagged.append(
            {
                "producer_id": str(producer_id),
                "producer_name": producer.name if producer else None,
                # MEH-3524: the reports page offers «השהה עסק» only on a live
                # page — toggle-status flips both ways, and on a hidden page
                # the click would put it back on the site.
                "producer_status": producer.status if producer else None,
                "report_count": report_count,
                # MEH-4182: people, not rows (see _open_reporters).
                "auto_flagged": _open_reporters(db, producer_id) >= AUTO_FLAG_THRESHOLD,
                "reports": [_admin_row(r, producer) for r in reports],
            }
        )
    return flagged


def _admin_row(r: Report, producer: Producer | None) -> dict[str, Any]:
    """One open report for the admin list. MEH-4182: an item report says
    what it is about; `target_path` is None once the item was deleted (the
    FK went NULL, the title stays)."""
    kind = str(r.target_kind or "business")
    item_id = getattr(r, f"{kind}_id", None) if kind != "business" else None
    return {
        "id": str(r.id),
        "reason": r.reason,
        "category": r.category,
        "guest": r.reporter_id is None,
        # NULL on a report written without one (the column is nullable); the page prints none
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "target_kind": kind,
        "target_title": r.target_title,
        "target_path": item_path(kind, item_id, producer) if item_id else None,
    }


def _close_report(
    report_id: UUID, new_status: str, admin: User, db: Session
) -> dict[str, Any]:
    """Shared resolve/dismiss transition. 404 if missing, 409 if already
    closed. The row is held until the commit, so of two closes in the same
    moment the second one gets the 409."""
    report = db.get(Report, report_id, with_for_update=True)
    if not report:
        raise HTTPException(status_code=404, detail="דיווח לא נמצא")
    if report.status != OPEN_STATUS:
        raise HTTPException(status_code=409, detail="הדיווח כבר טופל")
    report.status = new_status  # type: ignore[assignment]
    report.resolved_at = utc_now()  # type: ignore[assignment]
    report.resolved_by = admin.id
    db.commit()
    return {"detail": "Report closed", "status": new_status}


@router.post("/admin/reports/{report_id}/resolve", response_model=None)
def resolve_report(
    report_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Mark a report resolved (action taken)."""
    return _close_report(report_id, "resolved", user, db)


@router.post("/admin/reports/{report_id}/dismiss", response_model=None)
def dismiss_report(
    report_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Dismiss a report (no action needed / false alarm)."""
    return _close_report(report_id, "dismissed", user, db)
