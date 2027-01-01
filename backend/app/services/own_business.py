"""
Module:   own_business
Purpose:  One rule for every way of buying: a business buys from other
          businesses like any customer, never from itself (MEH-3691). Product
          orders, group buys and surprise bags all refuse through
          `refuse_own_business`.
Touches:  nothing (raises HTTPException).
Does NOT: check a guest: nothing ties a phone or an email to a business.
          Nor decide what an owner may do inside her own dashboard
          (services/order_access.py).
Related:  services/product_order_create.py (_refuse_own_business),
          services/group_buy_capacity.py (refuse_own_group),
          services/rescue_writes.py (reserve),
          tests/test_meh3691_own_business_routes.py (walks every route that
          names a business and holds BUYER_ROUTES complete).
History:  MEH-3691 (22/11: orders and group buys, each with its own check);
          04/12: one owner for the check after surprise bags shipped without
          it (Sapir «תתקן את הכל»).
"""

from typing import Any

from fastapi import HTTPException, status

from app.api_errors import api_error_detail
from app.models.models import User

# MEH-3691: approved word for word by Sapir, 22/11.
OWN_BUSINESS_DETAIL = api_error_detail(
    "order_own_business", "אי אפשר להזמין מבית עסק בבעלות החשבון הזה"
)

# Every non-admin write route that names a business (in its path or its body)
# and is not the business's own action. A route that buys says which test
# shows it refusing the owner; any other says why the owner may call it.
# tests/test_meh3691_own_business_routes.py fails on a route missing here.
REFUSES = "refuses"
BUYER_ROUTES: dict[tuple[str, str], str] = {
    ("POST", "/product-orders"): REFUSES,
    ("POST", "/product-orders/custom"): REFUSES,  # MEH-4390
    ("POST", "/group-buys/{group_buy_id}/commit"): REFUSES,
    ("POST", "/group-buys/{group_buy_id}/waitlist"): REFUSES,
    ("POST", "/rescue/orders"): REFUSES,
    # Steps before an order, each refused when the order is sent.
    ("POST", "/product-orders/phone-code"): "a code only; the order itself is refused",
    ("POST", "/product-orders/quote"): "a price only; the order itself is refused",
    # A guest form: nothing ties an email or phone to a business.
    ("POST", "/events/{event_id}/registrations"): "guest sign-up, no account",
    ("POST", "/experiences/{experience_id}/registrations"): "guest sign-up, no account",
    # Her own buyer row in a group she joined elsewhere (no join, no row).
    ("PATCH", "/group-buys/{group_buy_id}/commit"): "edits an existing commit",
    # Signals and lists that sell nothing and count towards nothing public.
    (
        "POST",
        "/producers/{producer_id}/item-click",
    ): "analytics beacon; the owner's own opens are not counted",
    ("POST", "/producers/{producer_id}/delivery-waitlist"): "a notice to herself",
    ("PUT", "/products/{product_id}/restock-request"): "a notice to herself",
    ("PUT", "/producers/{producer_id}/slot-alert"): "a notice to herself",
    ("POST", "/users/me/favorites/{producer_id}"): "her own list",
    ("PUT", "/users/me/favorites/{producer_id}/alerts"): "her own list",
    # Refs MEH-4069: a copy of the cart in her own browser; the order it may
    # lead to is refused when it is sent.
    (
        "PUT",
        "/users/me/saved-carts/{producer_id}",
    ): "her own cart; the order itself is refused",
    ("POST", "/producers/{producer_id}/reviews"): "refused in reviews.py",
    ("POST", "/producers/{producer_id}/report"): "a report to the admin",
    (
        "POST",
        "/producers/{producer_id}/ownership-request",
    ): "a request to the admin; only a business with no owner",  # MEH-4590
    (
        "POST",
        "/producers/{producer_id}/ownership-request/code",
    ): "proves the saved phone; only a business with no owner",
    ("POST", "/producers/{producer_id}/view"): "analytics beacon",
    ("POST", "/producers/{producer_id}/whatsapp-click"): "analytics beacon",
    ("POST", "/producers/{producer_id}/contact-click"): "analytics beacon",
    ("POST", "/chat"): "a question to the site assistant",
    ("POST", "/category-requests"): "a request to the admin",
    # The business's own actions, checked as the owner's in their routers.
    ("PUT", "/experiences/{experience_id}"): "the owner edits her item",
    ("PATCH", "/group-buys/{group_buy_id}/status"): "the owner runs her group",
    ("PATCH", "/group-buys/{group_buy_id}/settings"): "the owner runs her group",
    (
        "POST",
        "/group-buys/{group_buy_id}/commits/{commit_id}/handed",
    ): "the owner runs her group",
    (
        "POST",
        "/group-buys/{group_buy_id}/commits/{commit_id}/no-show",
    ): "the owner runs her group",
    ("POST", "/rescue/offers/{offer_id}/cancel"): "the owner cancels her bag",
    ("PUT", "/products/{product_id}/variants"): "the owner edits her product",
    ("PUT", "/products/{product_id}/option-groups"): "the owner edits her product",
    ("POST", "/producers/me/product-orders/manual"): "the owner adds an order she took",
    (
        "POST",
        "/producers/me/product-orders/manual/quote",
    ): "the owner adds an order she took",
    (
        "PUT",
        "/producers/me/product-orders/{order_id}/lines",
    ): "the owner changes the products of an order she took on",
    (
        "POST",
        "/producers/me/product-orders/sold-out",
    ): "the owner takes a sold-out product off her own orders",  # MEH-4296
}


def is_own_business(user: User | None, producer_id: Any) -> bool:
    """True when the signed-in account owns this business."""
    if user is None or user.producer_id is None or producer_id is None:
        return False
    return str(user.producer_id) == str(producer_id)


def refuse_own_business(
    user: User | None,
    producer_id: Any,
    detail: str | dict[str, Any] = OWN_BUSINESS_DETAIL,
) -> None:
    """403 when the caller would buy from her own business."""
    if is_own_business(user, producer_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
