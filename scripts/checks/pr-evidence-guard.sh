#!/usr/bin/env bash
#
# Module:   pr-evidence-guard.sh
# Purpose:  WARN until BLOCK_FROM, BLOCKING from that date. A PR must carry the
#           evidence that four workflow rules ask for, decided by what its diff
#           touches (Danger-style PR checks):
#             rule 23 — UI change → a `Screenshots:` line (or `## Screenshots`) in the
#                       body with an https link to the 375 + 1440 captures (MEH-3534:
#                       screenshots are no longer committed); the link may be the
#                       artifact that pr-screenshots.yml comments on the PR (18/12/2026)
#             rule 38 — UI change → a `Self-check:` line (or `## Self-check`) in the body
#             rule 22 — Hebrew added to he.json → a `Copy approved:` line in the body
#             rule 40 — no longer a per-PR label (MEH-4440, Sapir 13/12): the
#                       full E2E runs once per merge-queue batch, on the
#                       mergify/merge-queue/* draft PR, before anything reaches
#                       staging. `run-e2e` stays as an optional early run.
#             rule 5a — frontend/ or backend/app change → a `Reviewer:` line
#                       (the fresh reviewer subagent ran and what it found)
#             ADR-016 — RED change (backend/alembic/versions/, backend/app/auth.py,
#                       backend/app/routers/upload.py) → the `Reviewer:` line
#                       names Fable, or says Fable was refused (testing.md)
#             security.md — backend/app/routers/ or auth.py change → a
#                       `Security review:` line (the built-in /security-review)
#             MEH-4467 — a new direct library (site or server, dev tools
#                       included) → a `New library:` line that names it: what it
#                       does, why we need it, its licence (Sapir 26/12: an AI can
#                       add one without her noticing)
#             security.md — a sign-in, upload or permission file (is_cve_file)
#                       → a `CVE check:` line (warns until CVE_BLOCK_FROM)
#             rule 5a, money — a money file (is_money_file) → a `Money review:`
#                       line, and a Reviewer that ran (warns until MONEY_BLOCK_FROM)
# Touches:  nothing — reads the PR event (body, labels) and the diff; stdout only.
# Does NOT: check that the evidence is true: that the screenshots were read,
#           that the self-check was done, that the approval is real. It makes
#           each question impossible to skip. Rule 40's quoted E2E result is
#           not checked: it can only be written after the run. NOTE for every
#           rule: pr-checks.yml has no `edited` trigger, so a line added to the
#           body clears the red only on the next push or label change.
#           Skipped: a release PR (staging → main: its diff is the whole
#           rollup, each PR in it carried its own evidence) and dependabot/*.
#           Reordering he.json lines is not new copy: a + line counts only if
#           the same text is not also a - line.
# Related:  big-sites-guard.sh (same UI-path test), hebrew-copy-skills-guard.sh
#           (same he.json reader and BLOCK_FROM switch), workflow.md rules
#           22, 23, 38, 40.
# History:  MEH-3176 follow-up, 18/11/2026 — inventory of memory-only rules;
#           these four were the top risks a mechanical check can reach.
#           MEH-3534 (20/11): rule 23 reads a `Screenshots:` link in the body
#           instead of counting files under qa-artifacts/ — heavy-media-guard.sh
#           now fails any screenshot committed there.
#           18/11 later: the 15–18/11 audit found 32 router PRs merged without
#           /security-review and 19 RED PRs naming no Fable reviewer, and the
#           retroactive review then found real bugs (#4811–#4813) — so the
#           reviewer and security-review lines joined the same switch.
#
# Overrides for the self-test: PR_EVIDENCE_BODY, PR_EVIDENCE_LABELS (one per
# line), PR_EVIDENCE_FILES (one per line), PR_EVIDENCE_HE_ADDED,
# PR_EVIDENCE_NEW_LIBS (one per line), PR_EVIDENCE_TODAY.

set -uo pipefail

BLOCK_FROM="2026-11-22"
# The `CVE check:` line (security.md, MEH-4467 24/12). The rule had no evidence
# line, so a login change could merge with nobody having looked. Only a warning
# until this day, so PRs that were already open get to add it.
CVE_BLOCK_FROM="2026-12-30"
# The `Money review:` line (MEH-3180, 27/12: the owner does not read code, so
# the review of money code is done by a fresh model against a fixed list,
# .claude/commands/adversarial-review-money.md). A warning until this day.
MONEY_BLOCK_FROM="2026-12-31"
HE_FILE="frontend/messages/he.json"

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "pr-evidence-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

# Code that decides what is charged, returned or shown as paid. By name, so a new
# file is in without an edit here; tests/test_money_scenarios.py makes a file
# that talks to a payment provider carry one of these names.
is_money_file() {
  case "$1" in
    backend/app/pricing.py|backend/app/services/group_buy_pricing.py) return 0 ;;
    backend/app/services/product_order_paid.py|backend/app/services/product_order_quote.py) return 0 ;;
    backend/app/services/product_order_create.py|backend/app/services/product_order_actions.py) return 0 ;;
    backend/app/services/product_order_delivery.py|backend/app/services/product_order_shipping.py) return 0 ;;
    backend/app/services/product_options.py|backend/app/services/capabilities.py) return 0 ;;
    backend/app/models/product_prices.py|backend/app/services/product_order_facts.py) return 0 ;;
    backend/app/utils/money.py|tests/test_money_scenarios.py) return 0 ;;
    frontend/lib/money.js|frontend/lib/pricing.js|frontend/lib/pricing-today.js) return 0 ;;
    frontend/lib/order-payments.js|frontend/lib/delivery-fee.js) return 0 ;;
    backend/app/*|backend/alembic/versions/*)
      case "${1##*/}" in
        *billing*|*billable*|*payment*|*prepay*|*refund*|*receipt*|*invoice*|*charge*|*checkout*|*payout*) return 0 ;;
      esac ;;
  esac
  return 1
}

# no_review LABEL BODY — every answer under LABEL (its line, or the first line
# under its heading) says that no review was done. One real answer is enough.
no_review() {
  awk -v l="$(tr '[:upper:]' '[:lower:]' <<<"$1")" '
    { t=tolower($0); gsub(/[*]/, "", t); sub(/^[[:space:]-]+/, "", t) }
    index(t, l ":") == 1 { print substr(t, length(l) + 2); head=0; next }
    t ~ ("^#+[[:space:]]+" l "[[:space:]]*$") { head=1; next }
    head && t ~ /[^[:space:]]/ { print t; head=0 }' <<<"$2" |
    { ! grep -qviE '^[[:space:]]*((skipped|not (needed|required|applicable|relevant)|n/?a|לא (נדרש|רלוונטי|צריך))([^[:alnum:]]|$)|(no|none|-+)?[[:space:].]*$)'; }
}

today_il() { [ -n "${PR_EVIDENCE_TODAY:-}" ] && { echo "$PR_EVIDENCE_TODAY"; return; }; TZ=Asia/Jerusalem date +%F; }

event_field() {  # $1 = body | labels. 1 = not a PR, 3 = a PR event we could not read
  local ev="${GITHUB_EVENT_PATH:-}"
  local unreadable=1
  case "${GITHUB_EVENT_NAME:-}" in pull_request*) unreadable=3 ;; esac
  [ -n "$ev" ] && [ -r "$ev" ] || return "$unreadable"
  command -v python3 >/dev/null 2>&1 || return "$unreadable"
  python3 -c '
import json, sys
pr = json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request")
if pr is None: sys.exit(1)
if sys.argv[2] == "body": print(pr.get("body") or "")
else: print("\n".join(l.get("name", "") for l in pr.get("labels") or []))
' "$ev" "$1" 2>/dev/null
  local rc=$?
  [ "$rc" -eq 0 ] && return 0
  [ "$rc" -eq 1 ] && [ "$unreadable" -eq 1 ] && return 1
  return 3
}

pr_body()   { [ -n "${PR_EVIDENCE_BODY+x}" ] && { printf '%s\n' "$PR_EVIDENCE_BODY"; return 0; }; event_field body; }
pr_labels() { [ -n "${PR_EVIDENCE_LABELS+x}" ] && { printf '%s\n' "$PR_EVIDENCE_LABELS"; return 0; }; event_field labels; }

fetch_base_oid() {
  git fetch --no-tags --quiet --depth=100 origin "refs/heads/$GITHUB_BASE_REF" 2>/dev/null || return 2
  # Capture the head of this explicit fetch. The ordinary deepen's refspec may
  # include only the PR ref and can overwrite FETCH_HEAD without fetching base.
  git rev-parse --verify "FETCH_HEAD^{commit}" 2>/dev/null || return 2
}

base_range() {  # 1 no base declared; 2 declared base unavailable
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  local oid
  oid="$(fetch_base_oid)" || oid=""
  # Ask about the commit the diff will use, not the tracking ref, which can be older.
  if ! { [ -n "$oid" ] && git merge-base "$oid" HEAD >/dev/null 2>&1; }; then
    git fetch --no-tags --quiet --deepen=100 || true
    # On git 2.56 that left the base's own history cut where the remote's refspec
    # names the PR alone (git 2.43 did not). So the second try names the base.
    [ -z "$oid" ] || git merge-base "$oid" HEAD >/dev/null 2>&1 ||
      git fetch --no-tags --quiet --deepen=100 origin "refs/heads/$GITHUB_BASE_REF" || true
  fi
  if [ -z "$oid" ]; then
    # Retry only the failed explicit fetch; never trust an old tracking ref.
    oid="$(fetch_base_oid)" || return 2
  fi
  printf '%s...HEAD\n' "$oid"
}

changed_files() {  # 0 ok, 1 no base, 2 git failed
  [ -n "${PR_EVIDENCE_FILES+x}" ] && { printf '%s\n' "$PR_EVIDENCE_FILES"; return 0; }
  local r="$diff_range"; [ -n "$r" ] || return "$diff_status"
  # --diff-filter=d: a deleted screenshot is not evidence. Two-dot fallback when
  # the shallow fetch did not reach the merge base.
  git diff --name-only --diff-filter=d "$r" 2>/dev/null \
    || git diff --name-only --diff-filter=d "${r/.../ }" 2>/dev/null || return 2
}

all_changed_files() {  # deleted files and the old name of a renamed one included
  [ -n "${PR_EVIDENCE_ALL_FILES+x}" ] && { printf '%s\n' "$PR_EVIDENCE_ALL_FILES"; return 0; }
  [ -n "${PR_EVIDENCE_FILES+x}" ] && { printf '%s\n' "$PR_EVIDENCE_FILES"; return 0; }
  [ -n "$diff_range" ] || return 2
  git diff --name-only --no-renames "$diff_range" 2>/dev/null \
    || git diff --name-only --no-renames "${diff_range/.../ }" 2>/dev/null || return 2
}

he_added() {
  [ -n "${PR_EVIDENCE_HE_ADDED+x}" ] && { printf '%s\n' "$PR_EVIDENCE_HE_ADDED" | moved_out; return 0; }
  local r="$diff_range" d; [ -n "$r" ] || return "$diff_status"
  d="$(git diff --unified=0 "$r" -- "$HE_FILE" 2>/dev/null)" \
    || d="$(git diff --unified=0 "${r/.../ }" -- "$HE_FILE" 2>/dev/null)" || return 2
  printf '%s\n' "$d" | moved_out
}

# + lines whose text (trimmed, trailing comma dropped) is not also a - line.
moved_out() {
  python3 -c '
import sys
lines = sys.stdin.read().splitlines()
norm = lambda l: l[1:].strip().rstrip(",")
gone = {norm(l) for l in lines if l.startswith("-") and not l.startswith("---")}
for l in lines:
    if l.startswith("+") and not l.startswith("+++") and norm(l) not in gone:
        print(l)
'
}

# new_libraries — direct libraries HEAD declares and the base does not, one per
# line. Transitive ones are the dependency-review job's table, not a sentence.
new_libraries() {
  [ -n "${PR_EVIDENCE_NEW_LIBS+x}" ] && { printf '%s\n' "$PR_EVIDENCE_NEW_LIBS"; return 0; }
  # Self-test cases hand in their files and have no range.
  [ -n "${PR_EVIDENCE_FILES+x}" ] && return 0
  local r="$diff_range" base; [ -n "$r" ] || return "$diff_status"
  base="$(git merge-base "${r%%...*}" HEAD 2>/dev/null)" || base="${r%%...*}"
  python3 - "$base" <<'PY'
import json, re, subprocess, sys, tomllib

def at(ref, path):
    out = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, text=True)
    return out.stdout if out.returncode == 0 else ""

def npm(text):
    pkg = json.loads(text or "{}")
    return {n for k in ("dependencies", "devDependencies", "optionalDependencies") for n in pkg.get(k, {})}

def python(text):
    doc = tomllib.loads(text)
    project = doc.get("project", {})
    lists = [project.get("dependencies", []), *project.get("optional-dependencies", {}).values(),
             *doc.get("dependency-groups", {}).values()]
    return {re.match(r"[\w.-]+", s).group(0).lower() for group in lists for s in group if isinstance(s, str)}

if subprocess.run(["git", "cat-file", "-e", sys.argv[1]], capture_output=True).returncode:
    sys.exit(2)
for path, names in (("frontend/package.json", npm), ("backend/pyproject.toml", python)):
    for name in sorted(names(at("HEAD", path)) - names(at(sys.argv[1], path))):
        print(name)
PY
}

# library_named NAME BODY — a `New library:` line names it and says something more.
library_named() {
  python3 - "$1" "$2" <<'PY'
import re, sys
name, body = sys.argv[1], sys.argv[2]
for line in body.splitlines():
    m = re.match(r"\s*(?:[-*]\s+)?(?:\*\*)?New library(?:\*\*)?:(?:\*\*)?\s*(.+)", line, re.I)
    if not m:
        continue
    rest, found = re.subn(r"(?<![\w@/.-])`?" + re.escape(name) + r"`?(?![\w/-])", "", m.group(1), flags=re.I)
    if found and len(re.findall(r"\w+", rest)) >= 5:
        sys.exit(0)
sys.exit(1)
PY
}

has_hebrew() { python3 -c 'import re,sys; sys.exit(0 if re.search("[א-ת]", sys.stdin.read()) else 1)'; }

is_ui_file() {
  case "$1" in frontend/app/*|frontend/components/*) ;; *) return 1 ;; esac
  # .md: a note for authors, never rendered — not a UI change (#5069)
  case "$1" in *__tests__*|*.test.*|*.spec.*|*.md) return 1 ;; esac
  return 0
}

# is_cve_file FILE — sign-in, token, upload and permission code, where
# security.md asks for a web search of known holes in the libraries used.
is_cve_file() {
  case "$1" in
    backend/app/auth.py|backend/app/routers/auth.py|backend/app/routers/auth_*.py|backend/app/routers/oauth.py|\
    backend/app/routers/upload.py|backend/app/services/oauth_server.py|backend/app/services/oauth_verifiers.py|\
    backend/app/services/verify_session.py|backend/app/middleware.py|backend/app/services/order_access.py|\
    backend/app/routers/admin_passkey.py|backend/app/services/admin_passkey.py|\
    backend/app/routers/chat_owner_photo.py|backend/app/routers/menu_import.py|\
    backend/app/services/login_session.py|backend/app/services/phone_code_send.py|backend/app/services/owner_invite_link.py|\
    backend/app/services/passkey_answers.py|backend/app/services/image_upload.py|\
    backend/app/services/image_type.py|backend/app/services/menu_upload.py) return 0 ;;
  esac
  return 1
}

# Keep actual top-level declarations; Markdown examples and comments are not evidence.
# Standard Markdown list markers may have up to three leading spaces.
normalized_evidence() {
  python3 -c '
import re, sys

fence = None
in_comment = False
marker_re = re.compile(r"^ {0,3}([\x60]{3,}|~{3,})(.*)$")

def opener(line):
    marker = marker_re.match(line)
    if marker and (marker[1][0] == "~" or "\x60" not in marker[2]):
        return (marker[1][0], len(marker[1]))
    return None

def comment_start(line):
    # A literal comment delimiter in an inline code span is visible Markdown.
    tokens = list(re.finditer(r"[\x60]+|<!--", line))
    i = 0
    while i < len(tokens):
        token = tokens[i]
        if token[0] == "<!--":
            return token.start()
        close = next((j for j in range(i + 1, len(tokens)) if tokens[j][0] == token[0]), None)
        i = i + 1 if close is None else close + 1
    return -1

for raw in sys.stdin:
    line = raw.rstrip("\r\n")
    if fence:
        marker = marker_re.match(line)
        if marker and marker[1][0] == fence[0] and len(marker[1]) >= fence[1] and not marker[2].strip():
            fence = None
        continue
    if not in_comment:
        if re.match(r"^(?: {4}| {0,3}\t)", line):
            continue
        fence = opener(line)
        if fence:
            continue
    visible = []
    while line:
        if in_comment:
            end = line.find("-->")
            if end < 0:
                break
            line = line[end + 3:]
            in_comment = False
        else:
            start = comment_start(line)
            if start < 0:
                visible.append(line)
                break
            visible.append(line[:start])
            line = line[start + 4:]
            in_comment = True
    line = "".join(visible)
    if re.match(r"^(?: {4}| {0,3}\t)", line):
        continue
    if not in_comment:
        fence = opener(line)
        if fence:
            continue
    print(line)
' <<<"$1"
}

# Reviewer heading forms used in actual bodies. Shared with the contradiction
# scanner so a heading that can grant positive evidence also sees pending.
REVIEWER_HEADING_RE=' {0,3}#{2,3}[[:blank:]]+((fresh[[:blank:]]+)?((Fable|Sonnet|Opus)[[:blank:]]+)?reviewer|independent[[:blank:]]+review)([[:blank:]]+\([[:blank:]]*rule 5a([[:blank:]]*,[[:blank:]]*(RED|GREEN|Fable|Sonnet|Opus))*[[:blank:]]*\))?[[:blank:]]*'

# answered LABEL BODY — a line `LABEL: <something>` or a heading `## LABEL`.
answered() {
  grep -qiE "^[[:space:]]*([-*][[:space:]]+)?(\*\*)?$1:(\*\*)?[[:space:]]*(\*\*)?[[:space:]]*[^[:space:]*]|^ {0,3}#{2,3}[[:space:]]+$1[[:space:]]*\$" <<<"$2"
}

# screenshots_linked BODY — rule 23 evidence: a `Screenshots: <https link>` line,
# or a `## Screenshots` heading with an https link before the next heading.
# A label with no link does not count: the reviewer has to be able to open it.
# The CI captures them too (.github/workflows/pr-screenshots.yml, 18/12/2026):
# its PR comment carries an https link to the artifact, and that link on the
# `Screenshots:` line satisfies this check. `Screenshots: auto` alone is not
# evidence (review on #6820, 19/12): it links to nothing.
screenshots_linked() {
  grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?Screenshots:(\*\*)?.*https://[^[:space:])]+' <<<"$1" && return 0
  awk 'tolower($0) ~ /^ {0,3}#{2,3}[[:blank:]]+screenshots[[:blank:]]*$/ {inside=1; next}
       /^ {0,3}#{1,3}[[:space:]]/ {inside=0}
       inside && /https:\/\/[^[:space:])]+/ {found=1}
       END {exit !found}' <<<"$1"
}

# reviewed BODY — a `Reviewer:` line, or a heading that names a reviewer
# (`## Fresh reviewer (rule 5a)`, `## Independent review`): the shapes PR
# bodies used 15–18/11.
reviewed() {
  answered "Reviewer" "$1" || grep -qiE "^$REVIEWER_HEADING_RE$" <<<"$1"
}

# Inspect declarations, not review truth. An explicit pending field cannot
# be hidden by a positive line or link elsewhere in the body.
incomplete_evidence() {
  python3 -c '
import re, sys

pending = re.compile(
    r"^(?:pending(?=$|[\s.:;,(!\[\-–—])|(?:not (?:yet )?(?:run|done|performed|completed|captured)|missing)(?=$|\s*[.:;,(!\[\-–—]))", re.I
)
no_capture = re.compile(
    r"\b(?:the )?(?:line itself|changed (?:UI|state|feature)) is not in "
    r"(?:them|the (?:screenshots|captures))\b", re.I
)
label = re.compile(r"^(reviewer|fable|security review|/security-review|screenshots|self-check|copy approved|cve check|money review)\s*:\s*(.*)$", re.I)
heading = re.compile(r"^#{1,6}\s+(.+)$")
section = ""
section_started = False
reviewer_heading = re.compile(sys.argv[1].replace("[[:blank:]]", r"[ \t]"), re.I)
incomplete = set()

def field(name):
    return "security review" if name.lower() == "/security-review" else name.lower()

def check_value(name, value):
    copy_waiting = name == "copy approved" and re.match(
        r"^not (?:yet )?approved(?=$|[\s.:;,(!\[\-–—])", value, re.I
    )
    if pending.search(value) or copy_waiting or (name == "screenshots" and no_capture.search(value)):
        incomplete.add(name)

for raw in sys.stdin:
    line = raw.strip()
    if not line:
        continue
    h = heading.match(line)
    is_reviewer_heading = bool(reviewer_heading.fullmatch(raw.rstrip("\r\n")))
    if h:
        line = h.group(1).strip()
        section = ""
        section_started = False
    line = re.sub(r"^[-*]\s+", "", line).replace("**", "").strip()
    m = label.match(line)
    if m:
        section = field(m.group(1)) if h else ""
        check_value(field(m.group(1)), m.group(2).strip())
        continue
    names = {"reviewer", "independent review", "fable", "security review", "/security-review", "screenshots", "self-check", "copy approved", "cve check", "money review"}
    if h and line.lower() in names:
        section = "reviewer" if line.lower() == "independent review" else field(line)
        continue
    if is_reviewer_heading:
        section = "reviewer"
        continue
    if section and not section_started:
        check_value(section, line)
        section_started = True
    elif section == "screenshots" and no_capture.search(line):
        incomplete.add(section)

print("\n".join(sorted(incomplete)))
' "$REVIEWER_HEADING_RE" <<<"$1"
}

# pending_anywhere BODY — sentences anywhere in the body that say a piece of
# evidence is still owed (MEH-3816 follow-up, 20/12/2026). incomplete_evidence above
# reads only the start of a labelled field, so PR #6413 merged with «phone
# preview evidence and CI remain pending» inside its Reviewer line and
# «Visual evidence remains pending» in a free paragraph. A sentence counts when
# it names evidence (screenshots, preview, visual, review, reviewer, cold read,
# self-check, QA) AND says it is pending / not run / still open. CI alone is
# not evidence here: CI gate blocks on its own, and «CI pending at writing» is
# normal. Skipped: Skills lines (the sanctioned «<skill> not run — <why>» form
# is judged by skipped_screenshot_review below), quotes (`>`), code spans, and
# the product status words «pending review» / «pending approval» / pending_x.
pending_anywhere() {
  python3 -c '
import re, sys
# «review» but not «reviews»: customer reviews are product words (rule-5a review on this PR).
noun = re.compile(r"screenshot|preview|evidence|visual|review(?!s\b)|cold read|self-check|\bQA\b|צילומ|סקיר|בדיק|תצוגה מקדימה", re.I)
owed = re.compile(
    r"\bpending\b|\bnot (?:yet )?(?:run|done|read|opened|captured|checked|reviewed|performed|completed)\b"
    r"|\b(?:still|remains?) (?:open|outstanding|owed|to do)\b|\bTODO\b|\bTBD\b|\bnot yet\b"
    r"|\b(?:after|post)[- ]merge\b|\bwill be (?:added|run|done|captured|checked|read)\b"
    r"|ממתינ|טרם|עוד לא|לא רצ|לא נבדק|לא נקרא|אחרי המיזוג", re.I)
skip = {x for x in sys.argv[1:] if x}
status_word = re.compile(r"\bpending[ _-](?:review|approval|approve)\w*|\bpending_\w+|\w+_pending\b", re.I)
# A sentence may wrap across lines: join each paragraph; a list item, heading,
# quote or `Label:` line starts a new one.
chunks, cur = [], []
for raw in sys.stdin:
    line = raw.strip()
    if not line or re.match(r"^(?:[-*+]\s|\d+[.)]\s|#|>|[A-Za-z/][\w /-]{0,30}:(?:\s|$))", line):
        if cur:
            chunks.append(" ".join(cur))
        cur = [line] if line else []
        # A `Label: value` line is a whole declaration: the next line is not its tail.
        if line and re.match(r"^(?:[-*+]\s+)?(?:\*\*)?[A-Za-z/][\w /-]{0,30}:(?:\*\*)?(?:\s|$)", line):
            chunks.append(line)
            cur = []
        continue
    cur.append(line)
if cur:
    chunks.append(" ".join(cur))
for line in chunks:
    if line.startswith(">"):
        continue
    plain = re.sub(r"^[-*+]\s+", "", line).replace("**", "")
    if re.match(r"(?i)^skills\s*:", plain):
        continue
    lab = re.match(r"(?i)^(self-check|screenshots|copy approved|security review|/security-review|fable|money review)\s*:", plain)
    if lab and lab.group(1).lower().lstrip("/") in skip:
        continue
    plain = re.sub(r"`[^`]*`", " ", plain)
    plain = status_word.sub(" ", plain)
    for sent in re.split(r"(?<=[.;!?])\s+", plain):
        s = re.sub(r"\bCI(?: gate| checks?| runs?)?\b", " ", sent)
        if noun.search(s) and owed.search(s):
            print(sent.strip()[:200])
' "${@:2}" <<<"$1"
}

# skipped_screenshot_review BODY — a UI PR whose Skills line says
# screenshot-review did not run (#6413: «screenshot-review not run — the three
# screenshots were read by eye only»). The skill is the step that reads the
# captures against a checklist; «by eye» is what let the broken row through.
skipped_screenshot_review() {
  grep -qiE 'screenshot-review[^,;]*not run' < <(grep -iE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?Skills:' <<<"$1")
}

check() {
  local incomplete body labels files rc he diff_range="" diff_status=1 ui="" code="" router="" red="" cve="" money="" missing=()
  body="$(pr_body)"; rc=$?
  if [ "$rc" -eq 1 ]; then echo "pr-evidence-guard: skipped — not a pull request"; return 0; fi
  [ "$rc" -eq 3 ] && missing+=("this is a pull_request event but its payload could not be read")
  case "${PR_EVIDENCE_HEAD:-${GITHUB_HEAD_REF:-}}" in
    dependabot/*) echo "pr-evidence-guard: skipped — dependabot PR"; return 0 ;;
    staging) [ "${PR_EVIDENCE_BASE:-${GITHUB_BASE_REF:-}}" = "main" ] \
               && { echo "pr-evidence-guard: skipped — release PR (staging → main)"; return 0; } ;;
  esac
  labels="$(pr_labels || true)"
  # These three readers inspect the same PR range. Fetch once in the caller:
  # each reader runs in a subshell, so caching inside it would not be shared.
  if [ -z "${PR_EVIDENCE_FILES+x}" ] || [ -z "${PR_EVIDENCE_HE_ADDED+x}" ]; then
    diff_range="$(base_range)" || diff_status=$?
  fi
  files="$(changed_files)"; rc=$?
  [ "$rc" -eq 1 ] && { echo "pr-evidence-guard: skipped — no base branch to diff against"; return 0; }
  if [ "$rc" -eq 2 ]; then
    missing+=("could not read the diff against the base branch")
  else
    while IFS= read -r f; do
      [ -z "$f" ] && continue
      is_ui_file "$f" && ui="$f"
      case "$f" in frontend/*|backend/app/*) code="$f" ;; esac
      case "$f" in backend/app/routers/*|backend/app/auth.py) router="$f" ;; esac
      case "$f" in backend/alembic/versions/*|backend/app/auth.py|backend/app/routers/upload.py|backend/app/services/image_upload.py|backend/app/services/image_type.py) red="$f" ;; esac
      # Sign-in and upload code that moved from a router to a service still owes the security line.
      is_cve_file "$f" && { cve="$f"; router="${router:-$f}"; }
    done <<<"$files"
    he="$(he_added)"; rc=$?
    [ "$rc" -eq 2 ] && missing+=("could not read the $HE_FILE diff")
    body="$(normalized_evidence "$body")" ||
      missing+=("could not normalize required evidence declarations")
    incomplete="$(incomplete_evidence "$body")" ||
      missing+=("could not check required evidence for explicit incomplete declarations")
    if [ -n "$ui" ]; then
      if grep -qx "screenshots" <<<"$incomplete"; then
        missing+=("rule 23: UI change ($ui) explicitly declares screenshots incomplete or missing the changed state")
      fi
      screenshots_linked "$body" || missing+=("rule 23: UI change ($ui) but no 'Screenshots:' line with an https link to the 375 + 1440 captures, e.g. the artifact link in the PR screenshots comment (not committed since MEH-3534)")
      if grep -qx "self-check" <<<"$incomplete"; then
        missing+=("rule 38: UI change ($ui) but Self-check evidence is explicitly pending or incomplete")
      fi
      answered "Self-check" "$body" || missing+=("rule 38: UI change ($ui) but no 'Self-check:' line in the PR body")
      skipped_screenshot_review "$body" && missing+=("rule 23: UI change ($ui) but the Skills line says screenshot-review did not run; run it on the captures (MEH-3816 follow-up, #6413)")
    fi
    if [ -n "$code" ]; then
      local owed s
      # Labels whose rule does not apply to this diff are not owed (same scopes as above).
      # A money answer says what is still not known («not checked: no provider yet»).
      local skip=("money review")
      [ -n "$ui" ] || skip+=("self-check" "screenshots")
      { [ "$rc" -eq 0 ] && printf '%s\n' "$he" | has_hebrew; } || skip+=("copy approved")
      [ -n "$router" ] || skip+=("security-review" "security review")
      [ -n "$red" ] || skip+=("fable")
      owed="$(pending_anywhere "$body" ${skip[@]+"${skip[@]}"})" || missing+=("could not scan the body for evidence still pending")
      while IFS= read -r s; do
        [ -n "$s" ] && missing+=("the body says evidence is still owed: «$s» — finish it and rewrite the sentence, or say what was done (MEH-3816 follow-up, #6413)")
      done <<<"$owed"
    fi
    if [ "$rc" -eq 0 ] && printf '%s\n' "$he" | has_hebrew; then
      if grep -qx "copy approved" <<<"$incomplete"; then
        missing+=("rule 22: Hebrew added to $HE_FILE but Copy approved evidence is explicitly pending or incomplete")
      fi
      answered "Copy approved" "$body" || missing+=("rule 22: Hebrew added to $HE_FILE but no 'Copy approved:' line (where Sapir approved it)")
    fi
    if [ -n "$code" ]; then
      if grep -qx "reviewer" <<<"$incomplete"; then
        missing+=("rule 5a: $code changed but Reviewer evidence is explicitly pending or incomplete")
      fi
      reviewed "$body" || missing+=("rule 5a: $code changed but no 'Reviewer:' line (the fresh reviewer subagent: model + what it found)")
    fi
    # Sapir 15/12/2026: RED review is Sonnet first, Fable only when needed
    # (testing.md «RED-tier PRs»). The PR still says what happened with Fable:
    # a 'Fable:' line, or a Reviewer line that names Fable.
    if [ -n "$red" ] && grep -qx "fable" <<<"$incomplete"; then
      missing+=("RED tier: $red changed but Fable evidence is explicitly pending or incomplete")
    fi
    if [ -n "$red" ] && reviewed "$body" && ! answered "Fable" "$body" \
       && ! grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?Reviewer:.*fable' <<<"$body" \
       && ! grep -qi fable <<<"$(grep -iE "^$REVIEWER_HEADING_RE$" <<<"$body")"; then
      missing+=("RED tier: $red changed but no 'Fable:' line (what Fable was asked and found, or 'Fable: not needed — <why>')")
    fi
    local libs lib
    if libs="$(new_libraries)"; then
      while IFS= read -r lib; do
        [ -z "$lib" ] || library_named "$lib" "$body" ||
          missing+=("a new library, $lib, but no 'New library: $lib — <what it does>, <why we need it>, <its licence>' line in plain words (MEH-4467)")
      done <<<"$libs"
    else
      missing+=("could not compare the library lists with the base branch")
    fi
    if [ -n "$router" ]; then
      if grep -qx "security review" <<<"$incomplete"; then
        missing+=("security.md: $router changed but Security review evidence is explicitly pending or incomplete")
      fi
      answered "Security review" "$body" ||
        grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?/security-review:(\*\*)?[[:space:]]*[^[:space:]*]' <<<"$body" ||
        missing+=("security.md: $router changed but no 'Security review:' or '/security-review:' line (findings, or 'no findings')")
    fi
  fi
  if [ -n "$cve" ]; then
    local cve_msg=""
    if grep -qx "cve check" <<<"$incomplete"; then
      cve_msg="security.md: $cve changed but the CVE check is explicitly pending or incomplete"
    elif ! answered "CVE check" "$body" ||
      grep -qiE '^[^[:alnum:]]*CVE check:[[:space:]*]*(skipped|no|n/?a|-+|none)[[:space:].*]*$' <<<"$body"; then
      cve_msg="security.md: $cve changed but no 'CVE check:' line (the libraries you searched for known holes, and what you found or 'none apply')"
    fi
    if [ -n "$cve_msg" ] && [[ "$(today_il)" < "$CVE_BLOCK_FROM" ]]; then
      echo "::warning::pr-evidence-guard WARNING (blocking from $CVE_BLOCK_FROM): $cve_msg"
    elif [ -n "$cve_msg" ]; then
      missing+=("$cve_msg")
    fi
  fi
  # Deleted and renamed files too: removing a check on money is a money change.
  if [ "$rc" -ne 2 ]; then
    local every=""
    every="$(all_changed_files)" || missing+=("could not list every changed file, deleted ones included, so money files cannot be ruled out")
    while IFS= read -r f; do
      [ -n "$f" ] && is_money_file "$f" && money="$f"
    done <<<"$every"
  fi
  if [ -n "$money" ]; then
    local money_msg=""
    if grep -qx "money review" <<<"$incomplete"; then
      money_msg="rule 5a: $money changed but the Money review is explicitly pending or incomplete"
    elif ! answered "Money review" "$body" || no_review "Money review" "$body"; then
      money_msg="rule 5a: $money changed but no 'Money review:' line (what the fresh reviewer found with .claude/commands/adversarial-review-money.md; money code always gets one)"
    elif ! reviewed "$body"; then
      # The rule-5a check above sees no deleted file, so a PR that only deletes one lands here.
      money_msg="rule 5a: $money changed but no 'Reviewer:' line; money code always gets a review"
    elif answered "Reviewer" "$body" && no_review "Reviewer" "$body"; then
      money_msg="rule 5a: $money changed but the Reviewer line says no review was needed; money code always gets one"
    fi
    if [ -n "$money_msg" ] && [[ "$(today_il)" < "$MONEY_BLOCK_FROM" ]]; then
      echo "::warning::pr-evidence-guard WARNING (blocking from $MONEY_BLOCK_FROM): $money_msg"
    elif [ -n "$money_msg" ]; then
      missing+=("$money_msg")
    fi
  fi
  if [ "${#missing[@]}" -eq 0 ]; then echo "pr-evidence-guard: OK"; return 0; fi
  local m
  if [[ "$(today_il)" < "$BLOCK_FROM" ]]; then
    for m in "${missing[@]}"; do echo "::warning::pr-evidence-guard WARNING (blocking from $BLOCK_FROM): $m"; done
    return 0
  fi
  for m in "${missing[@]}"; do echo "pr-evidence-guard: $m"; done
  return 1
}

self_test() {
  local status=0
  range_case() (
    set -e  # not in force under `if`; the last line is the assertion
    export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
    d="$(mktemp -d)"; cd "$d"
    git init -q --bare origin.git
    git init -q work; cd work
    g() { git commit-tree "$@" -m x; }
    tree="$(git mktree </dev/null)"
    old="$(g "$tree")"; feature="$(g "$tree" -p "$old")"; merge="$(g "$tree" -p "$old" -p "$feature")"
    tip="$old"; for _ in $(seq 120); do tip="$(g "$tree" -p "$tip")"; done
    git push -q ../origin.git "$tip:refs/heads/staging" "$merge:refs/pull/1/merge"
    cd ..; git init -q clone; cd clone
    git remote add origin "file://$d/origin.git"
    git fetch -q --depth=2 origin refs/pull/1/merge
    git checkout -q --detach FETCH_HEAD
    git update-ref refs/remotes/origin/staging "$old"
    # So the explicit fetch leaves that old tracking ref where it is.
    git config remote.origin.fetch '+refs/pull/*:refs/remotes/pull/*'
    range="$(GITHUB_BASE_REF=staging base_range)"
    [ "$range" = "$tip...HEAD" ] && git merge-base "$tip" HEAD
  )
  libs_case() (  # the real reader on a throw-away repo; the last line is the assertion
    set -e
    d="$(mktemp -d)"; cd "$d"; git init -q; git config user.email t@t; git config user.name t
    mkdir frontend backend
    echo '{"dependencies":{"a":"1"}}' > frontend/package.json
    printf '[project]\ndependencies = ["x>=1"]\n' > backend/pyproject.toml
    git add .; git commit -qm base; base="$(git rev-parse HEAD)"
    echo '{"dependencies":{"a":"2"},"devDependencies":{"@s/b":"1"}}' > frontend/package.json
    printf '[project]\ndependencies = ["x>=2", "y[z]>=1"]\n[dependency-groups]\ndev = ["w"]\n' > backend/pyproject.toml
    git commit -qam head
    diff_range="$base...HEAD"; unset PR_EVIDENCE_FILES PR_EVIDENCE_NEW_LIBS
    [ "$(new_libraries)" = $'@s/b\nw\ny' ]
  )
  run_case() {  # name expect body labels files he_added [all_files incl. deleted/renamed]
    local got rc
    GITHUB_HEAD_REF= GITHUB_BASE_REF= GITHUB_EVENT_NAME= PR_EVIDENCE_TODAY="${CASE_TODAY:-$BLOCK_FROM}" PR_EVIDENCE_BODY="$3" PR_EVIDENCE_LABELS="$4" \
      PR_EVIDENCE_FILES="$5" PR_EVIDENCE_ALL_FILES="${7:-$5}" PR_EVIDENCE_HE_ADDED="$6" check >/dev/null 2>&1; rc=$?
    got=PASS; [ "$rc" -ne 0 ] && got=FAIL
    if [ "$got" = "$2" ]; then echo "  [ok] $1 → $got"; else echo "  [XX] $1 → $got, expected $2"; status=1; fi
  }
  local ui='frontend/components/Header.jsx'
  local shots='Screenshots: https://drive.google.com/drive/folders/MEH-1'
  local good=$'Self-check: 1-5 done\nCopy approved: thread 18/11\nReviewer: Sonnet, no findings\n'"$shots"
  local ok=$'Self-check: ok\nReviewer: x\n'"$shots"
  local he='+  "x": "שלום",'
  echo "pr-evidence-guard --self-test"
  run_case "explicit pending reviewer (with UI and router evidence present)" FAIL "$good"$'\n- **Reviewer:** pending (after CI)\nSecurity review: no findings' "run-e2e" "$ui"$'\nbackend/app/routers/orders.py' ""
  run_case "pending reviewer only, test-only still requires reviewer" FAIL "Reviewer: pending" "" "frontend/__tests__/A.test.js" ""
  run_case "explicit pending Fable despite completed Fable reviewer" FAIL $'Reviewer: Fable, no findings\nFable: pending' "run-e2e" "backend/alembic/versions/a.py" ""
  run_case "explicit pending built-in security despite completed peer" FAIL $'Reviewer: Sonnet, no findings\nSecurity review: Sonnet covered the router, no findings\n/security-review: pending (router touched)' "run-e2e" "backend/app/routers/orders.py" ""
  run_case "explicit pending security label" FAIL $'Reviewer: Sonnet\nSecurity review: pending' "run-e2e" "backend/app/routers/orders.py" ""
  run_case "screenshots link explicitly excludes changed UI" FAIL "$ok"$' (core route captures; the line itself is not in them)' "run-e2e" "$ui" ""
  run_case "screenshots heading marks missing changed state" FAIL $'Self-check: ok\nReviewer: Sonnet\n## Screenshots\nhttps://example.test/captures\nThe changed state is not in the captures.' "run-e2e" "$ui" ""
  run_case "independent review heading explicitly pending" FAIL $'## Independent review\nPending (after CI)' "run-e2e" "backend/app/main.py" ""
  run_case "completed reviewer mentions unrelated pending work" PASS $'Reviewer: Sonnet, no findings; CI pending\nFable: not needed — no open finding\nSecurity review: no findings' "run-e2e" "backend/app/auth.py" ""
  run_case "docs-only pending labels impose no review scopes" PASS $'Reviewer: pending\nSecurity review: pending\nFable: pending\nScreenshots: pending' "" "docs/README.md" ""
  run_case "completed review heading with resolved finding wording" PASS $'## Fresh reviewer (rule 5a)\nNo findings remain.\nMissing tests were added in the follow-up.' "run-e2e" "backend/app/main.py" ""
  run_case "Screenshots: auto alone is not evidence" FAIL $'Self-check: done\nReviewer: Sonnet, no findings\nScreenshots: auto (CI)' "" "$ui" ""
  run_case "auto screenshots declared pending still fails" FAIL $'Self-check: done\nReviewer: Sonnet, no findings\nScreenshots: pending, auto later' "" "$ui" ""
  run_case "word starting with auto is not auto" FAIL $'Self-check: done\nReviewer: Sonnet, no findings\nScreenshots: automatic someday' "" "$ui" ""
  run_case "self-check pending on UI"            FAIL $'Screenshots: https://example.test/captures\nReviewer: Sonnet, no findings\n- **Self-check:** pending screenshots (390 + 1280)' "run-e2e" "$ui" ""
  run_case "self-check not yet done despite older complete declaration" FAIL "$good"$'\nSelf-check: not yet done (current head)' "run-e2e" "$ui" ""
  run_case "local self-check complete; hosted CI pending independently" PASS "$good"$'\nSelf-check: local checks complete; CI pending on head' "run-e2e" "$ui" ""
  run_case "copy approval pending on added Hebrew" FAIL "$good"$'\n- **Copy approved:** pending — awaiting word-for-word approval.' "run-e2e" "$ui" "$he"
  run_case "copy not yet approved under heading"  FAIL "$good"$'\n## Copy approved\nNot yet approved (current strings).' "run-e2e" "$ui" "$he"
  run_case "generic UI copy exception 09/12 remains valid" PASS $'Self-check: done\nReviewer: Sonnet, no findings\nCopy approved: generic UI error copy (rule 22 exception, Sapir 09/12)'$'\n'"$shots" "run-e2e" "$ui" "$he"
  run_case "copy approval pending on English-only diff is out of scope" PASS $'Reviewer: Sonnet, no findings\nCopy approved: pending\nSelf-check: pending' "" "frontend/messages/he.json" '+  "x": "English",'
  run_case "docs-only pending copy and self-check are out of scope" PASS $'Copy approved: pending\nSelf-check: not yet done' "" "docs/README.md" ""
  run_case "rule-5a reviewer heading explicitly pending" FAIL $'### Reviewer (rule 5a)\nPending — after CI.' "run-e2e" "backend/app/main.py" ""
  run_case "rule-5a reviewer heading uses positive evidence when complete" PASS $'### Reviewer (rule 5a)\nSonnet, no findings.' "run-e2e" "backend/app/main.py" ""
  run_case "Fable reviewer heading with known qualifiers" PASS $'## Fresh reviewer (rule 5a, RED, Fable)\nNo findings.' "run-e2e" "backend/alembic/versions/a.py" ""
  run_case "mention in unrelated heading is not an actual reviewer" FAIL $'## How we pick a reviewer\nNot a review declaration.' "run-e2e" "backend/app/main.py" ""
  run_case "fenced UI example is not evidence" FAIL $'\x60\x60\x60markdown\nSelf-check: done\nReviewer: Sonnet, no findings\nScreenshots: https://example.test/captures\n\x60\x60\x60' "run-e2e" "$ui" ""
  run_case "fenced screenshot example is not a capture link" FAIL $'Self-check: done\nReviewer: Sonnet\n## Screenshots\n~~~markdown\nhttps://example.test/not-captures\n~~~' "run-e2e" "$ui" ""
  run_case "indented examples are not evidence" FAIL $'    Reviewer: Sonnet, no findings\n    Self-check: done\n    Screenshots: https://example.test/captures' "run-e2e" "$ui" ""
  run_case "completed reviewer with indented pending example is valid" PASS $'Reviewer: Sonnet, no findings\n\n    Reviewer: pending' "run-e2e" "backend/app/main.py" ""
  run_case "completed reviewer with fenced pending example is valid" PASS $'Reviewer: Sonnet, no findings\n\n~~~~markdown\n~~~\nReviewer: pending\n~~~~' "run-e2e" "backend/app/main.py" ""
  run_case "real indented Markdown bullets remain evidence" PASS $'   - **Reviewer:** Sonnet, no findings\n   - **Self-check:** done\n   - **Screenshots:** https://example.test/captures' "run-e2e" "$ui" ""
  run_case "HTML-comment declarations are not UI evidence" FAIL $'<!-- review template\nReviewer: Sonnet, no findings\nSelf-check: done\nScreenshots: https://example.test/captures\n-->' "run-e2e" "$ui" ""
  run_case "inline HTML-comment evidence still invisible" FAIL $'Reviewer: Sonnet, no findings\nSelf-check: done\n## Screenshots\n<!-- https://example.test/not-visible -->' "run-e2e" "$ui" ""
  run_case "pending inside HTML comment does not contradict visible reviewer" PASS $'Reviewer: Sonnet, no findings\n<!-- old example\nReviewer: pending\n-->' "run-e2e" "backend/app/main.py" ""
  run_case "visible declarations beside inline comments survive" PASS $'<!-- annotation -->Reviewer: Sonnet, no findings<!-- tail -->\nSelf-check: done\nScreenshots: https://example.test/captures<!-- note -->' "run-e2e" "$ui" ""
  run_case "inline-code comment delimiter does not hide later evidence" PASS $'Implementation note: preserve the literal \x60<!--\x60 marker.\nReviewer: Sonnet, no findings\nSelf-check: done\nScreenshots: https://example.test/captures' "run-e2e" "$ui" ""
  run_case "unclosed HTML comment suppresses hidden reviewer" FAIL $'<!-- stale example\nReviewer: Sonnet, no findings' "run-e2e" "backend/app/main.py" ""
  run_case "built-in security documented positive alias" PASS $'Reviewer: Sonnet, no findings\n- **/security-review:** no findings' "run-e2e" "backend/app/routers/search.py" ""
  run_case "built-in alias in comment cannot satisfy required security" FAIL $'Reviewer: Sonnet\n<!-- /security-review: no findings -->' "run-e2e" "backend/app/routers/search.py" ""
  run_case "positive alias does not override explicit pending security" FAIL $'Reviewer: Sonnet\n/security-review: no findings\nSecurity review: pending' "run-e2e" "backend/app/routers/search.py" ""
  run_case "empty built-in alias heading is not security evidence" FAIL $'Reviewer: Sonnet\n## /security-review' "run-e2e" "backend/app/routers/search.py" ""
  # MEH-3816 follow-up: pending said anywhere in the body, not only at the start of a field (#6413).
  run_case "#6413: Reviewer value says preview evidence remains pending" FAIL "$good"$'\nReviewer: fresh review found 3 issues, fixed. Current-head follow-up review, phone preview evidence and CI remain pending.' "" "$ui" ""
  run_case "#6413: free paragraph says visual evidence remains pending" FAIL "$good"$'\nBusiness types: walked T1-T10. Visual evidence remains pending.' "" "$ui" ""
  run_case "#6413: preview screenshots still open" FAIL "Reviewer: Sonnet, no findings"$'\nFull PR review, preview screenshots and required checks are still open.' "" "backend/app/main.py" ""
  run_case "#6413: screenshot-review not run on a UI PR" FAIL "$good"$'\nSkills: hebrew-content-writer, screenshot-review not run — read by eye only' "" "$ui" ""
  run_case "screenshot-review not run on a backend-only PR" PASS "Reviewer: Sonnet, no findings"$'\nSkills: screenshot-review not run — no screenshots' "" "backend/app/main.py" ""
  run_case "sanctioned skill not run form is not owed evidence" PASS "$good"$'\nSkills: critique, screenshot-review, design:accessibility-review not run — not in this session' "" "$ui" ""
  run_case "CI pending at writing is not evidence" PASS "$good"$'\nSelf-check: vitest green locally. CI on the head pending at writing.' "" "$ui" ""
  run_case "product status pending review is not evidence" PASS "Reviewer: Sonnet, no findings"$'\nA new business stays pending review until an admin approves; `status=pending` rows are hidden.' "" "backend/app/main.py" ""
  run_case "quoted Sapir line with pending is not a claim" PASS "Reviewer: Sonnet, no findings"$'\n> הבדיקה בנייד עדיין ממתינה' "" "backend/app/main.py" ""
  run_case "Hebrew: צילומי המסך טרם נבדקו" FAIL "$good"$'\nצילומי המסך טרם נבדקו בנייד.' "" "$ui" ""
  run_case "wrapped sentence: evidence / remains pending" FAIL "Reviewer: Sonnet, no findings"$'\nVisual evidence\nremains pending.' "" "backend/app/main.py" ""
  run_case "screenshots will be added after merge" FAIL "$good"$'\nPhone screenshots will be added after merge.' "" "$ui" ""
  run_case "customer reviews stay pending is product copy" PASS "Reviewer: Sonnet, no findings"$'\nReviews stay pending until the owner approves them.' "" "backend/app/main.py" ""
  run_case "a modal that is open is not owed evidence" PASS "$good"$'\nThe review modal is open by default; screenshots show it open.' "" "$ui" ""
  run_case "pending inside an HTML comment template" PASS "$good"$'\n<!-- Self-check: not run yet, fill in -->' "" "$ui" ""
  run_case "docs-only PR may say review pending" PASS $'The visual review is pending for the next card.' "" "docs/README.md" ""
  run_case "docs-only PR, empty body"           PASS ""      ""        "docs/README.md" ""
  run_case "UI change with everything"          PASS "$good" "run-e2e" "$ui" ""
  run_case "Markdown under components only"     PASS "Reviewer: x" "run-e2e" "frontend/components/CLAUDE.md" ""
  run_case "Markdown + a real component"        FAIL $'Self-check: ok\nReviewer: x' "run-e2e" $'frontend/components/CLAUDE.md\nfrontend/components/Header.jsx' ""
  run_case "UI change, no Screenshots line"     FAIL $'Self-check: ok\nReviewer: x' "run-e2e" "$ui" ""
  run_case "Screenshots: with no link"          FAIL $'Self-check: ok\nReviewer: x\nScreenshots: attached' "run-e2e" "$ui" ""
  run_case "committed screenshots, no link"     FAIL $'Self-check: ok\nReviewer: x' "run-e2e" $'frontend/components/Header.jsx\nqa-artifacts/MEH-1/a-375.webp\nqa-artifacts/MEH-1/a-1440.webp' ""
  run_case "## Screenshots heading + link"      PASS $'Self-check: ok\nReviewer: x\n## Screenshots\n- 390: https://drive.google.com/x' "run-e2e" "$ui" ""
  run_case "link only under a later heading"    FAIL $'Self-check: ok\nReviewer: x\n## Screenshots\nsoon\n## Notes\nhttps://example.com' "run-e2e" "$ui" ""
  run_case "UI change, no Self-check line"      FAIL $'Copy approved: x\n'"$shots" "run-e2e" "$ui" ""
  run_case "UI change, empty Self-check:"       FAIL $'Self-check:\n'"$shots" "run-e2e" "$ui" ""
  run_case "Self-check as a heading"            PASS $'## Self-check\n1. green\nReviewer: x\n'"$shots" "run-e2e" "$ui" ""
  run_case "UI change, no run-e2e label"        PASS "$good" "bug"     "$ui" ""
  run_case "test-only frontend change, label"   PASS "Reviewer: x" "run-e2e" "frontend/__tests__/A.test.js" ""
  run_case "one unit test, no label (MEH-3694)" PASS "Reviewer: x" ""        "frontend/__tests__/A.test.js" ""
  run_case "many unit tests, no label"          PASS "Reviewer: x" ""        $'frontend/__tests__/A.test.js\nfrontend/lib/b.test.ts\ndocs/x.md' ""
  run_case "unit test, no Reviewer line"        FAIL ""            ""        "frontend/__tests__/A.test.js" ""
  run_case "unit test + lib file, no label"     PASS "Reviewer: x" ""        $'frontend/__tests__/A.test.js\nfrontend/lib/a.js' ""
  run_case "e2e spec only, no label"            PASS "Reviewer: x" ""        "frontend/e2e/flows/a.spec.ts" ""
  run_case "e2e *.test.ts, no label"            PASS "Reviewer: x" ""        "frontend/e2e/x.test.ts" ""
  run_case "unit test + deleted lib file, no label" PASS "Reviewer: x" ""      "frontend/__tests__/A.test.js" "" $'frontend/__tests__/A.test.js\nfrontend/lib/gone.js'
  run_case "backend change, no label"           FAIL ""      ""        "backend/app/main.py" ""
  run_case "backend change, label + reviewer"   PASS "Reviewer: Sonnet, none" "run-e2e" "backend/app/main.py" ""
  run_case "backend change, no Reviewer line"   FAIL ""      "run-e2e" "backend/app/main.py" ""
  run_case "router change, no Security review"  FAIL "Reviewer: Sonnet" "run-e2e" "backend/app/routers/search.py" ""
  run_case "router change, Security review"     PASS $'Reviewer: Sonnet\nSecurity review: no findings' "run-e2e" "backend/app/routers/search.py" ""
  run_case "migration, reviewer not Fable"      FAIL "Reviewer: Sonnet" "run-e2e" $'backend/alembic/versions/a.py\nbackend/app/models/x.py' ""
  run_case "migration, Fable reviewer"          PASS "Reviewer: Fable, 1 finding fixed" "run-e2e" $'backend/alembic/versions/a.py\nbackend/app/models/x.py' ""
  run_case "migration, Sonnet first, Fable line" PASS $'Reviewer: Sonnet x3 passes, 2 fixed\nFable: not needed - no open finding' "run-e2e" $'backend/alembic/versions/a.py\nbackend/app/models/x.py' ""
  run_case "migration, Sonnet, empty Fable line" FAIL $'Reviewer: Sonnet x3\nFable:' "run-e2e" "backend/alembic/versions/a.py" ""
  run_case "auth.py, Fable refused + Opus"      PASS $'Reviewer: Opus (Fable refused)\nSecurity review: none' "run-e2e" "backend/app/auth.py" ""
  run_case "reviewer as a heading"              PASS $'## Fresh reviewer (rule 5a)\nNo findings' "run-e2e" "backend/app/main.py" ""
  run_case "Fable named elsewhere, not Reviewer" FAIL $'Reviewer: Sonnet\nWe skipped Fable' "run-e2e" "backend/alembic/versions/a.py" ""
  run_case "Hebrew added, no Copy approved"     FAIL "$ok" "run-e2e" "$ui" "$he"
  run_case "Hebrew added, Copy approved"        PASS "$good" "run-e2e" "$ui" "$he"
  run_case "English-only he.json change"        PASS "$ok" "run-e2e" "$ui" '+  "id": "x",'
  PR_EVIDENCE_HEAD=staging PR_EVIDENCE_BASE=main run_case "release PR staging → main skipped" PASS "" "" "$ui" "$he"
  PR_EVIDENCE_HEAD=staging PR_EVIDENCE_BASE=staging run_case "head named staging into staging still checked" FAIL "" "" "backend/app/main.py" ""
  PR_EVIDENCE_HEAD=dependabot/npm/x run_case "dependabot PR skipped" PASS "" "" "frontend/package-lock.json" ""
  run_case "he.json line moved, not new"            PASS "$ok" "run-e2e" "$ui" $'-  "x": "שלום"\n+  "x": "שלום",'
  run_case "he.json line changed = new copy"        FAIL "$ok" "run-e2e" "$ui" $'-  "x": "שלום"\n+  "x": "להתראות",'
  # MEH-4467: an old tracking ref with a merge base must not skip the deepen the
  # freshly fetched base needs (120 commits past it, more than --depth=100).
  # A failure prints its own steps: it once failed only on GitHub's newer git.
  local trace; trace="$(mktemp)"
  if (set -x; range_case) >"$trace" 2>&1; then echo "  [ok] base moved past the fetch depth → merge base found"
  else echo "  [XX] base moved past the fetch depth → no merge base ($(git --version))"; grep -v 'commit-tree\|seq 120\|+ g \|+ for _' "$trace" | tail -25 | sed 's/^/      /'; status=1; fi
  local red_ok=$'Reviewer: Sonnet\nFable: none open\nSecurity review: no findings'
  CASE_TODAY="$CVE_BLOCK_FROM" run_case "auth.py, no CVE line" FAIL "$red_ok" "" "backend/app/auth.py" ""
  CASE_TODAY="$CVE_BLOCK_FROM" run_case "auth router, CVE line pending" FAIL "$red_ok"$'\nCVE check: pending' "" "backend/app/routers/auth.py" ""
  CASE_TODAY="$CVE_BLOCK_FROM" run_case "admin passkey, CVE line only says skipped" FAIL "$red_ok"$'\nCVE check: skipped' "" "backend/app/services/admin_passkey.py" ""
  CASE_TODAY="$CVE_BLOCK_FROM" run_case "middleware, no CVE line" FAIL "$red_ok" "" "backend/app/middleware.py" ""
  CASE_TODAY="$CVE_BLOCK_FROM" run_case "upload.py, CVE line answered" PASS "$red_ok"$'\nCVE check: pillow, python-multipart: none apply' "" "backend/app/routers/upload.py" ""
  CASE_TODAY="$CVE_BLOCK_FROM" run_case "another router owes no CVE line" PASS "$red_ok" "" "backend/app/routers/orders.py" ""
  CASE_TODAY="2026-12-29" run_case "auth.py, no CVE line, the day before only warns" PASS "$red_ok" "" "backend/app/auth.py" ""
  local rv="Reviewer: Sonnet, 1 fixed" mr=$'\nMoney review: double press and refund read, 1 fixed'
  local ms="backend/app/services/billing_month.py" d="$MONEY_BLOCK_FROM"
  CASE_TODAY="$d" run_case "money file, no Money review line" FAIL "$rv" "" "$ms" ""
  CASE_TODAY="$d" run_case "money file, Money review answered" PASS "$rv$mr" "" "$ms" ""
  CASE_TODAY="$d" run_case "money file, Money review pending" FAIL "$rv"$'\nMoney review: pending' "" "$ms" ""
  CASE_TODAY="$d" run_case "money file, Money review n/a" FAIL "$rv"$'\nMoney review: n/a, small change' "" "$ms" ""
  CASE_TODAY="$d" run_case "money review found nothing is an answer" PASS "$rv"$'\nMoney review: nothing found; 6 of 14 lines fit' "" "$ms" ""
  local m; for m in "no findings" "none found, lines 1-6 checked" "No business pays more; 6 lines read" \
    "lines 1-6 read, refund path not checked" "העמלה יורדת. לא נבדק: בדיקה מול הספק, כי אין עדיין ספק."; do
    CASE_TODAY="$d" run_case "a real money answer: $m" PASS "$rv"$'\n**Money review:** '"$m" "" "$ms" ""
  done
  for m in "none" "No." "not applicable" "not needed, small change" "לא נדרש, שינוי קטן"; do
    CASE_TODAY="$d" run_case "no money review: $m" FAIL "$rv"$'\n- Money review: '"$m" "" "$ms" ""
    CASE_TODAY="$d" run_case "no money review, heading: $m" FAIL "$rv"$'\n## Money review\n\n'"$m" "" "$ms" ""
  done
  CASE_TODAY="$d" run_case "money review as a heading" PASS "$rv"$'\n## Money review\nrefund read, fine' "" "$ms" ""
  CASE_TODAY="$d" run_case "a skipped second reviewer beside a real one" PASS "$rv"$'\nReviewer: skipped Fable'"$mr" "" "$ms" ""
  CASE_TODAY="$d" run_case "none left is a real Reviewer line" PASS $'Reviewer: none of the 3 findings left (Sonnet)'"$mr" "" "$ms" ""
  CASE_TODAY="$d" run_case "a deleted money file" FAIL "$rv" "" "backend/app/main.py" "" $'backend/app/main.py\nbackend/app/services/prepay_refunds.py'
  local gone="backend/app/services/prepay_refunds.py"
  CASE_TODAY="$d" run_case "only deletes a money file, no Reviewer" FAIL "${mr#?}" "" "" "" "$gone"
  CASE_TODAY="$d" run_case "only deletes a money file, both lines" PASS "$rv$mr" "" "" "" "$gone"
  CASE_TODAY="$d" run_case "renames a money file away, no Reviewer" FAIL "${mr#?}" "" "docs/a.md" "" $'docs/a.md\n'"$gone"
  # The list with the deleted files could not be read: red, never «no money file».
  if (all_changed_files() { return 2; }; PR_EVIDENCE_TODAY="$d" PR_EVIDENCE_BODY="$rv" PR_EVIDENCE_LABELS="" PR_EVIDENCE_FILES="docs/a.md" \
      PR_EVIDENCE_HE_ADDED="" GITHUB_HEAD_REF="" check >/dev/null 2>&1); then
    echo "  [XX] unreadable list of changed files → PASS, expected FAIL"; status=1
  else echo "  [ok] unreadable list of changed files → FAIL"; fi
  # Every file is_money_file names is a real one: a renamed file must not drop out.
  for m in $(declare -f is_money_file | grep -oE '(backend|frontend|tests)/[A-Za-z0-9_./-]+\.(py|js)'); do
    [ -f "$m" ] || { echo "  [XX] is_money_file names a file that does not exist: $m"; status=1; }
  done
  CASE_TODAY="$d" run_case "money file, Reviewer not needed" FAIL $'Reviewer: not needed, tests pass'"$mr" "" "$ms" ""
  CASE_TODAY="$d" run_case "a new payment client is a money file" FAIL "$rv" "" "backend/app/services/payment_provider.py" ""
  CASE_TODAY="$d" run_case "the price list is a money file" FAIL "$rv" "" "backend/app/pricing.py" ""
  CASE_TODAY="$d" run_case "another service owes no Money review" PASS "$rv" "" "backend/app/services/search.py" ""
  CASE_TODAY="2026-12-30" run_case "money file the day before only warns" PASS "$rv" "" "$ms" ""
  local rv='Reviewer: Sonnet, no findings'
  PR_EVIDENCE_NEW_LIBS="qrcode" run_case "new library, no line" FAIL "$rv" "" "frontend/package.json" ""
  PR_EVIDENCE_NEW_LIBS="qrcode" run_case "new library, explained" PASS "$rv"$'\nNew library: `qrcode` — draws the QR code of a business page, nothing here does it, MIT' "" "frontend/package.json" ""
  PR_EVIDENCE_NEW_LIBS="qrcode" run_case "new library, bold label" PASS "$rv"$'\n- **New library**: qrcode — draws the QR code of a business page, MIT' "" "frontend/package.json" ""
  PR_EVIDENCE_NEW_LIBS="qrcode" run_case "new library, only named" FAIL "$rv"$'\nNew library: qrcode' "" "frontend/package.json" ""
  PR_EVIDENCE_NEW_LIBS="react" run_case "new library, a longer name explained" FAIL "$rv"$'\nNew library: react-leaflet — draws the map on the site, needed, Hippocratic' "" "frontend/package.json" ""
  PR_EVIDENCE_NEW_LIBS=$'zod\n@scope/a' run_case "two new libraries, one explained" FAIL "$rv"$'\nNew library: zod — checks the answers of our API, MIT licence' "" "frontend/package.json" ""
  if libs_case >/dev/null 2>&1; then echo "  [ok] library reader → only the added names, npm and Python"
  else echo "  [XX] library reader → wrong names"; status=1; fi
  CASE_TODAY="2026-11-21" run_case "before BLOCK_FROM only warns" PASS "" "" "backend/app/main.py" ""
  local got; got="$(GITHUB_HEAD_REF= GITHUB_BASE_REF= GITHUB_EVENT_NAME=pull_request GITHUB_EVENT_PATH=/nonexistent PR_EVIDENCE_TODAY="$BLOCK_FROM" \
    PR_EVIDENCE_FILES="docs/a.md" PR_EVIDENCE_HE_ADDED="" check >/dev/null 2>&1; echo $?)"
  if [ "$got" -ne 0 ]; then echo "  [ok] unreadable pull_request payload → FAIL"
  else echo "  [XX] unreadable pull_request payload → PASS, expected FAIL"; status=1; fi
  # Anchored to the real tree: a real component path must count as UI.
  local real; real="$(ls frontend/components/*.jsx 2>/dev/null | head -1)"
  if [ -z "$real" ]; then echo "  [XX] real-file anchor: no frontend/components/*.jsx"; status=1
  else run_case "real component path ($real), no evidence" FAIL "" "run-e2e" "$real" ""; fi
  return "$status"
}

case "${1:-}" in
  --self-test) self_test; exit $? ;;
  *) check; exit $? ;;
esac
