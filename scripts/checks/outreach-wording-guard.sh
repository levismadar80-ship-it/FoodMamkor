#!/usr/bin/env bash
#
# Module:   outreach-wording-guard
# Purpose:  Keep wording that confused businesses out of the messages the
#           outreach skills send: conditional or scam-like money words,
#           «וכך יישאר», and promises to delete a page.
# Touches:  nothing — reads .agents/skills/mehamakor-*/,
#           .agents/skills/hebrew-human-comments/, and the messages the admin
#           screens hand out to send: admin.outreach.* and every key named
#           «message» under admin.producers in frontend/messages/he.json.
# Does NOT: check the rest of the site's copy (the pricing pages may say
#           «בתקופת ההשקה»), nor the retired no-fee promise
#           (fee-promise-guard.sh).
# Related:  .agents/skills/mehamakor-daily-outreach/references/messages.md «דף העובדות»
#           and «לא יוצא בשום הודעה לבית עסק».
# History:  MEH-4136 (creation, 02/12/2026). Avigail read the approved orders
#           line «בתקופת ההשקה זה בחינם» as "you'll be charged soon" and asked
#           to cancel. Four different «בחינם» sentences lived in 15 wordings.
#           MEH-4312 (04/12/2026): «ואם לא מתאים, רק תכתבו ולא אפנה שוב» went
#           out in a first message from an old thread draft; Sapir banned it
#           in every message («זה נשמע מוזר»).
#           MEH-4467 (25/12/2026): three WhatsApp texts in /admin/outreach were
#           never read by this guard and still offered what had been dropped.
#
# THE RULE
#   In a message line of those skills — a markdown quote line («> ...») or a
#   table row («| ...»), which is where wordings and bank answers live:
#   - «בתקופת ההשקה», «לא צריך לעשות כלום», «לא מחייב», «פרסומת» → finding
#   - «אם לא מתאים» (the opt-out line «ואם לא מתאים… לא אפנה שוב») → finding
#   - a promise to delete: «מחקתי», «מחקנו», «אמחק» → finding (drafts are
#     never deleted, Sapir 02/12; the reply says the page stays hidden)
#   - «וכך יישאר» → finding (Sapir 07/12: dropped from every wording; until
#     MEH-4438 the guard required it after «בחינם», 08/12/2026)
#   Prose lines (the rules that NAME these words) are not message lines.
#
# ESCAPE HATCH
#   `guard-ok: <reason>` on the same line, for a row that quotes a business
#   (their words, not ours). A reason is required.
#
# USAGE
#   bash scripts/checks/outreach-wording-guard.sh             # exit 1 on a finding
#   bash scripts/checks/outreach-wording-guard.sh <file>...   # scan other files
#   bash scripts/checks/outreach-wording-guard.sh --self-test # fixtures, real scanner
#
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# The phrases live in one file that the send gate reads too (MEH-4377
# follow-up, 20/12/2026): every id there except the fee- ones.
PHRASES="$ROOT/scripts/checks/outreach-banned-phrases.txt"
BANNED="$(awk -F'\t' '{ sub(/\r$/, "") } /^[[:space:]]*#/ || NF < 2 { next } { gsub(/^[[:space:]]+|[[:space:]]+$/, "", $1); gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2) } $1 !~ /^fee-/ && $2 != "" { print $2 }' "$PHRASES" 2>/dev/null | paste -sd'|' -)"
if [ -z "$BANNED" ]; then
  echo "::error::outreach-wording-guard: no phrases read from $PHRASES; a scan for nothing is not a pass."
  exit 1
fi
# A pattern grep -E cannot compile exits 2, which `if grep -q` reads as
# "no match": the scan would pass on nothing. The send gate fails closed
# on the same row (re.error), so this guard does too.
printf '' | grep -E -- "$BANNED" >/dev/null 2>&1
if [ $? -eq 2 ]; then
  echo "::error::outreach-wording-guard: a row in $PHRASES is not a valid ERE; fix it before scanning."
  exit 1
fi

scan() {
  local found=0 f n line
  for f in "$@"; do
    [ -f "$f" ] || continue
    n=0
    while IFS= read -r line || [ -n "$line" ]; do
      n=$((n + 1))
      case "$line" in '>'*|'|'*) ;; *) continue ;; esac
      if grep -qE 'guard-ok:[[:space:]]*[^[:space:]>-]' < <(printf '%s' "$line"); then
        continue
      fi
      if grep -qE "$BANNED" < <(printf '%s' "$line"); then
        echo "FAIL $f:$n: banned outreach wording: $(printf '%s' "$line" | grep -oE "$BANNED" | head -1)"
        found=$((found + 1))
      fi
    done < "$f"
  done
  echo "findings=$found"
}

# The admin screens' ready-made messages, as quote lines «> <key>: <text>», so
# the same scanner reads them. $1 = he.json, $2 = where to write.
admin_messages() {
  python3 - "$1" "$2" <<'PY'
import json, sys
def walk(node, path):
    if isinstance(node, dict):
        for key, value in node.items():
            yield from walk(value, path + [key])
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from walk(value, path + [str(i)])
    else:
        yield path, str(node)
with open(sys.argv[1], encoding="utf-8") as f:
    admin = json.load(f)["admin"]
rows = [
    f"> admin.{'.'.join(path)}: {line}\n"
    for path, text in walk(admin, [])
    if path[0] == "outreach" or (path[0] == "producers" and path[-1] == "message")
    for line in text.splitlines()
]
if not any(row.startswith("> admin.producers.") for row in rows) or not any(row.startswith("> admin.outreach.") for row in rows):
    sys.exit("no admin messages found: the keys moved, so this scan would pass on nothing")
with open(sys.argv[2], "w", encoding="utf-8") as f:
    f.writelines(rows)
PY
}

default_files() {
  ls "$ROOT"/.agents/skills/mehamakor-*/SKILL.md "$ROOT"/.agents/skills/mehamakor-*/*.md \
     "$ROOT"/.agents/skills/mehamakor-*/references/*.md \
     "$ROOT"/.agents/skills/hebrew-human-comments/SKILL.md 2>/dev/null | sort -u
}

if [ "${1:-}" = "--self-test" ]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  cat > "$tmp/bad.md" <<'FIX'
> אפשר לקבל הזמנות. בתקופת ההשקה זה בחינם.
> זה בחינם ולא צריך לעשות כלום: {קישור}
> הבנתי, תודה שענית. מחקתי את העמוד ולא אפנה שוב.
> רציתי לשאול אם אפשר לספר לך משהו קצר? ואם לא מתאים, רק תכתבו ולא אפנה שוב.
| «כמה עולה?» | «העמוד בחינם. לא מחייב.» |
> העמוד בחינם, וכך יישאר.
FIX
  cat > "$tmp/good.md" <<'FIX'
**לא יוצא:** «בתקופת ההשקה», «לא צריך לעשות כלום», «פרסומת».
> העמוד בחינם, והלקוחות פונים אליכם ישירות.
> הבנתי, תודה שענית. העמוד נשאר מוסתר ולא יעלה לאתר, ולא אפנה שוב.
| «אם מדובר בפרסומת?» guard-ok: the business's own question | נוסח 7 |
FIX
  printf '%s' '{"admin":{"outreach":{"note":"בתקופת ההשקה זה בחינם"},"producers":{"table":{"d":{"message":"שורה טובה\nלא מחייב"}},"other":"פרסומת"}}}' > "$tmp/he.json"
  admin_messages "$tmp/he.json" "$tmp/admin.md" || exit 1
  admin="$(scan "$tmp/admin.md" | tail -1)"
  printf '%s' '{"admin":{"producers":{}}}' > "$tmp/moved.json"
  if admin_messages "$tmp/moved.json" "$tmp/moved.md" 2>/dev/null; then echo "self-test FAILED: moved keys passed"; exit 1; fi
  # admin: the outreach note and the second line of the producers message; a
  # producers text that is not a message is not read.
  if [ "$admin" != "findings=2" ]; then echo "self-test FAILED (admin=$admin, want 2)"; exit 1; fi
  bad="$(scan "$tmp/bad.md" | tail -1)"
  good="$(scan "$tmp/good.md" | tail -1)"
  # bad: line1 banned; line2 banned; line3 delete promise; line4 opt-out
  # line; line5 banned; line6 «וכך יישאר» = 6
  if [ "$bad" = "findings=6" ] && [ "$good" = "findings=0" ]; then
    echo "self-test OK (bad=$bad good=$good)"; exit 0
  fi
  echo "self-test FAILED (bad=$bad, want 6; good=$good, want 0)"; exit 1
fi

if [ "$#" -gt 0 ]; then files=("$@"); else
  mapfile -t files < <(default_files)
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  if ! admin_messages "$ROOT/frontend/messages/he.json" "$tmp/he.json-admin"; then
    echo "::error::outreach-wording-guard: could not read the admin messages in frontend/messages/he.json."
    exit 1
  fi
  files+=("$tmp/he.json-admin")
fi
out="$(scan "${files[@]}")"
printf '%s\n' "$out" | grep -v '^findings=' || true
count="${out##*findings=}"
if [ "$count" != "0" ]; then
  echo "outreach-wording-guard: $count finding(s). Use the fact sheet in mehamakor-daily-outreach/references/messages.md."
  exit 1
fi
echo "outreach-wording-guard: OK (${#files[@]} files)"
