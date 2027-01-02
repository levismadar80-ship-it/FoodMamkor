"""
Module:   time_words
Purpose:  A NEW text, in frontend/messages/he.json or written by the server
          (emails, WhatsApp, refusals, the assistant), that speaks of «this year»,
          «soon» or «lately» with no date says something that turns false by
          itself. It needs a year or a date placeholder, or a line with a
          reason in scripts/checks/time-words.tsv.
Touches:  nothing (read-only).
Does NOT: read admin.* and dashboard.* (labels over live data, where «החודש» is
          the current month), en.json, backend/app/data/chat_*.json (made from
          he.json), or the database. It cannot see a claim
          that ages with no time word («70 kinds of trees»); a reader does.
Related:  scripts/checks/lib/copy_repeat.py (the same file reader);
          scripts/checks/page-dates-guard.sh (dates printed on legal pages).
History:  MEH-4467 (30/12/2026: a farm's story said «השנה» with no year, and
          Sapir asked how to stop it from happening again).
"""

from __future__ import annotations

import re
import sys

import shown_texts
from shown_texts import ROOT

REASONS = ROOT / "scripts/checks/time-words.tsv"
SKIP = ("admin.", "dashboard.")
WORD = re.compile(
    r"(?<![א-ת])[ושמבלכ]?(?:השנה|העונה|עונת|השבוע|החודש|לאחרונה|בקרוב|מעכשיו|כיום|כעת|בימים אלה)(?![א-ת])"
)
# A holiday, «the weekend» and «all week» name no moment.
TIMELESS = re.compile(r"ראש השנה|(?:סוף|סופי) השבוע|כל השבוע")
DATED = re.compile(r"20[2-9]\d|\{(?:date|when|time|month|until)\b")


def hits(flat: dict[str, str]) -> dict[str, str]:
    """Key -> the time word, for every undated text."""
    out = {}
    for key, value in flat.items():
        found = WORD.search(TIMELESS.sub(" ", value))
        if found and not key.startswith(SKIP) and not DATED.search(value):
            out[key] = found[0]
    return out


def read_server() -> dict[str, str]:
    """`file#word` -> the line that says it, so one reason covers one word of one file."""
    lines = [(where, line) for where, text in shown_texts.server() for line in text.splitlines()]
    return {f"{where}#{word}": line for where, line in lines for word in hits({"": line}).values()}


def read_reasons(text: str) -> dict[str, str]:
    rows = [ln.split("\t") for ln in text.splitlines() if ln and not ln.startswith("#")]
    return {r[0]: r[1].strip() if len(r) > 1 else "" for r in rows}


def problems(flat: dict[str, str], reasons: dict[str, str]) -> list[str]:
    found = hits(flat)
    out = [f"{k}: «{w}» with no year or date: {flat[k]}" for k, w in found.items() if k not in reasons]
    out += [f"{k}: listed with no reason" for k, why in reasons.items() if not why]
    out += [f"{k}: listed, but it has no undated time word any more; delete the line" for k in reasons if k not in found]
    return out


def self_test() -> bool:
    cases = [
        ("no year", "השנה השמן מגיע מחמישה זנים.", 1),
        ("a year", "במסיק של 2026 הפיקו שם שמן. השנה היה גשם.", 0),
        ("a date placeholder", "עודכן לאחרונה: {date}", 0),
        ("the holiday", "מארז לראש השנה", 0),
        ("the weekend", "הזמנות מראש לסוף השבוע", 0),
        ("another word that holds it", "השנהב", 0),
    ]
    good = all(len(problems({"stories.x": text}, {})) == want for _, text, want in cases)
    good &= not problems({"admin.x": "הזמנות החודש"}, {})
    good &= not problems({"stories.x": "חוזרים בקרוב"}, {"stories.x": "a live label"})
    good &= len(problems({"stories.x": "חוזרים בקרוב"}, {"stories.x": ""})) == 1
    good &= len(problems({"stories.x": "שלום"}, {"stories.x": "a live label"})) == 1
    return good


def main() -> int:
    if not self_test():
        print("::error::time-words: self-test failed, the result below is void", file=sys.stderr)
        return 1
    flat = dict(shown_texts.site())
    if len(flat) < 100:
        print(f"::error::time-words: parsed only {len(flat)} strings, NOT passing", file=sys.stderr)
        return 1
    flat |= read_server()
    bad = problems(flat, read_reasons(REASONS.read_text(encoding="utf-8")))
    for line in bad:
        print(f"::error::time-words: {line}", file=sys.stderr)
    if bad:
        print("  Write the year or the date in the text. If it cannot go stale (the site shows it only"
              " while it is true), add «key<TAB>why» to scripts/checks/time-words.tsv.", file=sys.stderr)
    print(f"time-words: {len(flat)} strings read, {len(hits(flat))} listed with a reason, {len(bad)} problem(s)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
