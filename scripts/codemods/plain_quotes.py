#!/usr/bin/env python3
"""
Module:   plain_quotes
Purpose:  Turn the angle quotes «…» into plain " in every text the site can
          show or send, and (--check) fail when a new one is written.
Touches:  frontend/messages/*.json, string literals in backend/app, tests and
          the frontend, hand-kept JSON data. Never comments or docstrings.
Does NOT: change a word, or the texts in SKIP_FILES / SKIP_KEYS (each with its
          reason). JavaScript is read by plain_quotes.mjs, next to this file.
Related:  scripts/checks/plain-quotes-guard.sh (runs --check),
          frontend/__tests__/PlainQuotes.test.js (runs the JavaScript half).
History:  MEH-4467 (creation, Sapir's card 31/12/2026).

Safe to run again after every merge:
  python3 scripts/codemods/plain_quotes.py           # rewrite
  python3 scripts/codemods/plain_quotes.py --check   # list what is left
"""
from __future__ import annotations

import ast
import hashlib
import io
import json
import re
import subprocess
import sys
import tokenize
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ANGLE = re.compile("[«»]")
STRING = re.compile(r'"(?:[^"\\]|\\.)*"')

# Files whose «» stay, and why.
SKIP_FILES = {
    "backend/app/services/whatsapp_template_bodies.py": "word for word what Meta approved",
}
# Tests that pin a text this file does not change: Meta's templates, the terms,
# a tool's own log, the owner-message rules (.claude/hooks/agent_guardrails.py).
KEEP_TESTS = {
    "tests/test_agent_guardrails.py",
    "tests/test_ai_golden_chat.py",
    "tests/test_db_schema_doc.py",
    "tests/test_meh4167_open_session.py",
    "tests/test_meh4843_terms_match_code.py",
    "tests/test_pickup_cant_come.py",
    "tests/test_pickup_day_of.py",
}
# Message namespaces whose «» stay: legal text people agreed to, by version.
SKIP_KEYS = ("terms", "terms_business", "privacy")
SKIP_PATHS = {("auth", "register", "producer", "terms", "declaration")}
MESSAGES = ("frontend/messages/he.json", "frontend/messages/en.json")
# Hand-kept data the site or the assistant shows. Generated JSON is rebuilt.
DATA = (
    "frontend/lib/question-words.json",
    "frontend/lib/signup-field-homes.json",
    "frontend/lib/llms-txt.json",
    # Every data file of the server, so a new one is not missed (chat_answers.json was, 2/1/2027).
    *sorted(str(p.relative_to(ROOT)) for p in (ROOT / "backend/app/data").rglob("*.json")),
)


def is_mark_list(body: str) -> bool:
    """A literal that lists punctuation or matches it, not a text."""
    return bool(re.search(r"\[[^\]]*[«»][^\]]*\]", body)) or not re.search(
        r"[^\W\d_]", re.sub(r"\\.", "", body)
    )


def kept_key(path: tuple[str, ...]) -> bool:
    return path[0] in SKIP_KEYS or path in SKIP_PATHS


def leaves(node: object, path: tuple[str, ...] = ()) -> list[tuple[tuple[str, ...], str]]:
    if isinstance(node, dict):
        return [x for k, v in node.items() for x in leaves(v, (*path, k))]
    if isinstance(node, list):
        return [x for i, v in enumerate(node) for x in leaves(v, (*path, str(i)))]
    return [(path, node)] if isinstance(node, str) else []


def fix_messages(text: str) -> tuple[str, list[int]]:
    """The file with only the string values changed, so its layout stays."""
    kept = {json.dumps(v, ensure_ascii=False) for p, v in leaves(json.loads(text)) if kept_key(p)}
    lines: list[int] = []

    def fix(found: re.Match[str]) -> str:
        if not ANGLE.search(found[0]) or found[0] in kept:
            return found[0]
        lines.append(text.count("\n", 0, found.start()) + 1)
        return ANGLE.sub(r'\\"', found[0])

    return STRING.sub(fix, text), lines


def docstring_starts(tree: ast.AST) -> set[tuple[int, int]]:
    """Where a string stands alone as a statement: a note, not a text."""
    return {
        (n.value.lineno, n.value.col_offset)
        for n in ast.walk(tree)
        if isinstance(n, ast.Expr) and isinstance(n.value, (ast.Constant, ast.JoinedStr))
    }


def fix_body(body: str, quote: str, raw: bool) -> str:
    """`body` with plain quotes, escaped where the literal's own quote needs it."""
    if quote[0] == "'":
        return ANGLE.sub('"', body)
    if len(quote) == 3:
        out = ANGLE.sub('"', body)
        return out[:-1] + '\\"' if out.endswith('"') and not body.endswith('"') else out
    return ANGLE.sub("['\"]" if raw else r'\\"', body)


def fix_python(text: str) -> tuple[str, list[int]]:
    tree = ast.parse(text)
    notes = docstring_starts(tree)
    rows = text.splitlines(keepends=True)
    starts = [0]
    for row in rows:
        starts.append(starts[-1] + len(row))
    edits: list[tuple[int, int, str]] = []
    lines: list[int] = []
    stack: list[tuple[str, bool, bool]] = []
    for tok in tokenize.generate_tokens(io.StringIO(text).readline):
        name = tokenize.tok_name[tok.type]
        col = len(rows[tok.start[0] - 1][: tok.start[1]].encode()) if tok.start[0] <= len(rows) else 0
        note = (tok.start[0], col) in notes
        if name == "FSTRING_START":
            quote = tok.string.lstrip("fFrRbB")
            stack.append((quote, "r" in tok.string[: -len(quote)].lower(), note))
            continue
        if name == "FSTRING_END":
            stack.pop()
            continue
        if name not in ("STRING", "FSTRING_MIDDLE") or not ANGLE.search(tok.string):
            continue
        begin = starts[tok.start[0] - 1] + tok.start[1]
        if name == "STRING":
            head = re.match(r"([A-Za-z]*)('''|\"\"\"|'|\")", tok.string)
            assert head
            quote, raw = head[2], "r" in head[1].lower()
            body = tok.string[head.end() : -len(quote)]
            begin += head.end()
            if note or is_mark_list(body):
                continue
        else:
            quote, raw, note = stack[-1]
            # `{{` is one character in the token and two in the file.
            body = text[begin : starts[tok.end[0] - 1] + tok.end[1]]
            if note:
                continue
        edits.append((begin, begin + len(body), fix_body(body, quote, raw)))
        lines.append(tok.start[0])
    for begin, end, new in reversed(edits):
        text = text[:begin] + new + text[end:]
    return text, lines


def tracked(*globs: str) -> list[str]:
    run = subprocess.run(
        ["git", "ls-files", "-z", "--", *globs], cwd=ROOT, capture_output=True, text=True, check=True
    )
    return [f for f in run.stdout.split("\0") if f and f not in SKIP_FILES and f not in KEEP_TESTS]


HE = "frontend/messages/he.json"
CLAIMS = ROOT / "frontend/__tests__/site-claims"


def sha12(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:12]


def move_pins() -> None:
    """The site-claims ledger pins each text by a sha: move a pin when only its
    marks changed. Any other change still fails SiteClaimsEnforced.test.js."""
    now = {".".join(p): t for p, t in leaves(json.loads((ROOT / HE).read_text(encoding="utf-8")))}
    moved: dict[tuple[str, str], str] = {}
    # The pin was taken on this branch or on staging: read the text from both.
    for ref in ("HEAD", "origin/staging"):
        run = subprocess.run(["git", "show", f"{ref}:{HE}"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
        if run.returncode:
            continue
        for path, old in leaves(json.loads(run.stdout)):
            key = ".".join(path)
            if key in now and old != now[key] and re.sub("[«»]", '"', old) == now[key]:
                moved[(key, sha12(old))] = sha12(now[key])
    count = 0
    for file in [CLAIMS / "unbacked.txt", *sorted(CLAIMS.glob("ledger*.js"))]:
        text = new = file.read_text(encoding="utf-8")
        for (key, old), sha in moved.items():
            if file.suffix == ".txt":
                new = new.replace(f"\n{key} {old}\n", f"\n{key} {sha}\n")
            elif f'"{key}"' in new:
                new = re.sub(rf'("{re.escape(key)}": \{{\s*sha: "){old}"', rf'\g<1>{sha}"', new)
        if new != text:
            count += sum(a != b for a, b in zip(text.split("\n"), new.split("\n"), strict=True))
            file.write_text(new, encoding="utf-8")
    print(f"moved {count} text pins")


def main(argv: list[str]) -> int:
    check = "--check" in argv
    left: list[str] = []
    # The guard reads what people see. The rewrite also moves the tests along.
    python = tracked("backend/app/*.py") if check else tracked("backend/app/*.py", "tests/*.py")
    for name in [*MESSAGES, *DATA, *python]:
        path = ROOT / name
        text = path.read_text(encoding="utf-8")
        if not ANGLE.search(text):
            continue
        new, lines = (fix_python if name.endswith(".py") else fix_messages)(text)
        left += [f"{name}:{n}" for n in lines]
        if not check and new != text:
            path.write_text(new, encoding="utf-8")
    node = ["node", "scripts/codemods/plain_quotes.mjs", *(["--check"] if check else [])]
    if check and not (ROOT / "frontend/node_modules/typescript").exists():
        print("frontend code not read here (no node_modules): PlainQuotes.test.js reads it")
    else:
        js = subprocess.run(node, cwd=ROOT, capture_output=True, text=True, check=False)
        if js.returncode not in (0, 1):
            print(js.stderr, file=sys.stderr)
            return 2
        left += js.stdout.split()
    if not check:
        # Fewer escapes inside '…': the formatter picks the quote, as CI wants it.
        backend = [f for f in python if f.startswith("backend/")]
        ruff = subprocess.run(["ruff", "format", "-q", *backend], cwd=ROOT, check=False)
        if ruff.returncode:
            return 2
        move_pins()
    if check and left:
        print("\n".join(left))
        print(f"{len(left)} texts with «». Run: python3 scripts/codemods/plain_quotes.py")
        return 1
    print("plain quotes: none left" if check else f"changed {len(left)} texts")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
