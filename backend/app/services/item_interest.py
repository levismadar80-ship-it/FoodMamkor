"""
Module:   item_interest (service)
Purpose:  MEH-4623 — «מה מעניין אצלכם» on the insights page: how often
          visitors opened each product (its sheet) and each gallery photo (in
          the lightbox) on one business's page. Writes the daily counts and
          reads the top items of the last 30 Israel days.
Does NOT: keep a photo URL (only a 16-hex hash of it), anything about the
          visitor, or decide who counts (the router skips bots, the owner and
          admins, like every other analytics writer).
Related:  models/analytics.py::ProducerItemClickDaily · routers/producers.py
          (POST /producers/{id}/item-click) · routers/producer_me_analytics
          (`item_interest`) · frontend lib/item-clicks.js,
          components/producer/ItemInterestCard.jsx.
History:  MEH-4623 (creation, 11/12/2026).
"""

from __future__ import annotations

import hashlib
import logging
from datetime import timedelta
from typing import Literal, TypedDict
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import ProducerItemClickDaily, Product
from app.services.count_start import counted_day  # MEH-4467
from app.utils.clock import israel_today, utc_now

logger = logging.getLogger(__name__)

WINDOW_DAYS = 30
TOP = 5

Kind = Literal["product", "photo"]


class ProductInterest(TypedDict):
    id: str
    name: str
    clicks: int


class PhotoInterest(TypedDict):
    url: str
    clicks: int


class ItemInterest(TypedDict):
    products: list[ProductInterest]
    photos: list[PhotoInterest]


def photo_key(url: str) -> str:
    """What a photo is counted under: never the URL itself."""
    return hashlib.sha256(url.strip().encode("utf-8")).hexdigest()[:16]


def _item_key(
    db: Session, producer_id: UUID, images: list[str] | None, kind: Kind, raw: str
) -> str | None:
    """The stored key for an item of THIS business, or None (counted nowhere)."""
    raw = raw.strip()
    if kind == "photo":
        urls = {u.strip() for u in images or [] if u}
        return photo_key(raw) if raw in urls else None
    try:
        pid = UUID(raw)
    except ValueError:
        return None
    found = (
        db.query(Product.id)
        .filter(
            Product.id == pid,
            Product.producer_id == producer_id,
            Product.is_draft.isnot(True),
        )
        .first()
    )
    return str(pid) if found else None


def record_item_click(
    db: Session, producer_id: UUID, images: list[str] | None, kind: Kind, raw: str
) -> None:
    """Add one open. Commits; never raises (a failure is rolled back)."""
    try:
        item = _item_key(db, producer_id, images, kind, raw)
        if item is None:
            return
        stmt = insert(ProducerItemClickDaily).values(
            producer_id=producer_id, day=israel_today(), kind=kind, item=item, clicks=1
        )
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["producer_id", "day", "kind", "item"],
                set_={
                    "clicks": ProducerItemClickDaily.clicks + 1,
                    "updated_at": utc_now(),
                },
            )
        )
        db.commit()
    except Exception:  # noqa: BLE001 — telemetry is fail-open by design
        db.rollback()
        logger.warning("item_interest: click not recorded", exc_info=True)


def item_interest(
    db: Session, producer_id: UUID, images: list[str] | None
) -> ItemInterest:
    """The most-opened products and photos of the last WINDOW_DAYS days that
    are still on the page, TOP of each, most first. Empty lists = none yet."""
    empty: ItemInterest = {"products": [], "photos": []}
    try:
        since = israel_today() - timedelta(days=WINDOW_DAYS - 1)
        total = func.sum(ProducerItemClickDaily.clicks)
        rows = (
            db.query(ProducerItemClickDaily.kind, ProducerItemClickDaily.item, total)
            .filter(
                ProducerItemClickDaily.producer_id == producer_id,
                ProducerItemClickDaily.day >= since,
                counted_day(ProducerItemClickDaily.day),
            )
            .group_by(ProducerItemClickDaily.kind, ProducerItemClickDaily.item)
            .all()
        )
        if not rows:
            return empty
        product_counts = {item: int(n) for kind, item, n in rows if kind == "product"}
        photo_counts = {item: int(n) for kind, item, n in rows if kind == "photo"}

        products: list[ProductInterest] = []
        if product_counts:
            live = (
                db.query(Product.id, Product.name)
                .filter(
                    Product.producer_id == producer_id,
                    Product.is_draft.isnot(True),
                    Product.id.in_([UUID(i) for i in product_counts]),
                )
                .all()
            )
            products = [
                {"id": str(pid), "name": str(name), "clicks": product_counts[str(pid)]}
                for pid, name in live
            ]
            products.sort(key=lambda p: (-p["clicks"], p["name"]))

        photos: list[PhotoInterest] = []
        seen: set[str] = set()
        for url in images or []:
            if not url:
                continue
            key = photo_key(url)
            if key in photo_counts and key not in seen:
                seen.add(key)
                photos.append({"url": url.strip(), "clicks": photo_counts[key]})
        photos.sort(key=lambda p: -p["clicks"])  # stable: page order breaks ties
        return {"products": products[:TOP], "photos": photos[:TOP]}
    except Exception:  # noqa: BLE001 — an insights extra never breaks the page
        db.rollback()  # a failed statement aborts the transaction (MEH-4623 review)
        logger.warning("item_interest: read failed", exc_info=True)
        return empty


__all__ = ["ItemInterest", "item_interest", "photo_key", "record_item_click"]
