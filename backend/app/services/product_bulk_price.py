# guard-ok: typed below; Sapir adds this file to [tool.mypy].files (pyproject.toml is hers)
"""
Module:   product_bulk_price
Purpose:  One price change for several products of a business, up or down, by
          an amount or a percent: what each price becomes, and the save.
Rules:    - Every price the product has moves: its own, the «עד» of a range,
            and the sizes that have a price of their own.
          - A percent is rounded to the nearest 10 agorot, the smallest coin.
            An amount in shekels is exact.
          - A product with a price that would leave 1-10,000 stays as it is,
            whole, and its row says so. So does one that has no price.
          - The save takes the `seen` of the preview. A price or a quantity
            deal that changed since is a 409, so nobody saves what she did not
            see.
Touches:  products.price_min / price_max, product_variants.price_agorot,
          through apply_product_update (a synced product keeps her price) and
          the listeners of models/catalog.py (the 30 days, a running sale).
Does NOT: change a cost, an add-on's price, a sale or a quantity deal.
Related:  routers/product_sale.py, schemas/product_bulk_price.py
History:  MEH-4467 (creation; Sapir 30/12/2026).
"""

from __future__ import annotations

import hashlib
from decimal import Decimal
from types import SimpleNamespace
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.limits import PRODUCT_PRICE_MAX, PRODUCT_PRICE_MIN
from app.models.catalog import Product
from app.schemas.product_bulk_price import (
    BulkPriceIn,
    BulkPricePreviewOut,
    BulkPriceRow,
    PriceStep,
)
from app.schemas.product_sale import MultiBuyOut, QtyDiscountStep
from app.services import product_multi_buy, product_sale
from app.services.owner_products import apply_product_update
from app.services.product_organize import PRODUCT_NOT_FOUND_DETAIL
from app.utils.money import AGOROT_PER_SHEKEL, agorot_from_shekels

LOW = agorot_from_shekels(PRODUCT_PRICE_MIN)
HIGH = agorot_from_shekels(PRODUCT_PRICE_MAX)

CHANGED_DETAIL = api_error_detail(
    "product_prices_changed",
    "אחד המחירים או המבצעים השתנה בינתיים. הרשימה עודכנה, צריך לבדוק אותה ולשמור שוב",
)


def new_price(agorot: int, change: BulkPriceIn) -> int:
    sign = 1 if change.direction == "up" else -1
    if change.percent is None:
        return agorot + sign * int(change.amount_agorot or 0)
    # Half a coin goes up: 28.35 → 28.40. Rounding never turns the change
    # around: 1.99 less 1% stays 1.99 and does not become 2.00.
    rounded = (agorot * (100 + sign * change.percent) + 500) // 1000 * 10
    return max(agorot, rounded) if sign > 0 else min(agorot, rounded)


def _new_shekels(value: Any, change: BulkPriceIn) -> Decimal | None:
    if value is None:
        return None
    return Decimal(new_price(agorot_from_shekels(value), change)) / AGOROT_PER_SHEKEL


def _step(
    agorot: int, change: BulkPriceIn, name: str | None = None, up_to: bool = False
) -> PriceStep:
    return PriceStep(
        name=name,
        up_to=up_to,
        before_agorot=agorot,
        after_agorot=new_price(agorot, change),
    )


def _price_row(product: Product, change: BulkPriceIn) -> BulkPriceRow:
    steps: list[PriceStep] = []
    for value, up_to in ((product.price_min, False), (product.price_max, True)):
        if value is not None:
            steps.append(_step(agorot_from_shekels(value), change, up_to=up_to))  # type: ignore[arg-type]  # `value is not None` is checked above; mypy cannot narrow a Column[Decimal]
    steps += [
        _step(int(v.price_agorot), change, name=str(v.name))
        for v in product.variants
        if v.price_agorot is not None
    ]
    row = BulkPriceRow(product_id=product.id, prices=steps)
    if not steps:
        row.problem = "no_price"
    elif any(not LOW <= s.after_agorot <= HIGH for s in steps):
        row.problem = "out_of_range"
    elif all(s.after_agorot == s.before_agorot for s in steps):
        row.problem = "same"
    else:
        row.ends_sale = product_sale.sale_running(product)
        _quantity_deal(row, product, change)
    return row


def _after_save(product: Product, change: BulkPriceIn) -> Any:
    """The product as it stands after the save, for the rules that ask about a
    quantity deal: the new prices, and no sale (a new price ends it)."""
    return SimpleNamespace(
        price_unit=product.price_unit,
        price_min=_new_shekels(product.price_min, change),
        price_max=_new_shekels(product.price_max, change),
        variants=[
            SimpleNamespace(
                id=v.id,
                price_agorot=None
                if v.price_agorot is None
                else new_price(int(v.price_agorot), change),
            )
            for v in product.variants
        ],
        sale_price_agorot=None,
        sale_percent=None,
        sale_started_at=None,
        sale_ends_at=None,
        multi_buy_qty=product.multi_buy_qty,
        multi_buy_price_agorot=product.multi_buy_price_agorot,
        qty_discounts=product.qty_discounts,
    )


def _quantity_deal(row: BulkPriceRow, product: Product, change: BulkPriceIn) -> None:
    """What a buyer gets for a quantity after the save, by the rules of the page.
    A set hidden today comes back when the new price makes it cheaper again, and
    any quantity deal comes back with the end of a sale. It is part of `seen`."""
    today = product_multi_buy.public_deal(product) or product_multi_buy.public_steps(
        product
    )
    after = _after_save(product, change)
    if deal := product_multi_buy.public_deal(after):
        row.multi_buy = MultiBuyOut(**deal)
    if steps := product_multi_buy.public_steps(after):
        row.qty_discounts = [QtyDiscountStep(**step) for step in steps]
    applies = bool(row.multi_buy or row.qty_discounts)
    row.shows_deal = applies and not today
    row.hides_deal = bool(today) and not applies


def _chosen_products(
    db: Session, producer_id: UUID, ids: list[UUID], lock: bool
) -> list[Product]:
    """Her published products, each once, in the order asked; 404 when one of
    them is not hers."""
    wanted = list(dict.fromkeys(ids))
    query = (
        db.query(Product)
        .filter(
            Product.producer_id == producer_id,
            Product.id.in_(wanted),
            Product.is_draft.is_(False),
        )
        .order_by(Product.id)  # one order of locks, so two saves cannot deadlock
    )
    if lock:
        # KEY SHARE: an order's lines hold a foreign-key lock on their products,
        # and it must not wait for this save while this save waits for it.
        query = query.populate_existing().with_for_update(of=Product, key_share=True)
    by_id = {p.id: p for p in query.all()}
    if len(by_id) != len(wanted):
        raise HTTPException(status_code=404, detail=PRODUCT_NOT_FOUND_DETAIL)
    return [by_id[i] for i in wanted]  # type: ignore[index]  # by_id is keyed by each product's UUID id; mypy types the keys as Column[UUID]


def _preview_of(products: list[Product], change: BulkPriceIn) -> BulkPricePreviewOut:
    rows = [_price_row(p, change) for p in products]
    text = "\n".join(r.model_dump_json() for r in rows)
    return BulkPricePreviewOut(
        rows=rows, seen=hashlib.sha256(text.encode()).hexdigest()
    )


def preview(db: Session, producer_id: UUID, change: BulkPriceIn) -> BulkPricePreviewOut:
    return _preview_of(
        _chosen_products(db, producer_id, change.product_ids, lock=False), change
    )


def save_prices(
    db: Session, producer_id: UUID, change: BulkPriceIn, seen: str
) -> list[Product]:
    """Write what the preview showed (commits); the products that changed."""
    products = _chosen_products(db, producer_id, change.product_ids, lock=True)
    now = _preview_of(products, change)
    if now.seen != seen:
        raise HTTPException(status_code=409, detail=CHANGED_DETAIL)
    changed = [
        p for p, row in zip(products, now.rows, strict=True) if row.problem is None
    ]
    for product in changed:
        payload = {
            field: _new_shekels(value, change)
            for field in ("price_min", "price_max")
            if (value := getattr(product, field)) is not None
        }
        apply_product_update(product, payload)
        for v in product.variants:
            if v.price_agorot is not None:
                v.price_agorot = new_price(int(v.price_agorot), change)
    db.commit()
    for product in changed:
        db.refresh(product)
    return changed
