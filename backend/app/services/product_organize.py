# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3472 PR)
"""
Module:   product_organize (service)
Purpose:  One implementation of product groups and product order for a
          business, shared by the owner's routes (/producers/me/...) and the
          admin's (/admin/producers/{id}/...), so the two can never disagree
          about what a valid group list or order is.
Touches:  DB producers.product_groups (JSONB), products.position,
          products.group_id.
Does NOT: authorise anything — the caller resolves WHICH business (the
          owner's own, or the one in the admin's path) and decides whether
          drafts are in scope (owner: published only, MEH-2312; admin: drafts
          too, MEH-3472). Does not create, edit or delete products.
Related:  routers/product_organize.py (owner) · routers/admin_product_organize.py
          (admin) · services/product_import.py (import creates groups by name)
History:  MEH-3055 (logic created in routers/product_organize.py);
          MEH-3472 (moved here verbatim, drafts made a caller choice);
          MEH-3477 (assign_many); MEH-3478 (ungrouped_in_scope).
"""

import uuid
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Producer, Product
from app.services.edit_conflict import refuse_stale, rows_of
from app.services.owner_products import not_owner_removed  # ADR-044 §7
from app.schemas.product_organize import ProductGroupsIn

ORDER_CHANGED_DETAIL = "רשימת המוצרים השתנתה בינתיים. כדאי לרענן את הדף ולנסות שוב."
GROUP_NOT_FOUND_DETAIL = "הקבוצה לא נמצאה"
PRODUCT_NOT_FOUND_DETAIL = "מוצר לא נמצא"


def groups_of(producer: Producer) -> list[dict[str, Any]]:
    raw: Any = producer.product_groups or []
    return [g for g in raw if isinstance(g, dict) and g.get("id") and g.get("name")]


def _groups_as_sent(groups: Any, timed: set[str], iconed: set[str]) -> dict[str, Any]:
    """MEH-3625: the ordered names, and the hours and icon of only the groups
    this save sets them for: left out, they keep what the group has."""
    rows = rows_of(groups)
    hours = {
        f"hours:{g['id']}": g.get("hours") for g in rows if str(g.get("id")) in timed
    }
    icons = {
        f"icon:{g['id']}": g.get("icon") for g in rows if str(g.get("id")) in iconed
    }
    return {"groups": [[g.get("id"), g.get("name")] for g in rows], **hours, **icons}


def replace_groups(
    db: Session, producer: Producer, body: ProductGroupsIn
) -> list[dict[str, Any]]:
    """The whole ordered list in one write: add (no id), rename, reorder,
    delete (absent). Products of a deleted group become ungrouped — drafts
    included, so a draft never points at a group that no longer exists.

    The producer row is locked first (as the import does): without it an
    import committing new groups between this read and this write would be
    overwritten, leaving its drafts with a dangling group_id."""
    db.refresh(producer, with_for_update=True)
    if body.seen:  # MEH-3625
        timed = {g.id for g in body.groups if g.id and "hours" in g.model_fields_set}
        iconed = {g.id for g in body.groups if g.id and "icon" in g.model_fields_set}
        sent = [g.model_dump() for g in body.groups]
        refuse_stale(
            _groups_as_sent(sent, timed, iconed),
            _groups_as_sent(body.seen.get("groups"), timed, iconed),
            _groups_as_sent(groups_of(producer), timed, iconed),
        )
    old = {g["id"]: g for g in groups_of(producer)}
    known = set(old)
    new: list[dict[str, Any]] = []
    for g in body.groups:
        if g.id is not None and g.id not in known:
            raise HTTPException(status_code=404, detail=GROUP_NOT_FOUND_DETAIL)
        entry: dict[str, Any] = {"id": g.id or str(uuid.uuid4()), "name": g.name}
        # MEH-4572 chunk D: hours left out keep what the group had.
        if "hours" in g.model_fields_set:
            hours = g.hours.model_dump() if g.hours is not None else None
        else:
            hours = old.get(g.id or "", {}).get("hours")
        if hours:
            entry["hours"] = hours
        icon = (
            g.icon
            if "icon" in g.model_fields_set
            else old.get(g.id or "", {}).get("icon")
        )
        if icon:
            entry["icon"] = icon
        new.append(entry)
    kept = {g["id"] for g in new}
    removed = known - kept
    if removed:
        db.query(Product).filter(
            Product.producer_id == producer.id,
            Product.group_id.in_(removed),
        ).update({Product.group_id: None}, synchronize_session=False)
    producer.product_groups = new  # type: ignore[assignment]
    db.commit()
    return new


def set_order(
    db: Session, producer_id: Any, product_ids: list[UUID], *, include_drafts: bool
) -> list[Product]:
    """`product_ids` must be exactly the products in scope, each once — a
    partial list would leave two products sharing a position."""
    q = db.query(Product).filter(Product.producer_id == producer_id)
    q = q.filter(not_owner_removed())  # ADR-044 §7: the owner deleted it
    if not include_drafts:
        q = q.filter(Product.is_draft.is_(False))  # MEH-2312
    by_id = {p.id: p for p in q.all()}
    if len(product_ids) != len(set(product_ids)) or set(product_ids) != set(by_id):
        raise HTTPException(status_code=409, detail=ORDER_CHANGED_DETAIL)
    for pos, pid in enumerate(product_ids):
        by_id[pid].position = pos  # type: ignore[assignment,index]
    if not include_drafts:
        # One `position` column serves both scopes. The owner numbers only
        # published rows 0..n-1, so drafts (which the admin may have numbered
        # in the same range) move after them, keeping their own relative
        # order — otherwise an approved draft lands mid-list (MEH-3472).
        drafts = (
            db.query(Product)
            .filter(Product.producer_id == producer_id, Product.is_draft.is_(True))
            .order_by(Product.position.asc().nulls_last(), Product.id.asc())
            .all()
        )
        for offset, d in enumerate(drafts):
            d.position = len(product_ids) + offset  # type: ignore[assignment]
    db.commit()
    return [by_id[pid] for pid in product_ids]  # type: ignore[index]


def assign_group(
    db: Session,
    producer: Producer,
    product_id: UUID,
    group_id: str | None,
    *,
    include_drafts: bool,
) -> Product:
    q = db.query(Product).filter(
        Product.id == product_id,
        Product.producer_id == producer.id,
    )
    q = q.filter(not_owner_removed())  # ADR-044 §7: the owner deleted it
    if not include_drafts:
        q = q.filter(Product.is_draft.is_(False))  # MEH-2312
    product = q.first()
    if product is None:
        raise HTTPException(status_code=404, detail=PRODUCT_NOT_FOUND_DETAIL)
    db.refresh(producer, with_for_update=True)  # same lock as replace_groups
    if group_id is not None and group_id not in {g["id"] for g in groups_of(producer)}:
        raise HTTPException(status_code=404, detail=GROUP_NOT_FOUND_DETAIL)
    product.group_id = group_id  # type: ignore[assignment]
    db.commit()
    db.refresh(product)
    return product


def assign_many(
    db: Session,
    producer: Producer,
    moves: list[tuple[str | None, list[UUID]]],
    *,
    include_drafts: bool,
) -> list[Product]:
    """MEH-3477: every (group_id, product_ids) move in one transaction. All or
    nothing: one product outside the business (or a draft, for the owner) or
    one unknown group refuses the whole write, so a bulk move never half-lands."""
    db.refresh(producer, with_for_update=True)  # same lock as replace_groups
    known = {g["id"] for g in groups_of(producer)}
    if any(gid is not None and gid not in known for gid, _ in moves):
        raise HTTPException(status_code=404, detail=GROUP_NOT_FOUND_DETAIL)
    wanted = [pid for _, ids in moves for pid in ids]
    q = db.query(Product).filter(
        Product.producer_id == producer.id, Product.id.in_(wanted)
    )
    q = q.filter(not_owner_removed())  # ADR-044 §7: the owner deleted it
    if not include_drafts:
        q = q.filter(Product.is_draft.is_(False))  # MEH-2312
    # Row locks too: a product deleted between this read and the commit would
    # otherwise surface as StaleDataError (a 500), not the 404 above (review).
    by_id = {p.id: p for p in q.with_for_update().all()}
    if len(by_id) != len(set(wanted)):
        raise HTTPException(status_code=404, detail=PRODUCT_NOT_FOUND_DETAIL)
    for gid, ids in moves:
        for pid in ids:
            by_id[pid].group_id = gid  # type: ignore[assignment,index]
    db.commit()
    return [by_id[pid] for pid in wanted]  # type: ignore[index]


def ungrouped_in_scope(
    db: Session, producer: Producer, *, include_drafts: bool
) -> list[Product]:
    """MEH-3478: the products a suggestion may place — those in no live group,
    in the order the owner set (position, then id)."""
    known = {g["id"] for g in groups_of(producer)}
    q = db.query(Product).filter(Product.producer_id == producer.id)
    q = q.filter(not_owner_removed())  # ADR-044 §7: the owner deleted it
    if not include_drafts:
        q = q.filter(Product.is_draft.is_(False))  # MEH-2312
    rows = q.order_by(Product.position.asc().nulls_last(), Product.id.asc()).all()
    return [p for p in rows if p.group_id is None or p.group_id not in known]


# The frontend shows its own approved line on a 503; this is the API's.
SUGGEST_UNAVAILABLE_DETAIL = "לא הצלחנו להציע קבוצות הפעם. אפשר ליצור קבוצות ידנית."


def suggestion_for(
    db: Session, producer: Producer, *, include_drafts: bool
) -> dict[str, Any]:
    """MEH-3478: groups for the ungrouped products in scope. Saves nothing."""
    from app.limits import MAX_PRODUCT_GROUPS
    from app.services import group_suggester

    products = ungrouped_in_scope(db, producer, include_drafts=include_drafts)
    groups = groups_of(producer)
    room = max(0, MAX_PRODUCT_GROUPS - len(groups))
    names, ids = [str(p.name) for p in products], [str(p.id) for p in products]
    # End the read before the model call (up to 60 s): the connection goes back
    # to the pool instead of sitting idle in a transaction (review).
    db.rollback()
    result = group_suggester.suggest(names, ids, groups, room)
    if result is None:
        raise HTTPException(status_code=503, detail=SUGGEST_UNAVAILABLE_DETAIL)
    return {"groups": result}
