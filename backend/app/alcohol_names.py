# guard-ok: typed below; Sapir adds this file to [tool.mypy].files (pyproject.toml is hers)
"""
Module:   alcohol_names
Purpose:  Reads from a product's NAME whether it is an alcoholic drink, and
          whether such a drink is a strong one (above 15.5% alcohol, where the
          law has a different warning). The owner's own answer always wins; this
          only fills a missing one.
Does NOT: read descriptions, or decide who may sell. Food made with alcohol
          («מעדן ביין», «חומץ יין», «עוגת בירה») is not a drink.
Related:  app/models/product_alcohol.py (fills products.contains_alcohol on every way in)
          · frontend/lib/alcohol-name.js (the same rule while the owner types;
          the word lists reach it through scripts/shared_constants.py)
          · tests/fixtures/alcohol_name_cases.json (read by both sides).
History:  MEH-3218 (creation).
"""

from __future__ import annotations

import re

# תקנות הגבלת הפרסומת והשיווק של משקאות אלכוהוליים (סימון אזהרה), תשע"ג-2013:
# one text up to 15.5% and another above it. A liqueur can be on either side,
# so it starts as strong and the owner corrects it.
STRONG_DRINKS = (
    "וודקה ערק עראק ויסקי וויסקי ג'ין טקילה ברנדי קוניאק גראפה רום ליקר ליקרים "
    "לימונצ'לו vodka arak whisky whiskey gin tequila brandy cognac grappa rum "
    "liqueur limoncello"
).split()
MILD_DRINKS = (
    "יין יינות בירה בירות שמפניה קאווה פרוסקו למברוסקו קברנה מרלו שרדונה שיראז "
    "ריזלינג סוביניון גוורצטרמינר סנגריה סאקה wine wines beer beers ale champagne "
    "cava prosecco cabernet merlot chardonnay shiraz riesling sangria sake"
).split()
# A name that starts as one of these is food, or a thing beside the drink.
NOT_DRINKS = (
    "חומץ ריבה ריבת ריבות מעדן מעדני עוגה עוגת עוגות עוגיות שוקולד פרלין פרלינים "
    "טראפלס כדורי רוטב ממרח קונפיטורה גלידה גלידת סורבה מוס קרם טירמיסו קינוח "
    "טארט לחם בצק מאפה מאפי פיצה גבינה גבינת גבינות נקניק נקניקיות נקניקייה "
    "נקניקיית בשר בקר עוף צלי תבשיל נזיד מרינדה חרדל אגס אגסי אגסים שזיפים סבון "
    "קמח מיץ ענבים ענבי זרעי עלי כוס כוסות פותחן מעמד מתקן נר נרות vinegar jam "
    "cake cookies chocolate truffles sauce ice bread cheese sausage soap glass "
    "glasses juice grapes candle"
).split()

_FREE = re.compile(
    r"(?:ללא|בלי|נטול|נטולת|לא)\s+אלכוהול|\bnon[- ]?alcoholic\b"
    r"|\balcohol[- ]free\b|\bno alcohol\b",
    re.IGNORECASE,
)
_WORD = re.compile(r"[א-תa-z']+")
# «ה», «ב», «ל», «מ», «ש» and «ו» stick to a Hebrew word. «מרום» is a name.
_PREFIXES = frozenset("והבלמש")
_ONLY_WITH_AND = frozenset({"רום", "סאקה"})
_STRONG, _MILD, _FOOD = map(frozenset, (STRONG_DRINKS, MILD_DRINKS, NOT_DRINKS))


def _drink(word: str) -> tuple[str, str] | None:
    """(the drink, the letters stuck to it), or None."""
    if word.startswith("אלכוהול"):
        return "אלכוהול", ""
    if word in _STRONG or word in _MILD:
        return word, ""
    for size in (1, 2):
        letters, rest = word[:size], word[size:]
        if not set(letters) <= _PREFIXES:
            break
        if rest in _STRONG or rest in _MILD:
            return (
                None if rest in _ONLY_WITH_AND and letters != "ו" else (rest, letters)
            )
    return None


def _drinks_in(name: str | None) -> list[str]:
    text = re.sub(r"[׳’`‘]", "'", (name or "").lower())
    if _FREE.search(text):
        return []
    drinks: list[str] = []
    food = False
    for word in _WORD.findall(text):
        found = _drink(word)
        if found is None:
            food = food or word in _FOOD
        elif not food or "ו" in found[1]:  # «מארז גבינות ויין» holds a bottle
            drinks.append(found[0])
    return drinks


def is_alcoholic_name(name: str | None) -> bool:
    return bool(_drinks_in(name))


def is_strong_name(name: str | None) -> bool:
    return any(d in _STRONG for d in _drinks_in(name))
