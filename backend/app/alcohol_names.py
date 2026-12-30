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
    "וודקה ורמוט אוזו ערק עראק ויסקי וויסקי ג'ין טקילה ברנדי קוניאק גראפה רום ליקר ליקרים "
    "לימונצ'לו vodka arak whisky whiskey gin tequila brandy cognac grappa rum "
    "liqueur limoncello ouzo vermouth"
).split()
MILD_DRINKS = (
    "יין יינות וינו בירה בירת בירות לאגר אפרול שמפניה קאווה קאוה פרוסקו למברוסקו קברנה מרלו שרדונה שיראז "
    "ריזלינג סוביניון גוורצטרמינר סנגריה סאקה wine wines beer beers ale lager ipa champagne "
    "cava prosecco cabernet merlot chardonnay shiraz riesling sangria sake"
).split()
# A drink that comes after one of these is in the food, or beside it.
NOT_DRINKS = (
    "חומץ ריבה ריבת ריבות מעדן מעדני עוגה עוגת עוגות עוגיות שוקולד פרלין פרלינים "
    "טראפלס כדורי רוטב ממרח קונפיטורה גלידה גלידת סורבה מוס קרם טירמיסו קינוח "
    "טארט לחם בצק מאפה מאפי פיצה גבינה גבינת גבינות נקניק נקניקיות נקניקייה "
    "נקניקיית בשר בקר עוף צלי תבשיל נזיד מרינדה חרדל אגס אגסי אגסים שזיפים סבון "
    "קמח שמרי שמרים פסטה חומוס עם מיץ ענבים ענבי זרעי עלי כוס כוסות פותחן מעמד מתקן נר נרות vinegar jam "
    "cake cookies chocolate truffles sauce ice bread cheese sausage soap glass "
    "glasses juice grapes candle root ginger"
).split()
# …unless the name is of a package: «מארז גבינות ויין» holds a bottle.
PACKAGES = "מארז מארזי סל סלסלה סלסלת ערכה ערכת חבילה חבילת basket box".split()

_FREE = re.compile(
    r"(?:ללא|בלי|נטול|נטולת|לא)\s+אלכוהול|\bnon[- ]?alcoholic\b"
    r"|\balcohol[- ]free\b|\bno alcohol\b|(?:^|[^\d.,])0(?:[.,]0+)?\s*%",
    re.IGNORECASE,
)
_WORD = re.compile(r"[א-תa-z']+")
# «היין» and «ויין» are the drink. «ביין», «לבירה» are not, and «מרום» is a name.
_DRINK_PREFIXES = ("ה", "ו", "וה")
_FOOD_PREFIXES = frozenset("והבלמ")
_STRONG, _MILD, _FOOD, _PACKAGES = map(
    frozenset, (STRONG_DRINKS, MILD_DRINKS, NOT_DRINKS, PACKAGES)
)


def _drink(word: str) -> str | None:
    """The drink a word names, or None."""
    if word.startswith("אלכוהול"):
        return "אלכוהול"
    for letters in ("", *_DRINK_PREFIXES):
        rest = word.removeprefix(letters)
        if word.startswith(letters) and (rest in _STRONG or rest in _MILD):
            return rest
    return None


def _is_food(word: str) -> bool:
    return word in _FOOD or (word[:1] in _FOOD_PREFIXES and word[1:] in _FOOD)


def _drinks_in(name: str | None) -> list[str]:
    text = re.sub(r"[׳’`‘]", "'", (name or "").lower())
    if _FREE.search(text):
        return []
    words = _WORD.findall(text)
    package = not _PACKAGES.isdisjoint(words)
    drinks: list[str] = []
    food = False
    for word, after in zip(words, [*words[1:], ""], strict=False):
        found = _drink(word)
        if found is None:
            food = food or _is_food(word)
        # «wine vinegar»: in English the food comes after the drink.
        elif package or not (food or (word.isascii() and after in _FOOD)):
            drinks.append(found)
    return drinks


def is_alcoholic_name(name: str | None) -> bool:
    return bool(_drinks_in(name))


def is_strong_name(name: str | None) -> bool:
    return any(d in _STRONG for d in _drinks_in(name))
