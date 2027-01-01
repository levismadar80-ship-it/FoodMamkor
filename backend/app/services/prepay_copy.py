"""
Module:   prepay_copy
Purpose:  How a bag paid ahead through the business's own link (MEH-3895) is
          described in the business's «נשמר סל» email (MEH-3897). The buyer's
          lines are in booking_copy*.py, in each language (MEH-4467).
Does NOT: send anything, or import a service (rescue_emails imports this, so
          it stays a leaf). The refund notes are services/prepay_refunds.py.
Related:  app/schemas/payment_link.py::prepay_link · frontend messages/he.json
          «prepay» (the bag page's same lines)
History:  MEH-3897 (creation)
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

from app.market import MARKET  # MEH-4443
from app.schemas.payment_link import prepay_link


@dataclass(frozen=True)
class Prepay:
    """The business's link, read while the Session was open."""

    link: str
    deposit: bool

    @property
    def host(self) -> str:
        """Same rule as frontend/lib/payment-info.js linkHost."""
        host = urlsplit(self.link).hostname or ""
        return host[4:] if host.startswith("www.") else host


def prepay_from_info(info: Any) -> Prepay | None:
    """None unless the buyer is shown the link (payment_link.prepay_link)."""
    link = prepay_link(info)
    if link is None:
        return None
    return Prepay(
        link=link, deposit=isinstance(info, dict) and info.get("timing") == "deposit"
    )


# --- the copy lines for the business; the buyer's are in booking_copy*.py ------


# What the business reads when the CUSTOMER cancelled. Its own cancellation terms
# may let it keep a fee or part of a deposit, so this says whose the refund is,
# not «צריך להחזיר» (that stays where the business or the site cancelled).
BY_YOUR_TERMS = "ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק."
CUSTOMER_CANCEL_MARKED = f"סימנתם שהתקבל תשלום. {BY_YOUR_TERMS}"
CUSTOMER_CANCEL_MAYBE = f"אם התשלום מראש כבר התקבל, {BY_YOUR_TERMS}"
CUSTOMER_CANCEL_DEPOSIT = f"אם המקדמה כבר התקבלה, {BY_YOUR_TERMS}"

# A business taken off the site has no page left to reach it through.
OFF_SITE_CONTACT = f"אין לכם דרך להשיג אותם? כתבו לנו: contact@{MARKET.site_domain}"


def buyer_refund_line(business_name: str) -> str:
    """What a buyer who may have paid ahead reads when the thing is cancelled.
    The site holds no money and does not know who paid (terms 12.3), so the
    line says whom to ask and promises nothing. Same words as he.json
    «prepay.refund_note»."""
    name = " ".join(business_name.split())
    return f"אם כבר שילמתם, הכסף עבר ישירות אל {name}. פנו אליהם לגבי ההחזר."


def business_pay_line(p: Prepay, code: str, price: str) -> str:
    """The business's reservation email, in place of «הלקוחות יגידו אותו
    בקופה וישלמו X ₪» — a business that asks for money ahead checks it arrived."""
    if p.deposit:
        return (
            f"קוד האיסוף: {code}. הסל עולה {price} {MARKET.currency_symbol}. ביקשנו לשלם מקדמה בקישור "
            "התשלום שלכם, עם הקוד בהערה לתשלום. את היתרה גובים בקופה."
        )
    return (
        f"קוד האיסוף: {code}. ביקשנו לשלם מראש {price} {MARKET.currency_symbol} בקישור התשלום שלכם, "
        "עם הקוד בהערה לתשלום. אם התשלום לא התקבל, גובים אותו בקופה."
    )
