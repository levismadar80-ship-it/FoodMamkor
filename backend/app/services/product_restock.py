"""
Module:   product_restock
Purpose:  «לעדכן אותי» (MEH-4000 follow-up, Sapir 29/11): who may ask to hear
          when a product is back, how many wait for each product, and the one
          email each of them gets when the owner puts it back in stock.
Touches:  DB table product_restock_requests (insert, delete). Resend, through
          services/email.send_email (fail-open).
Does NOT: decide what "in stock" means (services/product_variants.has_stock)
          or what is on the order menu (services/product_order_menu). Does
          NOT react to daily stock: a product sold out only for today has
          in_stock true and gets no button and no email.
Related:  app/models/product_restock.py, app/routers/product_restock.py,
          app/routers/product_order_offer.put_product_ordering and
          app/routers/product_variants.put_product_variants (the two writes
          that can bring a product back)
History:  MEH-4000 follow-up (creation, 29/11/2026; copy under Sapir's
          «מאשרת כל מה שתחליט», 29/11 19:10)
"""

from html import escape as html_escape
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.catalog import Product
from app.models.models import Producer, User
from app.models.product_orders import ProducerOrderSettings
from app.models.product_restock import ProductRestockRequest
from app.services.email import send_email
from app.services.email_layout import button, frame, note_row
from app.services.product_order_menu import menu_product_clause, takes_orders
from app.services.product_variants import has_stock

# Open requests one account may hold (MEH-3022: nothing grows without bound).
MAX_OPEN_RESTOCK_REQUESTS = 50


def _order_settings(db: Session, producer_id: Any) -> ProducerOrderSettings | None:
    return (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == producer_id)
        .first()
    )


def on_open_menu(db: Session, product: Product) -> bool:
    """The product is on the order menu of a business that takes orders now:
    the only place «לעדכן אותי» is shown, and the only case an email goes."""
    if not getattr(settings, "product_orders_enabled", False):
        return False
    producer = db.get(Producer, product.producer_id)
    row = _order_settings(db, product.producer_id)
    if row is None or not takes_orders(producer, row):
        return False
    clause = menu_product_clause(bool(row.alcohol_licensed))
    return (
        db.query(Product.id).filter(Product.id == product.id, clause).first()
        is not None
    )


def can_request(db: Session, product: Product) -> bool:
    """Sold out by the owner (or every variant out), on an open menu."""
    return not has_stock(product) and on_open_menu(db, product)


def open_count(db: Session, user_id: Any) -> int:
    return int(
        db.query(func.count(ProductRestockRequest.id))
        .filter(ProductRestockRequest.user_id == user_id)
        .scalar()
        or 0
    )


def waiting_counts(db: Session, product_ids: list[Any]) -> dict[Any, int]:
    """Product id → buyers waiting for it. One query for the owner's list."""
    if not product_ids:
        return {}
    rows = (
        db.query(ProductRestockRequest.product_id, func.count(ProductRestockRequest.id))
        .filter(ProductRestockRequest.product_id.in_(product_ids))
        .group_by(ProductRestockRequest.product_id)
        .all()
    )
    return {pid: int(n) for pid, n in rows}


def mine_for_producer(db: Session, user_id: Any, producer_id: Any) -> list[Any]:
    """The products of one business this account waits for."""
    rows = (
        db.query(ProductRestockRequest.product_id)
        .join(Product, Product.id == ProductRestockRequest.product_id)
        .filter(
            ProductRestockRequest.user_id == user_id,
            Product.producer_id == producer_id,
        )
        .all()
    )
    return [pid for (pid,) in rows]


def take_due(db: Session, product: Product, was_in_stock: bool) -> list[dict[str, Any]]:
    """Called after an owner's save. When the product just came back (out
    before, in stock now, on an open menu), delete its requests and return
    one email job per waiting buyer. Deleting first means a second save can
    never send the same email twice. Empty otherwise."""
    if was_in_stock or not has_stock(product) or not on_open_menu(db, product):
        return []
    rows = (
        db.query(ProductRestockRequest, User.email)
        .join(User, User.id == ProductRestockRequest.user_id)
        .filter(ProductRestockRequest.product_id == product.id)
        .all()
    )
    if not rows:
        return []
    producer = db.get(Producer, product.producer_id)
    business = str(producer.name) if producer is not None else ""
    jobs = [
        {
            "to": email,
            "product": str(product.name),
            "business": business,
            "producer_id": str(product.producer_id),
            "test_cause": bool(getattr(producer, "is_test", False)),
        }
        for _, email in rows
        if email
    ]
    for request, _ in rows:
        db.delete(request)
    db.commit()
    return jobs


# --- The email (copy approved by Sapir 29/11, «מאשרת כל מה שתחליט») ---------


def _page_url(producer_id: str) -> str:
    # The UUID route, not the slug: it always resolves (REUSES:
    # app/services/delivery_waitlist.py:185).
    return f"{settings.frontend_url}/producer/{producer_id}"


def _restock_subject(product: str, business: str) -> str:
    return f"{product} חזר אצל {business}"


def _restock_body(product: str, business: str, link: str) -> str:
    return (
        f"{product} חזר למלאי אצל {business}, ואפשר להזמין אותו שוב מהדף של העסק.\n\n"
        f"[לדף של {business}]\n{link}\n\n"
        "המייל נשלח פעם אחת בלבד, לפי בקשה לעדכון על המוצר הזה.\n\n"
        "צוות מהמקור"
    )


def _restock_html(product: str, business: str, link: str) -> str:
    p, b = html_escape(product), html_escape(business)
    para = 'style="color:#1C1A17;font-size:15px;line-height:1.7;margin:0 0 12px;"'
    small = 'style="color:#5C584F;font-size:13px;line-height:1.6;margin:0 0 12px;"'
    return frame(
        f"{p} חזר אצל {b}",
        f"<p {para}>{p} חזר למלאי אצל {b}, ואפשר להזמין אותו שוב מהדף של העסק.</p>",
        button(link, f"לדף של {business}")
        + note_row(
            f"<p {small}>המייל נשלח פעם אחת בלבד, לפי בקשה לעדכון על המוצר הזה.</p>"
        ),
    )


def send_back_in_stock(jobs: list[dict[str, Any]]) -> None:
    """Background task: one email per job. Fail-open (send_email never raises)."""
    for job in jobs:
        link = _page_url(job["producer_id"])
        send_email(
            job["to"],
            _restock_subject(job["product"], job["business"]),
            _restock_body(job["product"], job["business"], link),
            html=_restock_html(job["product"], job["business"], link),
            test_cause=job["test_cause"],
            kind="back_in_stock",
        )
