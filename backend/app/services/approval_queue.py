# guard-ok: new module; Sapir adds this file to [tool.mypy].files (backend/pyproject.toml is edit-denied for CC)
"""
Module:   approval_queue
Purpose:  Everything that waits for the admin's decision, from every queue, as
          one list in the order it should be handled: customer reports first,
          then new businesses, then the rest, the longest wait first.
Touches:  read-only: reports, producers, name / category / kashrut requests,
          products, recipes, experiences.
Does NOT: decide anything (each kind keeps its own route), and leaves out what
          is not the admin's turn: a business, recipe or workshop sent back to
          its owner, and a sheet product whose price or unit was not
          understood (the owner fixes the cell). Hidden reviews and undelivered
          WhatsApp messages are not approvals and stay on their own pages.
Related:  routers/admin_approvals.py · schemas/admin_approvals.py ·
          frontend/app/[locale]/admin/approvals/page.js.
History:  MEH-2359 (creation; Sapir 30/12/2026 «לבנות ככה»).
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from collections.abc import Callable, Iterable
from datetime import datetime
from typing import Any, Literal, cast
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import Experience, Producer, Product, Report, User
from app.models.catalog_sync import CatalogConnection
from app.models.models import (
    CategoryRequest,
    KashrutBadgeRequest,
    ProducerNameChangeRequest,
    ProducerRecipe,
)
from app.models.utc_datetime import as_utc
from app.schemas.admin_approvals import (
    ApprovalBusiness,
    ApprovalCategory,
    ApprovalCertificate,
    ApprovalHistory,
    ApprovalItem,
    ApprovalKind,
    ApprovalName,
    ApprovalNewBusiness,
    ApprovalReason,
    ApprovalReported,
    ApprovalReportLine,
    ApprovalSheetProduct,
    ApprovalStamp,
    ApprovalText,
)
from app.schemas.producer_video import VideoOut
from app.services import testimonials
from app.services.admin_draft_missing import missing_items_for
from app.services.catalog_ingest import CELL_HOLDS
from app.services.mcp_admin_reads import duplicate_ids
from app.services.owner_products import not_owner_removed
from app.services.producer_approval import (
    ApprovalOverrides,
    approval_refusal,
    assert_slug_decided,
)
from app.services.producer_video import video_dict
from app.services.trust_tier import RABBINATE_CODE, STANDALONE_CODES

# Lower is handled first (Sapir 30/12/2026: a customer's report before a photo).
_RANK: dict[ApprovalKind, int] = {
    "report": 0,
    "business": 1,
    "name": 2,
    "certificate": 2,
    "stamp": 2,
    "sheet": 3,
    "recipe": 3,
    "experience": 3,
    "video": 3,
    "praise": 4,
    "category": 4,
}

# One tap instead of typing. The label is what the business reads, so it is
# worded as an answer to her. A business has its own list, in the route that
# saves the key (admin_decisions.PRODUCER_REJECTION_PRESETS).
_CONTENT_REASONS = {
    "copied": "הועתק ממקום אחר",
    "unrelated": "לא קשור לעסק",
}
REASONS: dict[ApprovalKind, dict[str, str]] = {
    "name": {
        "cert_mismatch": "השם לא תואם לתעודה",
        "other_business": "זה נראה עסק אחר",
        "taken": "השם כבר קיים באתר",
    },
    "certificate": {
        "unreadable": "התעודה לא קריאה",
        "name_mismatch": "השם על התעודה לא תואם",
        "expired": "התעודה לא בתוקף",
    },
    "recipe": {"no_amounts": "חסרות כמויות", **_CONTENT_REASONS},
    "experience": _CONTENT_REASONS,
    "video": _CONTENT_REASONS,
}
_CONTENT = frozenset({"recipe", "experience"})
_NOTE_KINDS = frozenset({"business", "recipe", "experience"})
_EMAILED_KINDS = frozenset(
    {"business", "name", "certificate", "recipe", "experience", "video"}
)

_History = dict[UUID, tuple[int, int]]


def sheet_fingerprint(product: Product) -> str:
    """The words and the price the admin read. Not `updated_at`: every sync
    writes to the row even when nothing a visitor sees has changed."""
    seen = (
        product.name,
        product.description or "",
        str(product.price_min),
        str(product.price_max),
        product.price_unit,
    )
    return hashlib.sha256("\n".join(str(s) for s in seen).encode()).hexdigest()


def _business(p: Producer) -> ApprovalBusiness:
    return ApprovalBusiness(
        id=cast(UUID, p.id),
        name=str(p.name),
        slug=cast("str | None", p.slug),
        status=str(p.status),
        city=cast("str | None", p.city),
    )


def _reasons(kind: ApprovalKind | None) -> list[ApprovalReason]:
    if kind is None:
        return []
    return [ApprovalReason(key=k, label=v) for k, v in REASONS.get(kind, {}).items()]


def _item(
    kind: ApprovalKind, item_id: Any, producer: Producer | None, why: str, **rest: Any
) -> ApprovalItem:
    return ApprovalItem(
        key=f"{kind}:{item_id}",
        kind=kind,
        id=str(item_id),
        business=_business(producer) if producer is not None else None,
        why=why,
        **{
            "reasons": _reasons(kind),
            "reason_is_emailed": kind in _EMAILED_KINDS,
            "can_note": kind in _NOTE_KINDS,
            **rest,
        },
    )


def _producers_by_id(db: Session, ids: Iterable[Any]) -> dict[Any, Producer]:
    wanted = {i for i in ids if i is not None}
    if not wanted:
        return {}
    return {p.id: p for p in db.query(Producer).filter(Producer.id.in_(wanted))}


def _take_down(
    kind: str, target: Any, producer: Producer
) -> Literal["business", "recipe", "experience"] | None:
    """What one press can really take off the site. An event or a group buy has
    sign-ups to tell and money to return, so it is handled on its own page."""
    if kind == "business" and producer.status == "approved":
        return "business"
    if kind == "recipe" and target is not None and target.published:
        return "recipe"
    if kind == "experience" and target is not None and target.status == "approved":
        return "experience"
    return None


def _reports(db: Session) -> list[ApprovalItem]:
    from app.services.report_items import OPEN_STATUS, item_path

    rows = (
        db.query(Report)
        .filter(Report.status == OPEN_STATUS)
        .order_by(Report.created_at)
        .all()
    )
    producers = _producers_by_id(db, (r.producer_id for r in rows))
    targets: dict[Any, Any] = {}
    for model, column in (
        (ProducerRecipe, "recipe_id"),
        (Experience, "experience_id"),
    ):
        ids = {v for r in rows if (v := getattr(r, column)) is not None}
        if ids:
            targets.update({t.id: t for t in db.query(model).filter(model.id.in_(ids))})  # type: ignore[attr-defined]  # every model in this table has an id column, but mypy only knows the Base class
    # Several people about one thing are one item, decided once.
    groups: dict[tuple[Any, ...], list[Report]] = defaultdict(list)
    for r in rows:
        kind = str(r.target_kind)
        target_id = getattr(r, f"{kind}_id", None) if kind != "business" else None
        about = target_id or (r.target_title if kind != "business" else None)
        groups[(r.producer_id, kind, about, target_id)].append(r)
    out = []
    for (producer_id, kind, about, target_id), group in groups.items():
        producer = producers[producer_id]
        take_down = _take_down(kind, targets.get(target_id), producer)
        name = f"{kind}:{target_id or producer_id}"
        if target_id is None and kind != "business":  # the item was deleted
            name += ":" + hashlib.sha256(str(about).encode()).hexdigest()[:12]
        out.append(
            _item(
                "report",
                name,
                producer,
                "report",
                urgent=True,
                waiting_since=group[0].created_at,
                # Taking a recipe or a workshop down is its own rejection: the
                # owner gets the reason. Hiding a business sends nothing.
                reasons=_reasons(take_down) if take_down in _CONTENT else [],
                reason_is_emailed=take_down in _CONTENT,
                report=ApprovalReported(
                    target_kind=kind,
                    target_id=target_id,
                    target_title=cast("str | None", group[-1].target_title),
                    target_path=item_path(kind, target_id, producer)
                    if target_id
                    else None,
                    take_down=take_down,
                    lines=[
                        ApprovalReportLine(
                            id=cast(UUID, r.id),
                            reason=str(r.reason),
                            category=cast("str | None", r.category),
                            guest=r.reporter_id is None,
                            created_at=cast(datetime, r.created_at),
                        )
                        for r in group
                    ],
                ),
            )
        )
    return out


def _blocked(db: Session, p: Producer) -> str | None:
    refusal = approval_refusal(db, p, ApprovalOverrides())
    return str(refusal["message"]) if isinstance(refusal, dict) else refusal


def _suggested_slug(db: Session, p: Producer) -> str | None:
    """The address the approval would ask her to confirm (MEH-3914)."""
    try:
        assert_slug_decided(db, p, None)
    except HTTPException as refused:
        return str(cast("dict[str, str]", refused.detail)["suggested"])
    return None


def _new_businesses(db: Session) -> list[ApprovalItem]:
    from app.services.producer_rejection_presets import PRODUCER_REJECTION_PRESETS

    rows = (
        db.query(Producer)
        .options(
            selectinload(Producer.categories),
            selectinload(Producer.products),
            selectinload(Producer.delivery_areas),
            selectinload(Producer.locations),
        )
        # `requested_changes` set = she was asked to complete something: the
        # owner's turn until she saves (producer_owner_update clears it).
        .filter(Producer.status == "pending", Producer.requested_changes.is_(None))
        .all()
    )
    if not rows:
        return []
    missing = missing_items_for(db, rows)
    twins = duplicate_ids(db, rows)
    named = _producers_by_id(db, (UUID(i) for ids in twins.values() for i in ids))
    return [
        _item(
            "business",
            p.id,
            p,
            "business",
            waiting_since=p.resubmitted_at or p.submitted_for_review_at or p.created_at,
            images=[str(u) for u in cast("list[str] | None", p.images) or []],
            # «אחר» is the text field itself, not a reason to tap.
            reasons=[
                ApprovalReason(key=k, label=v)
                for k, v in PRODUCER_REJECTION_PRESETS.items()
                if k != "other"
            ],
            new_business=ApprovalNewBusiness(
                description=cast("str | None", p.description or p.short_description),
                phone=cast("str | None", p.phone),
                categories=[str(c.name) for c in p.categories],
                products=len(p.products),
                missing=missing[p.id],
                same_as=[
                    _business(named[UUID(i)]) for i in twins[p.id] if UUID(i) in named
                ],
                resubmitted=p.resubmitted_at is not None,
                blocked=_blocked(db, p),
                suggested_slug=_suggested_slug(db, p),
            ),
        )
        for p in rows
    ]


def _name_items(db: Session) -> list[ApprovalItem]:
    from app.services.producer_name_taken import _with_taken_by
    from app.services.cert_badges import attach_cert_badges

    rows = _with_taken_by(
        db,
        db.query(ProducerNameChangeRequest)
        .filter(ProducerNameChangeRequest.status == "pending")
        .all(),
    )
    producers = _producers_by_id(db, (r.producer_id for r in rows))
    attach_cert_badges(list(producers.values()), db)
    out = []
    for r in rows:
        p = producers[r.producer_id]
        why = "name_verified" if p.verified_at is not None else "name"
        if why == "name" and (getattr(p, "cert_badges", None) or p.kashrut_badges):
            why = "name_certificate"
        out.append(
            _item(
                "name",
                r.id,
                p,
                why,
                waiting_since=r.created_at,
                name=ApprovalName(
                    current=r.current_name,
                    requested=r.requested_name,
                    note=r.reason,
                    taken_by=r.taken_by,
                ),
            )
        )
    return out


def _certificates(db: Session) -> list[ApprovalItem]:
    rows = (
        db.query(KashrutBadgeRequest)
        .options(joinedload(KashrutBadgeRequest.producer))
        .filter(KashrutBadgeRequest.status == "pending")
        .all()
    )
    # One place in the list for a business's certificates, the rabbinate's one
    # first: no other kashrut badge can be approved before it.
    since: dict[Any, datetime] = {}
    for r in rows:
        at = cast(datetime, r.created_at)
        since[r.producer_id] = min(at, since.get(r.producer_id, at))
    rows.sort(key=lambda r: (r.badge_code != RABBINATE_CODE, r.created_at))
    return [
        _item(
            "certificate",
            r.id,
            r.producer,
            "certificate",
            waiting_since=since[r.producer_id],
            images=[str(r.cert_url)] if r.cert_url else [],
            reason_is_emailed=r.badge_code not in STANDALONE_CODES,
            certificate=ApprovalCertificate(
                badge_code=str(r.badge_code),
                supervisor_name=cast("str | None", r.supervisor_name),
                cert_url=cast("str | None", r.cert_url),
            ),
        )
        for r in rows
    ]


def _stamps(db: Session) -> list[ApprovalItem]:
    rows = (
        db.query(Product)
        .options(joinedload(Product.producer))
        .filter(
            Product.packaging_stamp_status == "pending", Product.is_draft.is_(False)
        )
        .all()
    )
    return [
        _item(
            "stamp",
            p.id,
            p.producer,
            "stamp",
            waiting_since=p.updated_at,
            images=[str(p.packaging_stamp_url)] if p.packaging_stamp_url else [],
            stamp=ApprovalStamp(
                product_name=str(p.name),
                supervisor=str(p.packaging_supervisor or ""),
                stamp_url=str(p.packaging_stamp_url or ""),
            ),
        )
        for p in rows
    ]


def _sheets(db: Session) -> list[ApprovalItem]:
    """Products from a connected sheet, one item for a business. Its page must
    be up: until then they are read with the whole page."""
    rows = (
        db.query(Product)
        .join(CatalogConnection, CatalogConnection.id == Product.connection_id)
        .join(Producer, Producer.id == Product.producer_id)
        .filter(
            Product.is_draft.is_(True),
            Producer.status == "approved",
            not_owner_removed(),
            func.coalesce(Product.publish_hold, "").not_in(CELL_HOLDS),
        )
        .order_by(Product.name)
        .all()
    )
    producers = _producers_by_id(db, (p.producer_id for p in rows))
    by_business: dict[Any, list[Product]] = defaultdict(list)
    for p in rows:
        by_business[p.producer_id].append(p)
    return [
        _item(
            "sheet",
            producer_id,
            producers[producer_id],
            "sheet",
            waiting_since=min(cast(datetime, p.created_at) for p in products),
            sheet=[
                ApprovalSheetProduct(
                    id=cast(UUID, p.id),
                    name=str(p.name),
                    description=cast("str | None", p.description),
                    price=float(p.price_min) if p.price_min is not None else None,
                    price_unit=cast("str | None", p.price_unit),
                    seen=sheet_fingerprint(p),
                )
                for p in products
            ],
        )
        for producer_id, products in by_business.items()
    ]


def _recipes(db: Session) -> list[ApprovalItem]:
    rows = (
        db.query(ProducerRecipe)
        .filter(ProducerRecipe.moderation_status == "pending")
        .all()
    )
    producers = _producers_by_id(db, (r.producer_id for r in rows))
    return [
        _item(
            "recipe",
            r.id,
            producers[r.producer_id],
            "ai" if r.moderation_notes else "content",
            waiting_since=r.updated_at,
            images=[str(r.image_url)] if r.image_url else [],
            content=ApprovalText(
                title=str(r.title),
                sections=[
                    str(s) for s in (r.description, r.ingredients, r.instructions) if s
                ],
                ai_note=cast("str | None", r.moderation_notes),
                updated_at=cast(datetime, r.updated_at),
            ),
        )
        for r in rows
    ]


def _experience_items(db: Session) -> list[ApprovalItem]:
    rows = (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.status == "pending")
        .all()
    )
    return [
        _item(
            "experience",
            e.id,
            e.host.producer if e.host else None,
            "ai" if e.moderation_reason else "content",
            waiting_since=e.updated_at or e.created_at,
            images=[str(e.image_url)] if e.image_url else [],
            content=ApprovalText(
                title=str(e.title),
                sections=[str(s) for s in (e.description, e.requirements) if s],
                ai_note=cast("str | None", e.moderation_reason),
                updated_at=cast("datetime | None", e.updated_at),
            ),
        )
        for e in rows
    ]


def _videos(db: Session) -> list[ApprovalItem]:
    out = []
    for p in db.query(Producer).filter(Producer.video_pending_id.isnot(None)):
        video = video_dict(
            cast("str | None", p.video_pending_provider),
            cast("str | None", p.video_pending_id),
        )
        if video is not None:  # a provider the site no longer shows
            out.append(
                _item(
                    "video",
                    p.id,
                    p,
                    "video",
                    waiting_since=p.video_pending_at,
                    video=VideoOut(**video),
                )
            )
    return out


def _praise(db: Session) -> list[ApprovalItem]:
    queue = testimonials.queue(db, "pending")
    producers = _producers_by_id(db, (row["producer_id"] for row in queue))
    out = []
    for row in queue:
        for shot in row["items"]:
            at = str(shot.get("created_at") or "")
            out.append(
                _item(
                    "praise",
                    shot["id"],
                    producers[row["producer_id"]],
                    "praise",
                    waiting_since=datetime.fromisoformat(at) if at else None,
                    images=[str(shot["url"])],
                )
            )
    return out


def _category_items(db: Session) -> list[ApprovalItem]:
    rows = (
        db.query(CategoryRequest)
        .filter(CategoryRequest.status == "pending")
        .order_by(CategoryRequest.created_at)
        .all()
    )
    producers = _producers_by_id(db, (r.producer_id for r in rows))
    # Several businesses asking for one category are one decision.
    groups: dict[str, list[CategoryRequest]] = defaultdict(list)
    for r in rows:
        groups[r.requested_name.strip().lower()].append(r)
    return [
        _item(
            "category",
            group[0].id,
            producers.get(group[0].producer_id),
            "category",
            waiting_since=group[0].created_at,
            category=ApprovalCategory(
                requested=str(group[0].requested_name),
                examples=list(
                    dict.fromkeys(str(r.examples) for r in group if r.examples)
                ),
                request_ids=[cast(UUID, r.id) for r in group],
            ),
        )
        for group in groups.values()
    ]


_BUILDERS: tuple[Callable[[Session], list[ApprovalItem]], ...] = (
    _reports,
    _new_businesses,
    _name_items,
    _certificates,
    _stamps,
    _sheets,
    _recipes,
    _experience_items,
    _videos,
    _praise,
    _category_items,
)


def _decided(
    db: Session, owner: Any, status: Any, ids: set[UUID], words: tuple[str, str]
) -> _History:
    """How many times each business got each of the two answers."""
    yes, no = words
    out: dict[UUID, tuple[int, int]] = {}
    for pid, value, count in (
        db.query(owner, status, func.count())
        .filter(owner.in_(ids), status.in_(words))
        .group_by(owner, status)
    ):
        a, r = out.get(pid, (0, 0))
        out[pid] = (
            a + (count if value == yes else 0),
            r + (count if value == no else 0),
        )
    return out


def _attach_history(db: Session, items: list[ApprovalItem]) -> None:
    """The line under the business's name: since when it is registered, and
    what was decided about it before. One query for each kind on the list."""
    ids: dict[str, set[UUID]] = defaultdict(set)
    for item in items:
        if item.business is not None:
            ids[item.kind].add(item.business.id)
    producers = _producers_by_id(db, (i for group in ids.values() for i in group))
    asked = ("approved", "rejected")
    sources: dict[str, tuple[Any, Any, tuple[str, str]]] = {
        "report": (Report.producer_id, Report.status, ("resolved", "dismissed")),
        "name": (
            ProducerNameChangeRequest.producer_id,
            ProducerNameChangeRequest.status,
            asked,
        ),
        "certificate": (
            KashrutBadgeRequest.producer_id,
            KashrutBadgeRequest.status,
            asked,
        ),
        "stamp": (Product.producer_id, Product.packaging_stamp_status, asked),
        "recipe": (ProducerRecipe.producer_id, ProducerRecipe.moderation_status, asked),
        "category": (CategoryRequest.producer_id, CategoryRequest.status, asked),
    }
    decided = {
        kind: _decided(db, owner, status, ids[kind], words)
        for kind, (owner, status, words) in sources.items()
        if ids[kind]
    }
    if ids["experience"]:
        decided["experience"] = {
            pid: (
                sum(n for s, n in rows if s == "approved"),
                sum(n for s, n in rows if s == "rejected"),
            )
            for pid, rows in _experience_counts(db, ids["experience"]).items()
        }
    for item in items:
        if item.business is None:
            continue
        producer = producers[item.business.id]
        approved, rejected = decided.get(item.kind, {}).get(item.business.id, (0, 0))
        if item.kind == "praise":
            shots = [e.get("status") for e in testimonials.entries(producer)]
            approved, rejected = shots.count("approved"), shots.count("rejected")
        item.history = ApprovalHistory(
            registered_at=cast("datetime | None", producer.created_at),
            approved=approved,
            rejected=rejected,
        )


def _experience_counts(
    db: Session, ids: set[UUID]
) -> dict[UUID, list[tuple[str, int]]]:
    out: dict[UUID, list[tuple[str, int]]] = defaultdict(list)
    for pid, status, count in (
        db.query(User.producer_id, Experience.status, func.count())
        .join(Experience, Experience.host_user_id == User.id)
        .filter(User.producer_id.in_(ids))
        .group_by(User.producer_id, Experience.status)
    ):
        out[pid].append((str(status), int(count)))
    return out


def _order(item: ApprovalItem) -> tuple[int, bool, float]:
    since = as_utc(item.waiting_since) if item.waiting_since else None
    return (_RANK[item.kind], since is None, since.timestamp() if since else 0.0)


def waiting(db: Session) -> list[ApprovalItem]:
    """All of it, the first to handle first. The home page's number is this
    list's length, so the two cannot disagree."""
    items = [item for build in _BUILDERS for item in build(db)]
    _attach_history(db, items)
    return sorted(items, key=_order)
