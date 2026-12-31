# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   group_buy_views
Purpose:  What a group buy looks like in an answer: one shape for the public
          page, the business's own list, the admin and the AI apps.
Touches:  reads the group buy, its business and who joined (as numbers).
Does NOT: show who joined, or decide who may see a group buy.
Related:  app/services/group_buy_writes.py, app/routers/group_buys.py
History:  MEH-4467 (moved out of routers/group_buys.py, no behaviour change)
"""

from typing import Any

from sqlalchemy.orm import Session

from app.models.models import GroupBuy, User
from app.services import capabilities  # MEH-3180
from app.services import group_buy_capacity as capacity
from app.services import group_buy_pricing as pricing
from app.services.group_buy_pickup_place import location_out
from app.services.group_buy_pickup_text import is_delivery_only
from app.services.prepay_refunds import member_may_have_paid
from app.services.producer_images import first_image


def _enrich(gb: GroupBuy, current_user: User | None = None) -> dict[str, Any]:
    commits_count = len(gb.commits)
    base = {
        "id": gb.id,
        "producer_id": gb.producer_id,
        "producer_name": gb.producer.name if gb.producer else None,
        # MEH-2544: the card / page photo — the business's first image, the
        # same pick as ProducerCard (images[0]). Read-only; a group buy has
        # no image of its own.
        # MEH-3894: the shared pick skips a blank first entry.
        "producer_image_url": first_image(gb.producer.images) if gb.producer else None,
        "title": gb.title,
        "description": gb.description,
        "product_name": gb.product_name,
        "unit": gb.unit,
        "price_per_unit_regular": gb.price_per_unit_regular,
        "price_per_unit_group": gb.price_per_unit_group,
        "min_participants": gb.min_participants,
        "max_participants": gb.max_participants,
        "deadline": gb.deadline,
        "city": gb.city,
        "fulfillment_note": gb.fulfillment_note,
        "pickup_note": gb.pickup_note,
        "delivery_note": gb.delivery_note,
        "pickup_starts_at": gb.pickup_starts_at,  # MEH-3597
        "pickup_ends_at": gb.pickup_ends_at,
        "allergens": gb.allergens,  # MEH-3610
        # A delivery-only group has no pickup place, even if one was saved.
        "pickup_location": None
        if _delivery_only(gb)
        else location_out(gb.pickup_location),
        "status": gb.status,
        "commits_count": commits_count,
        "outside_participants": gb.outside_participants or 0,  # MEH-4802
        # MEH-3592: caps beyond people. units_left is a number, never a roster.
        "max_units": gb.max_units,
        "joins_closed": gb.joins_closed_at is not None,
        "units_left": capacity.units_left(gb, sum(c.quantity or 0 for c in gb.commits)),
        "created_at": gb.created_at,
    }
    # slk item 2 (MEH-4416): tiers, the price now, the next tier, and whether
    # the payment link may show (server-side, so a stale client cannot open it).
    units = pricing.committed_units(gb.commits)
    tiers = pricing.tiers_of(gb)
    base["price_tiers"] = [{"min_units": u, "price": p} for u, p in tiers] or None
    base["final_price_per_unit"] = gb.final_price_per_unit
    bulk = pricing.reachable_bulk(gb)
    base["bulk_min_units"] = bulk[0] if bulk else None
    base["bulk_price_per_unit"] = bulk[1] if bulk else None
    base["current_unit_price"] = pricing.group_buy_unit_price(gb, units)
    base["next_tier"] = pricing.next_tier(gb, units)
    base["payment_open"] = pricing.payment_open(gb)
    if current_user:
        commit = next((c for c in gb.commits if c.user_id == current_user.id), None)
        base["user_committed"] = commit is not None
        base["user_commit"] = commit
        base["user_waitlisted"] = capacity.is_waitlisted(gb, current_user.id)
        base["refund_note"] = bool(
            commit and gb.status == "cancelled" and member_may_have_paid(gb, commit)
        )
    else:
        base["user_committed"] = False
        base["user_commit"] = None
        base["user_waitlisted"] = False
    return base


def close_stopped(db: Session, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What a customer sees of a business whose orders are stopped (MEH-3180):
    joining is closed, the answer POST /commit gives. Who joined stays."""
    stopped = capabilities.stopped_among(db, [row["producer_id"] for row in rows])
    for row in rows:
        row["joins_closed"] = row["joins_closed"] or row["producer_id"] in stopped
    return rows


def _delivery_only(gb: GroupBuy) -> bool:
    return is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note)  # type: ignore[arg-type]
