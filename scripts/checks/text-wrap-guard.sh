#!/usr/bin/env bash
#
# Purpose:  Fail when frontend code uses `break-all`, which splits an email or
#           a web address after any letter, or when a new page sends people to
#           our mailbox instead of /contact (MEH-2109).
#
# text-wrap-guard.sh — BLOCKING guard (MEH-2109) for two things a phone
# showed on /mcp (Sapir 11/12/2026):
#
# 1. NO `break-all`.
#    `break-all` lets the browser break a word at any letter, so an email or a
#    web address came out as «m» on one line and the rest on the next. Measured
#    on /mcp and, earlier, on the sign-up consent line (22/11). The fixes:
#      - an email address  → <EmailAddress> (components/ui/EmailAddress.jsx),
#                            which breaks only before «@»;
#      - a web address     → `[overflow-wrap:anywhere]`, which breaks a long
#                            word only when it cannot fit its line, or pieces
#                            with <wbr> as components/mcp/ServerUrl.jsx does.
#    Scanned: frontend/app, frontend/components, frontend/lib, frontend/hooks
#    (.js .jsx .ts .tsx .mjs .css), tests excluded. A comment line is skipped.
#
# 2. NO NEW PAGE THAT SENDS PEOPLE TO OUR MAILBOX.
#    The way to reach us is the /contact form (MEH-1113, MEH-2832): a message
#    there is saved and answered from one place, a mailto is not. A file under
#    frontend/app or frontend/components that names CONTACT_EMAIL must be on
#    ALLOW below, with its reason. A new page links to /contact instead
#    (`<Link href="/contact">`, or `/contact?topic=business` for businesses).
#
# Either check excuses a line with `guard-ok: <reason>` on it or next to it.
#
# KNOWN LIMITS
#   A class built at run time from pieces ("break-" + "all") is not seen.
#   The mailbox written out as a string, not through CONTACT_EMAIL, is not seen.
#
# USAGE
#   bash scripts/checks/text-wrap-guard.sh               # exit 1 on a finding
#   bash scripts/checks/text-wrap-guard.sh --self-test   # classifier check
#
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

# Files that may name CONTACT_EMAIL (path relative to frontend/), and why.
ALLOW=(
  "app/[locale]/accessibility/page.js|the accessibility statement must name a way to reach us by mail"
  "app/[locale]/privacy/page.js|privacy policy: the mailbox for privacy requests"
  "app/[locale]/terms/page.js|terms of use name the mailbox"
  "app/[locale]/terms/business/page.js|business terms are part of the terms of use and name the mailbox (MEH-4815)"
  "components/legal/TermsOperatorBlock.jsx|operator block of both terms pages, moved out of terms/page.js (MEH-4815)"
  "app/[locale]/contact/ContactClient.jsx|the contact page itself, beside the form"
  "app/[locale]/register/producer/steps/ConsentSubmit.jsx|the consent text names the mailbox"
  "app/[locale]/about/for-businesses/page.js|shown beside the /contact?topic=business form link"
  "app/[locale]/forgot-password/ForgotPasswordClient.jsx|address shown as text; the link goes to /contact"
  "components/SupportContactSheet.jsx|the support sheet lists every way to reach us"
)

is_allowed() {
  local rel="$1" entry
  for entry in "${ALLOW[@]}"; do
    [ "${entry%%|*}" = "$rel" ] && return 0
  done
  return 1
}

# A comment line is excused only when nothing follows the comment on it:
# `{/* x */} <p className="break-all">` is code, and is reported.
is_comment_line() { # text
  grep -qE '^[[:space:]]*(//|\*([^/]|$))' <<<"$1" && return 0
  grep -qE '^[[:space:]]*/\*' <<<"$1" && { ! grep -q '\*/' <<<"$1" || grep -qE '\*/[[:space:]]*$' <<<"$1"; } && return 0
  grep -qE '^[[:space:]]*\{/\*.*\*/\}[[:space:]]*$' <<<"$1" && return 0
  return 1
}

excused() { # file line
  local file="$1" line="$2"
  is_comment_line "$(sed -n "${line}p" "$file")" && return 0
  grep -qE 'guard-ok: *[^ ]' < <(sed -n "$(( line > 1 ? line - 1 : 1 )),$(( line + 1 ))p" "$file") && return 0
  return 1
}

# scan <frontend-root>; prints findings, returns their count via exit code (capped)
scan() {
  local root="$1" findings=0 file line rel
  local dirs=()
  for d in app components lib hooks; do [ -d "$root/$d" ] && dirs+=("$root/$d"); done
  [ ${#dirs[@]} -gt 0 ] || { echo "  no source dirs under $root"; return 99; }

  while IFS=: read -r file line _; do
    [ -n "$file" ] || continue
    excused "$file" "$line" && continue
    echo "  FAIL break-all  ${file#"$root"/}:$line"
    echo "      $(sed -n "${line}p" "$file" | sed 's/^[[:space:]]*//' | cut -c1-140)"
    findings=$(( findings + 1 ))
  done < <(grep -rnE 'break-all' "${dirs[@]}" \
            --include='*.js' --include='*.jsx' --include='*.ts' --include='*.tsx' --include='*.mjs' --include='*.css' \
            --exclude-dir=__tests__ --exclude-dir=node_modules --exclude='*.test.*' --exclude='*.spec.*' 2>/dev/null)

  local mdirs=()
  for d in app components; do [ -d "$root/$d" ] && mdirs+=("$root/$d"); done
  while IFS= read -r file; do
    [ -n "$file" ] || continue
    rel="${file#"$root"/}"
    is_allowed "$rel" && continue
    # Every line that names it, so a comment on the first one excuses nothing.
    local hit=""
    for line in $(grep -n 'CONTACT_EMAIL' "$file" | cut -d: -f1); do
      excused "$file" "$line" || { hit="$line"; break; }
    done
    [ -n "$hit" ] || continue
    echo "  FAIL mailbox    $rel:$hit names CONTACT_EMAIL; link to /contact instead, or add it to ALLOW with a reason"
    findings=$(( findings + 1 ))
  done < <(grep -rlE 'CONTACT_EMAIL' "${mdirs[@]}" \
            --include='*.js' --include='*.jsx' --include='*.ts' --include='*.tsx' \
            --exclude-dir=__tests__ --exclude-dir=node_modules --exclude='*.test.*' --exclude='*.spec.*' 2>/dev/null)

  return $(( findings > 98 ? 98 : findings ))
}

self_test() {
  local tmp fails=0 out rc
  tmp="$(mktemp -d)"
  mkdir -p "$tmp/app/x" "$tmp/components/__tests__" "$tmp/app/[locale]/contact" "$tmp/lib"
  expect() { # name expected-count
    out="$(scan "$tmp")"; rc=$?
    if [ "$rc" -ne "$2" ]; then echo "  SELF-TEST FAIL $1: expected $2, got $rc"; echo "$out"; fails=$(( fails + 1 )); else echo "  ok  $1 ($rc)"; fi
  }
  # Control first: an empty tree has nothing, a known-bad file must be seen.
  echo 'export const x = 1;' > "$tmp/lib/a.js"
  expect "clean tree" 0
  echo '<p className="text-sm break-all">{u.email}</p>' > "$tmp/app/x/bad.jsx"
  expect "break-all in a className is reported" 1
  # Anchored to a real repo file: frontend/app/[locale]/mcp/page.js:37 on
  # staging before PR #6373. bad.jsx is still there, so the count is 2.
  printf '%s\n' '      className="font-mono text-sm sm:text-base bg-background-alt border border-border rounded-md px-4 py-3 break-all select-all"' > "$tmp/app/x/mcp-real.jsx"
  expect "the real /mcp line is reported" 2
  rm "$tmp/app/x/bad.jsx" "$tmp/app/x/mcp-real.jsx"
  printf '%s\n' '// not break-all: it split the address' '  {/* whitespace-nowrap, not break-all */}' ' * break-all in a doc comment' > "$tmp/app/x/comments.jsx"
  expect "comment lines are skipped" 0
  printf '%s\n' '{/* a note */} <p className="break-all">x</p>' > "$tmp/app/x/after-comment.jsx"
  expect "code after a comment on the same line is reported" 1
  rm "$tmp/app/x/after-comment.jsx"
  # Anchored to a real repo file: the comment ConsentSubmit.jsx carries about
  # break-all must stay a skipped comment (read live, not pasted).
  local real="${REPO_ROOT:-.}/frontend/app/[locale]/register/producer/steps/ConsentSubmit.jsx"
  if [ -f "$real" ]; then
    grep -m1 'break-all' "$real" > "$tmp/app/x/consent-real.jsx"
    [ -s "$tmp/app/x/consent-real.jsx" ] || { echo "  SELF-TEST FAIL real ConsentSubmit.jsx comment line not found"; fails=$(( fails + 1 )); }
    expect "the real ConsentSubmit.jsx comment is skipped" 0
    rm "$tmp/app/x/consent-real.jsx"
  fi
  printf '%s\n' '<p className="break-all">x</p> {/* guard-ok: hash, no word to keep */}' > "$tmp/app/x/ok.jsx"
  expect "guard-ok excuses" 0
  echo 'it("x", () => { const c = "break-all"; });' > "$tmp/components/__tests__/a.test.jsx"
  expect "tests are not scanned" 0
  echo '.addr { word-break: break-all; }' > "$tmp/app/x/s.css"
  expect "css is scanned" 1
  rm "$tmp/app/x/s.css"
  echo 'import { CONTACT_EMAIL } from "@/lib/env.client"; <a href={`mailto:${CONTACT_EMAIL}`} />' > "$tmp/app/x/new-page.jsx"
  expect "a new page naming CONTACT_EMAIL is reported" 1
  rm "$tmp/app/x/new-page.jsx"
  printf '%s\n' '// Shows CONTACT_EMAIL to the user' 'import { CONTACT_EMAIL } from "@/lib/env.client";' '<a href={`mailto:${CONTACT_EMAIL}`} />' > "$tmp/app/x/commented-page.jsx"
  expect "a comment on the first CONTACT_EMAIL line excuses nothing" 1
  rm "$tmp/app/x/commented-page.jsx"
  echo 'const e = CONTACT_EMAIL;' > "$tmp/app/[locale]/contact/ContactClient.jsx"
  expect "an allowed file is not reported" 0
  echo 'export const CONTACT_EMAIL = "x";' > "$tmp/lib/env.client.js"
  expect "lib/ may define it" 0
  rm -rf "$tmp"
  [ "$fails" -eq 0 ] && echo "text-wrap-guard self-test: OK" || { echo "text-wrap-guard self-test: $fails failed"; return 1; }
}

if [ "${1:-}" = "--self-test" ]; then self_test; exit $?; fi

self_test >/dev/null || { echo "::error::text-wrap-guard: self-test failed; every result below would be void"; self_test; exit 1; }
out="$(scan frontend)"; n=$?
if [ "$n" -eq 99 ]; then echo "::error::text-wrap-guard: frontend/ source dirs not found"; exit 1; fi
# An allowance whose file is gone or no longer names CONTACT_EMAIL is stale.
for entry in "${ALLOW[@]}"; do
  rel="${entry%%|*}"
  grep -q 'CONTACT_EMAIL' "frontend/$rel" 2>/dev/null && continue
  out+=$'\n'"  FAIL stale      ALLOW names $rel, which no longer names CONTACT_EMAIL: delete the line"
  n=$(( n + 1 ))
done
if [ "$n" -gt 0 ]; then
  echo "$out"
  echo "::error::text-wrap-guard: $n finding(s). Email → <EmailAddress>; web address → [overflow-wrap:anywhere]; a way to reach us → <Link href=\"/contact\">."
  exit 1
fi
echo "text-wrap-guard: OK (no break-all; CONTACT_EMAIL only in ${#ALLOW[@]} allowed files)"
