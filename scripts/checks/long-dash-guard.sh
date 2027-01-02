#!/usr/bin/env bash
#
# Module:   long-dash-guard
# Purpose:  No long dash (—) in text a person reads: the message files, the
#           Hebrew strings in the frontend code and in the server's emails and
#           errors. Sapir 22/12/2026: a page full of long dashes reads as
#           written by AI. 333 Hebrew strings carried one that day and nothing
#           stopped the next.
# Touches:  nothing. Reads frontend/messages, frontend/public/manifest*.json,
#           frontend/{app,components,hooks,lib} and backend/app.
# Does NOT: touch the short dash in a range (10:00–14:00), a cell whose whole
#           value is «—» (an empty value), comments, docstrings, re.* patterns,
#           log lines, the generated API client, /dev pages or the AI prompts listed in PROMPTS below (what a model
#           answers is cleaned in backend/app/services/ai_text.py).
#           Does not judge the rewrite: swapping «—» for « - » passes here and
#           is still wrong (docs/COPY_STYLE.md §8).
# Related:  docs/COPY_STYLE.md §8 (the rule and what to write instead),
#           scripts/checks/no-emoji-backend-guard.sh (the scan this copies).
# History:  MEH-3652 (creation).
#
# USAGE
#   bash scripts/checks/long-dash-guard.sh              # the gate
#   bash scripts/checks/long-dash-guard.sh --self-test  # fixtures only
#   A line that must keep the dash ends with `dash-ok: <reason>` in a comment.
#
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
python3 -I - "$ROOT" "${1:-gate}" <<'PY'
import ast, pathlib, re, sys

root, mode = pathlib.Path(sys.argv[1]), sys.argv[2]
HEB = re.compile("[\u0590-\u05FF]")
PROMPTS = {f"backend/app/{p}" for p in (
    "routers/chat.py", "services/chat_shared.py", "services/review_public_writes.py", "services/approved_edit_moderation.py",
    "services/experience_moderation.py", "services/moderation_prompt.py",
    "services/owner_assistant.py", "services/producer_recipe_moderation.py")}


def scan_json(src):
    # Line by line, not json.loads: a duplicate key's first value is invisible
    # to the parser, and the parser gives no line number.
    out = []
    for i, line in enumerate(src.split("\n"), 1):
        value = re.sub(r'^\s*"[^"]*"\s*:\s*', "", line).strip().rstrip(",")
        if "—" in value and value.strip('" ') != "—":
            out.append(i)
    return out


JS_TOKEN = re.compile(r"""\"(?:\\.|[^\"\\\n])*\"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|(?<![:\w/])//[^\n]*|/\*.*?\*/""", re.S)


def scan_js(src):
    # Strings first, so a «/*» inside one ("image/*") opens no comment.
    src = JS_TOKEN.sub(lambda m: m.group() if m.group()[0] in "\"'`" else "\n" * m.group().count("\n"), src)
    src = re.sub(r"&mdash;|&#8212;|\\u2014", "—", src)
    raw, out = src.split("\n"), []
    for i, line in enumerate(raw, 1):
        code = re.sub(r"(^|\s)//.*$", "", line)
        if "—" not in code or "dash-ok" in line or re.search(r"console\.|new Error\(|re(place|port)\(|_RE\b|_PREFIX|_MARKER|SEPARATORS", code):
            continue
        joins = re.search(r'\} — \$?\{|`— \$\{|(["\']) — \1', code)
        if joins or HEB.search(code):
            out.append(i)
    return out


def scan_py(src):
    tree, skip = ast.parse(src), set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant):
            skip.add(id(n.value))
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and isinstance(n.func.value, ast.Name) \
                and n.func.value.id in ("re", "logger"):
            skip.update(id(s) for a in n.args for s in ast.walk(a))
    lines, out = src.split("\n"), []
    for n in ast.walk(tree):
        # An f-string or a joiner glues names a reader sees; its own text need
        # not hold a Hebrew letter (f"{name} — {city}", " — ".join(...)).
        if isinstance(n, ast.JoinedStr) and id(n) not in skip:
            text = "".join(v.value for v in n.values if isinstance(v, ast.Constant))
            glue = re.sub(r"\s", "", text) and re.search(r"^\s*[-•]?\s*—|\s—\s*$", text) or not re.search(r"[A-Za-z]", text)
            if "—" in text and (HEB.search(text) or glue) and "dash-ok" not in lines[n.lineno - 1]:
                out.append(n.lineno)
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "join" \
                and isinstance(n.func.value, ast.Constant) and "—" in str(n.func.value.value) and "dash-ok" not in lines[n.lineno - 1]:
            out.append(n.lineno)
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in skip \
                and "—" in n.value and HEB.search(n.value) and "dash-ok" not in lines[n.lineno - 1]:
            out.append(n.lineno)
    return sorted(set(out))


CASES = [
    (scan_json, '{\n "a": "שגיאה — נסו שוב",\n "b": "—",\n "c": "10:00–14:00"\n}', [2]),
    (scan_json, '{ "a": "Failed — try again" }', [1]),
    (scan_js, 'const a = `${x} — ${y}`;\n// הערה — כאן\nconst b = v || "—";', [1]),
    (scan_js, '<p>משהו השתבש — נסו שוב</p>\n/* א — ב */\nparts.join(" — ")', [1, 3]),
    (scan_js, 'console.warn("chips — omitted")', []),
    (scan_js, 'const a = "image/*";\nconst b = "שגיאה — נסו";\nconst c = "*/";', [2]),
    (scan_js, '<p>שגיאה &mdash; נסו</p>', [1]),
    (scan_py, 'a = f"{x} — {y}"\nb = " — ".join(p)\nc = f"{x} – {y}"\n', [1, 2]),
    (scan_py, 'def f():\n    """א — ב"""\n    # ג — ד\n    return "מהמקור — אושר"\n', [4]),
    (scan_py, 'import re\nR = re.compile("מהמקור[—–-]")\nx = "log — english"\n', []),
]
bad = [(s, w, f(s)) for f, s, w in CASES if f(s) != w]
if bad:
    print("long-dash self-test FAIL:", *bad, sep="\n  ")
    sys.exit(1)
if mode == "--self-test":
    print(f"long-dash self-test OK ({len(CASES)} cases).")
    sys.exit(0)

jobs = [(p, scan_json) for p in sorted((root / "frontend/messages").glob("*.json"))]
jobs += [(p, scan_json) for p in sorted((root / "frontend/public").glob("manifest*.json"))]
messages = len(jobs)
for d in ("app", "components", "hooks", "lib"):
    jobs += [(p, scan_js) for p in sorted((root / "frontend" / d).rglob("*"))
             if p.is_file() and p.suffix in (".js", ".jsx", ".ts", ".tsx") and not re.search(r"/(dev|generated)/", p.as_posix())]
code = len(jobs) - messages
jobs += [(p, scan_py) for p in sorted((root / "backend/app").rglob("*.py"))
         if p.relative_to(root).as_posix() not in PROMPTS]
if messages < 2 or not code or len(jobs) == messages + code:
    print("long-dash: a layer parsed 0 files. The scan is not wired, every result is void.")
    sys.exit(1)
hits = [f"{p.relative_to(root)}:{n}" for p, f in jobs for n in f(p.read_text(encoding="utf-8"))]
print(f"long-dash: {len(jobs)} files scanned, {len(hits)} long dashes in text people read")
if hits:
    print("\n".join(f"  {h}: rewrite without «—» (docs/COPY_STYLE.md §8)" for h in hits))
    sys.exit(1)
print("long-dash-guard OK.")
PY
