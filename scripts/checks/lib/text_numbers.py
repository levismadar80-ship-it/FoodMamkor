#!/usr/bin/env python3
"""
Module:   text_numbers
Purpose:  A number a text promises (a file size, days, a minimum) is the number
          the code enforces (MEH-4821). Reads the site's Hebrew texts and the
          Hebrew the server writes (emails, WhatsApp, refusals, the assistant),
          and holds each phrase to its row in scripts/checks/text-numbers.tsv.
Inputs:   frontend/messages/he.json, backend/app/**/*.py, the .tsv.
Outputs:  "file<TAB>problem" a line, exit 1 when there is one. --list prints
          every phrase found.
Related:  scripts/checks/text-numbers-guard.sh (the caller);
          frontend/__tests__/TextFactsMatchCode.test.js (keys it holds need no
          row here).
History:  MEH-4821 (creation)
"""

from __future__ import annotations

import math
import re
import sys
from collections import Counter
from fnmatch import fnmatch

import shown_texts
from shown_texts import HE, ROOT

TABLE = "scripts/checks/text-numbers.tsv"
PROMISE = ("backend/app/constants.py", "REPLY_BUSINESS_DAYS")

WORDS = {"פעמיים": 2, "יומיים": 2, "שעתיים": 2, "שבועיים": 2, "חודשיים": 2, "שנתיים": 2}
DAY = 24 * 60 * 60
MB = 1024 * 1024
# What one of each unit is, in the seconds or bytes that code counts in.
SCALE = {"דקות": 60, "שעות": 3600, "שעה": 3600, "ימים": DAY, "יום": DAY, "ימי": DAY, "MB": MB, "מ״ב": MB, "GB": 1024 * MB}
UNIT = (
    r"(?:ימי עסקים|ה?ימים|ימי|יום|ה?שעות|שעה|דקות|שניות|ה?שבועות|ה?חודשים|חודש|שנים|שנה|"
    r"תווים|אותיות|ספרות|מילים|MB|GB|KB|מ״ב|אחוזים|אחוז|פעמים|תמונות|קבצים|צילומים|מוצרים|ביקורות|כניסות|"
    r"עצירות|בתי עסק|סלים|שאלות|בקשות|תוצאות|מפתחות|קישורים|דוכנים|שווקים|ערים|מחירים|תוספות|תאריכים|אזורים)"
)
NUM = r"\d+(?:,\d{3})*(?:\.\d+)?"
PHRASE = re.compile(
    rf"(?<![\d.:/₪{{])(?<!\d-)(?:{NUM}(?:%|\s?{UNIT}(?![א-ת])))|(?<=גיל ){NUM}|(?<=בני ){NUM}|פעמיים(?= ב-\d)"
    rf"|(?<![א-ת])(?:{'|'.join(w for w in WORDS if w != 'פעמיים')})(?![א-ת])"
)


def number(phrase: str) -> float:
    found = re.match(NUM, phrase)
    return float(found[0].replace(",", "")) if found else WORDS[phrase]


def phrases(text: str) -> list[str]:
    return [re.sub(r"\s+", " ", m[0]) for m in PHRASE.finditer(text)]


# Lists of past releases, the admin's own screens and the articles speak of
# other things than what the code does today.
SKIP = ("admin.", "guides.", "whats_new.", "dashboard.producer.whats_new.")
HELD = "frontend/__tests__/TextFactsMatchCode.test.js"
#: «{count, plural, two {יומיים} =72 {עד 3 ימים}}»: a form of the count, not a promise.
FORMS = re.compile(r"(?:\btwo|\bone|=\d+) \{[^{}]*\}")
BUSINESS_DAYS = re.compile(rf"({NUM}) ימי עסקים")
#: An owner picks these days for a shop's own delivery; they promise nothing for us.
NOT_OURS = "backend/app/schemas/delivery_time.py"


def found() -> dict[tuple[str, str], int]:
    """(where, phrase) -> how many times. `where` is a he.json key or a server file."""
    held = set(re.findall(r'"([a-z]\w*(?:\.\w+)+)"', (ROOT / HELD).read_text(encoding="utf-8")))
    site = [
        (key, FORMS.sub(" ", text))
        for key, text in shown_texts.site()
        if not key.startswith(SKIP) and "placeholder" not in key and key not in held
    ]
    # The assistant's files are made from he.json (ChatFaqSync, ChatKnowledgeSync).
    server = [(where, text) for where, text in shown_texts.server() if where != NOT_OURS]
    return Counter(
        (where, phrase)
        for where, text in site + server
        for phrase in phrases(text)
        if not BUSINESS_DAYS.fullmatch(phrase)
    )


def evaluated(code: str) -> tuple[float, bool] | None:
    """A sum of plain numbers, and whether it is a span of time in seconds."""
    span = re.match(r"timedelta\((days|hours|minutes)=([^()]+)\)", code)
    literal = span[2] if span else re.match(r"[\d_.*+ ]*", code)[0]
    if not re.match(r"\d[\d_.*+ ]*$", literal):
        return None
    powers = [[p.split("**") for p in re.split(r"(?<!\*)\*(?!\*)", term)] for term in literal.replace("_", "").split("+")]
    total = sum(math.prod(float(p[0]) ** float(p[1] if p[1:] else 1) for p in term) for term in powers)
    return (total * {"days": DAY, "hours": 3600, "minutes": 60}[span[1]], True) if span else (total, False)


def read_source(source: str) -> tuple[float, bool] | str:
    """`path::NAME`, `path::/a regex whose group is the number/`, `path::count /a regex/`,
    several added up with « + », or what is wrong."""
    if " + " in source:
        parts = [read_source(part) for part in source.split(" + ")]
        wrong = next((part for part in parts if isinstance(part, str)), None)
        return wrong or (sum(part[0] for part in parts), all(part[1] for part in parts))
    path, _, name = source.partition("::")
    file = ROOT / path
    if not file.is_file():
        return f"no file {path}"
    text = file.read_text(encoding="utf-8")
    if name.startswith("count /"):
        return len(re.findall(name[len("count ") :].strip("/"), text, re.M)), False
    if name.startswith("/"):
        hit = re.search(name.strip("/"), text, re.M)
        code = hit[1] if hit else None
    else:
        hit = re.search(rf"^\s*(?:export )?(?:const )?{re.escape(name)}\b(?:\s*:[^=\n]+)?\s*=\s*(.+)$", text, re.M)
        code = hit[1] if hit else None
    value = evaluated(code) if code else None
    return value if value else f"no number at {source}"


def agrees(phrase: str, value: float, is_span: bool) -> bool:
    n = number(phrase)
    unit = next((SCALE[u] for u in SCALE if phrase.endswith(u)), None)
    dual = {"יומיים": DAY, "שעתיים": 3600, "שבועיים": 7 * DAY, "חודשיים": 30 * DAY, "שנתיים": 365 * DAY}
    if phrase in dual:
        return value == n * dual[phrase] or (not is_span and value in (n, n * dual[phrase] / DAY, n * dual[phrase] / 3600))
    if phrase.endswith("שבועות") or phrase.endswith("השבועות"):
        unit = 7 * DAY
        if not is_span and value == n * 7:
            return True
    if phrase.endswith("שנים"):
        # A leap day or two inside the span still is that many years.
        return is_span and 0 <= value / DAY - n * 365 <= n / 2
    if is_span:
        return unit is not None and value == n * unit
    # Plain numbers say the unit in their name; bytes and milliseconds are scaled.
    return value == n or (unit is not None and value in (n * unit, n * unit * 1000))


def rows() -> list[list[str]]:
    lines = (ROOT / TABLE).read_text(encoding="utf-8").splitlines()
    return [line.split("\t") for line in lines if line and not line.startswith("#")]


def problems(seen: dict[tuple[str, str], int], table: list[list[str]]) -> list[str]:
    out, used = [], set()
    for (where, phrase), _ in sorted(seen.items()):
        row = next((i for i, r in enumerate(table) if r[1] in (phrase, "*") and fnmatch(where, r[0])), None)
        if row is None:
            out.append(f"{where}\t«{phrase}» has no row: name the code that enforces it, or why none does")
        else:
            used.add(row)
    for i, row in enumerate(table):
        at = f"{row[0]} «{row[1]}»"
        if len(row) != 3 or not row[2].strip():
            out.append(f"{TABLE}\t{at}: a row is where, phrase, source")
        elif i not in used:
            out.append(f"{TABLE}\t{at}: no text says it any more; delete the row")
        elif not row[2].startswith("note: "):
            for source in row[2].split(" ; "):
                value = read_source(source)
                if isinstance(value, str):
                    out.append(f"{TABLE}\t{at}: {value}")
                elif not agrees(row[1], *value):
                    out.append(f"{row[0]}\tthe text says «{row[1]}», {source} says {value[0]:g}")
    return out


def promise_problems() -> list[str]:
    """«תוך 3 ימי עסקים» everywhere is the one constant."""
    value = read_source("::".join(PROMISE))
    if isinstance(value, str):
        return [value]
    texts = [t for t in shown_texts.site() if not t[0].startswith(SKIP)] + [t for t in shown_texts.server() if t[0] != NOT_OURS]
    hits = [(where, m[1]) for where, text in texts for m in BUSINESS_DAYS.finditer(text)]
    if len(hits) < 30:
        return [f"{HE}\tonly {len(hits)} texts with «ימי עסקים» found, expected 30 or more"]
    return [f"{where}\tpromises {n} business days, {PROMISE[1]} says {value[0]:g}" for where, n in hits if float(n) != value[0]]


def self_test() -> bool:
    good = phrases("עד 4MB, תוך 30 יום, ל-7 ימים, גיל 18, פעמיים ב-30 יום, יומיים") == [
        "4MB", "30 יום", "7 ימים", "18", "פעמיים", "30 יום", "יומיים",
    ]
    good &= phrases("בין 7-10 ספרות, 12:30, חד-פעמיים, 24/7, {days} ימים") == []
    good &= agrees("4MB", 4 * MB, False) and not agrees("5MB", 4 * MB, False)
    good &= agrees("48 שעות", 48 * 3600, True) and agrees("יומיים", 48, False) and not agrees("24 שעות", 48 * 3600, True)
    good &= evaluated("timedelta(days=7 * 365 + 2)") == (2557 * DAY, True)
    good &= len(problems({("a.b", "9 ימים"): 1}, [])) == 1
    good &= not problems({("a.b", "9 ימים"): 1}, [["a.*", "9 ימים", "note: an example"]])
    good &= len(problems({}, [["a.b", "9 ימים", "note: an example"]])) == 1
    good &= len(problems({("a.b", "9 ימים"): 1}, [["a.b", "9 ימים", "no/such.py::X"]])) == 1
    return good


def main() -> int:
    if not self_test():
        print("::error::text-numbers: self-test failed, the result below is void", file=sys.stderr)
        return 1
    seen = found()
    if "--list" in sys.argv:
        for (where, phrase), times in sorted(seen.items()):
            print(where, phrase, times, sep="\t")
        return 0
    bad = ([] if len(seen) > 100 else [f"{HE}\tonly {len(seen)} phrases found, NOT passing"]) + problems(seen, rows()) + promise_problems()
    for line in bad:
        print(f"::error::text-numbers: {line}", file=sys.stderr)
    if bad:
        print(f"  Rows and how to write one: {TABLE}", file=sys.stderr)
    print(f"text-numbers: {len(seen)} numbers in texts, {len(rows())} rows, {len(bad)} problem(s)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
