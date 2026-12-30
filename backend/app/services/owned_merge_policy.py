"""
Module:   owned_merge_policy
Purpose:  What survives when the admin merges a second page of a business into
          the page that stays, when BOTH have an owner (MEH-3885). The page
          that stays (`keep`) wins. While it is still before review (draft /
          pending), the other page fills only what is blank and adds its
          products; a reviewed page takes nothing — the merge only removes the
          duplicate, so no unreviewed content or contact route goes live.
Touches:  producers (the kept row, in the session), every table with a FK to
          producers.id (bulk UPDATE / DELETE, synchronize_session=False — the
          caller expires the session after).
Does NOT: lock, check, refuse, commit, unlink accounts or delete the other row
          (routers/admin_owned_merge.py). The MEH-3865 merge, where the owner's
          values win over an ownerless admin draft, is draft_merge_policy.py;
          the column and table lists there are the classification this module
          reads, so a new column is classified once.
Related:  services/draft_merge_policy.py (the lists, her_delivery / her_pickup,
          duplicate_draft_products) · routers/admin.py admin_delete_producer
          (what dies with the other row) · tests/test_meh3885_owned_merge.py.
History:  MEH-3885 (creation; decisions in
          /mnt/project-files/duplicate-business/meh3885-decisions.md, reviewed
          by the rule-5a reviewer 03/12).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.limits import (
    MAX_GALLERY_IMAGES,
    MAX_OPEN_GROUP_BUYS,
    MAX_RECIPES,
    MAX_UPCOMING_EVENTS,
)
from app.models import DeliveryArea, Producer, Product
from app.schemas.partner_stores import has_location_way  # MEH-4467
from app.services import draft_merge_policy as base

# --- producers columns ---------------------------------------------------------

# What an owner types about the business. The other page's value fills the
# kept page only where the kept one is blank. Everything not listed here (and
# not in a group below) stays as the kept page has it: status, review history,
# declarations, verification, kashrut, plan, the admin's curation.
FILL_FROM_OTHER = (
    "contact_name",
    "phone",
    "contact_email",
    "instagram",
    "website",
    "facebook",
    "tiktok",
    "whatsapp_group",
    "external_order_form",
    "reservation_url",
    "description",
    "short_description",
    "owner_bio",
    "opening_hours",
    "established_year",
    "price_range",
    "google_place_id",
    "order_lead_days",  # MEH-4145
)
# Move as one: a second phone without its label, or a city without its map pin,
# would be half of the other page's answer.
SECOND_PHONE = ("secondary_phone", "secondary_phone_label")
PLACE = ("city", "address", "lat", "lng")

# Rows that only add, moved when the kept page is still before review. The
# other one-per-business tables (order settings, windows, offers, billing,
# staff — the kept owner's own set-up and grants) and the billing ledger never
# move: they die with the other row (Fable review, MEH-3885).
# A page that has an account is never merged away (admin_owned_merge._was_live).
APPEND_MOVED = frozenset(
    {
        "events",
        "group_buys",
        "producer_recipes",
        "kashrut_badge_requests",
        "category_requests",
    }
)
# Per-table caps for the moved rows, counted over ALL rows (an upper bound of
# the «upcoming» / «open» counts limits.py enforces), checked before any write.
CAPPED = {
    "events": MAX_UPCOMING_EVENTS,
    "group_buys": MAX_OPEN_GROUP_BUYS,
    "producer_recipes": MAX_RECIPES,
}
# Only while the kept page has not been reviewed does content move in at all.
# A live page gets nothing it did not show before (no unreviewed text, photos,
# products or contact routes): the merge only removes the duplicate.
FILL_STATUSES = ("draft", "pending")


def fills(keep: Producer) -> bool:
    return keep.status in FILL_STATUSES


# REUSES: services/draft_merge_policy.py — the same blank test and re-point.
_blank = base._blank
_repoint = base._repoint
# MEH-4423: a market_stand row on either page (both pages' stands are kept).
stands_survive = base.stands_survive


def _fill_group(keep: Producer, other: Producer, names: tuple[str, ...]) -> None:
    if _blank(getattr(keep, names[0])) and not _blank(getattr(other, names[0])):
        for name in names:
            setattr(keep, name, getattr(other, name))


def _merge_owned_images(keep: Producer, other: Producer) -> None:
    for name in base.IMAGE_OWNER_WINS:
        if _blank(getattr(keep, name)) and not _blank(getattr(other, name)):
            setattr(keep, name, getattr(other, name))
            setattr(other, name, None)  # moved: the delete must not destroy it
    ours: list[str] = list(keep.images or [])
    theirs: list[str] = list(other.images or [])
    combined = ours + [u for u in theirs if u not in ours]
    kept = combined[:MAX_GALLERY_IMAGES]
    keep.images = kept  # type: ignore[assignment]
    # What did not fit stays on the other row and is destroyed with it.
    other.images = [u for u in theirs if u not in kept]  # type: ignore[assignment]


def copy_owned_fields(
    keep: Producer,
    other: Producer,
    *,
    delivery: bool,
    pickup: bool,
    stands: bool,
) -> None:
    """Fill the kept page's blanks from the other page. Never overwrites."""
    before_phone = not _blank(keep.phone)
    for name in FILL_FROM_OTHER:
        if _blank(getattr(keep, name)) and not _blank(getattr(other, name)):
            setattr(keep, name, getattr(other, name))
    _fill_group(keep, other, SECOND_PHONE)
    _fill_group(keep, other, PLACE)
    keep_physical = bool(keep.has_physical_location)
    if delivery and not _switched_on(keep, _DELIVERY_SWITCHES):
        for name in base.DELIVERY_COLUMNS:
            setattr(keep, name, getattr(other, name))
    if pickup and not _switched_on(keep, _PICKUP_SWITCHES):
        for name in base.PICKUP_COLUMNS:
            setattr(keep, name, getattr(other, name))
    _fill_lists(keep, other)
    # MEH-4423 (review F1): «דוכן בשוק» follows the stand rows that survive
    # (`stands`, base.stands_survive; move_owned_rows appends the other page's
    # stands), never a flag with no market behind it.
    keep.sells_at_markets = bool(  # type: ignore[assignment]
        stands and (keep.sells_at_markets or other.sells_at_markets)
    )
    # CHECK producer_location_mode: never leave the row with no way to buy
    # (draft_merge_policy._copy_partner_stores, MEH-3977; MEH-4423 stands).
    if not has_location_way(keep):
        keep.has_physical_location = keep_physical  # type: ignore[assignment]
    # The phone filled from the other page keeps the other page's verification:
    # it is the same number, checked there (Fable review, MEH-3885).
    if not before_phone and not _blank(keep.phone):
        keep.phone_verified = bool(other.phone_verified)  # type: ignore[assignment]
    _merge_owned_images(keep, other)
    keep.categories = list(
        {c.id: c for c in [*keep.categories, *other.categories]}.values()
    )


def _fill_lists(keep: Producer, other: Producer) -> None:
    """The other page's partner stores and (MEH-4368) cuisine styles fill an
    empty list on the kept page, never the reverse."""
    for name in ("partner_stores", "cuisine_styles"):
        if not getattr(keep, name) and getattr(other, name):
            setattr(keep, name, getattr(other, name))


# MEH-3885 (Fable review, two rounds): rows and settings are decided apart.
# The areas / pickup points move whenever the kept page has none (a kept page
# with no point would lose its map pin: has_physical_location defaults to
# True, so "switches off" alone would drop the other page's points). The
# settings columns move only when the kept page's own switches are also off:
# a kept page that turned delivery or pickup on keeps its own fee and mode.
# has_delivery is a legacy column no reader uses (Fable round 3).
_DELIVERY_SWITCHES = ("offers_delivery", "delivery_nationwide")
_PICKUP_SWITCHES = ("has_physical_location", "by_arrangement", "pickup_points")


def _switched_on(producer: Producer, names: tuple[str, ...]) -> bool:
    return any(getattr(producer, n) and not _blank(getattr(producer, n)) for n in names)


def takes_delivery(db: Session, keep: Producer, other: Producer) -> bool:
    """The other page's delivery areas move only when the kept one has none."""
    return not base.her_delivery(db, keep) and base.her_delivery(db, other)


def takes_pickup(db: Session, keep: Producer, other: Producer) -> bool:
    """The other page's pickup points move only when the kept one has none."""
    return not base.her_pickup(db, keep) and base.her_pickup(db, other)


def products_after(db: Session, keep: Producer, other: Producer) -> int:
    """How many products the kept page will have (for the cap, before any write)."""
    total = (
        db.query(Product.id)
        .filter(Product.producer_id.in_([keep.id, other.id]))
        .count()
    )
    return total - len(base.duplicate_draft_products(db, other, keep))


def _move_owned_products(db: Session, keep: Producer, other: Producer) -> int:
    # The other page's products with a name the kept page already has stay on
    # the other row and are deleted with it (the kept page's wins).
    dupes = set(base.duplicate_draft_products(db, other, keep))
    moving = [
        pid
        for (pid,) in db.query(Product.id).filter(Product.producer_id == other.id)
        if pid not in dupes
    ]
    if not moving:
        return 0
    return int(
        db.query(Product)
        .filter(Product.id.in_(moving))
        # Its groups were the other page's (producers.product_groups).
        .update({"producer_id": keep.id, "group_id": None}, synchronize_session=False)
    )


def _replace_table(db: Session, col: Any, keep_id: UUID, other_id: UUID) -> None:
    """Only called when the kept page has none of these rows (takes_*)."""
    db.execute(delete(col.table).where(col == keep_id))
    _repoint(db, col, other_id, keep_id)


def over_cap(db: Session, keep_id: UUID, other_id: UUID) -> bool:
    tables = base.producer_child_tables()
    for name, cap in CAPPED.items():
        col = tables[name]
        n = db.execute(
            select(func.count())
            .select_from(col.table)
            .where(col.in_([keep_id, other_id]))
        ).scalar_one()
        if n > cap:
            return True
    return False


def repoint_sources(db: Session, keep_id: UUID, other_id: UUID) -> None:
    """Other shops' products that name the other page as their source point at
    the kept page (the FK would set them NULL on delete; producer_child_tables
    sees one FK column per table and misses this one)."""
    db.execute(
        update(Product)
        .where(Product.source_producer_id == other_id)
        .values(source_producer_id=keep_id)
    )


def move_owned_rows(
    db: Session, keep: Producer, other: Producer, *, delivery: bool, pickup: bool
) -> int:
    """Re-point the other page's child rows to the kept one. Returns products moved."""
    moved = _move_owned_products(db, keep, other)
    k_id, o_id = keep.id, other.id
    if delivery:
        _replace_table(db, DeliveryArea.producer_id, k_id, o_id)  # type: ignore[arg-type]
    base.move_locations(db, k_id, o_id, pickup=pickup)  # MEH-4423: stands append
    for name, col in base.producer_child_tables().items():
        if name in APPEND_MOVED:
            _repoint(db, col, o_id, k_id)  # type: ignore[arg-type]
    return moved
