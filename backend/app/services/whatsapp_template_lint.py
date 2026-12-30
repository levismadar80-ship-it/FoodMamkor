"""
Module:   whatsapp_template_lint
Purpose:  Check a WhatsApp template body against Meta's automatic rejection
          rules BEFORE it is submitted, so a rejection costs a test run and
          not a round trip through Business Manager.
Touches:  nothing (pure text).
Does NOT: know the approved bodies (whatsapp_template_bodies.META_BODIES) or
          send anything (services/whatsapp.py).
Related:  tests/test_whatsapp_template_lint.py (rules anchored on Meta's real
          verdicts of 18/11/2026).
History:  MEH-3296 — Meta blocked product_order_new_v1 and
          product_order_confirmed_v1 before submit on 18/11 («too many
          variables for its length», error 2388293).

Rules (Meta publishes no thresholds; these are the industry's, and the two
ratio rules reproduce Meta's 18/11 verdicts exactly — 2 blocked, 4 passed):
  1. Variables are {{1}}..{{n}}, each once, in order (Twilio, Maqsam).
  2. No variable at the very start or end; punctuation does not count as
     separation (Meta error 2388299).
  3. No two variables with only spaces or punctuation between them.
  4. Ratio (Meta error 2388293): total words >= 3n + 1 (Syniverse, Spur,
     Chakra) AND words with no variable >= 2n + 1 (Twilio).

The whole message (Sapir 30/12/2026: «אני מגיע/ה לאסוף» stood in the text and
again on the button right under it), `message_problems`:
  5. Two words or more that stand in the header, the text or a button do not
     come back in another of the three. «בית העסק» and the like may (_COMMON).
  6. No address in the text: it goes on a button.
  7. Meta's lengths: header 60, text 1024, footer 60, button 25.
  8. No words that made Meta file an order message as MARKETING (_OFFER).
  9. No «יש עדכון חדש»: the message is the update, so it says the news itself
     (Sapir 30/12/2026, _EMPTY_NEWS).
Not caught: the same thing said in other words.

Usage before submitting a new template (from backend/):
  python -m app.services.whatsapp_template_lint < body.txt
  python -m app.services.whatsapp_template_lint templates.json
The file is a list in the shape Meta's API takes (name, components).
"""

from __future__ import annotations

import json
import re
import sys
from itertools import combinations
from pathlib import Path
from typing import Any

VAR = re.compile(r"\{\{(\d+)\}\}")
# Anything that is not a letter or digit: spaces, punctuation, ₪, dashes.
_NO_WORD = re.compile(r"^[\W_]*$")


def _ratio_problems(body: str, n: int) -> list[str]:
    tokens = body.split()
    static = [t for t in tokens if not VAR.search(t) and not _NO_WORD.match(t)]
    problems = []
    if len(tokens) < 3 * n + 1:
        problems.append(
            f"too many variables for its length: {len(tokens)} words, "
            f"{n} variables need at least {3 * n + 1}"
        )
    if len(static) < 2 * n + 1:
        problems.append(
            f"too few words without a variable: {len(static)}, "
            f"{n} variables need at least {2 * n + 1}"
        )
    return problems


def lint(body: str) -> list[str]:
    """Every rule the body breaks, in words; [] when it should pass."""
    numbers = [int(m) for m in VAR.findall(body)]
    n = len(numbers)
    if n == 0:
        return []
    problems = []
    if numbers != list(range(1, n + 1)):
        problems.append(f"variables must be {{{{1}}}}..{{{{{n}}}}} once each, in order")
    parts = VAR.split(body)
    texts = parts[0::2]  # the text before, between and after the variables
    if _NO_WORD.match(texts[0]):
        problems.append("starts with a variable")
    if _NO_WORD.match(texts[-1]):
        problems.append("ends with a variable")
    if any(_NO_WORD.match(t) for t in texts[1:-1]):
        problems.append("two variables with no word between them")
    return problems + _ratio_problems(body, n)


# Meta's caps, in characters.
CAPS = {"header": 60, "text": 1024, "footer": 60, "button": 25}
_WORD = re.compile(r"[^\W\d_]+(?:/[^\W\d_]+)*")
_ADDRESS = re.compile(r"https?://|www\.|\b[\w-]+\.(?:co\.il|com)\b")
# Names of things, not news: a message can need them in two places.
_COMMON = {"בית העסק", "מבית העסק", "the business", "your order", "the order"}

# Meta's verdicts on the category: product_order_change_v1 (21/11/2026) and
# product_order_custom_received_v2 (30/12/2026) read as an offer, not as news
# about the person's own order. The two texts are the evidence; Meta gave no
# reason.
_OFFER = re.compile(r"(?<!\w)(?:מציעה?|מציעים|עם מחיר)(?!\w)")

# News about there being news. Seven real messages of food businesses to their
# customers were compared on 30/12/2026; none of them says it.
_EMPTY_NEWS = re.compile(r"(?<!\w)(?:עדכון חדש|עדכונים חדשים)(?!\w)")


def _pairs(text: str) -> list[str]:
    """Every two neighbouring words, not across a sentence, line or {{n}}."""
    found = []
    for piece in re.split(r"[.,:;?!\n«»\"]|\{\{\d+\}\}", text.lower()):
        words = _WORD.findall(piece)
        found += [f"{a} {b}" for a, b in zip(words, words[1:], strict=False)]
    return found


def repeats(parts: list[tuple[str, str]]) -> list[str]:
    """Words said in two parts of one message; parts are (what it is, text)."""
    problems = []
    for (one, first), (two, second) in combinations(parts, 2):
        again = set(_pairs(second)) - _COMMON
        for pair in dict.fromkeys(_pairs(first)):
            if pair in again:
                problems.append(f"«{pair}» is in the {one} and again in the {two}")
    return problems


def message_problems(
    text: str, header: str = "", footer: str = "", buttons: tuple[str, ...] = ()
) -> list[str]:
    """Everything wrong with a whole message: the text by Meta's rules, and
    the header, text and buttons read together."""
    labels = [("button", b) for b in buttons]
    parts = [("header", header), ("text", text), *labels]
    problems = lint(text) + repeats(parts)
    if _ADDRESS.search(text):
        problems.append("an address in the text: put it on a button")
    for offer in _OFFER.findall(text):
        problems.append(f"«{offer}» reads as an offer: say what happened to the order")
    for empty in _EMPTY_NEWS.findall(f"{header}\n{text}"):
        problems.append(f"«{empty}» says nothing: open with the news itself")
    for kind, value in [*parts, ("footer", footer)]:
        if len(value) > CAPS[kind]:
            problems.append(f"{kind} is {len(value)} long, the cap is {CAPS[kind]}")
    return problems


def template_problems(template: dict[str, Any]) -> list[str]:
    """`message_problems` for one template in the shape Meta's API takes."""
    by_type = {c["type"].upper(): c for c in template["components"]}
    return message_problems(
        by_type["BODY"]["text"],
        by_type.get("HEADER", {}).get("text", ""),
        by_type.get("FOOTER", {}).get("text", ""),
        tuple(b["text"] for b in by_type.get("BUTTONS", {}).get("buttons", [])),
    )


def _check_file(path: str) -> int:
    templates = json.loads(Path(path).read_text(encoding="utf-8"))
    bad = 0
    for template in templates:
        for problem in template_problems(template):
            bad += 1
            print(f"FAIL: {template['name']}: {problem}")
    print(f"{len(templates)} templates, {bad} problems")
    return 1 if bad or not templates else 0


def main() -> int:
    if len(sys.argv) > 1:
        return _check_file(sys.argv[1])
    problems = lint(sys.stdin.read())
    for p in problems:
        print(f"FAIL: {p}")
    if not problems:
        print("OK")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
