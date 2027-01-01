#!/usr/bin/env bash
#
# Purpose:  Fail when an E2E spec picks a day in the order sheet by its
#           position instead of its calendar date (MEH-4186).
#
# e2e-order-day-guard.sh — BLOCKING guard (MEH-4186): an E2E spec picks a day
# in the order sheet by its calendar date, never by its position.
#
# WHY THIS EXISTS
#   The order sheet's day row starts with today only while today still has a
#   time left at that place (OrderSheetSlots.jsx, slotDays). So "the third day
#   offered" is today+2 at 07:00 Israel and today+3 at 09:30, and it differs
#   between two places of one business. On 04/12/2026 that turned staging red
#   three times in one morning (#5817, #5827): a spec read 08:00 on a today
#   that no longer offered it, and two pickups the spec meant for one day
#   landed a day apart. Every such spec was green when it was written at night.
#
# THE RULE
#   In frontend/e2e/**/*.ts, a line that names `order-sheet-day` and takes a
#   radio by position (`.nth(`, `.first()`, `.last()`) is a finding. Pick the
#   day with `pickDay(sheet, israelDayPlus(n))` from
#   frontend/e2e/flows/_delivery-days-shared.ts: a calendar day on the Israel
#   clock, by the pill's `data-value`.
#   A chain wrapped over lines counts too: from a line naming `order-sheet-day`
#   the scan follows the statement until a line ends in `;` (Prettier wraps
#   long chains, review on #5829), and reports the line where the chain starts.
#   KNOWN LIMIT: a locator for the day row held in a variable and read by
#   position in a later statement is not seen.
#
# ESCAPE HATCH
#   `guard-ok: <reason>` in a comment on the line or either adjacent line.
#
# USAGE
#   bash scripts/checks/e2e-order-day-guard.sh           # exit 1 on a finding
#   bash scripts/checks/e2e-order-day-guard.sh <dir>     # scan another tree
#   bash scripts/checks/e2e-order-day-guard.sh --self-test
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

SCAN_DIR="${1:-frontend/e2e}"

suppressed() {
  local file="$1" line="$2" from to
  from=$(( line > 1 ? line - 1 : 1 ))
  to=$(( line + 1 ))
  grep -qE 'guard-ok: *[^ ]' < <(sed -n "${from},${to}p" "$file" 2>/dev/null)
}

self_test() {
  local tmp expected got
  tmp="$(mktemp -d)"
  cat > "$tmp/probe.spec.ts" <<'FIXTURE'
await sheet.getByTestId("order-sheet-day").getByRole("radio").nth(2).click();
await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
await pickDay(sheet, israelDayPlus(2));
await sheet.getByTestId("order-sheet-day").getByRole("radio").first().click();
const spacer = 1;
// guard-ok: fixture covers this line on purpose
await sheet.getByTestId("order-sheet-day").getByRole("radio").last().click();
// guard-ok:
await sheet.getByTestId("order-sheet-day").getByRole("radio").nth(0).click();
await sheet
  .getByTestId("order-sheet-day")
  .getByRole("radio")
  .nth(2)
  .click();
await sheet.getByTestId("order-sheet-day").getByRole("radio").count();
await sheet.getByTestId("order-sheet-slot").getByRole("radio").nth(1).click();
// the order-sheet-day row is read by date below
await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
FIXTURE
  # A real repo file that names the day row and picks by date must stay silent
  # (MEH-1909: one case anchored to a real file).
  cp frontend/e2e/flows/_delivery-days-shared.ts "$tmp/real-shared.ts"
  # Lines 1 (nth), 4 (first), 9 (a bare guard-ok carries no reason) and 11 (a
  # chain wrapped over five lines, reported where it names the row). Line 2 is
  # the slot row, 3 the sanctioned helper, 7 is covered by a reasoned guard-ok,
  # 16 reads the row without a position, 17 is the slot row after it, 18 names
  # the row in a comment and 19 is a slot pick under it.
  expected="1 4 9 11"
  got="$(bash "${BASH_SOURCE[0]}" "$tmp" | sed -n 's/^  FAIL .*probe.spec.ts:\([0-9]*\)$/\1/p' | tr '\n' ' ' | sed 's/ $//')"
  real="$(bash "${BASH_SOURCE[0]}" "$tmp" | grep -c 'real-shared.ts' || true)"
  rm -rf "$tmp"
  if [ "$real" != "0" ]; then
    echo "e2e-order-day-guard self-test FAIL — flagged the real _delivery-days-shared.ts, which picks by date"
    return 1
  fi
  if [ "$got" = "$expected" ]; then
    echo "e2e-order-day-guard self-test PASS — reported lines: $got"
    return 0
  fi
  echo "e2e-order-day-guard self-test FAIL — expected lines [$expected], got [$got]"
  return 1
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi

[ -d "$SCAN_DIR" ] || { echo "e2e-order-day-guard: no such directory $SCAN_DIR"; exit 1; }

echo "e2e-order-day-guard (MEH-4186) — scanning: $SCAN_DIR"
echo "Rule: pick an order-sheet day by its date (pickDay + israelDayPlus), not by its position"

# One line per statement that names the day row and indexes it by position:
# "<file>:<line where the statement names order-sheet-day>".
scan() {
  find "$SCAN_DIR" -name '*.ts' -type f -print0 2>/dev/null | xargs -0 -r awk '
    FNR == 1 { open = 0 }
    {
      # A comment line names the row in prose; it opens no statement.
      if (!open && $0 ~ /order-sheet-day/ && $0 !~ /^[[:space:]]*(\/\/|\*|\/\*)/) { open = 1; start = FNR; hit = 0 }
      if (open) {
        if ($0 ~ /\.(nth\(|first\(\)|last\(\))/) hit = 1
        if ($0 ~ /;[[:space:]]*(\/\/.*)?$/ || $0 ~ /^[[:space:]]*$/) {
          if (hit) print FILENAME ":" start
          open = 0
        }
      }
    }'
}

findings=0
while IFS=: read -r file line; do
  [ -n "$file" ] || continue
  suppressed "$file" "$line" && continue
  echo "  FAIL $file:$line"
  findings=$(( findings + 1 ))
done < <(scan)

if [ "$findings" -gt 0 ]; then
  echo "e2e-order-day-guard: $findings finding(s). Use pickDay(sheet, israelDayPlus(n)) from frontend/e2e/flows/_delivery-days-shared.ts."
  exit 1
fi
echo "e2e-order-day-guard: OK"
