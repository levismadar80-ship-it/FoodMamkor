# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3684 PR)
"""
Module:   product_order_device
Purpose:  Remember, for 30 days, that a GUEST proved her phone with a WhatsApp
          code on this device, so her next order to the same number asks for
          no code (MEH-3684).
Touches:  the `__Secure-order_phone` response cookie; reads product_order_phone_codes,
          product_orders and the inbound WhatsApp messages. Writes only
          forget_phones, which ages the spent rows of a phone.
Does NOT: hold a phone, a name or an order in the cookie: only the id of the
          code row that was spent here, signed. The row is the proof, so
          deleting it ends the proof on every device.
          Does NOT serve a signed-in buyer: a code she types is kept on her
          account (user_phone_verify.keep_order_proved_phone).
          Does NOT lift a limit: the open-order and no-show limits by phone
          run as before (product_order_create._check_phone_standing).
Related:  services/product_order_create.py::_phone_proof (the one reader that
          lets an order through), routers/product_order_buyer.py (sets and
          reads the cookie), services/email_link_token.py (signs it),
          services/product_order_privacy.py and services/user_deletion.py (end
          the proof with the account), docs/SECURITY.md §21
History:  MEH-3684 (creation)
"""

from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi import Response
from sqlalchemy.orm import Session

from app.models import InboundMessage
from app.models.product_orders import ProductOrder, ProductOrderPhoneCode
from app.services.email_link_token import read_link, sign_link
from app.services.user_phone_verify import OPTOUT_KEYWORDS
from app.utils.clock import utc_now

COOKIE = "__Secure-order_phone"
# Counted from the code, never from a later order, so it does not renew itself.
REMEMBER_FOR = timedelta(days=30)


# The signature is email_link_token's: scoped, stateless, never expiring by
# itself. The 30 days are read from the row.
_SCOPE = "order-phone-device"


def remember(response: Response, proof_id: Any) -> None:
    """Mark this browser as the one that spent the code row `proof_id`.

    # REUSES: backend/app/routers/auth.py::_set_refresh_cookie, the same
    # attributes: host-only, HttpOnly, sent only to the order routes."""
    response.set_cookie(
        key=COOKIE,
        value=sign_link(_SCOPE, str(proof_id)),
        max_age=int(REMEMBER_FOR.total_seconds()),
        httponly=True,
        secure=True,
        samesite="lax",
        path="/api/product-orders",
    )


def _proof_id(cookie: str | None) -> UUID | None:
    """The signed row id, or None for a missing, junk or forged cookie."""
    row_id = read_link(_SCOPE, cookie) if cookie else None
    # Only str(UUID) is ever signed in this scope (remember), so it parses.
    return UUID(row_id) if row_id else None


def proves(db: Session, cookie: str | None, phone: str) -> bool:
    """True when this browser spent a code sent to `phone` in the last 30 days
    and nothing since then says to ask again: a no-show on the phone, or
    «הסר» written from it."""
    proof_id = _proof_id(cookie)
    if proof_id is None:
        return False
    row = db.get(ProductOrderPhoneCode, proof_id)
    if (
        row is None
        # guard-ok: both sides are the stored notation
        or str(row.phone) != phone
        or row.used_at is None
        or row.used_at <= utc_now() - REMEMBER_FOR
    ):
        return False
    return not (
        _no_show_since(db, phone, row.used_at) or _opt_out_since(db, phone, row.used_at)
    )


def forget_phones(db: Session, phones: set[str]) -> None:
    """End every device proof on these phones. The rows stay, aged past the 30
    days: they also count the codes sent to a phone, and a number typed on an
    account and never proved must not hand anyone a fresh three an hour."""
    db.query(ProductOrderPhoneCode).filter(
        ProductOrderPhoneCode.phone.in_(phones),
        ProductOrderPhoneCode.used_at.isnot(None),
    ).update(
        {ProductOrderPhoneCode.used_at: utc_now() - REMEMBER_FOR},
        synchronize_session=False,
    )


def _no_show_since(db: Session, phone: str, since: Any) -> bool:
    return (
        db.query(ProductOrder.id)
        .filter(
            ProductOrder.customer_phone == phone,
            ProductOrder.source == "site",
            ProductOrder.status == "no_show",
            ProductOrder.closed_at >= since,
        )
        .first()
        is not None
    )


def _opt_out_since(db: Session, phone: str, since: Any) -> bool:
    """«הסר» after the code. One written BEFORE it does not count: she asked
    for a code since, and a rule on the latest message alone would ask for a
    code at every order from then on."""
    # Stripped here and not in SQL: trim() drops spaces only, and the webhook
    # and is_opted_out read «הסר» with a line break after it as an opt-out.
    bodies = db.query(InboundMessage.body).filter(
        InboundMessage.from_phone == phone, InboundMessage.received_at >= since
    )
    return any(str(body or "").strip().lower() in OPTOUT_KEYWORDS for (body,) in bodies)
