# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   whatsapp_button_templates
Purpose:  One class per order template whose link is a button. Fields that
          fill the body come first, in {{n}} order; the button fields last.
Touches:  nothing.
Does NOT: hold the texts (whatsapp_button_bodies.py), choose a template or
          send one (product_order_whatsapp_buttons.py, product_order_outbox.py).
Related:  whatsapp_templates.py (the base class and the texts with the link
          in the body, which stay as the fallback)
History:  MEH-4467 (creation; Meta approved them 30/12/2026, but for new_v2 and
          auto_parcel_v2, then still in review)
"""

from __future__ import annotations

from typing import ClassVar

from app.services.whatsapp_templates import WhatsAppTemplate

# A tap on one comes back to the webhook (product_order_arrival.py); any other
# button field is the end of a web address.
_REPLIES = ("payload", "cant_payload")


class OrderButtonTemplate(WhatsAppTemplate):
    """An order message with buttons. `page` is what follows
    the site's address in the link; Meta holds the address itself."""

    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, 30/12/2026
    # The button fields, in the order of the buttons in the message.
    button_fields: ClassVar[tuple[str, ...]] = ("page",)
    # The fields of a map above the text, for a template whose header is one.
    map_fields: ClassVar[tuple[str, ...]] = ()

    def _header(self) -> list[dict[str, object]]:
        """What Meta wants before the text; a header of words needs nothing."""
        return []

    def to_components(self) -> list[dict[str, object]]:
        elsewhere = (*self.button_fields, *self.map_fields)
        body = [f for f in type(self).model_fields if f not in elsewhere]
        parts: list[dict[str, object]] = [
            *self._header(),
            {
                "type": "body",
                "parameters": [
                    {"type": "text", "text": getattr(self, field)} for field in body
                ],
            },
        ]
        for index, field in enumerate(self.button_fields):
            reply = field in _REPLIES
            kind = "payload" if reply else "text"
            parts.append(
                {
                    "type": "button",
                    "sub_type": "quick_reply" if reply else "url",
                    "index": index,
                    "parameters": [{"type": kind, kind: getattr(self, field)}],
                }
            )
        return parts


# --- to the buyer --------------------------------------------------------------


class ProductOrderReceivedV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_received_v2"
    business_name: str
    items: str
    page: str


class ProductOrderCustomReceivedV3(OrderButtonTemplate):
    """A custom request, which has no price yet. v2 is at Meta as MARKETING
    and is never sent."""

    name: ClassVar[str] = "product_order_custom_received_v3"
    business_name: str
    guests: str
    fulfilment: str
    day: str
    page: str


class ProductOrderConfirmedV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_confirmed_v2"
    business_name: str
    items: str
    fulfilment: str
    day: str
    starts: str
    ends: str
    total: str
    page: str


class ProductOrderConfirmedPrepayV2(ProductOrderConfirmedV2):
    """The business takes the whole sum ahead."""

    name: ClassVar[str] = "product_order_confirmed_prepay_v2"


class ProductOrderConfirmedParcelV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_confirmed_parcel_v2"
    business_name: str
    items: str
    day: str
    total: str
    page: str


class ProductOrderChangeV3(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_change_v3"
    business_name: str
    page: str


class ProductOrderChangeWaitingV2(OrderButtonTemplate):
    """The reminder of a change she has not answered."""

    name: ClassVar[str] = "product_order_change_waiting_v2"
    business_name: str
    deadline: str
    page: str


class ProductOrderReadyV3(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_ready_v3"
    business_name: str
    fulfilment: str
    day: str
    starts: str
    ends: str
    page: str


class ProductOrderReadyPickupV1(OrderButtonTemplate):
    """A pickup whose street is public: a button that opens Waze."""

    name: ClassVar[str] = "product_order_ready_pickup_v1"
    button_fields: ClassVar[tuple[str, ...]] = ("map_query", "page")
    business_name: str
    fulfilment: str
    day: str
    starts: str
    ends: str
    pickup_code: str
    map_query: str  # after https://waze.com/ul?navigate=yes&q=, URL-encoded
    page: str


class ProductOrderReadyPickupMapV1(ProductOrderReadyPickupV1):
    """The same news under a map of the pickup place."""

    name: ClassVar[str] = "product_order_ready_pickup_map_v1"
    map_fields: ClassVar[tuple[str, ...]] = ("latitude", "longitude", "address")
    latitude: str
    longitude: str
    address: str

    def _header(self) -> list[dict[str, object]]:
        place = {"name": self.business_name} | {
            field: getattr(self, field) for field in self.map_fields
        }
        return [
            {
                "type": "header",
                "parameters": [{"type": "location", "location": place}],
            }
        ]


class ProductOrderTomorrowV5(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_tomorrow_v5"
    business_name: str
    fulfilment: str
    starts: str
    ends: str
    page: str


class ProductOrderTomorrowPickupV1(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_tomorrow_pickup_v1"
    button_fields: ClassVar[tuple[str, ...]] = ("payload", "cant_payload", "page")
    business_name: str
    fulfilment: str
    starts: str
    ends: str
    payload: str
    cant_payload: str
    page: str


class ProductOrderTodayV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_today_v2"
    button_fields: ClassVar[tuple[str, ...]] = ("payload", "cant_payload", "page")
    business_name: str
    fulfilment: str
    starts: str
    ends: str
    pickup_code: str
    payload: str
    cant_payload: str
    page: str


class ProductOrderDeclinedV2(OrderButtonTemplate):
    """The business declined, or did not answer in time."""

    name: ClassVar[str] = "product_order_declined_v2"
    business_name: str
    day: str
    reason: str
    payment: str
    page: str


class ProductOrderClosedV3(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_closed_v3"
    business_name: str
    day: str
    reason: str
    payment: str
    page: str


# --- to the business -------------------------------------------------------------


class ProductOrderNewV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_new_v2"
    customer_name: str
    items: str
    total: str
    fulfilment: str
    day: str
    starts: str
    ends: str
    page: str


class ProductOrderAutoV2(ProductOrderNewV2):
    name: ClassVar[str] = "product_order_auto_v2"


class ProductOrderNewParcelV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_new_parcel_v2"
    customer_name: str
    items: str
    total: str
    day: str
    page: str


class ProductOrderAutoParcelV2(ProductOrderNewParcelV2):
    name: ClassVar[str] = "product_order_auto_parcel_v2"


class ProductOrderCustomV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_custom_v2"
    customer_name: str
    guests: str
    fulfilment: str
    day: str
    page: str


class ProductOrderWaitingV2(OrderButtonTemplate):
    name: ClassVar[str] = "product_order_waiting_v2"
    hours: str
    deadline: str
    page: str


class ProductOrderBuyerCancelledV2(OrderButtonTemplate):
    """The customer cancelled. There is no older text to fall back on: the
    email of the same news always goes out beside it."""

    name: ClassVar[str] = "product_order_buyer_cancelled_v2"
    customer_name: str
    items: str
    day: str
    page: str
