"""
Module:   customer_questions
Purpose:  The questions customers usually ask a business of a given category
          (is it kosher, what does it cost, how do I pay, allergens,
          ingredients, storage), and which of them this business's page does
          not answer yet. One answer on the page answers every customer.
Touches:  Reads a Producer and its loaded categories / products. Writes the
          transient `customer_questions_missing` that ProducerOwnerOut
          serializes. Two queries of its own, each only when its answer is
          still missing: the order hours, when a pickup point says no day
          itself, and the owner's questions and answers (MEH-3506), when the
          caller did not attach them.
Does NOT: ask about anything the page cannot answer in a field we have
          (sourdough, free-range, goat milk live only in the description, so
          they are left out until they have a field). Does not store a
          dismissal: «לא רלוונטי לנו» on the kosher question is kept in the
          owner's browser (frontend/components/CustomerQuestions.jsx).
Related:  frontend/components/CustomerQuestions.jsx (the dashboard list) ·
          backend/app/services/freshness_month_numbers.py (the monthly email
          line) · project files ai-visibility/questions-by-category.md (the
          research: Google / Etsy / Yelp ask by category).
History:  MEH-4463, 08/12/2026 (Sapir: «מאשרת את ההמלצה תעשה את הכל»);
          15/12/2026 upgrades (Sapir 8-9/12, Booking-style): the questions
          that decide a filter come first, the card counts «X מתוך Y» from
          `customer_questions_asked`, and «בלי תעודת כשרות» answers kosher.
          20/12/2026: «יש משהו טבעוני או צמחוני?» (Sapir, from the questions
          people ask under food posts on Facebook).
          22/12/2026: delivery days and pickup days (Sapir: a reminder to
          owners to fill them; 28 of the 34 live businesses state no day, and
          the day filter can only match a day that is written).
          23/12/2026: an answer she wrote under «שאלות ותשובות» counts too
          (MEH-3506, Sapir: connect the two), where words are the answer.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Callable, Iterable

from sqlalchemy import inspect as sa_inspect

from app.delivery_promises import offer_free_from
from app.services.dietary_scope_conflict import NON_VEGETARIAN_CATEGORY_SLUGS
from app.services.store_condition import visits_by_arrangement

# Categories whose products are not eaten: no kosher, allergen or storage
# question there.
NON_FOOD = frozenset({"care", "cosmetics", "candles"})
# Food that is never vegetarian: no vegan question there. One list with the
# check that refuses «all vegetarian» for such a business.
NON_VEGETARIAN_FOOD = NON_VEGETARIAN_CATEGORY_SLUGS


@dataclass(frozen=True)
class Question:
    id: str
    # None = every category; otherwise the slugs it applies to.
    categories: frozenset[str] | None
    # True when the question is about products, so a business with none is
    # never asked it (a workshop host, T8).
    needs_products: bool


def _product_list(producer: Any) -> list[Any]:
    return list(getattr(producer, "products", None) or [])


def _has_price(product: Any) -> bool:
    if getattr(product, "price_min", None) is not None:
        return True
    if (getattr(product, "price_range", None) or "").strip():
        return True
    return any(
        getattr(v, "price_agorot", None) is not None
        for v in getattr(product, "variants", None) or []
    )


def _answered_kosher(p: Any) -> bool:
    """Verified kashrut, or a kashrut certificate sent and waiting (the
    owner's one way to answer: KashrutCard). A pending one counts: she has
    answered, and asking again while the team checks it would ask twice. Certificate badges for organic
    or olive oil ride the same table and do not count."""
    from app.services.kashrut_status import kashrut_current
    from app.kashrut_supervisors import ALL_SUPERVISOR_CODES
    from app.services.trust_tier import CERT_BADGE_CODES
    from app.utils.clock import israel_today

    verified_at = getattr(p, "kashrut_verified_at", None)
    if kashrut_current(verified_at, getattr(p, "kashrut_expires_at", None)):
        return True
    # MEH-2572: a lapsed certificate's approved request answers nothing; only
    # a new one that waits does.
    answering = ("pending",) if verified_at else ("pending", "approved")
    # MEH-4476: «בלי תעודת כשרות» is her answer too; asking again after it
    # would ask twice.
    if getattr(p, "kashrut_none_declared_at", None):
        return True
    # MEH-4467: naming who supervises answers it too, until that document ends.
    today = israel_today()
    return any(
        getattr(r, "status", None) in answering
        and getattr(r, "badge_code", None) not in CERT_BADGE_CODES
        and not (
            getattr(r, "badge_code", None) in ALL_SUPERVISOR_CODES
            and (getattr(r, "expires_on", None) or today) < today
        )
        for r in getattr(p, "kashrut_requests", None) or []
    )


# The page shows «טבעוני» / «צמחוני» for a business that says some or all of
# what it sells is, and the site's vegan / vegetarian filters read the
# product flags (producers.py ?vegetarian, producer_queries.has_vegan_products).
_DIET_SCOPE_ANSWERS = frozenset({"some", "all"})


def _answered_vegan(p: Any) -> bool:
    """«יש משהו טבעוני או צמחוני?» is answered by the business-wide scope
    (TagsCard, «חלק» or «הכול») or by one product marked vegan or
    vegetarian. There is no «none» value: a business with nothing vegan
    hides the question with «לא רלוונטי לעסק שלנו»."""
    if getattr(p, "vegan_scope", None) in _DIET_SCOPE_ANSWERS:
        return True
    if getattr(p, "vegetarian_scope", None) in _DIET_SCOPE_ANSWERS:
        return True
    return any(
        getattr(x, "is_vegan", False) or getattr(x, "is_vegetarian", False)
        for x in _product_list(p)
    )


def _answered_prices(p: Any) -> bool:
    return all(_has_price(x) for x in _product_list(p))


def _answered_delivery_fee(p: Any) -> bool:
    if (
        getattr(p, "delivery_fee", None) is not None
        or getattr(p, "free_delivery_above", None) is not None
        or offer_free_from(getattr(p, "active_offer", None)) is not None
    ):
        return True
    zones = getattr(p, "delivery_zones", None) or []
    if any(isinstance(z, dict) and z.get("delivery_fee") is not None for z in zones):
        return True
    # A fee or threshold set per city shows on the page as well.
    return any(
        getattr(a, "delivery_fee", None) is not None
        or getattr(a, "free_delivery_above", None) is not None
        for a in getattr(p, "delivery_areas", None) or []
    )


def _area_says_when(area: Any) -> bool:
    """The city states its weekdays, or how many days a delivery takes (the
    page shows either: DeliveryBlock.jsx)."""
    return bool(
        getattr(area, "delivery_days", None)
        or getattr(area, "delivery_day", None)
        or getattr(area, "delivery_days_max", None) is not None
    )


def _answered_delivery_day(p: Any) -> bool:
    # The business-wide delivery time is on the page for every city.
    if getattr(p, "delivery_days_max", None) is not None:
        return True
    # Every city, as prices are every product: a city with no day is missing
    # from the day filter even when the next city has one.
    silent = [
        a for a in getattr(p, "delivery_areas", None) or [] if not _area_says_when(a)
    ]
    return not silent or _order_hours_say_when(p, silent)


def _order_hours_say_when(p: Any, areas: list[Any]) -> bool:
    """MEH-4821: with site orders on, the page shows such a city on the days of
    the shared delivery hours (producer_detail._delivery_days_from_order_hours)."""
    from app.services.order_places import delivery_hour_days
    from app.services.product_order_menu import takes_site_orders

    session = getattr(sa_inspect(p, raiseerr=False), "session", None)
    if session is None or not takes_site_orders(session, p):
        return False
    hours = delivery_hour_days(session, p.id)
    return all(hours.days_for(a) for a in areas)


def _pickup_points(p: Any) -> list[Any]:
    """Pickup points only. A branch is asked for its opening hours by the
    checklist's own «שעות» step (ProfileCompletenessCard.jsx)."""
    return [
        loc
        for loc in getattr(p, "locations", None) or []
        if getattr(loc, "kind", None) == "pickup"
    ]


def _order_hour_days(p: Any) -> dict[Any, list[str]]:
    """The days the page shows for a point from the order hours, which are
    never written on the point itself (producer_detail._days_from_order_hours)."""
    from app.services.order_places import point_days

    session = getattr(sa_inspect(p, raiseerr=False), "session", None)
    return point_days(session, p.id) if session is not None else {}


def _answered_pickup_day(p: Any) -> bool:
    silent = [
        loc
        for loc in _pickup_points(p)
        if not getattr(loc, "pickup_days", None)
        and not (getattr(loc, "opening_hours", None) or "").strip()
    ]
    if not silent:
        return True
    from_orders = _order_hour_days(p)
    return all(from_orders.get(getattr(loc, "id", None)) for loc in silent)


def _answered_payment(p: Any) -> bool:
    info = getattr(p, "payment_info", None) or {}
    return any(bool(v) for v in info.values()) if isinstance(info, dict) else False


def _allergens_declared(product: Any) -> bool:
    """The page's own rule (frontend/lib/allergens.js allergensDeclared):
    «מכיל», «עלול להכיל» or «אין», with only known codes counting."""
    from app.allergens import ALLERGEN_CODES

    def known(codes: Any) -> bool:
        return any(c in ALLERGEN_CODES for c in codes or [])

    return (
        known(getattr(product, "allergens", None))
        or known(getattr(product, "may_contain", None))
        or bool(getattr(product, "no_allergens", False))
    )


def _answered_allergens(p: Any) -> bool:
    return all(_allergens_declared(x) for x in _product_list(p))


def _answered_ingredients(p: Any) -> bool:
    return all(
        (getattr(x, "ingredients", None) or "").strip() for x in _product_list(p)
    )


def _answered_storage(p: Any) -> bool:
    return all(
        (getattr(x, "storage_info", None) or "").strip() for x in _product_list(p)
    )


# Order = importance: the first unanswered ones are shown first. The two
# that put the business in a site filter come first (kosher: «כשרות מאומתת» /
# «בלי תעודת כשרות»; allergens: «ללא גלוטן»), then prices, which the AI
# ordering tools quote (Sapir 8/12: filter and AI questions first).
QUESTIONS: tuple[Question, ...] = (
    Question("kosher", None, False),
    Question(
        "allergens",
        frozenset(
            {"bread", "cakes-desserts", "chocolate", "prepared", "cooked-to-order"}
        ),
        True,
    ),
    # 20/12 (Sapir, from the questions under food posts: kosher, vegan,
    # delivery, location, hours). Hours, location and delivery are already
    # the «לשפר את העמוד» checklist's own steps; vegan had no place.
    Question("vegan", None, True),
    # 22/12: the day filter («יום משלוח») reads these two.
    Question("delivery_day", None, False),
    Question("pickup_day", None, False),
    Question("prices", None, True),
    # «כמה עולה משלוח» was a real Google query to the site (GSC, 8/12).
    Question("delivery_fee", None, False),
    Question("payment", None, False),
    Question(
        "ingredients",
        frozenset({"cosmetics", "care", "prepared", "ferments", "chocolate"}),
        True,
    ),
    Question(
        "storage",
        frozenset({"dairy", "ferments", "prepared", "cooked-to-order", "meat", "fish"}),
        True,
    ),
)

QUESTION_IDS: tuple[str, ...] = tuple(q.id for q in QUESTIONS)

_ANSWERED: dict[str, Callable[[Any], bool]] = {
    "kosher": _answered_kosher,
    "prices": _answered_prices,
    "delivery_fee": _answered_delivery_fee,
    "delivery_day": _answered_delivery_day,
    "pickup_day": _answered_pickup_day,
    "payment": _answered_payment,
    "allergens": _answered_allergens,
    "vegan": _answered_vegan,
    "ingredients": _answered_ingredients,
    "storage": _answered_storage,
}


# The question as the customer asks it. The same words as he.json
# dashboard.producer.questions.items.<id>.q, and for payment the business
# page's own chip whatsapp.question_chips.payment_q
# (tests/test_meh4463_customer_questions.py holds them equal).
QUESTION_TEXT_HE: dict[str, str] = {
    "kosher": "זה כשר?",
    "prices": "כמה זה עולה?",
    "delivery_fee": "כמה עולה משלוח?",
    "delivery_day": "באילו ימים יש משלוחים?",
    "pickup_day": "מתי אפשר לבוא לאסוף?",
    "payment": "איך משלמים?",
    "allergens": "יש בזה גלוטן או אגוזים?",
    "vegan": "יש משהו טבעוני או צמחוני?",
    "ingredients": "ממה זה עשוי?",
    "storage": "איך מאחסנים, ועד מתי זה טוב?",
}

# Kosher is left out of the email: a business with no kashrut certificate
# can only answer it with «לא רלוונטי לעסק שלנו», a tap in the dashboard, and
# an email cannot offer that tap. A question the owner marked «לא רלוונטי» is
# already out of missing_questions.
EMAIL_SKIP = frozenset({"kosher"})


def email_question(producer: Any) -> str | None:
    """The one question the monthly email names, or None."""
    for qid in missing_questions(producer):
        if qid not in EMAIL_SKIP:
            return QUESTION_TEXT_HE[qid]
    return None


def hint_key(question_id: str) -> str:
    """The key a dismissed question is stored under in Producer.dismissed_hints."""
    return f"question:{question_id}"


def _category_slugs(producer: Any) -> set[str]:
    slugs = (
        getattr(c, "slug", None) for c in getattr(producer, "categories", None) or []
    )
    return {s for s in slugs if isinstance(s, str)}


def _asks_delivery_fee(p: Any, _slugs: set[str]) -> bool:
    return bool(getattr(p, "offers_delivery", False))


def _asks_delivery_day(p: Any, _slugs: set[str]) -> bool:
    # The day is written on a city, so a business with no cities listed
    # (nationwide parcels, or areas not filled yet) has nowhere to say it.
    return bool(
        getattr(p, "offers_delivery", False) and getattr(p, "delivery_areas", None)
    )


def _asks_pickup_day(p: Any, _slugs: set[str]) -> bool:
    # «בתיאום מראש» is her answer already (MEH-2447).
    return bool(_pickup_points(p)) and not visits_by_arrangement(p)


def _asks_kosher(_p: Any, slugs: set[str]) -> bool:
    # Asked only when at least one category is food.
    return bool(slugs - NON_FOOD)


def _asks_vegan(_p: Any, slugs: set[str]) -> bool:
    # Food other than meat or fish (a dairy, an egg farm or honey can still
    # be vegetarian).
    return bool(slugs - NON_FOOD - NON_VEGETARIAN_FOOD)


# A question with a rule of its own; the others go by Question.categories.
_APPLIES: dict[str, Callable[[Any, set[str]], bool]] = {
    "delivery_fee": _asks_delivery_fee,
    "delivery_day": _asks_delivery_day,
    "pickup_day": _asks_pickup_day,
    "kosher": _asks_kosher,
    "vegan": _asks_vegan,
}


def _applies(
    q: Question, producer: Any, slugs: Iterable[str], has_products: bool
) -> bool:
    slugs = set(slugs)
    if q.needs_products and not has_products:
        return False
    own_rule = _APPLIES.get(q.id)
    if own_rule is not None:
        return own_rule(producer, slugs)
    return q.categories is None or bool(slugs & q.categories)


def asked_questions(producer: Any) -> list[str]:
    """Every question customers ask a business like this one, answered or
    not, most important first: the «Y» of the card's «X מתוך Y». A question
    the owner marked «לא רלוונטי» is left out, as in missing_questions.
    An organizer sells nothing, so it is asked nothing."""
    if getattr(producer, "kind", "producer") == "organizer":
        return []
    slugs = _category_slugs(producer)
    has_products = bool(_product_list(producer))
    dismissed = set(getattr(producer, "dismissed_hints", None) or [])
    return [
        q.id
        for q in QUESTIONS
        if hint_key(q.id) not in dismissed
        and _applies(q, producer, slugs, has_products)
    ]


# MEH-3506: questions her own words can answer, and how such a question reads.
# Only these three: the others feed a filter, the cart or the kashrut badge,
# which read the field and never a sentence, so for them the field stays asked.
# Matched on the question alone; a wording missed here only keeps the tip shown.
_WRITTEN: dict[str, re.Pattern[str]] = {
    "payment": re.compile(
        # A fee, a cancellation or a refund is another question.
        r"^(?!.*(?:ביטול|לבטל|תוספת|החזר)).*"
        r"(?:משלמ|לשלם|תשלום|אשראי|מזומן|פייבוקס|(?<!\w)ב?ביט(?!\w))",
        re.DOTALL,
    ),
    "ingredients": re.compile(r"רכיבים|ממה (?:\w+ ){0,2}עשוי"),
    "storage": re.compile(
        # «הכשרות נשמרת?», «ההזמנה נשמרת לי?»: kept, but not on a shelf.
        r"^(?!.*(?:כשרות|הזמנ)).*"
        r"(?:לאחסן|מאחסנ|אחסון|נשמר|כמה זמן (?:\w+ )?מחזיק"
        # «שומרים על טריות», «לשמור לי שתי חלות»: not how to store it.
        r"|(?:איך|איפה|כמה זמן) (?:\w+ ){0,2}(?:שומרים|לשמור)(?! (?:על|לי|מקום)(?!\w)))",
        re.DOTALL,
    ),
}


def _own_questions(producer: Any) -> list[str]:
    """The questions she answered under «שאלות ותשובות»."""
    attached = getattr(producer, "faqs", None)
    if attached is not None:
        return [f.question for f in attached]
    from app.models.producer_faqs import ProducerFaq

    session = getattr(sa_inspect(producer, raiseerr=False), "session", None)
    if session is None:
        return []
    rows = session.query(ProducerFaq.question).filter(
        ProducerFaq.producer_id == producer.id
    )
    return [question for (question,) in rows]


def missing_questions(producer: Any) -> list[str]:
    """Question ids this page does not answer yet, most important first."""
    missing = [qid for qid in asked_questions(producer) if not _ANSWERED[qid](producer)]
    if not any(qid in _WRITTEN for qid in missing):
        return missing
    own = _own_questions(producer)
    return [
        qid
        for qid in missing
        if qid not in _WRITTEN or not any(_WRITTEN[qid].search(q) for q in own)
    ]


def attach_customer_questions(producer: Any) -> None:
    """Set the transient `customer_questions_missing` and
    `customer_questions_asked` read by ProducerOwnerOut."""
    producer.customer_questions_asked = asked_questions(producer)
    producer.customer_questions_missing = missing_questions(producer)
