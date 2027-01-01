# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   product_order_buyer_whatsapp
Purpose:  Which WhatsApp templates tell a buyer about her order, first choice
          first: in the language of the site she ordered on, then in Hebrew.
Touches:  nothing: it builds messages, product_order_outbox.py sends them.
Does NOT: choose for a business: it reads Hebrew. Does NOT know what Meta has
          approved: a template Meta refuses falls to the next one here, so a
          translation still in review costs the buyer the language and never
          the message.
Related:  product_order_outbox.py (_compose, _wa), whatsapp_template_bodies.py
          (the texts per language), buyer_language.py (who gets which),
          order_destination_outbox.py (by_fulfilment, the parcel's texts)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

from types import ModuleType

from app.data.site_languages import DEFAULT_LANGUAGE
from app.models.product_orders import ProductOrder
from app.services import product_order_outbox as outbox
from app.services import whatsapp_templates as wt
from app.services.buyer_language import buyer_locale, words_in
from app.services.order_destination_outbox import by_fulfilment
from app.services.whatsapp_button_templates import ProductOrderTomorrowPickupV1
from app.services.whatsapp_template_bodies import META_BODIES_BY_LANGUAGE
from app.utils.clock import utc_now

Templates = tuple[wt.WhatsAppTemplate, ...]


def buyer_templates(  # noqa: PLR0913 — what a message is made of
    kind: str,
    order: ProductOrder,
    name: str,
    link: str,
    place: str | None,
    *,
    not_approved: bool = False,
) -> Templates:
    """The template to send, and after it the ones to fall back on.

    not_approved: a «closed» order the business declined or left unanswered
    (product_order_outbox._closed_variant); it was never approved, so it was not cancelled."""
    declined = wt.ProductOrderDeclinedV1(business_name=name, link=link)
    first = (declined,) if not_approved else ()
    hebrew = (
        *first,
        *_in_words(kind, order, name, link, place, words_in(DEFAULT_LANGUAGE)),
    )
    locale = buyer_locale(order)
    if locale == DEFAULT_LANGUAGE:
        return hebrew
    # A language with no text of its own for a template skips that template.
    held = META_BODIES_BY_LANGUAGE.get(locale, {})
    hers = (*first, *_in_words(kind, order, name, link, place, words_in(locale)))
    return (*(t.in_language(locale) for t in hers if t.name in held), *hebrew)


def _in_words(  # noqa: PLR0913 — what a message is made of
    kind: str,
    order: ProductOrder,
    name: str,
    link: str,
    place: str | None,
    words: ModuleType,
) -> Templates:
    usual = outbox._buyer_template(kind, order, name, link, place, words)
    first, rest = by_fulfilment(order, usual, words)
    # REUSES: _buyer_template's v3/v2 branches. A template Meta refuses falls
    # back to the one before it, ending at v2, the reminder Meta approved.
    v2 = outbox._tomorrow_v2(order, name, link, place, words)
    if isinstance(first, wt.ProductOrderTomorrowV4):
        rest = (outbox._tomorrow_v3(order, name, link, place, words), v2)
    elif isinstance(first, wt.ProductOrderTomorrowV3):
        rest = (v2,)
    return (first, *rest)


def stamp_asked(order: ProductOrder, sent: wt.WhatsAppTemplate) -> None:
    """A reminder with buttons went out: from now on the business's card says
    «עוד לא ענו» until she taps (Sapir 16/12). Committed with the row."""
    asks = (
        wt.ProductOrderTomorrowV3,
        wt.ProductOrderTomorrowV4,
        ProductOrderTomorrowPickupV1,
    )
    if isinstance(sent, asks) and order.arrival_asked_at is None:
        order.arrival_asked_at = utc_now()
