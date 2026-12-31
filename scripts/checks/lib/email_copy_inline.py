"""
Module:   email_copy_inline
Purpose:  Keep the wording of the emails in the *_copy.py files. A sentence of
          3 Hebrew words or more that a function of an email module builds
          itself counts against the module. A ratchet: what was there when the
          check came in is frozen as a number per file, one more is red, and a
          file that is not listed starts from 0.
Touches:  nothing on a normal run. Writes the baseline under --update-baseline.
Does NOT: look at log lines, at errors the API answers, at single words a
          condition picks, or at constants that already have a name.
Related:  scripts/codemods/email_copy_files.py (finds them, and moves them).
History:  MEH-4467 (Sapir 31/12/2026)
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/codemods"))
from email_copy_files import builds_emails, email_modules, found_in  # noqa: E402

BASELINE = ROOT / "scripts/checks/email-copy-inline-baseline.txt"
FIX = "python3 scripts/codemods/email_copy_files.py --write {file}, then ruff format"


def scan() -> dict[str, list[int]]:
    """{file: the lines that hold a wording}."""
    hits, seen = {}, 0
    for path, tree in email_modules(ROOT):
        seen += 1
        lines = [node.lineno for node, _, _ in found_in(tree)]
        if lines:
            hits[path.relative_to(ROOT).as_posix()] = lines
    if seen < 20:
        sys.exit(f"::error::email-copy: found {seen} email modules, the result is void.")
    return hits


def frozen() -> dict[str, int]:
    if not BASELINE.exists():
        return {}
    rows = (ln.split() for ln in BASELINE.read_text(encoding="utf-8").splitlines() if ln and ln[0] != "#")
    return {file: int(n) for n, file in rows}


def verdict(current: dict[str, int], old: dict[str, int]) -> tuple[list[str], list[str]]:
    """(files with more than was frozen, files with less)."""
    more = [f for f, n in sorted(current.items()) if n > old.get(f, 0)]
    less = [f for f, n in sorted(old.items()) if current.get(f, 0) < n]
    return more, less


def run() -> int:
    lines, old = scan(), frozen()
    current = {f: len(at) for f, at in lines.items()}
    more, less = verdict(current, old)
    print(f"email-copy: {sum(current.values())} wordings inside the code · baseline {sum(old.values())}")
    for file in more:
        print(f"::error::email-copy: {file} builds {current[file]} wordings itself, {old.get(file, 0)} allowed.",
              file=sys.stderr)
        for at in lines[file]:
            print(f"  {file}:{at}", file=sys.stderr)
        print("  Write the text as a named constant in the module's *_copy.py and fill it in with .format().\n"
              f"  This does it for you: {FIX.format(file=file)}", file=sys.stderr)
    if less:
        print("::error::email-copy: fewer than the baseline, good. Shrink it: "
              "bash scripts/checks/email-copy-inline-guard.sh --update-baseline\n  " + "\n  ".join(less),
              file=sys.stderr)
    return 1 if more or less else 0


def write_baseline() -> int:
    current, old = {f: len(at) for f, at in scan().items()}, frozen()
    more, _ = verdict(current, old)
    if more and BASELINE.exists():
        print("::error::email-copy: --update-baseline only shrinks. More than before:\n  " + "\n  ".join(more),
              file=sys.stderr)
        return 1
    BASELINE.write_text(
        "# Written by scripts/checks/email-copy-inline-guard.sh --update-baseline (MEH-4467)\n"
        "# How many email wordings each file still builds inside its code. Only shrinks.\n"
        + "".join(f"{n} {f}\n" for f, n in sorted(current.items())),
        encoding="utf-8",
    )
    print(f"email-copy: wrote {len(current)} files")
    return 0


def self_test() -> int:
    long, short = "אפשר לקרוא אותה בחנות", "היום בלבד"

    def count(body: str) -> int:
        return len(found_in(ast.parse(body)))

    cases = {
        "a sentence in a function": (count(f"def f():\n    body = '{long}'"), 1),
        "an f-string, once": (count(f"def f(n):\n    body = f'{long} {{n}}'"), 1),
        "two words": (count(f"def f():\n    day = '{short}'"), 0),
        "a named constant": (count(f"BODY = '{long}'"), 0),
        "a docstring": (count(f"def f():\n    '''{long}'''"), 0),
        "a log line": (count(f"def f():\n    logger.info('{long}')"), 0),
        "an API error": (count(f"def f():\n    raise HTTPException(400, detail='{long}')"), 0),
        "from a copy file": (count("def f(n):\n    body = texts.BODY.format(n=n)"), 0),
        "sends, so it is an email module": (builds_emails(ast.parse("def f():\n    send_email(a, b, c)")), True),
        "titles, so it is an email module": (builds_emails(ast.parse("def f():\n    subject = x")), True),
        "neither": (builds_emails(ast.parse("def f():\n    body = x")), False),
        "a new file is red": (verdict({"a": 1}, {}), (["a"], [])),
        "one more is red": (verdict({"a": 3}, {"a": 2}), (["a"], [])),
        "the same is green": (verdict({"a": 2}, {"a": 2}), ([], [])),
        "fewer asks to shrink": (verdict({}, {"a": 2}), ([], ["a"])),
    }
    failed = 0
    for name, (got, want) in cases.items():
        failed += got != want
        print(f"  {'ok ' if got == want else 'BAD'} {name}: {got}, want {want}")
    return 1 if failed else 0


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    sys.exit(write_baseline() if "--update-baseline" in sys.argv else run())
