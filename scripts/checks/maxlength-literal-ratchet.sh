#!/usr/bin/env bash
#
# Module:   maxlength-literal-ratchet
# Purpose:  Fail a PR that adds a number typed straight into a form field's
#           maxLength (`maxLength={80}` or `maxLength: 80`) in frontend/app or
#           frontend/components. A text limit comes from the server: the form
#           reads `SHARED.field_max.<Schema>.<field>` from
#           frontend/lib/server-form-constants.json, which scripts/shared_constants.py
#           writes from the request schema that saves the field (MEH-4443). A
#           number typed in a component drifts: on 16/12/2026 the e-mail field
#           allowed 254 while the server saved 200.
# Touches:  nothing on a normal run. Writes scripts/checks/maxlength-literal-baseline.txt
#           only under --update-baseline.
# Does NOT: judge a listed literal. What is left in the baseline is a field with
#           no server limit to read (a client-side filter, a code box whose length
#           the server does not state, a field whose limit lives in a validator
#           and not in the schema) or a deliberate tighter UX cap. Only the
#           literal form is counted: `maxLength={SOME_CONST}` is not, and neither
#           are comments, __tests__ and e2e. A name the same file gives a
#           number (`const CAP = 60;` → `maxLength={CAP}`) counts as a literal
#           (MEH-4443): only a value read from elsewhere is not counted.
# Related:  scripts/shared_constants.py (FIELD_MAX_SPEC), tests/test_shared_constants.py,
#           scripts/checks/dark-surface-ratchet.sh (ratchet shape).
# History:  MEH-4443 (creation).
#
# HOW TO PASS WITH A NEW LITERAL
#   Prefer the server value: add the field to FIELD_MAX_SPEC in
#   scripts/shared_constants.py, regenerate, and write
#   maxLength={SHARED.field_max.<Schema>.<field>}. When no server limit exists,
#   run `bash scripts/checks/maxlength-literal-ratchet.sh --update-baseline` and
#   say why in the PR body.
#
# A LOWER COUNT ALSO FAILS
#   Like the other ratchets: a literal that was removed leaves a free slot for
#   the next one, so a PR that removes one runs --update-baseline.
#
# CONTROLS
#   --self-test runs the counter on fixtures; the normal run fails if it scanned
#   fewer than 100 files (a counter that sees nothing would pass every time).
set -euo pipefail
cd "$(dirname "$0")/../.."
BASELINE=scripts/checks/maxlength-literal-baseline.txt

COUNTER='
import re, sys
from pathlib import Path

LITERAL = re.compile(r"maxLength\s*(?:=\s*\{\s*\d+\s*\}|:\s*\d+\b)")

# MEH-4443: a number given a name in the same file is still a typed copy
# (`const MAX_OFFER_HEADLINE = 60;` then `maxLength={MAX_OFFER_HEADLINE}`).
# Any declaration form: no semicolon, `let`, `: number`, `as const`; not `60 * 2`.
LOCAL_NUM = re.compile(r"^\s*(?:export\s+)?(?:const|let)\s+([A-Z][A-Z0-9_]*)\s*(?::\s*number\s*)?=\s*\d+\b(?!\s*[*+/-])", re.M)
NAMED = re.compile(r"maxLength\s*(?:=\s*\{\s*([A-Z][A-Z0-9_]*)\s*\}|:\s*([A-Z][A-Z0-9_]*)\b)")

def count_text(text):
    local = set(LOCAL_NUM.findall(text))
    n = 0
    for line in text.splitlines():
        stripped = line.lstrip()
        if stripped.startswith(("//", "*", "/*", "{/*")):
            continue
        code = re.sub(r"//.*$", "", line) if "http" not in line else line
        n += len(LITERAL.findall(code))
        n += sum(1 for a, b in NAMED.findall(code) if (a or b) in local)
    return n

def scan(root="frontend"):
    files, per = 0, {}
    for sub in ("app", "components"):
        for p in sorted(Path(root, sub).rglob("*")):
            if p.suffix not in (".js", ".jsx", ".ts", ".tsx"):
                continue
            parts = set(p.parts)
            if "__tests__" in parts or "e2e" in parts or "node_modules" in parts:
                continue
            files += 1
            c = count_text(p.read_text(encoding="utf-8"))
            if c:
                per[str(p)] = c
    return files, per
'

self_test() {
  python3 -I - <<PY
$COUNTER
cases = [
  ('<Input maxLength={80} />', 1),
  ('<Input maxLength={ 80 } />', 1),
  ('f: { type: "text", maxLength: 100, label: x },', 1),
  ('<Input maxLength={SHARED.field_max.A.b} />', 0),
  ('<Input maxLength={MAX} />', 0),
  ('<Input maxLength={FIELD_MAX.website} />', 0),
  ('// maxLength={80} in a comment', 0),
  (' * maxLength?: number }} Props', 0),
  ('const el = <A maxLength={5} /><B maxLength={6} />;', 2),
  ('const CAP = 60;\n<Input maxLength={CAP} />', 1),
  ('export const CAP = 60;\nf: { maxLength: CAP },', 1),
  ('const CAP = SHARED.cap;\n<Input maxLength={CAP} />', 0),
  ('import { CAP } from "@/lib/x";\n<Input maxLength={CAP} />', 0),
  ('const CAP = 60\n<Input maxLength={CAP} />', 1),
  ('const CAP = 60 as const;\n<Input maxLength={CAP} />', 1),
  ('let CAP: number = 60;\n<Input maxLength={CAP} />', 1),
  ('const CAP = 60 * 2;\n<Input maxLength={CAP} />', 0),
]
bad = 0
for src, want in cases:
    got = count_text(src)
    if got != want:
        bad += 1
        print(f"self-test FAIL: {src!r} -> {got}, want {want}")
if bad:
    sys.exit(1)
print(f"maxlength-literal-ratchet self-test: {len(cases)} cases ok")
PY
}

total() {
  python3 -I - <<PY
$COUNTER
files, per = scan()
if files < 100:
    sys.exit(f"maxlength-literal-ratchet: scanned only {files} files, the counter is blind")
print(sum(per.values()))
PY
}

if [[ "${1:-}" == "--self-test" ]]; then self_test; exit 0; fi
self_test >/dev/null

now=$(total)
if [[ "${1:-}" == "--update-baseline" ]]; then
  echo "$now" > "$BASELINE"
  echo "maxlength-literal-ratchet: baseline set to $now"
  exit 0
fi

base=$(tr -d '[:space:]' < "$BASELINE")
if (( now > base )); then
  echo "maxlength-literal-ratchet: FAIL — $now literal maxLength values in frontend/app + frontend/components, baseline is $base."
  echo "  A text limit comes from the server: add the field to FIELD_MAX_SPEC in scripts/shared_constants.py,"
  echo "  regenerate, and write maxLength={SHARED.field_max.<Schema>.<field>}."
  echo "  If the server states no limit for it, run: bash scripts/checks/maxlength-literal-ratchet.sh --update-baseline"
  exit 1
fi
if (( now < base )); then
  echo "maxlength-literal-ratchet: FAIL — $now literal maxLength values, baseline is $base (a literal was removed)."
  echo "  Run: bash scripts/checks/maxlength-literal-ratchet.sh --update-baseline"
  exit 1
fi
echo "maxlength-literal-ratchet: ok — $now literal maxLength values (baseline $base)."
