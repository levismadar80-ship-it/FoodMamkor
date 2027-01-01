"""
Module:   chat_site_knowledge
Purpose:  Prompt paragraphs built from what the site already says, not
          written by hand: the tools a business gets (the tool registry),
          the questions and answers of /help and /help/cancel, and what a
          business pays (the price list). A new tool, a corrected answer or a
          new price reaches the assistant by itself.
Touches:  reads app/data/chat_business_features.json and app/data/chat_faq.json
          (no DB, no network).
Does NOT: own the lists or their words: frontend/lib/business-features.js,
          lib/help-topics.js and messages/he.json do. Both files are generated
          by frontend/lib/chat-knowledge.js and chat-faq.js, and
          their tests (ChatKnowledgeSync, ChatFaqSync) fail when one is stale.
Related:  app/routers/chat.py (`_base_system_prompt`) · app/site_pages.py ·
          app/pricing.py (every number of `price_section`).
History:  20/11 — Sapir: «why join» answered from a fixed text that missed
          tools added since. MEH-4821 (Sapir 01/01/2027): the assistant says the
          prices; before, it was told never to name one.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from functools import cache
from pathlib import Path
from typing import Any

from app.market import MARKET
from app.pricing import PriceList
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


def price_section(prices: PriceList, *, bags_on: bool, subscription_sold: bool) -> str:
    """What a business pays, in the numbers of the list in force. The model is
    told not to work out a sum: a wrong one is a promise the site did not make."""
    percent, sub_percent = (
        f"{p:g}%"
        for p in (prices.paid_booking_percent, prices.subscriber_booking_percent)
    )
    threshold, min_charge, monthly, yearly = (
        f"{shekels_text(a)} {MARKET.currency_symbol}"
        for a in (
            prices.threshold_paid_bookings_agorot,
            prices.min_charge_agorot,
            prices.subscription_monthly_agorot,
            prices.subscription_yearly_agorot,
        )
    )
    lines = [
        f"- עכשיו, בתקופת ההשקה, הכול בחינם. נודיע בכתב {prices.notice_days} יום לפני שמתחילים לגבות, ולא נחייב בית עסק לפני שאישר את תנאי התשלום. מי שלא יאשר: החנות נשארת בחינם, ורק הזמנות חדשות בתשלום דרך מהמקור נעצרות עד שיאשר.",
        f"- מי שמצטרף בתקופת ההשקה: ב-{prices.launch_joiner_months} חודשי התשלום הראשונים העמלה היא {sub_percent}, בלי דמי מנוי. חודש שהעמלה בו נמוכה מ-{min_charge} לא נספר בהם. לקראת סופם בוחרים איך להמשיך.",
        f"- המחיר הרגיל: {percent} בלי מנוי, או {sub_percent} עם מנוי של {monthly} לחודש או {yearly} לשנה. מנוי משולם גם בחודש בלי הזמנות.",
        f"- מי שמצטרף אחרי תקופת ההשקה לא משלם עמלה ב-{prices.trial_days} הימים הראשונים, ואחריהם משלם את המחיר הרגיל.",
        f"- העמלה היא רק על הזמנות והרשמות בתשלום שהגיעו דרך מהמקור, ורק על מה שמעבר ל-{threshold} בחודש. היא לא נגבית על דמי משלוח, על הרשמה בחינם או על פנייה בוואטסאפ, בטלפון או במייל. חיוב נמוך מ-{min_charge} לא נגבה באותו חודש, ועובר לחודש הבא. בית עסק שעזב לפני שהסכום הגיע לשם לא משלם אותו.",
    ]
    if not subscription_sold:
        lines.append(
            "- אי אפשר עדיין לקנות מנוי. מי ששואל איך מצטרפים למנוי: אמרי שהוא עוד לא נפתח."
        )
    if bags_on:
        lines.append(
            f"- על סל הפתעה שנאסף: {shekels_text(prices.rescue_bag_fee_agorot)} {MARKET.currency_symbol} בלי מנוי, "
            f"{shekels_text(prices.subscriber_bag_fee_agorot)} {MARKET.currency_symbol} עם מנוי, וגם ב-{prices.launch_joiner_months} חודשי התשלום הראשונים של מי שהצטרף בתקופת ההשקה. "
            f"גם היא רק אם ההזמנות שנספרו לפני הסל באותו חודש כבר הגיעו ל-{threshold}. סל שבעצמו מעביר את הסכום מעל {threshold} לא משלם עמלה."
        )
    return (
        "**כמה עולה לבית עסק להיות באתר?**\n"
        "אלה המחירים שבתוקף היום. אמרי רק מספרים שכתובים כאן, והפני למחירון המלא "
        "בעמוד /join/pricing. אל תחשבי סכום לבית עסק מסוים, למשל כמה ישלם על "
        "הזמנות בסכום שכתב: תני את הכללים, והפני למחירון.\n" + "\n".join(lines)
    )
