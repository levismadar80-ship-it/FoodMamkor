#!/usr/bin/env python3
"""One word for what a business gets, in every text its owner reads (ADR-049).

Purpose:  keep one name for the shop a business has here, and make changing it one command.

The word, the old words, and where owners read are in owner-word.json, with other things that must keep one name. The
guard owner-word-guard.sh runs `check`; the other modes are for changing the
word later (Sapir 23/12/2026: «אם אני ארצה להחליף בעתיד»).

    python scripts/checks/owner_word.py check             # exit 1 on an old word
    python scripts/checks/owner_word.py list              # every sentence with the word
    python scripts/checks/owner_word.py prepare <word> <out.tsv>
    python scripts/checks/owner_word.py apply <in.tsv>    # site texts only
    python scripts/checks/owner_word.py --self-test

`prepare` swaps the word only. Hebrew verbs and adjectives around it follow
its gender, and nothing here can fix them, so a person reads the third column
before `apply`. Not a variable inside the sentences for the same reason.
Does NOT read: customer texts, the terms, admin screens, en.json, WhatsApp
templates (Meta holds those), or the outreach skill (outreach-wording-guard).
"""

from __future__ import annotations

import ast
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG = json.loads((Path(__file__).with_name("owner-word.json")).read_text("utf-8"))
HE = ROOT / "frontend" / "messages" / "he.json"
START, END = r"(?<![א-ת])([והבלמכש]{0,3})", r"(?![א-ת])"
# «מדף» is a shelf, unless a business follows it: «מדף בית העסק» is «from the page».
OLD = re.compile(
    START + "(?:" + "|".join(CONFIG["old"]) + ")(?:(?<!מדף)|(?= (?:בית העסק|העסק|של |שלכם)))" + END
)
# «אתר» is still Mehamakor, or a site the owner has elsewhere: only «her site here» is old.
OLD_HERE = re.compile(START + "(?:" + "|".join(CONFIG["old_here"]) + ")" + END)
ALLOWED = re.compile("|".join(CONFIG["allowed_phrases"]))
NAMES = [(re.compile(START + f"(?:{n['old']})" + END), n["say"], re.compile(n["unless"])) for n in CONFIG["other_names"]]
# Every use of the word but a physical shop; the reader of `prepare` drops the rest.
CURRENT = re.compile(START + CONFIG["word"] + END + r"(?! (?:פיזית|או |מעדנייה))")


def leaves(node, path=()):
    """Yield (dotted key, text) for every string in a message tree."""
    items = node.items() if isinstance(node, dict) else enumerate(node)
    for key, value in items:
        here = (*path, str(key))
        if isinstance(value, (dict, list)):
            yield from leaves(value, here)
        elif isinstance(value, str):
            yield ".".join(here), value


def python_texts(source: str):
    """Yield (line, text) for each string literal that is not a docstring."""
    tree = ast.parse(source)
    docs = {
        id(node.body[0].value)
        for node in ast.walk(tree)
        if isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
        and node.body
        and isinstance(node.body[0], ast.Expr)
    }
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in docs:
            yield node.lineno, node.value


def owner_texts():
    """Every text an owner reads, as (place, text)."""
    prefixes = tuple(CONFIG["site_prefixes"])
    for key, text in leaves(json.loads(HE.read_text("utf-8"))):
        if key.startswith(prefixes):
            yield key, text
    for name in CONFIG["python_files"]:
        for line, text in python_texts((ROOT / name).read_text("utf-8")):
            yield f"{name}:{line}", text


def old_word_in(text: str) -> bool:
    """True when an old word is left after the allowed phrases are taken out."""
    return bool(OLD.search(ALLOWED.sub(" ", text)) or OLD_HERE.search(text))


def second_name_in(text: str) -> str | None:
    """The one name to use, when the text calls a thing by its other name."""
    for old, say, unless in NAMES:
        if old.search(unless.sub(" ", text)):
            return say
    return None


def check() -> int:
    """Print each owner text that uses an old word, and each unused exception."""
    exceptions, used, read, bad = CONFIG["exceptions"], set(), 0, 0
    for place, text in owner_texts():
        read += 1
        say = CONFIG["word"] if old_word_in(text) else second_name_in(text)
        if not say:
            continue
        key = f"{place.rsplit(':', 1)[0]}: {text.strip()[:30]}" if ".py:" in place else place
        if key in exceptions:
            used.add(key)
            continue
        bad += 1
        print(f"FAIL {place}: say «{say}»: {text.strip()[:160]}")
    for key in sorted(set(exceptions) - used):
        bad += 1
        print(f"FAIL unused exception «{key}»: take it out of owner-word.json")
    if read < CONFIG["min_texts"]:
        print(f"FAIL read only {read} texts, expected at least {CONFIG['min_texts']}")
        return 1
    if bad:
        print(f"Say «ה{CONFIG['word']} שלכם» for what the business has here, «{CONFIG['ours']}» for our site (ADR-049).")
        return 1
    print(f"OK owner-word: {read} owner texts, one word.")
    return 0


def rows():
    return [(place, text) for place, text in owner_texts() if CURRENT.search(text)]


def prepare(word: str, out: str) -> int:
    """Write place, sentence now, sentence with `word`: a draft to be read."""
    def cell(text):
        return json.dumps(text, ensure_ascii=False)

    found = rows()
    lines = [f"{p}\t{cell(t)}\t{cell(CURRENT.sub(lambda m: m.group(1) + word, t))}" for p, t in found]
    Path(out).write_text("\n".join(lines) + "\n", "utf-8")
    print(f"{len(found)} sentences in {out}. Read the third column before apply.")
    return 0


def apply(path: str) -> int:
    """Write the third column into he.json; list the Python lines to edit by hand."""
    data, done, by_hand, stale = json.loads(HE.read_text("utf-8")), 0, [], []
    for line in Path(path).read_text("utf-8").splitlines():
        place, now, new = line.split("\t")
        now, new = json.loads(now), json.loads(new)
        if ".py:" in place:
            by_hand.append(place)
            continue
        *parents, last = place.split(".")
        node = data
        for part in parents:
            node = node[int(part)] if isinstance(node, list) else node[part]
        last = int(last) if isinstance(node, list) else last
        if node[last] == new:
            continue
        if node[last] != now:
            stale.append(place)
            continue
        node[last] = new
        done += 1
    HE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"{done} site sentences changed. By hand: {len(by_hand)}. Changed since prepare: {len(stale)}.")
    print("\n".join(by_hand + [f"stale {p}" for p in stale]))
    print("Next: word and old in owner-word.json, retired-wording.tsv, en.json, ADR-049.")
    return 1 if stale else 0


def self_test() -> int:
    cases = [
        ("העמוד שלכם נשלח לבדיקה", True),  # retired-ok: a self-test case
        ("יופיע בעמוד העסק", True),
        ("הדף של {name} מוכן", True),
        ("האתר שלכם נשלח לבדיקה", True),  # retired-ok: a self-test case
        ("נכין לכם אתר במהמקור", True),  # retired-ok: a self-test case
        ("החנות שלכם נשלחה לבדיקה", False),
        ("הזמנות מהאתר", False),
        ("אתר אחר שיש לכם", False),
        ("חזרה לעמוד ההזמנות", False),
        ("לעמוד בדרישות החוק", False),
        ("צפיות בעמוד. חזרה לדף הבית", True),
        ("מוצרי מדף", False),
        ("להגיב מדף בית העסק", True),
    ]
    wrong = [text for text, expected in cases if old_word_in(text) != expected]
    names = [
        ("הפרופיל נשלח לבדיקה", "החנות שלכם"),
        ("הפרופיל שלכם בגוגל", None),
        ("לשנות תמונת פרופיל", None),
        ("העתיקו לינק", "קישור"),
        ("המחיר שהקונים רואים", "לקוחות"),
        ("אנשים קונים מאנשים", None),
    ]
    wrong += [text for text, expected in names if second_name_in(text) != expected]
    listed = [("החנות עונה לבד", True), ("חנות פיזית או דוכן", False)]
    wrong += [text for text, expected in listed if bool(CURRENT.search(text)) != expected]
    docstring = 'def f():\n    """העמוד שלכם"""\n    return "האתר שלכם"\n'  # retired-ok: a self-test case
    if [t for _, t in python_texts(docstring)] != ["האתר שלכם"]:
        wrong.append("docstring read as copy")
    for text in wrong:
        print(f"FAIL self-test: {text}")
    print("owner-word self-test:", "FAILED" if wrong else "OK")
    return 1 if wrong else 0


def main(argv: list[str]) -> int:
    match argv:
        case ["check"]:
            return self_test() or check()
        case ["list"]:
            print("\n".join(f"{p}\t{t}" for p, t in rows()))
            return 0
        case ["prepare", word, out]:
            return prepare(word, out)
        case ["apply", path]:
            return apply(path)
        case ["--self-test"]:
            return self_test()
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
