"""
Module:   as_utc
Purpose:  MEH-3531 step 5 codemod. Replaces every hand-written "a naive value
          is UTC" conversion in backend/app with the one owner,
          `app.models.utc_datetime.as_utc`, and adds its import.
Touches:  the Python files named on the command line (default: backend/app).
Does NOT: touch app/models/utc_datetime.py (the owner) or app/utils/clock.py
          (models import the clock, so the clock cannot import models; its
          two copies are listed in utc-owner-guard.sh). It prints every line
          it could not rewrite, for a hand edit.
Shapes rewritten (U = timezone.utc | UTC | ZoneInfo("UTC") | dt_timezone.utc):
  1. `if X.tzinfo is None:` + next line `X = X.replace(tzinfo=U)`
     -> `X = as_utc(X)`
  2. `X if X.tzinfo [is not None] else X.replace(tzinfo=U)` -> `as_utc(X)`
  3. `X.replace(tzinfo=U)` where X is a dotted name, a call with no nested
     parentheses, or one parenthesised expression -> `as_utc(X)`
Equivalence: for a naive value (taken as UTC) and an aware UTC value the
          result is the same instant, aware UTC. An aware non-UTC value is now
          converted instead of relabelled, which is the fix.
Safe to run twice: a rewritten file has no `replace(tzinfo=U)` left.

USAGE
  python3 scripts/codemods/as_utc.py [FILE...]
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKIP = {"app/models/utc_datetime.py", "app/utils/clock.py"}
U = r'(?:timezone\.utc|dt_timezone\.utc|UTC|ZoneInfo\("UTC"\))'
NAME = r"[A-Za-z_][\w.]*"
OPERAND = rf'(?:{NAME}\([^()]*\)|{NAME}|\([^()]*\))'
IMPORT = "from app.models.utc_datetime import as_utc"

SHAPE1 = re.compile(
    rf"^(?P<ind>[ \t]*)(?:el)?if (?P<x>{NAME})\.tzinfo is None:\n"
    rf"(?P=ind)[ \t]+(?P=x) = (?P=x)\.replace\(tzinfo={U}\)\n",
    re.M,
)
SHAPE2 = re.compile(
    rf"(?P<x>{NAME}) if (?P=x)\.tzinfo(?: is not None)? else (?P=x)\.replace\(tzinfo={U}\)"
)
SHAPE3 = re.compile(rf"(?P<x>{OPERAND})\.replace\(tzinfo={U}\)")


def _shape1(m: re.Match[str]) -> str:
    return f"{m['ind']}{m['x']} = as_utc({m['x']})\n"


def _shape3(m: re.Match[str]) -> str:
    x = m["x"]
    if x.startswith("(") and x.endswith(")"):
        x = x[1:-1]
    return f"as_utc({x})"


def add_import(text: str) -> str:
    if re.search(r"^from app\.models\.utc_datetime import .*\bas_utc\b", text, re.M):
        return text
    lines = text.split("\n")
    last = None
    for i, line in enumerate(lines):
        if line.startswith(("from app.", "import app.")) and not line.endswith("("):
            last = i
    if last is None:  # no app import yet: after the last top-level import
        for i, line in enumerate(lines):
            if line.startswith(("import ", "from ")) and not line.endswith("("):
                last = i
    assert last is not None
    lines.insert(last + 1, IMPORT)
    return "\n".join(lines)


def rewrite(path: Path) -> tuple[bool, list[str]]:
    text = path.read_text(encoding="utf-8")
    new = SHAPE1.sub(_shape1, text)
    new = SHAPE2.sub(lambda m: f"as_utc({m['x']})", new)
    new = SHAPE3.sub(_shape3, new)
    left = [
        f"{path.relative_to(ROOT)}:{n}: {line.strip()}"
        for n, line in enumerate(new.split("\n"), 1)
        if re.search(rf"replace\(tzinfo={U}\)", line)
    ]
    if new == text:
        return False, left
    path.write_text(add_import(new), encoding="utf-8")
    return True, left


def main(argv: list[str]) -> int:
    files = [Path(a).resolve() for a in argv] or sorted((ROOT / "backend/app").rglob("*.py"))
    changed, left = 0, []
    for f in files:
        rel = f.relative_to(ROOT / "backend").as_posix() if "backend" in f.parts else ""
        if rel in SKIP:
            continue
        did, rest = rewrite(f)
        changed += did
        left += rest
    print(f"as_utc codemod: {changed} files changed, {len(left)} sites left for a hand edit")
    for line in left:
        print("  " + line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
