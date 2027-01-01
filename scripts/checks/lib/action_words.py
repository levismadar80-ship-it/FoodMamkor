#!/usr/bin/env python3
"""
Module:   action_words
Purpose:  One wording per action on the site: a text in he.json that is only
          «save», «saving», «send», «close» or «saving failed» is said the one
          way action-words.tsv gives. `--fix` rewrites the others, so a branch
          that meets a conflict in he.json takes either side and runs it again.
Touches:  frontend/messages/he.json, only under --fix.
Does NOT: read en.json, or a text that says more than the action. Where two
          buttons lead is button-destinations-guard.sh.
Related:  messages_hygiene.py (dead keys, copies), owner_word.py (one noun).
History:  MEH-4821 (creation, 1/1/2027).
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

CHECKS = Path(__file__).resolve().parents[1]
HE = CHECKS.parents[1] / "frontend" / "messages" / "he.json"
PAIR = re.compile(r'^(\s*"[^"]+": )("(?:[^"\\]|\\.)*")(,?)$')


def rules() -> list[tuple[re.Pattern[str], str]]:
    rows = [
        line.split("\t")
        for line in (CHECKS / "action-words.tsv").read_text(encoding="utf-8").splitlines()
        if line and not line.startswith("#")
    ]
    return [(re.compile(old), say) for old, say, _action in rows]


def say_instead(text: str, table: list[tuple[re.Pattern[str], str]]) -> str | None:
    """The one wording for this text, or None when the text is free or right."""
    for old, say in table:
        if match := old.fullmatch(text):
            new = match.expand(say)
            return None if new == text else new
    return None


def rewrite(source: str, table: list[tuple[re.Pattern[str], str]]) -> tuple[str, list[str]]:
    out, found = [], []
    for number, line in enumerate(source.split("\n"), 1):
        pair = PAIR.match(line)
        text = json.loads(pair[2]) if pair else ""
        new = say_instead(text, table)
        if pair and new:
            found.append(f"he.json:{number}  {text}  ->  {new}")
            line = f"{pair[1]}{json.dumps(new, ensure_ascii=False)}{pair[3]}"
        out.append(line)
    return "\n".join(out), found


def self_test(table: list[tuple[re.Pattern[str], str]]) -> None:
    cases = {
        "שומרים…": "בשמירה…",
        "שמרו": "שמירה",
        "סגרו": "סגירה",
        "השמירה נכשלה. נסו שוב.": "לא הצלחנו לשמור. נסו שוב.",
        "השאלה לא נשמרה. נסו שוב.": "לא הצלחנו לשמור את השאלה. נסו שוב.",
        "בשמירה…": None,
        "שמירת השעות": None,
        "טוענים את הסל…": None,
        "השינוי לא נשמר, והכול נשאר כמו שהיה.": None,
    }
    for text, want in cases.items():
        got = say_instead(text, table)
        if got != want:
            sys.exit(f"action-words self-test: {text!r} gave {got!r}, not {want!r}")
    for _old, say in table:
        plain = say.replace("\\1", "הטקסט")
        if say_instead(plain, table):
            sys.exit(f"action-words self-test: the table also replaces its own {say!r}")


def main() -> int:
    table = rules()
    self_test(table)
    source = HE.read_text(encoding="utf-8")
    read = sum(1 for line in source.split("\n") if PAIR.match(line))
    if read < 1000:
        sys.exit(f"action-words: read only {read} texts from he.json, so a green here would mean nothing")
    new, found = rewrite(source, table)
    if "--fix" in sys.argv:
        HE.write_text(new, encoding="utf-8")
        print("\n".join(found))
        print(f"action-words: {len(found)} texts rewritten")
        return 0
    if found:
        print("\n".join(found))
        print("An action has one wording on the site (action-words.tsv). Fix: bash scripts/checks/action-words-guard.sh --fix")
        return 1
    print(f"action-words: {read} texts, one wording per action")
    return 0


if __name__ == "__main__":
    sys.exit(main())
