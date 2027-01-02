"""
Module:   product_order_views
Purpose:  Turn an order row into what its two readers may see: the buyer
          (opened with a token: phone masked, no street address, the pickup
          code only while it is usable) and the business (the full contact
          details it needs to hand the order over, never the pickup code).
Touches:  Reads product_orders and its lines; reads the business name and,
          for a confirmed pickup, its primary location. Writes nothing.
Does NOT: decide who may read — the routes resolve the order first.
Related:  app/schemas/product_order_buy.py (BuyerOrderOut, BusinessOrderOut)
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3216 stage 5a
          (pickup_address for the buyer's status page); MEH-4008
          (seller_id_number, the seller's details after the order); MEH-4038
          (owner_note, business_view only); MEH-4126 (buyer_views: a list
          reads each table once, not once per order)
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.catalog import ProducerLocation
from app.models.models import Producer
from app.schemas.payment_link import prepay_link as stored_prepay_link  # MEH-4199
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    PRODUCT_ORDER_CODE_STATUSES,
    PRODUCT_ORDER_OPEN_STATUSES,
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
)
from app.services.product_order_punch import (
    Card,
    PunchRules,
    buyer_card,
    cards as punch_cards,
    owner_cards,
    rules_by_business,
)
from app.services.producer_images import first_image  # MEH-4066
from app.services.producer_listing import is_business_row
from app.services.kashrut_claim_words import public_item_name  # MEH-2572
from app.services.product_order_actions import (
    buyer_can_cancel,
    cancel_until,
    cutoff_for,
)
from app.services import product_order_moved as moved  # MEH-4467
from app.services.product_order_parcel import in_hand  # MEH-4467
from app.services.product_order_thanks import can_thank  # MEH-4867
from app.services.product_order_buyer_answer import (  # MEH-3180
    answer_options,
    contests_no_show,
    standing_answer,
)
from app.services.product_order_copy import _no_links  # noqa: PLC2701 — one rule for links
from app.services.product_order_facts import ran_out
from app.services.product_order_paid import (
    cancelled_after_paying,
    due_at_pickup,
    is_owed,
    is_unpriced,
    left_agorot,
    with_logged_payment,
)
from app.services.product_order_gift import gift_view  # MEH-4876
from app.services.product_order_reach import buyers_not_reached
from app.services.user_phone_verify import opted_out_phones
from app.services.review_invite import review_invite_url
from app.utils.clock import utc_now
from app.services.address_line import address_line, place_once  # MEH-3959
from app.services import order_places  # MEH-4205
from app.services.product_order_customers import (  # MEH-3962
    customer_no_show_counts,
    customer_order_counts,
)
from app.services.product_order_payments import payments_by_order  # MEH-3962
from app.services.product_order_margin import order_margin  # MEH-3962
from app.models.utc_datetime import as_utc

# A token never expires on its own, so the page behind it stops answering a
# while after the order closed: it holds a name and a city. Except by id for
# the order's own account (MEH-4122, product_order_buyer_scope.visible_after_close).
BUYER_VIEW_AFTER_CLOSE = timedelta(days=30)

_VISIBLE_PHONE_DIGITS = 2


def _aware(value: datetime | None) -> datetime | None:
    return None if value is None else as_utc(value)


def mask_phone(phone: str) -> str:
    """ "972501234567" -> "••••••••••67": enough to recognise one's own number,
    not enough to learn someone else's."""
    if len(phone) <= _VISIBLE_PHONE_DIGITS:
        return "•" * len(phone)
    hidden = len(phone) - _VISIBLE_PHONE_DIGITS
    return "•" * hidden + phone[-_VISIBLE_PHONE_DIGITS:]


def buyer_view_expired(order: ProductOrder, now: datetime) -> bool:
    return bool(
        order.closed_at is not None and order.closed_at < now - BUYER_VIEW_AFTER_CLOSE
    )


def _line_image(line: Any) -> str | None:
    """MEH-4518: the line's product photo as it is now, https only.

    The photo is read live, not stored on the line: a product's picture is not
    part of what was agreed, so the owner and the buyer see the current one.
    The owner's list and the buyer's list (BUYER_VIEW_LOADS) load the products
    with the lines (selectinload); a single-order view reads each distinct
    product once (lazy many-to-one)."""
    product = line.product if line.product_id is not None else None
    url = getattr(product, "image_url", None)
    return url if isinstance(url, str) and url.startswith("https://") else None


def _late_from(order: ProductOrder) -> dict[str, datetime] | None:
    from app.services.product_order_late import late_from  # cycle

    was = late_from(order)
    return None if was is None else {"start": was[0], "end": was[1]}


def _common(order: ProductOrder) -> dict[str, Any]:
    proposal = None
    if order.status == "change_proposed":
        proposal = {
            "slot_start": _aware(order.proposed_slot_start),  # type: ignore[arg-type]
            "slot_end": _aware(order.proposed_slot_end),  # type: ignore[arg-type]
            "total_agorot": order.proposed_total_agorot,
            "note": order.proposal_note,
        }
    return {
        "id": order.id,
        "producer_id": order.producer_id,
        "status": order.status,
        "fulfilment": order.fulfilment,
        "slot_start": _aware(order.slot_start),  # type: ignore[arg-type]
        "slot_end": _aware(order.slot_end),  # type: ignore[arg-type]
        # MEH-4012: a day order and the hour agreed for it, if any.
        "time_coordinated": bool(order.time_coordinated),
        "handover_start": _aware(order.handover_start),  # type: ignore[arg-type]
        "handover_end": _aware(order.handover_end),  # type: ignore[arg-type]
        # MEH-4035: the hour it was before the business said it runs late.
        "late_from": _late_from(order),
        "items": [
            {
                "id": line.id,  # 26/12: the line «עריכת ההזמנה» keeps
                "product_id": line.product_id,  # MEH-3764
                "variant_id": line.variant_id,
                "name": line.name,
                "variant_name": line.variant_name,  # MEH-3617
                "options": line.options or [],  # MEH-4572
                "note": line.note,  # MEH-4073
                "qty": line.qty,
                "unit_price_agorot": line.unit_price_agorot,
                "discount_agorot": int(line.discount_agorot or 0),  # «3 ב-100»
                "price_unit": line.price_unit,
                "price_is_estimate": line.price_is_estimate,
                "contains_alcohol": line.contains_alcohol,
                "image_url": _line_image(line),  # MEH-4518
            }
            for line in order.items
        ],
        "estimated_total_agorot": order.estimated_total_agorot,
        "final_total_agorot": order.final_total_agorot,
        "delivery_fee_agorot": order.delivery_fee_agorot,
        "delivery_city": order.delivery_city,
        "place_label": order.place_label,  # MEH-4180
        "customer_name": order.customer_name,
        "gift_recipient_name": order.gift_recipient_name,  # MEH-4876
        "note": order.note,
        "proposal": proposal,
        "created_at": _aware(order.created_at),  # type: ignore[arg-type]
        "expires_at": _aware(order.expires_at),  # type: ignore[arg-type]
        # MEH-3933: "active" / "stopped" for an order of a weekly repeat.
        "repeat": order.repeat.state if order.repeat is not None else None,
        "repeat_slot_start": _aware(order.repeat.last_slot_start)
        if order.repeat is not None
        else None,
        # MEH-4390: a custom request, its guests and the buyer's own photo.
        "is_custom": bool(order.is_custom),
        "unpriced": is_unpriced(order),
        "guests": order.guests,
        "tracking_number": order.tracking_number,  # MEH-4467, a parcel
        "inspiration_image_url": order.inspiration_image_url,
    }


def pickup_address(db: Session, order: ProductOrder) -> str | None:
    """Where to pick a confirmed order up: the order's pickup point by its
    name (MEH-4186), else the business's primary location, as public as she
    made it. An `approximate` location gives the city only
    (a home business that keeps her street off the site keeps it off here
    too; the buyer can ask her). None for a delivery, or before the order is
    confirmed."""
    facts = _BuyerFacts.load(db, [order], parts=("primary", "points"))
    return facts.pickup_address(order)


def order_pickup_note(db: Session, order: ProductOrder) -> str | None:
    """MEH-3593: the «הוראות איסוף» of the place pickup_address names, as the
    dashboard promises («ובמייל אחרי ההזמנה»). None when that place is
    approximate (the note may name the street it hides, as on the business
    page, catalog.py), is saved text only, or has no note."""
    facts = _BuyerFacts.load(db, [order], parts=("primary", "points"))
    return facts.pickup_note(order)


def order_private_pickup_address(db: Session, order: ProductOrder) -> str | None:
    """MEH-4467: for the buyer's email once a person confirmed the order."""
    parts = ("primary", "points", "private")
    return _BuyerFacts.load(db, [order], parts=parts).private_address(order)


def pickup_place_on_map(db: Session, order: ProductOrder) -> ProducerLocation | None:
    """MEH-4467: the place the order page's navigation leads to, or None."""
    facts = _BuyerFacts.load(db, [order], parts=("producers", "primary", "points"))
    return facts.pickup_navigation_place(order)


def _picks_up(order: ProductOrder) -> bool:
    return bool(
        order.fulfilment == "pickup" and order.status in PRODUCT_ORDER_CODE_STATUSES
    )


def primary_pickup_address(db: Session, producer_id: object) -> str | None:
    """The business's primary location, as public as she made it (city only
    for an approximate one). MEH-4337: also what the owner's «מה הלקוחות
    מקבלים» preview shows, without a real order behind it."""
    return _location_text(_primaries(db, {producer_id}).get(producer_id))


def _location_text(loc: ProducerLocation | None) -> str | None:
    if loc is None:
        return None
    # Legacy untyped model: read the columns as plain values.
    address: str | None = loc.address  # type: ignore[assignment]
    city: str | None = loc.city  # type: ignore[assignment]
    if loc.location_precision != "exact" or not address:
        return city or None
    return address_line(address, city)


def review_url(producer: Producer | None, order: ProductOrder) -> str | None:
    """MEH-3620: the verified-review link, once the order is in her hands and
    only for a live business (the page the link opens exists only then).
    is_business_row(), not a bare status check: a seeded test business has no
    public page either (MEH-2952)."""
    if not in_hand(order) or producer is None or not is_business_row(producer):
        return None
    return review_invite_url(producer)


# MEH-3976: the closes whose note the business writes for the buyer.
_NOTE_TO_BUYER_STATUSES = ("declined", "cancelled")


def business_note(db: Session, order: ProductOrder) -> str | None:
    """The note the business wrote with its decline or cancel. The decline
    dialog asks for «הסיבה, כפי שהלקוח יראה אותה»; a system or buyer close
    shows none."""
    return _BuyerFacts.load(db, [order], parts=("closing",)).business_note(order)


def _note_of(event: ProductOrderEvent | None) -> str | None:
    # The business's words, or an admin's acting for it through the same
    # dialog. A system note is internal wording, not a message to the buyer.
    if event is None or event.actor not in ("business", "admin"):
        return None
    note = str(event.note or "").strip()
    return note or None


def prepay_timing(info: Any) -> str | None:
    """The stored timing ("advance" / "deposit") that goes with a prepay link."""
    timing = info.get("timing") if isinstance(info, dict) else None
    return timing if isinstance(timing, str) else None


def order_prepay_link(producer: Any, order: ProductOrder) -> str | None:
    """MEH-4199: the business's prepay link on this order, or None. Shown only
    when the business takes payment ahead (payment_link.prepay_link), the
    order is taken on and not marked paid (is_owed), and the amount is final:
    a price still estimated, with no final total, would ask for a wrong sum.
    Read live, as the rescue page does (rescue_reads)."""
    if producer is None or not is_owed(order):
        return None
    # MEH-4390: a custom request has no price until the buyer accepts one.
    estimated = bool(order.is_custom) or any(
        line.price_is_estimate for line in order.items
    )
    if estimated and order.final_total_agorot is None:
        return None
    return stored_prepay_link(producer.payment_info)


def pays_all_ahead(producer: Any, order: ProductOrder) -> bool:
    """MEH-4467: the buyer still owes the whole sum ahead. A deposit is part of
    it, so the texts that ask for all of it do not fit one."""
    return (
        order_prepay_link(producer, order) is not None
        and prepay_timing(producer.payment_info) == "advance"
    )


# MEH-4126: what a list of orders loads with them, so buyer_views reads no
# relationship per order. A caller that lists orders passes these to its query.
BUYER_VIEW_LOADS = (
    # MEH-4518: the lines' products too, for each line's live photo; without
    # it a list reads every distinct product alone (MEH-4126 count test).
    selectinload(ProductOrder.items).selectinload(ProductOrderItem.product),
    selectinload(ProductOrder.repeat),
)


# MEH-4467 (Sapir's card 02/01/2027 11:15 IL): the private pickup address of a
# home business (an approximate point), for a buyer whose pickup order a
# person at the business confirmed. The business page, the map, menus, the
# owner's preview, WhatsApp and every AI tool keep the town (_location_text).
# DO NOT add "system": an order confirmed automatically was seen by nobody,
# and a stranger would get a home address by ordering (coordinator's choice
# 02/01, hers to change).
_CONFIRMING_PEOPLE = ("business", "admin")
# The moves that say yes to this buyer: confirming, proposing a change she then
# accepts, marking ready. DO NOT widen it to any event of the business: an edit
# and «late» are logged from a status to the same one, and a reopened no-show
# comes back from no_show. None of them is a yes to an automatic order.
_YES_FROM = ("pending", "confirmed")
_YES_TO = ("change_proposed", *PRODUCT_ORDER_ACCEPTED_STATUSES)


def confirmed_by_a_person(db: Session, orders: Sequence[ProductOrder]) -> set[Any]:
    """Ids of the accepted orders a person at the business confirmed."""
    ids = [o.id for o in orders if o.status in PRODUCT_ORDER_ACCEPTED_STATUSES]
    if not ids:
        return set()
    rows = db.execute(
        select(ProductOrderEvent.order_id).where(
            ProductOrderEvent.order_id.in_(ids),
            ProductOrderEvent.from_status.in_(_YES_FROM),
            ProductOrderEvent.to_status.in_(_YES_TO),
            ProductOrderEvent.from_status != ProductOrderEvent.to_status,
            ProductOrderEvent.actor.in_(_CONFIRMING_PEOPLE),
        )
    )
    return {r[0] for r in rows}


def private_address(
    order: ProductOrder, loc: ProducerLocation | None, confirmed: set[Any]
) -> str | None:
    """The address she wrote for the order's point, or None. An exact point
    shows its street publicly, so it has nothing private to add."""
    if (
        order.fulfilment != "pickup"
        or order.status not in PRODUCT_ORDER_ACCEPTED_STATUSES
        or order.id not in confirmed
        or loc is None
        or loc.producer_id != order.producer_id
        or loc.location_precision == "exact"
    ):
        return None
    text: str | None = loc.private_pickup_address  # type: ignore[assignment]
    text = _no_links(text or "")
    if not text:
        return None
    # It stands in place of the town, so it says the town itself.
    city: str | None = loc.city  # type: ignore[assignment]
    return address_line(text, city)


_ALL_PARTS = (
    "producers",
    "settings",
    "primary",
    "points",
    "closing",
    "punch",
    "whatsapp_off",
    "private",
)


@dataclass(frozen=True)
class _BuyerFacts:
    """MEH-4126: everything buyer_view reads besides the order itself, for a
    whole list in one query per table. Before, «ההזמנות שלי» read the business,
    its settings (twice), its places and the closing note once per order: 5 to
    7 SELECTs a row, up to 50 rows."""

    producers: dict[Any, Producer]
    # cancel cutoff, seller number, seller address
    settings: dict[Any, tuple[int, str | None, str | None]]
    primary: dict[Any, ProducerLocation]
    points: dict[Any, ProducerLocation]
    closing: dict[Any, ProductOrderEvent]  # the newest event into its status
    logged: dict[Any, int]  # what the business logged on an order
    punch: dict[Any, PunchRules]  # «כרטיסייה ללקוחות» of each business
    cards: dict[tuple[Any, str], Card]  # each buyer's card there
    whatsapp_off: set[Any]  # open orders whose number asked us to stop
    confirmed: set[Any]  # MEH-4467: accepted orders a person confirmed

    @classmethod
    def load(
        cls,
        db: Session,
        orders: Sequence[ProductOrder],
        parts: tuple[str, ...] = _ALL_PARTS,
    ) -> "_BuyerFacts":
        """`parts` narrows the load for a caller that needs one answer
        (pickup_address, business_note): the rest stay empty."""
        ids = {o.producer_id for o in orders}
        pick_ids = {o.producer_id for o in orders if _picks_up(o)}
        # An order the business typed in proves nobody's phone, so it asks for
        # no card (its page may be open to whoever holds that number).
        proved = [o for o in orders if o.source == "site"] if "punch" in parts else []
        punch = rules_by_business(db, (o.producer_id for o in proved))
        return cls(
            producers=_producers(db, ids) if "producers" in parts else {},
            settings=_settings(db, ids) if "settings" in parts else {},
            primary=_primaries(db, pick_ids) if "primary" in parts else {},
            points=_points(db, orders) if "points" in parts else {},
            closing=_closing_events(db, orders) if "closing" in parts else {},
            logged=with_logged_payment(db, orders) if "closing" in parts else {},
            punch=punch,
            cards=punch_cards(db, punch, (str(o.customer_phone) for o in proved)),
            whatsapp_off=_whatsapp_off(db, orders)
            if "whatsapp_off" in parts
            else set(),
            confirmed=confirmed_by_a_person(db, orders)
            if "private" in parts
            else set(),
        )

    def pickup_address(self, order: ProductOrder) -> str | None:
        if not _picks_up(order):
            return None
        # MEH-4180: an order made at a pickup point is picked up there; a point
        # removed since leaves its text on the order.
        if order.pickup_location_id is not None:
            loc = self.points.get(order.pickup_location_id)
            if loc is not None and loc.producer_id != order.producer_id:
                loc = None  # another business's point is not hers to show
            # MEH-4186 pilot: the point by its name, as the buyer picked it and
            # the business sees it («צרכניית כרמל, חיפה»), not its city alone.
            # The street stays as public as the point is
            # (order_places.point_text).
            if loc is not None:
                return place_once(order_places.point_text(loc)) or None  # MEH-4467
        if order.place_label:
            return place_once(str(order.place_label))
        return _location_text(self.primary.get(order.producer_id))

    def pickup_note(self, order: ProductOrder) -> str | None:
        """MEH-3593: the same place as pickup_address, its note only if exact."""
        loc = self.pickup_row(order)
        if loc is None or loc.location_precision != "exact":
            return None
        note: str | None = loc.pickup_note  # type: ignore[assignment]
        return " ".join(note.split()) if note and note.strip() else None

    def pickup_row(self, order: ProductOrder) -> ProducerLocation | None:
        """The business's own row the order is picked up at, or None (a
        removed point's saved text names no row)."""
        if not _picks_up(order):
            return None
        loc = None
        if order.pickup_location_id is not None:
            loc = self.points.get(order.pickup_location_id)
            if loc is not None and loc.producer_id != order.producer_id:
                loc = None
        if loc is None and not order.place_label:
            loc = self.primary.get(order.producer_id)
        return loc

    def private_address(self, order: ProductOrder) -> str | None:
        """MEH-4467: a home business's address, once she confirmed herself."""
        return private_address(order, self.pickup_row(order), self.confirmed)

    def pickup_navigation_address(self, order: ProductOrder) -> str | None:
        return _location_text(self.pickup_navigation_place(order))

    def pickup_navigation_place(self, order: ProductOrder) -> ProducerLocation | None:
        """Route only to an agreed pickup's current published street.

        «confirmed» counts as well as «ready»: a business may hand an order
        over straight from «confirmed» (product_order_state.TRANSITIONS), so
        gating on «ready» alone would leave many buyers with no route at all.
        """
        if (
            order.fulfilment != "pickup"
            or order.status not in PRODUCT_ORDER_ACCEPTED_STATUSES
            or not is_business_row(self.producers.get(order.producer_id))
        ):
            return None
        if order.pickup_location_id is not None:
            loc = self.points.get(order.pickup_location_id)
            if loc is None or loc.kind not in order_places.ORDER_POINT_KINDS:
                return None
        elif not order.place_label:
            loc = self.primary.get(order.producer_id)
        else:
            return None  # saved text is not a verified route
        if (
            loc is None
            or loc.producer_id != order.producer_id
            or loc.location_precision != "exact"
            or not (loc.address or "").strip()
            or not (loc.city or "").strip()
        ):
            return None
        return loc

    def business_note(self, order: ProductOrder) -> str | None:
        if order.status not in _NOTE_TO_BUYER_STATUSES:
            return None
        return _note_of(self.closing.get(order.id))

    def cancelled_by_business(self, order: ProductOrder) -> bool:
        """The business (or an admin for it) cancelled, not the buyer."""
        event = self.closing.get(order.id)
        return bool(
            order.status == "cancelled"
            and event is not None
            and event.actor in ("business", "admin")
        )

    def punch_card(self, order: ProductOrder, now: datetime) -> dict[str, Any] | None:
        if order.source != "site" or not order.customer_phone:
            return None
        key = (order.producer_id, str(order.customer_phone))
        return buyer_card(self.punch.get(order.producer_id), self.cards.get(key), now)

    def lapsed_proposal(self, order: ProductOrder) -> bool:
        """Expired because the buyer did not answer the business's change."""
        event = self.closing.get(order.id)
        return bool(
            order.status == "expired"
            and event is not None
            and event.from_status == "change_proposed"
        )

    def view(self, order: ProductOrder) -> dict[str, Any]:
        producer = self.producers.get(order.producer_id)
        hours, seller_number, seller_address = self.settings.get(
            order.producer_id, (0, None, None)
        )
        cutoff = cutoff_for(order, hours)
        name = producer.name if producer is not None else None
        link = order_prepay_link(producer, order)  # MEH-4199
        usable = order.status in PRODUCT_ORDER_CODE_STATUSES
        now = utc_now()  # one reading: the button and its deadline agree
        common = _common(order)
        for item in common["items"]:  # MEH-2572: the owner's view keeps it
            item["name"] = public_item_name(producer, item["name"])
        return {
            **common,
            "items": _lines_with_storage(order, common["items"]),  # MEH-4866
            "producer_name": name or "",
            # MEH-4066: the row photo in «ההזמנות שלי» (same pick as the cards).
            "producer_image_url": first_image(producer.images)
            if producer is not None
            else None,
            "review_url": review_url(producer, order),
            "pickup_address": self.pickup_address(order),
            # MEH-3593: under the address on the order page, so a buyer
            # without an account (WhatsApp only) gets it too.
            "pickup_note": self.pickup_note(order),
            # MEH-4467: never in the customer MCP view (mcp_customer_orders).
            "pickup_private_address": self.private_address(order),
            "pickup_navigation_address": self.pickup_navigation_address(order),
            "phone_masked": mask_phone(str(order.customer_phone)),
            "pickup_code": order.pickup_code if usable else None,
            "can_cancel": buyer_can_cancel(order, cutoff, now),
            "cancel_until": cancel_until(order, cutoff, now),
            "business_note": self.business_note(order),
            "punch_card": self.punch_card(order, now),
            "lapsed_proposal": self.lapsed_proposal(order),
            # MEH-3180: what she may say about the order now, and what she said.
            "answer_options": answer_options(order, self.closing.get(order.id), now),
            "buyer_answer": standing_answer(order),
            # MEH-4867: the private thank-you, offered or already sent.
            "can_thank": can_thank(order),
            "thanked": order.thanked_at is not None,
            "can_ask_change": moved.can_ask(order, now),  # MEH-4467
            "change_request": moved.for_buyer(order),
            "cancelled_by_business": self.cancelled_by_business(order),
            # She answered the day-before reminder that she can't come.
            "cant_come": order.arrival_cant_at is not None,
            # MEH-4858: the board showed it while pending; never the time.
            "seen_by_business": order.seen_at is not None,
            # MEH-4467: what ran out and came off the order.
            "removed_items": ran_out(order),
            # Only here, where the phone was already proved: the code step must
            # not tell a stranger what a number answered us (users_me).
            "whatsapp_off": order.id in self.whatsapp_off,
            # MEH-4008: the seller's number, behind «פרטי המוכר» on the page.
            "seller_id_number": seller_number,
            "seller_address": seller_address,
            "seller_city": producer.city if producer is not None else None,
            "refund_note": cancelled_after_paying(
                order,
                producer.payment_info if producer else None,
                order.id in self.logged,
            ),
            "due_at_pickup_agorot": due_at_pickup(
                order,
                producer.payment_info if producer else None,
                order.id in self.logged,
            )
            if order.fulfilment == "pickup"
            else None,
            # MEH-4821: a deposit she paid is not asked for again. None once
            # the order is closed: then nothing here says what is still owed.
            "left_to_pay_agorot": left_agorot(order, self.logged.get(order.id, 0))
            if order.status in PRODUCT_ORDER_OPEN_STATUSES and not is_unpriced(order)
            else None,
            "prepay_link": link,  # MEH-4199
            "prepay_timing": prepay_timing(producer.payment_info)
            if link and producer
            else None,
        }


def _lines_with_storage(
    order: ProductOrder, lines: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """MEH-4866: once the order is in her hands, each line also carries its
    product's «אחסון ותוקף» as the owner wrote it today (read live, like the
    line photo). Before that, and for a line with no product or no text,
    nothing: the page shows the line only."""
    if order.status != "handed":
        return lines
    for line, row in zip(order.items, lines, strict=True):
        product = line.product if line.product_id is not None else None
        text = (getattr(product, "storage_info", None) or "").strip()
        row["storage_info"] = text or None
    return lines


def _producers(db: Session, ids: set[Any]) -> dict[Any, Producer]:
    if not ids:
        return {}
    return {p.id: p for p in db.query(Producer).filter(Producer.id.in_(ids))}


def _settings(
    db: Session, ids: set[Any]
) -> dict[Any, tuple[int, str | None, str | None]]:
    """REUSES: product_order_actions.cutoff_hours (0 without a row) and
    product_order_menu.seller_id_number (None when blank)."""
    if not ids:
        return {}
    rows = db.query(
        ProducerOrderSettings.producer_id,
        ProducerOrderSettings.cancel_cutoff_hours,
        ProducerOrderSettings.business_id_number,
        ProducerOrderSettings.seller_address,
    ).filter(ProducerOrderSettings.producer_id.in_(ids))
    return {
        pid: (int(cutoff), str(num) if num else None, str(where) if where else None)
        for pid, cutoff, num, where in rows
    }


def _primaries(db: Session, ids: set[Any]) -> dict[Any, ProducerLocation]:
    if not ids:
        return {}
    rows = (
        db.query(ProducerLocation)
        .filter(
            ProducerLocation.producer_id.in_(ids),
            ProducerLocation.is_primary.is_(True),
        )
        # Deterministic if a business ever ends up with two primary rows:
        # the oldest one wins.
        .order_by(ProducerLocation.created_at, ProducerLocation.id)
    )
    out: dict[Any, ProducerLocation] = {}
    for loc in rows:
        out.setdefault(loc.producer_id, loc)
    return out


def _points(db: Session, orders: Sequence[ProductOrder]) -> dict[Any, ProducerLocation]:
    ids = {
        o.pickup_location_id
        for o in orders
        if _picks_up(o) and o.pickup_location_id is not None
    }
    if not ids:
        return {}
    return {
        loc.id: loc
        for loc in db.query(ProducerLocation).filter(ProducerLocation.id.in_(ids))
    }


def _closing_events(
    db: Session, orders: Sequence[ProductOrder]
) -> dict[Any, ProductOrderEvent]:
    closed = (*_NOTE_TO_BUYER_STATUSES, "expired")
    want = {o.id: o.status for o in orders if o.status in closed}
    if not want:
        return {}
    rows = (
        db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id.in_(want),
            ProductOrderEvent.to_status.in_(closed),
        )
        .order_by(ProductOrderEvent.created_at.desc())
    )
    out: dict[Any, ProductOrderEvent] = {}
    for ev in rows:
        if ev.to_status == want[ev.order_id]:
            out.setdefault(ev.order_id, ev)  # newest first
    return out


def _whatsapp_off(db: Session, orders: Sequence[ProductOrder]) -> set[Any]:
    """Open orders from the site whose number opted out: no WhatsApp about them
    will come. The site sends nothing about an order the business added."""
    phone_of = {
        o.id: str(o.customer_phone)
        for o in orders
        if o.status in PRODUCT_ORDER_OPEN_STATUSES
        and o.source == "site"
        and o.customer_phone
    }
    if not phone_of:
        return set()
    off = opted_out_phones(db, phone_of.values())
    return {order_id for order_id, phone in phone_of.items() if phone in off}


def buyer_views(db: Session, orders: Sequence[ProductOrder]) -> list[dict[str, Any]]:
    """MEH-4126: buyer_view for a list, in a fixed number of queries. Load the
    orders with BUYER_VIEW_LOADS, or each one still reads its lines alone."""
    facts = _BuyerFacts.load(db, orders)
    return [facts.view(order) for order in orders]


def buyer_view(db: Session, order: ProductOrder) -> dict[str, Any]:
    return buyer_views(db, [order])[0]


def business_view(  # noqa: PLR0913 — a list prefetches counts and payments once for all orders
    db: Session,
    order: ProductOrder,
    only: dict[str, str] | None = None,
    *,
    counts: dict[str, int] | None = None,
    no_shows: dict[str, int] | None = None,
    payments: dict[str, list[dict[str, Any]]] | None = None,
    punch: dict[str, dict[str, Any] | None] | None = None,
    not_reached: set[Any] | None = None,
    owner: bool = False,
) -> dict[str, Any]:
    """The owner's view. `only` is order_places.only_places for the order's
    business, `counts` product_order_customers.customer_order_counts,
    `payments` product_order_payments.payments_by_order and `not_reached`
    product_order_reach.buyers_not_reached; a list passes them once for all
    its orders. `owner` is the business owner herself:
    only she gets `margin`, never her order staff (MEH-3962)."""
    if only is None:
        only = order_places.only_places(db, order.producer)
    if counts is None:
        counts = customer_order_counts(
            db, order.producer_id, [str(order.customer_phone)]
        )
    if no_shows is None:
        no_shows = customer_no_show_counts(
            db, order.producer_id, [str(order.customer_phone)]
        )
    if payments is None:
        payments = payments_by_order(db, [order.id])
    if punch is None:
        punch = owner_cards(db, order.producer_id, [str(order.customer_phone)])
    if not_reached is None:
        not_reached = buyers_not_reached(db, [order], utc_now())
    logged = payments.get(str(order.id), [])
    paid = sum(p["amount_agorot"] for p in logged)
    return {
        **_common(order),
        # MEH-4205: not the business's one place of that kind, so the order
        # card and the day sheet name a place only when it tells orders apart.
        "place_label": (
            None
            if order.place_label == only.get(str(order.fulfilment))
            else order.place_label
        ),
        "customer_phone": order.customer_phone,
        "delivery_address": order.delivery_address,
        "gift": gift_view(order),  # MEH-4876
        "runs_out": order.runs_out,  # MEH-4875
        "change_request": moved.for_business(order),  # MEH-4467
        "age_declared": order.age_declared,
        "has_estimate": any(line.price_is_estimate for line in order.items),
        # MEH-4038: here and nowhere in _common / buyer_view — the buyer never
        # sees the business's private note.
        "owner_note": order.owner_note,
        # MEH-3962; the buyer's view omits both
        "paid_at": _aware(order.paid_at),  # type: ignore[arg-type]
        # Sapir 15/12: the buyer confirmed from the day-before WhatsApp.
        "arrival_confirmed_at": _aware(order.arrival_confirmed_at),  # type: ignore[arg-type]
        # Sapir 16/12: a reminder with the buttons went out (the card says
        # «עוד לא ענו» until a tap), and the buyer tapped «לא מסתדר לי».
        "arrival_asked_at": _aware(order.arrival_asked_at),  # type: ignore[arg-type]
        "arrival_cant_at": _aware(order.arrival_cant_at),  # type: ignore[arg-type]
        # MEH-3180: only this one answer; «not received» and «paid more» are
        # for the admin, and the page tells the buyer so.
        "buyer_says_came": contests_no_show(order),
        "thanked_at": _aware(order.thanked_at),  # type: ignore[arg-type]  # MEH-4867
        "buyer_not_reached": order.id in not_reached,
        "owed": is_owed(order),
        # MEH-4200: "owner" = the business added it itself (phone, WhatsApp).
        "source": order.source,
        # MEH-2109: the AI app a buyer sent it from (Claude, ChatGPT…), so the
        # board says so. Stored since the customer MCP shipped, shown nowhere
        # until the staging run of 13/12.
        "via_app": order.via_app,
        # Refs MEH-3962: her orders with this business, this one included; the
        # card tags a repeat customer. 0 when the phone was erased.
        "customer_orders": counts.get(str(order.customer_phone), 0),
        # MEH-4769: her «לא הגיעו» with this business in the last year, the same
        # number the customers list shows. The buyer never sees it.
        "customer_no_shows": no_shows.get(str(order.customer_phone), 0),
        # «כרטיסייה ללקוחות»: her card here, and which order to mark when the
        # gift is handed over.
        "punch_card": punch.get(str(order.customer_phone)),
        "punch_gift_at": _aware(order.punch_gift_at),  # type: ignore[arg-type]
        # MEH-3962: the business's payment log (a deposit, the balance).
        "payments": logged,
        "paid_agorot": paid,
        "left_to_pay_agorot": left_agorot(order, paid),
        "margin": order_margin(order) if owner else None,  # MEH-3962: «נשאר לכם»
        # MEH-4572 chunk E: a decline may mark the menu «אזל»; the menu is the
        # owner's, so a staff view does not offer it.
        "can_mark_sold_out": owner,
    }
