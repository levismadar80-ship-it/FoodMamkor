#!/usr/bin/env bash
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
#   KNOWN LIMIT: a locator for the day row held in a variable and read by
#   position on another line is not seen. The line-based scan is what a
#   one-line regex can hold.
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
PATTERN='order-sheet-day.*\.(nth\(|first\(\)|last\(\))'

suppressed() {
  local file="$1" line="$2" from to
  from=$(( line > 1 ? line - 1 : 1 ))
  to=$(( line + 1 ))
  sed -n "${from},${to}p" "$file" 2>/dev/null | grep -qE 'guard-ok: *[^ ]'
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
FIXTURE
  # Lines 1 (nth), 4 (first) and 9 (a bare guard-ok carries no reason). Line 2
  # is the slot row, 3 the sanctioned helper, 7 is covered by a reasoned guard-ok.
  expected="1 4 9"
  got="$(bash "${BASH_SOURCE[0]}" "$tmp" | sed -n 's/^  FAIL .*:\([0-9]*\)$/\1/p' | tr '\n' ' ' | sed 's/ $//')"
  rm -rf "$tmp"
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

findings=0
while IFS=: read -r file line _; do
  [ -n "$file" ] || continue
  suppressed "$file" "$line" && continue
  echo "  FAIL $file:$line"
  findings=$(( findings + 1 ))
done < <(grep -rnE --include='*.ts' "$PATTERN" "$SCAN_DIR" 2>/dev/null)

if [ "$findings" -gt 0 ]; then
  echo "e2e-order-day-guard: $findings finding(s). Use pickDay(sheet, israelDayPlus(n)) from frontend/e2e/flows/_delivery-days-shared.ts."
  exit 1
fi
echo "e2e-order-day-guard: OK"
