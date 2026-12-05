#!/usr/bin/env bash
#
# Module:   outreach-wording-guard
# Purpose:  Keep wording that confused businesses out of the messages the
#           outreach skills send: conditional or scam-like money words, and
#           «בחינם» without «וכך יישאר», and promises to delete a page.
# Touches:  nothing — reads .agents/skills/mehamakor-*/ and
#           .agents/skills/hebrew-human-comments/.
# Does NOT: check the site's copy (frontend/messages/*.json — the pricing
#           pages may say «בתקופת ההשקה»), nor the retired no-fee promise
#           (fee-promise-guard.sh).
# Related:  .agents/skills/mehamakor-daily-outreach/references/messages.md «דף העובדות»
#           and «לא יוצא בשום הודעה לבית עסק».
# History:  MEH-4136 (creation, 02/12/2026). Avigail read the approved orders
#           line «בתקופת ההשקה זה בחינם» as "you'll be charged soon" and asked
#           to cancel. Four different «בחינם» sentences lived in 15 wordings.
#           MEH-4312 (04/12/2026): «ואם לא מתאים, רק תכתבו ולא אפנה שוב» went
#           out in a first message from an old thread draft; Sapir banned it
#           in every message («זה נשמע מוזר»).
#
# THE RULE
#   In a message line of those skills — a markdown quote line («> ...») or a
#   table row («| ...»), which is where wordings and bank answers live:
#   - «בתקופת ההשקה», «לא צריך לעשות כלום», «לא מחייב», «פרסומת» → finding
#   - «אם לא מתאים» (the opt-out line «ואם לא מתאים… לא אפנה שוב») → finding
#   - a promise to delete: «מחקתי», «מחקנו», «אמחק» → finding (drafts are
#     never deleted, Sapir 02/12; the reply says the page stays hidden)
#   - «בחינם» on a quote line without «וכך יישאר» → finding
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
BANNED='אם לא מתאים|בתקופת ההשקה|לא צריך לעשות כלום|לא מחייב|פרסומת|מחקתי|מחקנו|אמחק|אמחוק|נמחוק'

scan() {
  local found=0 f n line
  for f in "$@"; do
    [ -f "$f" ] || continue
    n=0
    while IFS= read -r line || [ -n "$line" ]; do
      n=$((n + 1))
      case "$line" in '>'*|'|'*) ;; *) continue ;; esac
      if printf '%s' "$line" | grep -qE 'guard-ok:[[:space:]]*[^[:space:]>-]'; then
        continue
      fi
      if printf '%s' "$line" | grep -qE "$BANNED"; then
        echo "FAIL $f:$n: banned outreach wording: $(printf '%s' "$line" | grep -oE "$BANNED" | head -1)"
        found=$((found + 1))
      fi
      case "$line" in
        '>'*)
          if printf '%s' "$line" | grep -q 'בחינם' && ! printf '%s' "$line" | grep -q 'וכך יישאר'; then
            echo "FAIL $f:$n: «בחינם» without «וכך יישאר»"
            found=$((found + 1))
          fi ;;
      esac
    done < "$f"
  done
  echo "findings=$found"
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
FIX
  cat > "$tmp/good.md" <<'FIX'
**לא יוצא:** «בתקופת ההשקה», «לא צריך לעשות כלום», «פרסומת».
> העמוד בחינם וכך יישאר, והלקוחות פונים אליכם ישירות.
> הבנתי, תודה שענית. העמוד נשאר מוסתר ולא יעלה לאתר, ולא אפנה שוב.
| «אם מדובר בפרסומת?» guard-ok: the business's own question | נוסח 7 |
FIX
  bad="$(scan "$tmp/bad.md" | tail -1)"
  good="$(scan "$tmp/good.md" | tail -1)"
  # bad: line1 banned + bare free; line2 banned + bare free; line3 delete promise;
  # line4 opt-out line; line5 banned = 7
  if [ "$bad" = "findings=7" ] && [ "$good" = "findings=0" ]; then
    echo "self-test OK (bad=$bad good=$good)"; exit 0
  fi
  echo "self-test FAILED (bad=$bad, want 7; good=$good, want 0)"; exit 1
fi

if [ "$#" -gt 0 ]; then files=("$@"); else mapfile -t files < <(default_files); fi
out="$(scan "${files[@]}")"
printf '%s\n' "$out" | grep -v '^findings=' || true
count="${out##*findings=}"
if [ "$count" != "0" ]; then
  echo "outreach-wording-guard: $count finding(s). Use the fact sheet in mehamakor-daily-outreach/references/messages.md."
  exit 1
fi
echo "outreach-wording-guard: OK (${#files[@]} files)"
