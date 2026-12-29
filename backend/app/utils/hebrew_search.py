"""
Module:   hebrew_search
Purpose:  Turn a raw Hebrew search string into per-token ILIKE patterns so a
          row matches when EVERY token hits at least one searchable field —
          instead of the whole query having to appear as one literal substring.
Touches:  Nothing — pure string helpers, no I/O, no SQLAlchemy.
Does NOT: build the SQL. Call sites own the column list, the OR/AND shaping,
          and passing escape=LIKE_ESCAPE — see app/routers/search.py
          (smart_search) and app/services/producer_listing.py
          (_apply_search_filter).
Related:  app/utils/sql.py:20 (escape_like), app/routers/search.py:56,
          app/services/producer_listing.py:364.
History:  MEH-252 (the single-word prefix strip this generalises);
          MEH-1664 (creation — tokenisation + variants on both search paths).

Matching model
--------------
A query is split on whitespace into at most MAX_TOKENS tokens. Each token
expands to at most MAX_VARIANTS patterns. A row matches iff **every** token
has **at least one** variant matching **at least one** of that row's
searchable fields — AND across tokens, OR across (variant x field).

That AND is what makes free word order safe: "עיזים גבינת" and
"גבינת עיזים" both match, while "גבינה חיפה" does not match a Tel-Aviv
business that merely sells cheese, because the חיפה token finds nothing.

The three variant rules (applied per token, in this order)
---------------------------------------------------------
(a) as-is                  — the token unchanged.
(b) prefix-stripped        — drop one leading מש"ה כל"ב letter when the token
                             is >= 4 chars, so "הגבינה" reaches "גבינה".
                             Verbatim the MEH-252 rule; the length floor is
                             what keeps "הוא" from becoming "וא".
(c) stem                   — token is >= 4 chars and ends in ה or ת → drop
                             that letter. This is the smichut/feminine bridge:
                             "גבינת" -> "גבינ" matches "גבינה"/"גבינות", and
                             "גבינה" -> "גבינ" matches "גבינת עיזים".
(d) stem of (b)            — both transforms at once, for "הגבינה" -> "גבינ".

Deliberately NOT here (MEH-1664 over-engineering guard): synonym tables,
pg_trgm, fuzzy scoring. MEH-4095 added rule (f), number_forms: the plural ->
singular direction («ביצים» -> «ביצה») that MEH-1664 left uncovered.

(e) final-letter form      — MEH-3415: a token ending in a regular-form letter
                             that has a final form (מ נ צ פ כ) also tries the
                             final form, so "שלומ" reaches "שלום". A variant,
                             not a replacement: "שלומ" must still reach "שלומית".

Duplicate variants are dropped (the rules collapse onto each other for most
tokens), so a typical Hebrew token yields 2 patterns, not 5.

Geresh and gershayim (token_patterns only)
------------------------------------------
Phones and keyboards type them differently (' ׳ ’ and " ״ ”). A variant that
holds one matches any single character there (LIKE `_`), so the stored mark,
whichever it is, still matches; a word under three letters tries each spelling
instead. The word without the mark is one more variant. token_variants and the browser's copy are unchanged: the browser
drops the marks on both sides.

Query normalisation (MEH-3415, applied by tokenize before any rule)
-------------------------------------------------------------------
Niqqud and cantillation marks (U+0591–U+05C7, except maqaf U+05BE and sof
pasuq U+05C3, which are punctuation) are dropped — stored names carry none, so
"גְּבִינָה" must search as "גבינה". Nothing else is rewritten.

Wrong keyboard layout (MEH-3415)
--------------------------------
layout_alternative() maps a query typed on the other layout of a standard
Israeli keyboard (SI 1452): "sca" -> "דבש", "nvneur" -> "מהמקור", and back,
"נרקשג" -> "bread". Callers run it ONLY when the query as typed found
nothing, so a real English word that has results is never rewritten; the
database is the dictionary that decides whether the conversion was a word.
"""

from __future__ import annotations

import re

from app.utils.sql import escape_like

# Hard caps — a hostile 200-char query (the Query(max_length=200) ceiling on
# both endpoints) must not turn into an unbounded pile of OR branches.
MAX_TOKENS = 5
# 10, not 8, since rule (f) grew: «הלחמניות» needs all ten to reach «לחמנייה».
MAX_VARIANTS = 10

# MEH-252 — the מש"ה כל"ב single-letter prefixes (definite article,
# in/to/from/that/as/and).
_HEBREW_PREFIXES = ("ה", "ב", "ל", "מ", "ש", "כ", "ו")

# Feminine singular / smichut endings that rule (c) drops.
_STEM_SUFFIXES = ("ה", "ת")

# Both transforms need >= 4 chars so a 3-letter word keeps its first and last
# letter (MEH-252: stripping "הוא" to "וא" over-matches everything).
_MIN_LEN = 4


# Geresh and gershayim, as keyboards and phones type them.
_MARKS = re.compile("['׳’‘`\"״”“]")


# MEH-3415 — final letter -> regular form, and back.
_FINAL_TO_REGULAR = {"ם": "מ", "ן": "נ", "ץ": "צ", "ף": "פ", "ך": "כ"}
_REGULAR_TO_FINAL = {v: k for k, v in _FINAL_TO_REGULAR.items()}

# Niqqud + cantillation: U+0591..U+05C7 minus maqaf (U+05BE) and sof pasuq
# (U+05C3), which are punctuation a user may mean.
_NIQQUD = {cp: None for cp in range(0x0591, 0x05C8) if cp not in (0x05BE, 0x05C3)}

# MEH-3415 — SI 1452, the standard Israeli keyboard: Latin key -> Hebrew
# character on the same key. Uppercase is folded to lowercase before lookup.
_LATIN_TO_HEBREW = {
    "q": "/",
    "w": "'",
    "e": "ק",
    "r": "ר",
    "t": "א",
    "y": "ט",
    "u": "ו",
    "i": "ן",
    "o": "ם",
    "p": "פ",
    "a": "ש",
    "s": "ד",
    "d": "ג",
    "f": "כ",
    "g": "ע",
    "h": "י",
    "j": "ח",
    "k": "ל",
    "l": "ך",
    ";": "ף",
    "'": ",",
    "z": "ז",
    "x": "ס",
    "c": "ב",
    "v": "ה",
    "b": "נ",
    "n": "מ",
    "m": "צ",
    ",": "ת",
    ".": "ץ",
    "/": ".",
}
# Reverse direction maps Hebrew LETTERS only — punctuation is ambiguous
# (",", ".", "'" and "/" are on both layouts) and a Hebrew query that is
# letters-plus-punctuation is far likelier real Hebrew than a slip.
_HEBREW_TO_LATIN = {
    heb: lat for lat, heb in _LATIN_TO_HEBREW.items() if "\u05d0" <= heb <= "\u05ea"
}
_LATIN_LETTERS = set("abcdefghijklmnopqrstuvwxyz")
# A 1-2 key slip converts into something that matches by accident far too
# often ("ok" -> "לם" is a substring of "שלום"); 3 is the floor.
_MIN_LAYOUT_CHARS = 3


def normalise(query: str) -> str:
    """MEH-3415 — drop niqqud and cantillation marks; nothing else.

    Geresh/gershayim and mid-word final letters are deliberately left alone:
    a stored name may hold a real ׳ or a compound like "אבןעזרא", and
    rewriting the query would stop it matching (fresh review, PR #4776).
    sign_spellings adds the other ways to write such a sign instead.
    """
    return (query or "").translate(_NIQQUD)


def tokenize(query: str) -> list[str]:
    """Normalise, split on whitespace, capped at MAX_TOKENS. Empty -> []."""
    return normalise(query).split()[:MAX_TOKENS]


def _typed_on_latin_keys(text: str) -> bool:
    """A Latin letter somewhere, and every key makes a Hebrew character."""
    return any(ch in _LATIN_LETTERS for ch in text) and all(
        ch == " " or ch in _LATIN_TO_HEBREW for ch in text
    )


def _typed_on_hebrew_keys(text: str) -> bool:
    return all(
        ch == " " or ch in _HEBREW_TO_LATIN or ch in _FINAL_TO_REGULAR for ch in text
    )


def layout_alternative(query: str) -> str | None:
    """MEH-3415 — the query re-read on the other keyboard layout, or None.

    None when the query mixes scripts, holds a character the other layout
    cannot produce, has fewer than _MIN_LAYOUT_CHARS non-space characters, or
    has a one-character token.
    Latin -> Hebrew needs at least one Latin letter (a query of only ",./;"
    is not a slip); Hebrew -> Latin maps letters only.
    """
    tokens = (query or "").split()
    text = " ".join(tokens)
    if len(text.replace(" ", "")) < _MIN_LAYOUT_CHARS:
        return None
    # A converted 1-letter token is a bare "%ב%" that matches almost anything,
    # so "ab c" would come back as a false correction (fresh review, #4776).
    if any(len(token) < 2 for token in tokens):
        return None
    lowered = text.lower()
    if _typed_on_latin_keys(lowered):
        return "".join(_LATIN_TO_HEBREW.get(ch, ch) for ch in lowered)
    if _typed_on_hebrew_keys(text):
        # Final letters sit on their own keys (o i . ; l), already in the map.
        return "".join(_HEBREW_TO_LATIN.get(ch, ch) for ch in text)
    return None


def strip_hebrew_prefix(word: str) -> str:
    """Rule (b) — drop one leading מש"ה כל"ב letter on a >= 4-char word."""
    if len(word) >= _MIN_LEN and word[0] in _HEBREW_PREFIXES:
        return word[1:]
    return word


def stem(word: str) -> str:
    """Rule (c) — drop a trailing ה/ת on a >= 4-char word."""
    if len(word) >= _MIN_LEN and word[-1] in _STEM_SUFFIXES:
        return word[:-1]
    return word


def final_form(word: str) -> str:
    """Rule (e) — a trailing regular-form letter that has a final form -> final."""
    if word and word[-1] in _REGULAR_TO_FINAL:
        return word[:-1] + _REGULAR_TO_FINAL[word[-1]]
    return word


# Number pairs no ending rule reaches, and both sides are site words
# (Sapir 22/12: «סדנאות» must find «סדנת יין», «שווקים» a «שוק»).
_IRREGULAR_FORMS = {
    "סדנאות": ["סדנה", "סדנת"],
    "שווקים": ["שוק"],
    "שוק": ["שווק"],
    # Measured on the live site 24/12/2026: «חלות» missed a «חלה», «עופות» was
    # "corrected" to «עוגות» and «יינות» missed every «יין». Listed one by one:
    # as a rule, 4-letter ...ות would send «חנות» to «פרדס חנה» and base + final
    # letter would send «מתנות» to a business owner named «מתן».
    "חלות": ["חלה"],
    "יינות": ["יין"],
    "יין": ["יינות"],
    "עופות": ["עוף"],
    "עוף": ["עופות"],
    "שום": [],  # «שומים» is inside «רשומים»
}


def regular_form(word: str) -> str:
    """The other direction of rule (e): a trailing final letter -> regular, so
    «שמן» reaches «שמנים». Not part of token_variants: over products it would
    let «שמן» match «שמנת». Callers use it for category names only.
    """
    if word and word[-1] in _FINAL_TO_REGULAR:
        return word[:-1] + _FINAL_TO_REGULAR[word[-1]]
    return word


def number_forms(word: str) -> list[str]:
    """Rule (f) — MEH-4095: the other grammatical number, as substrings.

    Lifts MEH-1664's "plural -> singular is uncovered by design": on 1/12/2026
    «ביצה», «חלה» and «אורגנים» found nothing on the live site while
    «ביצים», «חלות» and «אורגניים» found businesses.

    * ...ים (>= 5 chars) -> the base («ביצים» -> «ביצ», reaching «ביצה»;
      «אורגנים» -> «אורגנ», reaching «אורגניים»).
    * ...ות (>= 5 chars) -> base + ה and base + ת («גבינות» -> «גבינה», «גבינת»).
    * a word whose letter before the ending has a final form also tries it:
      «לחמים» -> «לחם», «כריכים» -> «כריך»; and back, «סבון» -> «סבונים».
    * ...יות -> ...ייה («עגבניות» -> «עגבנייה»), and ...ייה -> ...יות, ...יה.
    * a 3-letter word ending in ה -> its ...ות plural («חלה» -> «חלות»); 4+
      letters are already reached by rule (c)'s stem.

    The length floors keep a 3-letter base: «חלות» -> «חל» would match חלב.
    """
    if word in _IRREGULAR_FORMS:
        return list(_IRREGULAR_FORMS[word])
    forms: list[str] = []
    if len(word) >= 5 and word.endswith("ים"):
        forms += [word[:-2], final_form(word[:-2])]
    elif len(word) >= 5 and word.endswith("ות"):
        forms += [word[:-2] + "ה", word[:-2] + "ת"]
        if word.endswith("יות"):
            forms.append(word[:-2] + "יה")
    elif len(word) >= 5 and word.endswith("ייה"):
        forms += [word[:-3] + "יות", word[:-3] + "יה"]
    elif len(word) == 3 and word.endswith("ה"):
        forms.append(word[:-1] + "ות")
    elif len(word) >= 3 and word[-1] in _FINAL_TO_REGULAR and word[-2:] != "ים":
        forms.append(word[:-1] + _FINAL_TO_REGULAR[word[-1]] + "ים")
    return forms


def _stripped_number_forms(stripped: str) -> list[str]:
    """Rule (f) on a word whose first letter was only assumed to be a prefix.

    «כריכים» is not «כ» + «ריכים», nor «כריך» «כ» + «ריך»: «ריך» is inside
    «צריך», «ריכים» inside «צריכים», and «לימון» would try «ימונים» of
    «אימונים». So a form that adds or drops a final letter is left out here.
    """
    if stripped.endswith("ים"):
        return [
            form for form in number_forms(stripped) if form[-1] not in _FINAL_TO_REGULAR
        ]
    return [] if stripped[-1] in _FINAL_TO_REGULAR else number_forms(stripped)


def token_variants(token: str) -> list[str]:
    """The <= MAX_VARIANTS forms of one token, deduped, order (a)(b)(c)(d)(e)(f)."""
    stripped = strip_hebrew_prefix(token)
    candidates = (
        token,
        stripped,
        stem(token),
        stem(stripped),
        final_form(token),
        *number_forms(token),
        *(_stripped_number_forms(stripped) if stripped != token else []),
    )
    variants: list[str] = []
    for candidate in candidates:
        if candidate and candidate not in variants:
            variants.append(candidate)
        if len(variants) == MAX_VARIANTS:
            break
    return variants


# MEH-4467: one sign, several characters. A phone types ’ and ״ where the
# owner's keyboard typed ' and ", and a pasted name brings a maqaf.
_SAME_SIGN = ("'׳’‘", '"״”“', "-־–")
# Room for two kinds of sign in one word (1 + 4 x 4). A token of every sign is
# not a name, and must not multiply the query.
_MAX_SPELLINGS = 17
_SIGNS = re.compile("[" + re.escape("".join(_SAME_SIGN)) + "]")


def sign_spellings(word: str) -> list[str]:
    """«ג'ינג'ר» as every way its signs are written: ' ׳ ’ ‘, " ״ ” “, - ־ –.

    Separate patterns, not a LIKE wildcard: «ד_ר» for «ד"ר» would match «דור».
    The word as typed is always first; one without such a sign is alone.
    """
    spellings = [word]
    for signs in _SAME_SIGN:
        if any(sign in word for sign in signs):
            folded = [w.translate({ord(c): signs[0] for c in signs}) for w in spellings]
            spellings += [w.replace(signs[0], sign) for sign in signs for w in folded]
    return list(dict.fromkeys(spellings))[:_MAX_SPELLINGS]


def _patterns(variant: str) -> list[str]:
    """One variant as LIKE patterns; a mark becomes the one-character wildcard.

    Under three letters a wildcard matches too much («ג'ם» would find every
    «גרם»), so a short word tries each spelling of its mark instead.
    """
    parts = _SIGNS.split(variant)
    if len(parts) == 1 or len("".join(parts)) >= _MIN_LEN - 1:
        return ["%" + "_".join(escape_like(part) for part in parts) + "%"]
    return [f"%{escape_like(spelling)}%" for spelling in sign_spellings(variant)]


def _unmarked(token: str) -> list[str]:
    """The word written without its mark («ג'חנון» → «גחנון»), 3+ letters."""
    if not _MARKS.search(token):
        return []
    forms = (_MARKS.sub("", word) for word in (token, strip_hebrew_prefix(token)))
    return [form for form in forms if len(form) >= _MIN_LEN - 1]


def token_patterns(token: str) -> list[str]:
    """LIKE patterns for one token — every variant escaped, at most
    MAX_VARIANTS of them.

    The call site MUST pass escape=LIKE_ESCAPE to .ilike(); escaping here
    without declaring the escape char there leaves user `%`/`_` live
    (MEH-1176). No raw interpolation of the token anywhere else.
    """
    variants = token_variants(token)
    variants[1:1] = _unmarked(token)
    patterns = (pattern for v in variants for pattern in _patterns(v))
    return list(dict.fromkeys(patterns))[:MAX_VARIANTS]
