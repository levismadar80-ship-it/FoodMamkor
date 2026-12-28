# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4124 follow-up PR)
"""
Module:   hebrew_numbers
Purpose:  Numbers that owners write as Hebrew words («לשש מנות», «תריסר
          עוגיות», «מאה וחמישים ש״ח», «שלוש שעות וחצי», «שבוע מראש») turned
          into digits, so the AI readers' «is this number in her text?»
          checks back them the same as «6 מנות».
Touches:  nothing; pure.
Owns:     the Hebrew number words (both genders, teens, tens, hundreds,
          thousands, joined with «ו»), the duration words (שעתיים, שבוע) and
          the working-time reader `hours_in`.
Does NOT: decide whether a number belongs to a field: the callers still ask
          for the unit beside it (form_filler._number_by, _near) or the hour
          range (page_filler._range_backed). Digits are only ever added.
Related:  services/form_filler.py · services/page_filler.py ·
          services/form_fill_windows.py (clock hours) ·
          services/pricing_reader.py (the calculator's own copy, MEH-4124)
History:  10/12 real-text sweep: 26 of 49 owner phrasings were dropped
          because a number was written as a word.
"""

from __future__ import annotations

import re

# One letter or two in front of a word: «לשש», «ושלוש», «מהשש», «ובעשרים».
_PREFIX = "[ובלהשמכ]{0,2}"

UNITS = {
    "אחת": 1,
    "אחד": 1,
    "שתיים": 2,
    "שתים": 2,
    "שניים": 2,
    "שתי": 2,
    "שני": 2,
    "שנים": 2,
    "שלוש": 3,
    "שלושה": 3,
    "ארבע": 4,
    "ארבעה": 4,
    "חמש": 5,
    "חמישה": 5,
    "חמשה": 5,
    "שש": 6,
    "שישה": 6,
    "ששה": 6,
    "שבע": 7,
    "שבעה": 7,
    "שמונה": 8,
    "תשע": 9,
    "תשעה": 9,
}
TENS = {
    "עשר": 10,
    "עשרה": 10,
    "עשרים": 20,
    "שלושים": 30,
    "ארבעים": 40,
    "חמישים": 50,
    "שישים": 60,
    "שבעים": 70,
    "שמונים": 80,
    "תשעים": 90,
}
HUNDREDS = {"מאה": 100, "מאתיים": 200}
THOUSANDS = {"אלף": 1000, "אלפיים": 2000}
OTHER = {"תריסר": 12}
WORDS: dict[str, int] = {**UNITS, **TENS, **HUNDREDS, **THOUSANDS, **OTHER}
# «שני»/«שתי»/«אחד»/«אחת» also mean Monday, «the second», «one of», «once»,
# so on their own (strict) they back nothing: only beside a unit
# («שתי מנות») or inside a longer number («עשרים ואחת»).
AMBIGUOUS = frozenset({"שני", "שנים", "שתי", "אחד", "אחת"})
_MULT = {"מאות": 100, "אלפים": 1000}

_TOKEN = re.compile(r"[א-ת]+")
_DAY = re.compile(r"^[ובלה]?יום$")  # «ביום שני» is Monday, whatever follows


def _size(word: str) -> int:
    """The place a word fills: 1 for a unit, 10, 100 or 1000."""
    if word in THOUSANDS:
        return 1000
    if word in HUNDREDS:
        return 100
    if word in TENS or word in OTHER:
        return 10
    return 1


def _joins(prev: list[str], word: str) -> bool:
    """«ו» + `word` continues the number only into a smaller place:
    «עשרים ואחת», «מאה וחמישים», «אלף ומאתיים»; never «חמש ושש» (5 or 6)."""
    last = (
        1000
        if prev[-1] == "אלף" or prev[-1] == "אלפים"
        else (100 if prev[-1] == "מאות" else _size(prev[-1]))
    )
    return _size(word) < last


def _number_word(word: str) -> tuple[str, str] | None:
    """(prefix, number word) when `word` is a number word with 0–2 prefix
    letters; the longest number wins («שמונה» is not ש + מונה)."""
    for cut in range(0, 3):
        rest = word[cut:]
        if rest in WORDS and re.fullmatch(_PREFIX, word[:cut]):
            return word[:cut], rest
    return None


def _words_value(words: list[str]) -> int:
    total = chunk = last = 0
    for i, w in enumerate(words):
        if w in _MULT:
            if _MULT[w] == 100:  # «שלוש מאות»
                chunk += last * 99
            else:  # «שלושת אלפים», «עשרים אלף»
                total += (chunk or 1) * 1000
                chunk = 0
            last = 0
            continue
        v = WORDS[w]
        if w in THOUSANDS and i > 0 and chunk:  # «חמישה אלף»
            total += chunk * 1000
            chunk = 0
        elif w in THOUSANDS:
            total += v
        else:
            chunk += v
        last = v if w in UNITS else 0
    return total + chunk


def _next_word(words: list[str], token: str) -> str | None:
    """The number word `token` adds to the run, or None when the run ends."""
    if token in _MULT or (token in ("עשר", "עשרה") and words[-1] in UNITS):
        return token  # «שלוש מאות», «חמש עשרה»
    if token == "אלף" and words[-1] in UNITS | TENS:
        return token  # «חמישה אלף»
    if token.startswith("ו") and token[1:] in WORDS and _joins(words, token[1:]):
        return token[1:]  # «מאה וחמישים», «עשרים ואחת»
    return None


def _runs(text: str, strict: bool) -> list[tuple[int, int, str, int]]:
    """(start, end, prefix, value) of every number written in words."""
    out: list[tuple[int, int, str, int]] = []
    tokens = list(_TOKEN.finditer(text))
    i = 0
    while i < len(tokens):
        first = _number_word(tokens[i].group())
        if first is None:
            i += 1
            continue
        prefix, word = first
        words, j = [word], i + 1
        while (
            j < len(tokens)
            and text[tokens[j - 1].end() : tokens[j].start()].strip() == ""
        ):
            added = _next_word(words, tokens[j].group())
            if added is None:
                break
            words.append(added)
            j += 1
        alone = len(words) == 1 and word in AMBIGUOUS
        after_day = i > 0 and _DAY.match(tokens[i - 1].group())
        if not (alone and (strict or after_day)):
            out.append(
                (tokens[i].start(), tokens[j - 1].end(), prefix, _words_value(words))
            )
        i = j
    return out


# Durations in words that name a number of the unit: «שעתיים» = 2 שעות.
_DURATIONS = (
    (re.compile(r"(?<![א-ת])([ובלהשמכ]{0,2})שעתיים(?![א-ת])"), r"\g<1>2 שעות"),
    (re.compile(r"(?<![א-ת])([ובלהשמכ]{0,2})יומיים(?![א-ת])"), r"\g<1>2 ימים"),
    # «שבוע מראש», «שבועיים לפני», «יום לפני»: a lead time. Bare «שבוע» is
    # «פעם בשבוע» and a bare «יום» names a day («ביום שישי»): neither counts.
    (
        re.compile(r"(?<![א-ת])([ובלהשמכ]{0,2})שבועיים(?=\s+(?:מראש|לפני|קודם))"),
        r"\g<1>14 ימים",
    ),
    (
        re.compile(r"(?<![א-ת])([ובלהשמכ]{0,2})שבוע(?=\s+(?:מראש|לפני|קודם))"),
        r"\g<1>7 ימים",
    ),
    (
        re.compile(r"(?<![א-ת])([ובלהשמכ]{0,2})יום(?=\s+(?:מראש|לפני|קודם))"),
        r"\g<1>1 ימים",
    ),
)
# «שש וחצי» is 6:30, but not «3 וחצי ק״ג» or «שלוש וחצי שעות».
_CLOCK_FRACTION = re.compile(
    r"(?<![\d:])(\d{1,2})\s+ו(חצי|רבע)(?![א-ת])"
    r"(?!\s*(?:שעות|שעה|ק[״\"]?ג|קילו|גרם|ליטר|מנות|יח|ש[״\"]?ח|שקל))"
)


def digitize(text: str, *, strict: bool = False, clock: bool = False) -> str:
    """`text` with every number word written as digits, keeping the prefix
    («לשש מנות» → «ל6 מנות», «מאה וחמישים» → «150», «שבוע מראש» →
    «7 ימים מראש»). `strict` leaves «שני»/«שתי»/«אחד»/«אחת» standing alone
    as words; `clock` also writes «שש וחצי» as «6:30»."""
    out, pos = [], 0
    for start, end, prefix, value in _runs(text, strict):
        out.append(text[pos:start] + prefix + str(value))
        pos = end
    out.append(text[pos:])
    result = "".join(out)
    if not clock:  # a clock reading wants hours of the day, not durations
        for pattern, repl in _DURATIONS:
            result = pattern.sub(repl, result)
    else:
        result = _CLOCK_FRACTION.sub(
            lambda m: f"{m.group(1)}:{'30' if m.group(2) == 'חצי' else '15'}", result
        )
    return result


# Working time: «שעה», «חצי שעה», «רבע שעה», «3 שעות», each with an optional
# «וחצי» / «ורבע». No «ל»/«ב» prefix on «שעה»: «60 לשעה» is a rate and
# «בשעה 9» a clock time. Read on digitized text, so «שלוש שעות» is «3 שעות».
_HOURS = re.compile(
    r"(?:(?P<half>חצי|רבע)\s+שעה"
    r"|(?<![\d.])(?P<num>\d+(?:[.,]\d+)?)\s+שעות"
    r"|(?<![א-ת])(?:ו|ה|כ)?(?P<one>שעה)(?!\s*\d))"
    r"(?:\s+ו(?P<frac>חצי|רבע))?(?![א-ת])"
)
_FRACTION = {"חצי": 0.5, "רבע": 0.25}


def hours_in(text: str) -> set[float]:
    """Every working time the text writes, in hours («שעה ורבע» → 1.25,
    «שעתיים וחצי» → 2.5, «שלוש שעות» → 3, «חצי שעה» → 0.5)."""
    out: set[float] = set()
    for m in _HOURS.finditer(digitize(text)):
        if m.group("half"):
            base = _FRACTION[m.group("half")]
        elif m.group("one"):
            base = 1.0
        else:
            base = float(m.group("num").replace(",", "."))
        out.add(base + _FRACTION.get(m.group("frac") or "", 0.0))
    return out
