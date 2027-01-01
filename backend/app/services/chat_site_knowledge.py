"""
Module:   chat_site_knowledge
Purpose:  What the site says about itself, in one place for two readers: the
          site assistant's prompt (the *_section functions) and the public MCP
          tool get_site_info. The tools a business gets, the questions and
          answers of /help and /help/cancel, the price page and the guides. A
          new tool, a corrected answer or a new price reaches both by itself.
Touches:  reads app/data/chat_*.json (no DB, no network).
Does NOT: own the lists or their words: frontend/lib/business-features.js,
          lib/help-topics.js and messages/he.json do. The files are generated
          by frontend/lib/chat-knowledge.js and chat-faq.js, and
          their tests (ChatKnowledgeSync, ChatFaqSync) fail when one is stale.
          Only chat_answers.json is written by hand.
Related:  app/routers/chat.py (`_base_system_prompt`) · app/site_pages.py ·
          app/pricing.py (every number of `price_lines`) · mcp_protocol.py
          (lists the tool).
History:  20/11 — Sapir: «why join» answered from a fixed text that missed
          tools added since. MEH-4821 (Sapir 01/01/2027): the assistant says the
          prices; before, it was told never to name one. The same day: one
          source for the page, the assistant and the MCP.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from functools import cache
from pathlib import Path
from typing import Any

from app.constants import UNPAID_SETTLE_DAYS
from app.market import MARKET
from app.pricing import SUBSCRIPTION_BLOCKERS, PriceList, current_price_list
from app.services.mcp_directory import ToolInputError, site_url
from app.utils.money import shekels_text

_DATA = Path(__file__).resolve().parent.parent / "data"


@cache
def _load(name: str) -> dict[str, Any]:
    with (_DATA / name).open(encoding="utf-8") as fh:
        data: dict[str, Any] = json.load(fh)
    return data


def business_tools_section(flag_on: Callable[[str], bool]) -> str:
    """One line per group. A tool behind a switch (`flag`) is listed only
    while `flag_on(flag)` says the visitor can reach it."""
    lines = []
    for group in _load("chat_business_features.json")["groups"]:
        labels = [
            i["label"] for i in group["items"] if "flag" not in i or flag_on(i["flag"])
        ]
        if labels:
            lines.append(f"{group['label']}: " + "; ".join(labels) + ".")
    return (
        "**הכלים שבית עסק מקבל באתר**\n"
        "זו הרשימה המלאה והמעודכנת של הכלים, כפי שהיא מופיעה בעמוד /join. "
        "כשבית עסק שואל מה הוא מקבל או למה כדאי לו להצטרף, עני לפי הרשימה "
        "הזאת: בחרי את הכלים שהכי מתאימים לשאלה, אל תוסיפי כלים שאינם "
        "ברשימה, והפני לעמוד /join לרשימה המלאה. כל הכלים חינם בתקופת ההשקה.\n"
        + "\n".join(lines)
    )


def faq_section(flag_on: Callable[[str], bool]) -> str:
    """The help page's questions and answers, word for word. One behind a
    switch (`flag`) is left out while the visitor cannot reach the feature."""
    lines = [
        f"{i['q']} {i['a']}" + (f" ({i['path']})" if "path" in i else "")
        for i in _load("chat_faq.json")["items"]
        if "flag" not in i or flag_on(i["flag"])
    ]
    return (
        "**שאלות ותשובות מעמוד העזרה**\n"
        "אלה התשובות שכתובות באתר. כששואלים על אחד הנושאים האלה, עני לפי "
        "התשובה שכתובה כאן ואל תוסיפי עליה. «שלכם» ו«החנות שלכם» פונות לבית "
        "עסק. בתשובה שמזכירה את «העמוד הזה» או קישור, כתבי במקום זה את "
        "הכתובת שבסוגריים, או תני רק את התשובה אם אין כתובת.\n" + "\n".join(lines)
    )


def answers_section() -> str:
    """Answers the site has no page for, so they are written by hand, once, in
    app/data/chat_answers.json. One the help page already gives does not go
    there: it would say the same thing twice, and only one would be corrected."""
    items = _load("chat_answers.json")["items"]
    return "**עוד נושאים שגולשים שואלים**\n" + "\n".join(
        f"- **{i['q']}** {i['a']}" for i in items
    )


def price_lines(
    prices: PriceList, *, bags_on: bool, subscription_sold: bool
) -> list[str]:
    """The price page's own sentences with the numbers of the list in force,
    then the rules of the business terms that the page leaves out."""
    values = {
        # The launch is free; the price page types the same 0 (lib/pricing.js).
        "nowFee": "0",
        "monthly": shekels_text(prices.subscription_monthly_agorot),
        "yearly": shekels_text(prices.subscription_yearly_agorot),
        "percent": f"{prices.paid_booking_percent:g}",
        "subPercent": f"{prices.subscriber_booking_percent:g}",
        "bagFee": shekels_text(prices.rescue_bag_fee_agorot),
        "subBagFee": shekels_text(prices.subscriber_bag_fee_agorot),
        "threshold": shekels_text(prices.threshold_paid_bookings_agorot),
        "minCharge": shekels_text(prices.min_charge_agorot),
        "noticeDays": str(prices.notice_days),
        "earlyMonths": str(prices.launch_joiner_months),
        "trialDays": str(prices.trial_days),
        "disputeDays": str(prices.dispute_days),
        "priceChangeDays": str(prices.price_change_notice_days),
        "unpaidDays": str(UNPAID_SETTLE_DAYS),
    }
    lines = [
        str(line["with_bags"] if bags_on and "with_bags" in line else line["text"])
        for line in _load("chat_prices.json")["lines"]
        if "flag" not in line or bags_on
    ]
    # A name the page adds and nobody fills here raises: no «{x}» goes out.
    filled = [line.format_map(values) for line in lines]
    threshold, min_charge = (
        f"{values[k]} {MARKET.currency_symbol}" for k in ("threshold", "minCharge")
    )
    filled += [
        # The page shows this by its layout: one road for who joins now, one
        # for who joins later (docs/PRICING.md «מצטרפי השקה», «תקופת ניסיון»).
        f"{prices.launch_joiner_months} חודשי התשלום הראשונים ב-{values['subPercent']}% הם רק למי שמצטרף עכשיו, בתקופת ההשקה. מי שמצטרף אחריה מקבל {prices.trial_days} ימים בלי עמלה, ואז משלם את המחיר הרגיל.",
        f"חיוב נמוך מ-{min_charge} לא נגבה באותו חודש, ועובר לחודש הבא. בית עסק שעזב לפני שהסכום הגיע לשם לא משלם אותו.",
    ]
    if not subscription_sold:
        filled.append("אי אפשר עדיין לקנות מנוי: הוא עוד לא נפתח.")
    if bags_on:
        filled.append(
            f"על סל הפתעה יש עמלה רק אם ההזמנות שנספרו לפני הסל באותו חודש כבר הגיעו ל-{threshold}. סל שבעצמו מעביר את הסכום מעל {threshold} לא משלם עמלה."
        )
    return filled


def price_section(prices: PriceList, *, bags_on: bool, subscription_sold: bool) -> str:
    """What a business pays, for the prompt. The model is told not to work out
    a sum: a wrong one is a promise the site did not make."""
    lines = price_lines(prices, bags_on=bags_on, subscription_sold=subscription_sold)
    return (
        "**כמה עולה לבית עסק להיות באתר?**\n"
        "אלה המחירים שבתוקף היום, במילים של המחירון. «אתם» ו«שלכם» פונות לבית "
        "העסק. אמרי רק מספרים שכתובים כאן, והפני למחירון המלא בעמוד "
        "/join/pricing. אל תחשבי סכום לבית עסק מסוים, למשל כמה ישלם על "
        "הזמנות בסכום שכתב: תני את הכללים, והפני למחירון.\n"
        + "\n".join(f"- {line}" for line in lines)
    )


# ---------- the same facts for outside assistants (public MCP) ----------

# Which questions each topic answers, by the part of the id before the dot.
_QUESTIONS: dict[str, frozenset[str]] = {
    "customer_questions": frozenset({"shoppers", "cancel"}),
    "activity_questions": frozenset({"groupBuys", "rescue", "events", "experiences"}),
    "business_questions": frozenset({"business"}),
}
# chat_answers.json says who asks; the FAQ says it in the id.
_WRITTEN_FOR = {
    "shoppers": "customer_questions",
    "activity": "activity_questions",
    "business": "business_questions",
}
TOPICS = ("business_prices", "business_guides", *_QUESTIONS)

SITE_INFO_TOOL: dict[str, Any] = {
    "name": "get_site_info",
    "title": "How Mehamakor works",
    "description": (
        "What Mehamakor itself says about how it works, in Hebrew. topic: customer_questions (ordering, paying, delivery, reviews, "
        "cancelling), activity_questions (group buys, events, experiences), "
        "business_questions (joining, licence, customers, leaving), business_prices "
        "(what a business pays: the price list in force today) or business_guides (the "
        "list of guides for business owners; pass guide to read one). 'You' in the "
        "business topics is the business owner. Prices are rules: give them and the "
        "url, and do not work out what one business would pay. For one business's own "
        "delivery, hours or products use get_business."
    ),
    "inputSchema": {
        "type": "object",
        "properties": {
            "topic": {"type": "string", "enum": list(TOPICS)},
            "guide": {
                "type": "string",
                "maxLength": 50,
                "description": "With business_guides: the key of one guide from the list.",
            },
        },
        "required": ["topic"],
        "additionalProperties": False,
    },
    "annotations": {
        "readOnlyHint": True,
        "destructiveHint": False,
        "openWorldHint": False,
        "idempotentHint": True,
    },
}

# A page's path inside a sentence («בעמוד /events»): an outside assistant needs
# the address. Not a slash between words («Google/Apple») or inside a URL.
_PATH = re.compile(r"(?<![\w./:])/[a-z][\w-]*(?:/[a-z][\w-]*)*", re.ASCII)


def _with_urls(text: str) -> str:
    return _PATH.sub(lambda m: site_url(m.group(0)), text)


def _bags_open() -> bool:
    """Can a visitor reach surprise bags today: the same answer as the chat's."""
    from app.services.rescue_reads import rescue_bags_enabled, rescue_cities

    return rescue_bags_enabled() and bool(rescue_cities())


def _questions(topic: str, bags_on: bool) -> list[dict[str, str]]:
    written = [
        {"question": i["q"], "answer": _with_urls(i["a"])}
        for i in _load("chat_answers.json")["items"]
        if _WRITTEN_FOR[i["who"]] == topic
    ]
    faq = [
        {"question": i["q"], "answer": _with_urls(i["a"])}
        | ({"url": site_url(i["path"])} if "path" in i else {})
        for i in _load("chat_faq.json")["items"]
        if i["id"].split(".")[0] in _QUESTIONS[topic] and ("flag" not in i or bags_on)
    ]
    return written + faq


def site_info(_db: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """The handler of get_site_info. `topic` was checked by the schema."""
    topic, key = arguments["topic"], arguments.get("guide")
    if key is not None and topic != "business_guides":
        raise ToolInputError("guide goes only with topic business_guides.")
    bags_on = _bags_open()
    if topic == "business_prices":
        lines = price_lines(
            current_price_list(),
            bags_on=bags_on,
            subscription_sold=not SUBSCRIPTION_BLOCKERS,
        )
        return {"topic": topic, "url": site_url("/join/pricing"), "prices": lines}
    if topic in _QUESTIONS:
        return {
            "topic": topic,
            "url": site_url("/help"),
            "questions": _questions(topic, bags_on),
        }
    guides = {
        g["key"]: g
        for g in _load("chat_guides.json")["guides"]
        if "flag" not in g or bags_on
    }
    if key is None:
        listed = [
            {"key": k, "title": g["title"], "url": site_url(g["path"])}
            for k, g in guides.items()
        ]
        return {"topic": topic, "url": site_url("/help"), "guides": listed}
    if key not in guides:
        raise ToolInputError(f"Unknown guide. Use one of: {', '.join(guides)}.")
    guide = guides[key]
    return {
        "topic": topic,
        "url": site_url(guide["path"]),
        "title": guide["title"],
        "text": _with_urls(guide["text"]),
    }
