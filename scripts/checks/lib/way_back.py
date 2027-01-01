#!/usr/bin/env python3
"""
Module:   way_back
Purpose:  The button next to a red one («ביטול ההזמנה», «מחיקה») always says
          «חזרה». «ביטול» beside «ביטול ההזמנה» does not say which of the two
          cancels, and «לא» needs the question read again. Finds the button that
          follows each red button in the same row, and reads its text.
Touches:  nothing.
Does NOT: see a red button that stands alone, or a way out drawn by another
          component than the red button's own (a plain X is ui/WindowHead).
Related:  button_destinations.py (reads the texts), action_words.py.
History:  MEH-4821 (creation, the interface inventory of 1/1/2027).
"""

from __future__ import annotations

import json
import re
import sys

from button_destinations import FRONTEND, NAMESPACE, labels

SAY = "חזרה"
# Also right: a way out that names where it leads or what it keeps, and the second try that stands in the red button's place.
FINE = re.compile(r"חזרה( .+)?|להשאיר .+|נסו שוב")
BUTTON = re.compile(r"<(Button|Pressable)\b((?:[^>]|(?<==)>)*)>(.*?)</\1>", re.S)
RED = re.compile(r'variant=(?:"danger"|\{[^}]*"danger"[^}]*\})')
ROW = re.compile(r"<ActionRow\b[^>]*>(.*?)</ActionRow>", re.S)
# How far apart two buttons of one row can stand: closing tags and a condition, no other element.
GAP = re.compile(r"^[^<]*(?:</?>[^<]*)*$")


def ways_out(source: str, messages: dict) -> list[str]:
    """The texts of the button beside each red button, on either side."""
    spaces = {m[1]: m[2] or m[3] or "" for m in NAMESPACE.finditer(source)}
    found = list(BUTTON.finditer(source))
    out = []
    for a, b in zip(found, found[1:]):
        red = [bool(RED.search(x[2])) for x in (a, b)]
        if sum(red) == 1 and GAP.match(source[a.end():b.start()]):
            out.extend(labels((b if red[0] else a)[3], spaces, messages))
    # A row of buttons where a third one can come between the two (a second try).
    for row in ROW.finditer(source):
        buttons = list(BUTTON.finditer(row[1]))
        if any(RED.search(b[2]) for b in buttons):
            out.extend(t for b in buttons if not RED.search(b[2]) for t in labels(b[3], spaces, messages))
    return out


def self_test() -> None:
    messages = {"a": {"del": "מחיקה", "no": "ביטול", "back": "חזרה"}}
    use = 'const t = useTranslations("a");\n'
    red = '<Button variant="danger" onClick={() => go()}>{t("del")}</Button>'
    cases = {
        "after": (red + '\n  <Button variant="outlined">{t("no")}</Button>', ["ביטול"]),
        "before": ('<Button onClick={() => x()}>{t("back")}</Button>\n' + red, ["חזרה"]),
        "another row": (red + '</div><p>x</p><Button>{t("no")}</Button>', []),
        "a third between": (f'<ActionRow>{red}<i>{{bad && (<Button>{{t("back")}}</Button>)}}</i><b /><Button>{{t("no")}}</Button></ActionRow>', ["חזרה", "ביטול"]),
        "no red button": ('<Button>{t("del")}</Button><Button>{t("no")}</Button>', []),
    }
    for name, (code, want) in cases.items():
        got = ways_out(use + code, messages)
        if got != want:
            sys.exit(f"way-back self-test «{name}»: {got} instead of {want}")


def main() -> int:
    self_test()
    messages = json.loads((FRONTEND / "messages" / "he.json").read_text(encoding="utf-8"))
    seen, bad = 0, []
    for folder in ("app", "components"):
        for path in sorted((FRONTEND / folder).rglob("*.js*")):
            if path.is_file() and path.suffix in (".js", ".jsx"):
                for text in ways_out(path.read_text(encoding="utf-8"), messages):
                    seen += 1
                    if not FINE.fullmatch(text):
                        bad.append(f"{path.relative_to(FRONTEND).as_posix()}  {text}")
    if seen < 10:
        sys.exit(f"way-back: found only {seen} buttons beside a red one, so a green here would mean nothing")
    if bad:
        print("\n".join(bad))
        print(f"The button beside a red one says «{SAY}» (he.json: common.back).")
        return 1
    print(f"way-back: {seen} buttons beside a red one, all say «{SAY}»")
    return 0


if __name__ == "__main__":
    sys.exit(main())
