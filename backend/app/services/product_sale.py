"""
Module:   product_sale
Purpose:  A sale price on a product, «במקום X», where X is always a price
          the product really had: the one place that says whether a sale
          runs, what a unit costs now, and whether a new sale may open.
Rules:    (Sapir 26/12/2026; Consumer Protection Law §15, the Commissioner's
          directive of 30/04/2013, Knesset bill §15א — the strict reading)
          - The prior price is the product's own regular price (price_min),
            never a number the owner types.
          - A sale opens only after 30 days at that regular price: since the
            last change of the price AND since the previous sale ended.
          - A sale runs at most 30 days, and is lower than the regular price.
          - Changing the regular price ends a running sale (the listener in
            models/catalog.py, so every writer passes it), and «במקום» never
            shows a price that was not charged.
          - v1: only a product with one exact price and no size priced on its
            own, so one regular price exists to compare with.
Touches:  products.sale_price_agorot, sale_started_at, sale_ends_at,
          price_changed_at (models/catalog.py's listener stamps it).
Does NOT: route anything (routers/product_sale.py) or render (frontend
          components/ProductPrice.jsx).
Related:  services/product_order_create.py::order_lines and
          services/product_order_menu_view.py::menu_product (both price
          through `price_agorot_now`).
"""

from datetime import datetime, timedelta
from typing import Any

from app.models.catalog import Product
from app.utils.clock import utc_now
from app.utils.money import agorot_from_shekels

REGULAR_DAYS = 30
MAX_SALE_DAYS = 30

# Hebrew refusals, shown to the owner as is.
NOT_ELIGIBLE_DETAIL = (
    "אפשר לתת מחיר מבצע רק למוצר עם מחיר אחד קבוע, בלי מחיר נפרד לכל גודל"
)
NOT_LOWER_DETAIL = "מחיר המבצע צריך להיות נמוך מהמחיר הרגיל"
ENDS_DETAIL = "מבצע נמשך 30 יום לכל היותר"
TOO_SOON_DETAIL = "אפשר לפתוח מבצע אחרי 30 יום במחיר הרגיל, כדי שהמחיר הרגיל שמוצג ליד המבצע יהיה אמיתי"


class SaleRefused(Exception):
    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


def own_agorot(product: Product) -> int | None:
    """The product's own price when it is one exact number, sizes aside."""
    if product.price_min is None:
        return None
    low = agorot_from_shekels(product.price_min)  # type: ignore[arg-type]
    if product.price_max is not None and agorot_from_shekels(product.price_max) != low:  # type: ignore[arg-type]
        return None
    return low


def regular_agorot(product: Product) -> int | None:
    """The one regular price of the product, or None when it has none, a
    range, or a size priced on its own (v1 sells no sale on those)."""
    if any(v.price_agorot is not None for v in (product.variants or [])):
        return None
    return own_agorot(product)


def sale_running(product: Product, now: datetime | None = None) -> bool:
    """A sale runs now: a price, started, not ended, and still below the
    regular price (a stale row never charges more or shows a false «במקום»)."""
    now = now or utc_now()
    if product.sale_price_agorot is None or product.sale_ends_at is None:
        return False
    if product.sale_started_at is None or product.sale_started_at > now:
        return False
    if product.sale_ends_at <= now:
        return False
    regular = regular_agorot(product)
    return regular is not None and int(product.sale_price_agorot) < regular


def price_agorot_now(product: Product, now: datetime | None = None) -> tuple[int, int]:
    """(low, high) in agorot as an order is priced right now: the sale price
    while a sale runs, else the product's own price_min / price_max."""
    if sale_running(product, now):
        price = int(product.sale_price_agorot)
        return price, price
    low = agorot_from_shekels(product.price_min)  # type: ignore[arg-type]
    high = (
        agorot_from_shekels(product.price_max)  # type: ignore[arg-type]
        if product.price_max is not None
        else low
    )
    return low, high


def regular_since(product: Product) -> datetime | None:
    """Since when the regular price has stood with no sale on it. An unknown
    change date (rows from before this column) reads as the last edit."""
    since = product.price_changed_at or product.updated_at or product.created_at
    if product.sale_ends_at is not None and (
        since is None or product.sale_ends_at > since
    ):
        since = product.sale_ends_at
    return since  # type: ignore[return-value]


def opens_at(product: Product) -> datetime | None:
    """The first moment a new sale may open, or None when it may open now
    (or the product cannot have one: regular_agorot says)."""
    since = regular_since(product)
    if since is None:
        return None
    ready = since + timedelta(days=REGULAR_DAYS)
    return ready if ready > utc_now() else None


def public_sale(product: Product, now: datetime | None = None) -> dict[str, Any] | None:
    """What the page shows while a sale runs: the price, the prior price and
    the end. None otherwise."""
    if not sale_running(product, now):
        return None
    return {
        "price_agorot": int(product.sale_price_agorot),
        "regular_agorot": regular_agorot(product),
        "ends_at": product.sale_ends_at,
    }


def set_sale(
    product: Product, price_agorot: int, ends_at: datetime, now: datetime | None = None
) -> None:
    """Open a sale, or change the price or end of the running one."""
    now = now or utc_now()
    regular = regular_agorot(product)
    if regular is None:
        raise SaleRefused(NOT_ELIGIBLE_DETAIL)
    if not 0 < price_agorot < regular:
        raise SaleRefused(NOT_LOWER_DETAIL)
    running = sale_running(product, now)
    started = product.sale_started_at if running else now
    if ends_at <= now or ends_at > started + timedelta(days=MAX_SALE_DAYS):
        raise SaleRefused(ENDS_DETAIL)
    if not running:
        since = regular_since(product)
        if since is not None and since + timedelta(days=REGULAR_DAYS) > now:
            raise SaleRefused(TOO_SOON_DETAIL)
        # Freeze an unknown change date at what it was read as, so a later
        # edit of the name or photo does not push the next sale back.
        if product.price_changed_at is None:
            product.price_changed_at = since
        product.sale_started_at = now  # type: ignore[assignment]
    product.sale_price_agorot = price_agorot  # type: ignore[assignment]
    product.sale_ends_at = ends_at  # type: ignore[assignment]


def end_sale(product: Product, now: datetime | None = None) -> None:
    """Stop a running sale now. The end date stays, so the next sale waits
    30 days at the regular price."""
    now = now or utc_now()
    # Also a sale hidden for now (a size got its own price): its end date is
    # still ahead, and it must not come back when the size price goes.
    if product.sale_ends_at is not None and product.sale_ends_at > now:
        product.sale_ends_at = now  # type: ignore[assignment]
