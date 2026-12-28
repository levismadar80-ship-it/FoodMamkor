"""
Module:   money
Purpose:  The agorot ↔ shekels conversions that order and rescue code shared as
          copies — one definition of each — and a price as the site writes it.
Does NOT: compute prices, fees or VAT (app/pricing.py, mutation-tested), and
          does not round to whole shekels for display (a different output, kept
          where it is used).
History:  MEH-3715 (creation: replaces _agorot in services/product_order_create.py
          and routers/product_order_offer.py, shekels in services/rescue_emails.py
          and _shekels in services/product_order_outbox.py — byte-identical copies);
          MEH-4467 (`format_price`, from routers/group_buys.py)
"""

from decimal import Decimal

from app.market import MARKET

AGOROT_PER_SHEKEL = 100


def agorot_from_shekels(shekels: Decimal) -> int:
    """Decimal shekels → integer agorot. Rounds as Decimal.to_integral_value does
    (half-even), the behaviour of the two copies this replaces."""
    return int((shekels * AGOROT_PER_SHEKEL).to_integral_value())


def shekels_text(agorot: int) -> str:
    """1500 → "15", 1250 → "12.50", 184000 → "1,840": the form the site writes
    (frontend/lib/utils.js sumDigits)."""
    whole, rest = divmod(abs(int(agorot)), AGOROT_PER_SHEKEL)
    sign = "-" if agorot < 0 else ""
    return f"{sign}{whole:,}" if rest == 0 else f"{sign}{whole:,}.{rest:02d}"


def format_price(amount: Decimal | float | int) -> str:
    """A price as the site writes it (frontend/lib/utils.js formatPrice):
    thousands separators, two digits of agorot or none, and the market's
    currency sign right after the number: 45, 1,250 or 12.50 + sign."""
    text = f"{Decimal(str(amount)).quantize(Decimal('0.01')):,.2f}"
    return f"{text.removesuffix('.00')}{MARKET.currency_symbol}"
