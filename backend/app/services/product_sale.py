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
          - A product with one exact price takes a sale price. One whose sizes
            have prices of their own takes one percent off all of them
            (27/12/2026), each size against its own regular price, rounded
            down to a whole 10 agorot. A product has one of the two.
Touches:  products.sale_price_agorot, sale_percent, sale_started_at,
          sale_ends_at, price_changed_at (models/catalog.py's listener stamps it).
Does NOT: route anything (routers/product_sale.py) or render (frontend
          components/ProductPrice.jsx).
Related:  services/product_order_create.py::order_lines and
          services/product_order_menu_view.py::menu_product (both price
          through `price_agorot_now` and `unit_now`).
"""

from datetime import datetime, timedelta

from app.models.catalog import Product, ProductVariant
from app.services import product_variants
from app.utils.clock import utc_now
from app.models.product_prices import (
    REGULAR_DAYS,
    after_percent,
    percent_now,
    regular_agorot,
    regular_since,
    sale_running,
    size_prices,
)

MAX_SALE_DAYS = 30

# Hebrew refusals, shown to the owner as is.
NOT_ELIGIBLE_DETAIL = (
    "אפשר לתת מחיר מבצע רק למוצר עם מחיר אחד קבוע, בלי מחיר נפרד לכל אפשרות"
)
PERCENT_NOT_ELIGIBLE_DETAIL = "מבצע באחוזים אפשרי רק כשיש מחיר קבוע לכל אפשרות של המוצר. למוצר אחר אפשר לקבוע מחיר מבצע"
NOT_LOWER_DETAIL = "מחיר המבצע צריך להיות נמוך מהמחיר הרגיל"
ENDS_DETAIL = "מבצע נמשך 30 יום לכל היותר"
TOO_SOON_DETAIL = "אפשר לפתוח מבצע אחרי 30 יום במחיר הרגיל, כדי שהמחיר הרגיל שמוצג ליד המבצע יהיה אמיתי"


class SaleRefused(Exception):
    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


def price_agorot_now(product: Product, now: datetime | None = None) -> tuple[int, int]:
    """(low, high) in agorot as an order is priced right now: the sale price
    while a sale runs, else the product's own price_min / price_max. A percent
    sale is on the sizes, not here: `unit_now` and `sizes_now` have it."""
    if product.sale_percent is None and sale_running(product, now):
        price = int(product.sale_price_agorot)
        return price, price
    return product_variants.base_range(product)  # MEH-4467: priced by its sizes too


def unit_now(
    product: Product, variant: ProductVariant | None, now: datetime | None = None
) -> tuple[int, bool]:
    """(agorot for one unit right now, whether the price is a range): what an
    order line of this size is charged, before add-ons."""
    low, high = price_agorot_now(product, now)
    price, is_range = product_variants.unit_price(low, high, variant)
    percent = percent_now(product, now)
    return (price if percent is None else after_percent(price, percent)), is_range


def _check_price(product: Product, price_agorot: int | None) -> None:
    regular = regular_agorot(product)
    if regular is None:
        raise SaleRefused(NOT_ELIGIBLE_DETAIL)
    if price_agorot is None or not 0 < price_agorot < regular:
        raise SaleRefused(NOT_LOWER_DETAIL)


def _check_percent(product: Product, percent: int) -> None:
    prices = size_prices(product)
    if prices is None:
        raise SaleRefused(PERCENT_NOT_ELIGIBLE_DETAIL)
    # A size of a few agorot would come out free.
    if not all(0 < after_percent(price, percent) < price for price in prices.values()):
        raise SaleRefused(NOT_LOWER_DETAIL)


def set_sale(
    product: Product,
    price_agorot: int | None,
    ends_at: datetime,
    now: datetime | None = None,
    *,
    percent: int | None = None,
) -> None:
    """Open a sale, or change the price or end of the running one: a price for
    a product with one price, a percent for one whose sizes are priced."""
    now = now or utc_now()
    if percent is not None:
        _check_percent(product, percent)
    else:
        _check_price(product, price_agorot)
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
    product.sale_percent = percent  # type: ignore[assignment]
    product.sale_ends_at = ends_at  # type: ignore[assignment]


def end_sale(product: Product, now: datetime | None = None) -> None:
    """Stop a running sale now. The end date stays, so the next sale waits
    30 days at the regular price."""
    now = now or utc_now()
    # Also a sale hidden for now (a size got its own price): its end date is
    # still ahead, and it must not come back when the size price goes.
    if product.sale_ends_at is not None and product.sale_ends_at > now:
        product.sale_ends_at = now  # type: ignore[assignment]
