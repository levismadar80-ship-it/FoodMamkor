#!/usr/bin/env bash
#
# Module:   plain-quotes-guard
# Purpose:  No angle quotes («…») in text a person reads: the message files,
#           the server's emails, notifications and errors, and the frontend
#           code. Sapir 31/12/2026: they read as written by AI. Plain " instead.
# Touches:  nothing. Reads what scripts/codemods/plain_quotes.py --check reads.
# Does NOT: read comments, docstrings, docs, the terms and privacy pages or the
#           texts Meta approved (SKIP_* in plain_quotes.py, each with a reason).
#           Without frontend/node_modules it leaves the frontend code to
#           frontend/__tests__/PlainQuotes.test.js.
# Related:  docs/COPY_STYLE.md §8 (the rule), scripts/codemods/plain_quotes.py.
# History:  MEH-4467 (creation).
#
# USAGE
#   bash scripts/checks/plain-quotes-guard.sh              # self-test + gate
#   bash scripts/checks/plain-quotes-guard.sh --self-test  # fixtures only
#
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT" || exit 1
python3 - <<'PY' || { echo "::error::plain-quotes: self-test failed"; exit 1; }
import json, sys
sys.path.insert(0, "scripts/codemods")
from plain_quotes import fix_messages, fix_python

bad = []
def case(name, got, want):
    if got != want:
        bad.append(f"BAD {name}: got {got!r}, expected {want!r}")

text = '{"a": "לוחצים «שמירה»", "terms": {"x": "«הסכם»"}, "b": "סה״כ"}'
new, lines = fix_messages(text)
case("message", json.loads(new)["a"], 'לוחצים "שמירה"')
case("terms stay", json.loads(new)["terms"]["x"], "«הסכם»")
case("one finding", len(lines), 1)
case("python text", fix_python("x = 'לחצו «כן»'\n"), ("x = 'לחצו \"כן\"'\n", [1]))
case("f-string", fix_python("x = f'המוצר «{n}» אזל'\n")[0], "x = f'המוצר \"{n}\" אזל'\n")
case("docstring stays", fix_python('def f():\n    """«a»"""\n')[1], [])
case("comment stays", fix_python("x = 1  # «a»\n")[1], [])
case("list of marks stays", fix_python("x = '«»\"'\n")[1], [])
print("\n".join(bad) or "plain-quotes self-test: 8/8")
sys.exit(bool(bad))
PY
[ "${1:-}" = "--self-test" ] && exit 0
python3 scripts/codemods/plain_quotes.py --check || {
  echo "::error::plain-quotes: write plain \" instead (docs/COPY_STYLE.md §8)."; exit 1; }
