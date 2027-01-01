# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-2572 PR)
"""
Module:   kashrut_claim_words
Purpose:  The one reader of «this text says the business is kosher», and the
          public gate built on it: a sentence that claims kashrut is not
          shown while no current certificate stands behind it (חוק איסור
          הונאה בכשרות). The badge lapses by itself on its expiry date; a
          sentence the owner typed cannot, so it is held back at read time.
Touches:  nothing of its own: no query, no I/O. public_product_name and
          public_offer_name read the row's business, which SQLAlchemy may
          load. Imported by the public read schema, so it must stay a leaf
          (no producer_listing, no models).
Does NOT: change the stored text. The owner and the admin still read and edit
          it as written, and the sentence comes back by itself once a current
          certificate is approved. Does NOT read packaging stamps
          (schemas/packaging_stamp.py has its own rule).
Related:  schemas/producer_out.py (_gate_kashrut_dairy, the public payload),
          services/kashrut_text_claims.py (the admin's morning line),
          services/kashrut_status.py (kashrut_current, the one rule),
          services/bio_generator.py (_CLAIM_RE, text the model writes).
History:  MEH-2572 (regexes created in kashrut_text_claims, 23/12/2026);
          27/12/2026 moved here and applied to public output after ORTALIS's
          «קיימת תעודת כשרות מהדרין» was about to outlive its certificate.
          01/01/2027 product names and descriptions too (Sapir), after four
          products of one business said «כשר למהדרין» with no certificate.
"""

from __future__ import annotations

import re
from typing import Any
from collections.abc import Iterable

# Whole words with the usual prefixes, so «כשרון» and «מוכשרת» are not claims.
# «הכשרה» is training, so כשרה does not take ה.
_KOSHER = (
    r"(?<![א-ת])ו?ש?(?:(?:בה|[הבלמ])?כשר(?:ים|ות)?|[הבלמ]?מהדרין|[בלמ]?כשרה)(?![א-ת])"
    r"|(?<![א-ת])כשל(?:[\"״”“']|'')פ(?![א-ת])"
    r"|\b(?:kosher|kashrut|glatt)\b"
)
# Supervision that is not about kashrut: a vet, a parent, a ministry, «בהשגחה
# פרטית». Any other «בהשגחת…» is read as a kashrut body.
_OTHER_WATCH = r"(?!\s+(?:וטרינר|הורי|הורה|ההורי|רפואי|רופא|חקלאי|צמודה|פרטית|אישית|אגרונו|מבוגר|משרד|מדריכ))"
_SUPERVISED = (
    r"(?<![א-ת])ו?(?:[הבלמ]?בד(?:[\"״”“']|'')?[ץצ]|גלאט|[בה]?השגח[הת]"
    + _OTHER_WATCH
    + r"|(?<!רחוב )(?<!רח' )(?<!ליד )(?<!מול )[הבלמ]?רבנות)(?![א-ת])"
)
CLAIM_RE = re.compile(f"{_KOSHER}|{_SUPERVISED}", re.IGNORECASE)
# «לא כשר», «אין לנו כרגע תעודת כשרות», «כשרות: אין». Only words that belong to
# such a phrase may stand between, so «ללא גלוטן וכשר» is still a claim. «לא כשר
# לפסח» and «לא רק כשר» are not denials.
_DENIAL_RE = re.compile(
    r"(?<![א-ת])ו?ש?(?:לא|בלי|ללא|אין|אינו|אינה|אינם|אינן|איננו|טרם)\s+"
    r"(?:(?:לנו|לי|להם|לו|לה|לעסק|אצלנו|ברשותנו|בידינו|עדיין|עוד|כרגע|כיום|היום|"
    r"מחזיק(?:ה|ים|ות)?|קיבלנו|עסק|בית|מקום|מטבח|מוצר(?:ים)?|"
    r"ב?תעוד(?:ת|ה)|השגחת|תחת|של)\s+){0,5}"
    f"(?:{_KOSHER}|{_SUPERVISED})(?!\\s+לפסח)"
    r"|כשרות\s*[:–-]\s*(?:אין|לא|ללא)(?![א-ת])"
    r"|\b(?:not|non)[\s-]+kosher\b",
    re.IGNORECASE,
)
# What a business puts before the items of a list. Read, never sent; the three
# that count as emoji are spelled as escapes (U+2714, U+2705, U+25AA).
_MARK = r"✓\u2714\u2705•\u25AA|"
# A sentence ends at . ! ? followed by a space or stuck to the next Hebrew word,
# at a line break, or at a list mark. A dot after one letter is an initial («הרב
# א. כהן»). Captured, so the gate puts back every separator it does not drop.
_SENTENCE_SPLIT = re.compile(
    r"((?<![\s(.][א-ת])(?:(?<![.!?])|(?<=[\s(.][א-ת][.!?]))[.!?]++(?:\s+|(?=[א-ת]))"
    r"|\n+|(?<!\s)\s*[" + _MARK + r"]\s*)"
)
_CLAUSE_SPLIT = re.compile(r",|(?<![א-ת])אבל(?![א-ת])")
_TRAILING_MARKS = re.compile(rf"(?<![ \t{_MARK}])[ \t{_MARK}]++\Z")
_MIN_WORDS = 3
_LEAD = (
    r"(?:(?:לצערנו|לצערי|כרגע|כיום|עדיין|עוד|בינתיים|אנחנו|אני|אנו|הכול|זה)[\s,]+){0,3}"
)
_SAYS_NO = re.compile(
    _LEAD + r"(?:לא(?!\s+רק)|אין(?!\s+(?:ספק|בעיה|שאלה))|no\b)(?![א-ת])",
    re.IGNORECASE,
)


_SAYS_YES = re.compile(r"(?<![א-ת])(?:כן|ברור|בטח|בוודאי|ספק|דאגה)(?![א-ת])")


def _sentences(text: str) -> list[str]:
    """[sentence, separator, sentence, …, separator]. A stop inside brackets
    does not end a sentence: «עוגות (פרווה. כשר) טריות» is one."""
    parts = _SENTENCE_SPLIT.split(text) + [""]
    out: list[str] = []
    for sentence, sep in zip(parts[::2], parts[1::2], strict=True):
        if out and "\n" not in out[-1] and out[-2].count("(") > out[-2].count(")"):
            out[-2:] = [out[-2] + out[-1] + sentence, sep]
        else:
            out += [sentence, sep]
    return out


def sentence_claims(sentence: str) -> bool:
    """Read clause by clause. A denial covers its own clause, and all that
    follows when a colon explains it («הבשר לא כשר: השחיטה כשרה, אבל…»). «הבשר לא
    כשר, העוגות כשרות» and «אין השגחה, אבל הכול כשר» are claims."""
    for clause in _CLAUSE_SPLIT.split(sentence):
        denial = _DENIAL_RE.search(clause)
        if CLAIM_RE.search(clause[: denial.start()] if denial else clause):
            return True
        if denial and re.match(r"\s*:", clause[denial.end() :]):
            return False
    return False


def claimed_kashrut(texts: Iterable[str | None]) -> str | None:
    """The first sentence that says the business is kosher, or None. A doubt
    is a claim."""
    for text in texts:
        for sentence in _sentences(text or "")[::2]:
            if sentence_claims(sentence):
                return sentence.strip().rstrip(".")
    return None


def _before_claim(sentence: str) -> str:
    """What the sentence says before its last clause, when only that clause
    claims kashrut: «עוגות ומארזים לשבת, בכשרות מהדרין» keeps «עוגות ומארזים לשבת».
    Empty, so the whole sentence goes, when the rest would not stand alone: a
    clause follows, «לא רק טעים», «אם…», an open bracket or quote, or fewer than
    three words."""
    kept = sentence.rpartition(",")[0].rstrip()
    if (
        len(kept.split()) < _MIN_WORDS
        or sentence_claims(kept)
        or CLAIM_RE.search(kept)
        or kept.count("(") != kept.count(")")
        or kept.count("«") != kept.count("»")
        or len(re.findall(r'(?<![א-ת])"|"(?![א-ת])', kept)) % 2
        or re.search(r"(?<![א-ת])(?:לא רק|אם|כש[א-ת]+|למרות|מי ש[א-ת]+)(?![א-ת])", kept)
    ):
        return ""
    return kept


def strip_kashrut_claims(text: str | None) -> str | None:
    """The text without what claims kashrut; the rest, its punctuation and its
    line breaks, as written. None when nothing is left."""
    if not text or not CLAIM_RE.search(text):
        return text
    parts = _sentences(text)
    kept: list[str] = []
    for sentence, sep in zip(parts[::2], parts[1::2], strict=True):
        if not sentence_claims(sentence):
            kept.append(sentence + sep)
        elif before := _before_claim(sentence):
            stop = "." if not sep.strip() and sentence.rstrip().endswith(".") else ""
            kept.append(before + stop + sep)
        elif kept and (not sep or "\n" in sep):
            # The list mark of what went goes with it; the line still ends.
            kept[-1] = _TRAILING_MARKS.sub("", kept[-1])
            if sep and kept[-1] and "\n" not in kept[-1]:
                kept[-1] = kept[-1].rstrip() + "\n"
    return "".join(kept).strip() or None


# What a product's text says as a set phrase: «כשר», «כשר למהדרין», «כשרים
# לפסח», «לא כשר לפסח». Unlike a sentence, it can go by itself.
_PHRASE = (
    r"(?<![א-ת])(?:לא\s+(?=כשר[א-ת]*\s+לפסח))?(?:(?:עם\s+)?ב?תעוד(?:ת|ה)\s+)?"
    r"ו?[בהלמ]?(?:כשר(?:ה|ים|ות)?|מהדרין|כשל(?:[\"״”“']|'')פ)"
    r"(?:\s+(?:ו?ל?מהדרין|מהודר(?:ת)?|לפסח|בד(?:[\"״”“']|'')?[ץצ]))*(?![א-ת])"
    r"|\b(?:glatt\s+)?kosher(?:-style)?(?:\s+for\s+passover)?\b|\bglatt\b"
)
_PHRASE_RE = re.compile(_PHRASE, re.IGNORECASE)
# The phrase as a whole clause, with the comma after it («כשר למהדרין, מינימום
# 20 סועדים»), or as the end of a heading («עמדות קינוחים כשר למהדרין: וופל»).
_CLAUSE_PHRASE = re.compile(
    rf"(?P<start>\A|[.!?\n]\s*)(?:{_PHRASE})\s*,\s*"
    rf"|\s*,\s*(?:{_PHRASE})(?=\s*(?:[,.!?\n]|\Z))"
    rf"|(?<!לא)(?<!אינו)(?<!אינה)(?<!אינם)(?<!ללא)\s+(?:{_PHRASE})(?=\s*:)",
    re.IGNORECASE,
)
_NAME_SPLIT = re.compile(r"(\s+[—–-]\s+|\s*[|,·/(){}\[\]]\s*)")
# A word that only led to what was taken out («מוצרי בד״ץ», «לחם באישור הבד״ץ»).
_LED_TO_IT = re.compile(r"(?:\A|\s+)(?:עם|תחת|של|באישור|ב?תעודת|מוצרי)\Z")
_NAMELESS = "מוצר"


def product_description(text: str | None) -> str | None:
    """A product's description without what claims kashrut. A phrase that is a
    clause of its own goes alone, so the facts beside it (how many diners, how
    far it is sent) stay; any other claim goes as it does from a business's text."""
    if not text or not CLAIM_RE.search(text):
        return text
    parts = _sentences(text)
    # Only a sentence that claims: «הבשר אינו מוצר כשר: …» stays as written.
    parts[::2] = [
        _CLAUSE_PHRASE.sub(lambda m: m.group("start") or "", sentence)
        if sentence_claims(sentence)
        else sentence
        for sentence in parts[::2]
    ]
    return strip_kashrut_claims("".join(parts))


def product_name(name: str) -> str:
    """A product's name without what claims kashrut: «עמדות מזון — כשר למהדרין»
    is «עמדות מזון», and so is «עמדות מזון בהשגחת הרבנות».
    Never empty: a product has to have a name."""
    if not sentence_claims(name):
        return name
    parts = _NAME_SPLIT.split(name)
    kept: list[str] = []
    for part, sep in zip(parts[::2], [*parts[1::2], ""], strict=True):
        if sentence_claims(part):
            part = " ".join(_PHRASE_RE.sub(" ", part).split())
            if sentence_claims(part):  # «לחם בהשגחת הרבנות» is «לחם»
                part = re.split(_SUPERVISED, part, maxsplit=1)[0].strip()
            part = "" if sentence_claims(part) else _LED_TO_IT.sub("", _bare(part))
        if part:
            kept += [part, sep]
        elif kept and _closes(sep):
            # An empty bracket goes whole; one that still holds a word closes.
            kept[-1] = " " if kept[-1].strip() in ("(", "[", "{") else sep
    return "".join(kept[:-1] if kept and not _closes(kept[-1]) else kept).strip() or (
        _NAMELESS
    )


def _bare(part: str) -> str:
    """Without the punctuation that stood next to what was taken out."""
    return part.strip(" :;.–—-")


def _closes(sep: str) -> bool:
    return sep.strip() in (")", "]", "}")


def public_item_name(owner: object, name: Any) -> str | None:
    """The name of something the business sells, for a reader with its row. The
    certificate is read only when the name claims kashrut."""
    if not name or not sentence_claims(str(name)) or not kashrut_gated(owner):
        return name or None
    return product_name(str(name))


def public_item_text(owner: object, text: str | None) -> str | None:
    """The description of something the business sells, as a customer reads it."""
    return product_description(text) if kashrut_gated(owner) else text


def public_offer_name(offer: object) -> str | None:
    """The item a rescue offer names, as a customer reads it; None for a bag.
    The business is read only when the name claims kashrut."""
    name = offer.item_name  # type: ignore[attr-defined]
    if not name or not sentence_claims(name):
        return name  # type: ignore[no-any-return]
    return public_item_name(offer.location.producer, name)  # type: ignore[attr-defined]


def public_product_name(product: object) -> str:
    """The name a customer reads, for a reader that has the database row. The
    business is read only when the name claims kashrut: no query for the rest."""
    name = str(product.name)  # type: ignore[attr-defined]
    if not sentence_claims(name):
        return name
    return public_item_name(product.producer, name) or name  # type: ignore[attr-defined]


def public_product_description(product: object) -> str | None:
    """The description a customer reads, for a reader that has the row."""
    text = getattr(product, "description", None)
    if not text or not CLAIM_RE.search(text):
        return text
    return public_item_text(product.producer, text)  # type: ignore[attr-defined]


def faq_claims(question: str, answer: str) -> bool:
    """«אתם כשרים?» «כן» is a claim though the answer has no such word;
    «לצערנו לא» and «אנחנו לא כשרים» are not."""
    if text_claims(answer):
        return True
    says_no = _SAYS_NO.match(answer.strip()) or _DENIAL_RE.search(answer)
    return text_claims(question) and (not says_no or bool(_SAYS_YES.search(answer)))


def text_claims(text: str) -> bool:
    return claimed_kashrut([text]) is not None


_TEXT_FIELDS = ("description", "short_description", "owner_bio")


def hide_kashrut_claims(out: object) -> None:
    """The public read of a business with no current certificate: every free
    text the owner typed loses its claiming sentences, and a post or a
    question-and-answer that claims it is left out whole. Works on any read
    model that has some of these fields (list, detail); the owner and admin
    models never call it (producer_out._KASHRUT_DAIRY_RAW)."""
    for name in _TEXT_FIELDS:
        if hasattr(out, name):
            setattr(out, name, strip_kashrut_claims(getattr(out, name)))
    if getattr(out, "top_product_name", None):
        out.top_product_name = product_name(out.top_product_name)  # type: ignore[attr-defined]
    for product in getattr(out, "products", ()):
        product.name = product_name(product.name)
        product.description = product_description(product.description)
    if hasattr(out, "posts"):
        out.posts = [p for p in out.posts if not text_claims(p.body)]
    if hasattr(out, "faqs"):
        out.faqs = [f for f in out.faqs if not faq_claims(f.question, f.answer)]


def kashrut_gated(owner: object) -> bool:
    """True when no current certificate stands behind the business, so its
    typed claims are held back (kashrut_status.kashrut_current, the one rule)."""
    from app.services.kashrut_status import kashrut_current  # leaf: no cycle

    return not kashrut_current(
        getattr(owner, "kashrut_verified_at", None),
        getattr(owner, "kashrut_expires_at", None),
    )


def public_text(owner: object, text: str | None) -> str | None:
    """For a reader that has the database row, not the public read model
    (the site chat, a rescue bag's card): the same gate, one field."""
    return strip_kashrut_claims(text) if kashrut_gated(owner) else text
