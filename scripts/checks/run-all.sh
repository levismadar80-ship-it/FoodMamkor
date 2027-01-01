#!/usr/bin/env bash
#
# Module:   run-all.sh
# Purpose:  Run every guard script in scripts/checks/ and aggregate the results
#           into one exit code, so a new guard is a drop-in file rather than a
#           workflow edit.
# Touches:  reads the repo, spawns each guard as a child process, writes to
#           stdout/stderr and one mktemp scratch file. On a PR runner it also
#           fetches the base and the PR head into .git.
# Does NOT: define any guard rules of its own. The rules live in the individual
#           scripts/checks/*.sh files; this file only finds and runs them. It
#           also does NOT run scripts/check_env_drift.sh — that guard keeps its
#           own CI job (its own name in the CI-gate aggregator, its own
#           cross-stack semantics). See docs/ci/repo-guards.patch.md.
# Related:  scripts/checks/README.md (the guard-authoring contract),
#           scripts/checks/ui-pattern-guard.sh (the first guard),
#           docs/ci/repo-guards.patch.md (the `repo-guards` job that calls this).
# History:  MEH-999 (creation — generalises the one-off ui-pattern-guard job).
#
# WHY THIS EXISTS
#   Every new guard used to need its own workflow edit, made by one person
#   (MEH-671).
#   Thin YAML, fat script: ONE generic job runs this dispatcher, and every
#   future guard is a file drop with no workflow change at all.
#
# CONTRACT WITH THE GUARDS IT RUNS
#   - a guard is an EXECUTABLE *.sh file directly inside scripts/checks/
#   - exit 0 = pass, non-zero = fail
#   - a guard prints its own violations as file:line
#   Full authoring contract: scripts/checks/README.md
#
# AGGREGATION SEMANTICS
#   Every guard runs, even after an earlier one fails — a single run tells you
#   about ALL broken guards, not just the first. The dispatcher exits 1 if any
#   guard failed, 0 otherwise. Zero guards found is a NOTICE and exit 0, not a
#   failure: an empty directory means "nothing to enforce yet", and reddening CI
#   for it would punish the state this repo starts every new guard class from.
#
# WARN SURFACING (MEH-1715)
#   A guard that exits 0 after printing a warning used to have its output
#   swallowed: only `PASS <name>` reached the log, because output was echoed
#   for failures alone. That made builder-model-guard's entire warn-only window
#   (MEH-1668) invisible — nobody saw a warning, so nobody fixed anything, and
#   the day it starts blocking every non-compliant PR reddens at once with no
#   prior signal. Same family as MEH-1582 (skip-green) and MEH-1604.
#
#   So: exit 0 whose output contains the token WARNING or WARNED is surfaced
#   inline and summarised as WARN instead of PASS. The run's exit code is
#   UNCHANGED — warnings never fail the dispatcher; only a non-zero guard does.
#
#   ON THE DETECTION TOKEN — this is a NEW convention, not a discovered one.
#   scripts/checks/README.md's contract defines exactly four requirements
#   (executable .sh, maxdepth 1, exit 0 = pass, prints file:line) and has no
#   concept of a warning at all; of the five guards, only builder-model-guard
#   emits one. There was therefore nothing to key on, and matching on output
#   text is a heuristic rather than a protocol. It is deliberately narrow:
#
#     - case-sensitive, whole-word WARNING / WARNED, plural accepted
#       (WARNINGS / WARNEDS) so a guard that pluralises is not swallowed.
#     - `mode: WARN-ONLY` does NOT match — builder-model-guard prints that
#       line on every run including clean ones, so keying on bare `WARN` would
#       mark a passing guard as warned on every single run. That near-miss is
#       the reason the pattern is this specific.
#     - NO `-i`. Lowercase `warning` is left unmatched on purpose: it is common
#       in prose and help text, and matching it would surface guards that never
#       warned — reintroducing noise in the name of removing silence.
#     - a guard that exits 0 and prints neither token stays completely quiet,
#       exactly as before.
#
#   A guard opts in simply by printing WARNING/WARNED. Nothing is required of
#   the four guards that do not warn, and none of them were touched. The
#   convention is documented for guard authors in scripts/checks/README.md
#   ("Running them"), which is the contract they actually read.
#
# USAGE
#   bash scripts/checks/run-all.sh     # from the repo root or any other cwd
#
# NOTE ON `set -e`
#   Deliberately `set -uo pipefail` WITHOUT `-e`: `-e` here would abort the loop
#   on the first failing guard, which is the exact behaviour this dispatcher
#   exists to avoid. Strict-mode enforcement belongs at the invocation boundary
#   — each guard is a separate `bash` process and sets its own strict mode.
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CHECKS_DIR="$REPO_ROOT/scripts/checks"
SELF_NAME="$(basename "${BASH_SOURCE[0]}")"

# Guards are written to be run from the repo root (ui-pattern-guard.sh:50-51
# re-derives it anyway); cd makes that true no matter where the caller stood.
cd "$REPO_ROOT" || exit 1

# On a PR runner, fetch the history the guards compare, once: the base, this
# PR's head, and staging. Each guard then finds their merge base and skips its
# own `git fetch --deepen`, which names no branch and so downloaded the history
# of every branch on origin (633 of them: 74 s and 1.1 GiB a time, measured
# 23/12/2026). If this fetch fails or the merge base is older than it reaches,
# the guards deepen for themselves as before (MEH-4467).
if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${GITHUB_BASE_REF:-}" ] &&
  [[ "${GITHUB_REF:-}" =~ ^refs/pull/([0-9]+)/merge$ ]]; then
  # staging too: secrets-scan-guard compares with origin/staging whatever the base.
  extra=()
  [ "$GITHUB_BASE_REF" = "staging" ] || extra=("+refs/heads/staging:refs/remotes/origin/staging")
  git fetch --no-tags --quiet --depth=100 origin ${extra[@]+"${extra[@]}"} \
    "+refs/heads/$GITHUB_BASE_REF:refs/remotes/origin/$GITHUB_BASE_REF" \
    "+refs/pull/${BASH_REMATCH[1]}/head:refs/remotes/pull/${BASH_REMATCH[1]}/head" 2>/dev/null || true
fi

echo "repo-guards dispatcher (MEH-999) — repo root: $REPO_ROOT"
echo

# ---------------------------------------------------------------------------
# Discover: executable *.sh directly in scripts/checks/, sorted, minus self.
# LC_ALL=C keeps the run order identical across machines and CI images.
# ---------------------------------------------------------------------------
guards=()
skipped=()
while IFS= read -r path; do
  [ -n "$path" ] || continue
  [ "$(basename "$path")" = "$SELF_NAME" ] && continue
  if [ -x "$path" ]; then
    guards+=("$path")
  else
    # Not a failure, but never silent: a guard that lost its +x bit stops
    # running with no error at all — the same self-disabling class MEH-1030
    # closed for guarded registries.
    skipped+=("$path")
  fi
done < <(find "$CHECKS_DIR" -maxdepth 1 -type f -name '*.sh' | LC_ALL=C sort)

for path in ${skipped[@]+"${skipped[@]}"}; do
  echo "  NOTICE  ${path#"$REPO_ROOT"/} is not executable — not run. (chmod +x to enable)"
done
[ ${#skipped[@]} -gt 0 ] && echo

if [ ${#guards[@]} -eq 0 ]; then
  echo "NOTICE: no executable guard scripts found in ${CHECKS_DIR#"$REPO_ROOT"/} — nothing to enforce."
  exit 0
fi

# ---------------------------------------------------------------------------
# Run: every guard, unconditionally, as many at a time as the machine has cores
# (one by one, 136 guards took 201 s; measured 30/12/2026, MEH-4467). Each one
# writes to files of its own, and the results are read below in the order of the
# list, so the report is the same whichever guard ended first. Output is
# captured and echoed for failures and for warnings, so a genuinely clean run
# stays quiet while anything that has something to say shows the reason inline.
# See WARN SURFACING above. GUARD_JOBS=1 runs them one by one. A guard that
# writes to files of the repo while it checks has a line «# run-alone: <why>»
# and runs after the others, with nothing beside it.
# ---------------------------------------------------------------------------
RUN_ALL_OUT="$(mktemp -d)"
trap 'rm -rf "$RUN_ALL_OUT"' EXIT
export RUN_ALL_OUT

# Two fetches into one shallow clone at the same time fail on git's own lock,
# and some guards go on without the history they asked for. One at a time.
git() {
  if [ "${1:-}" = "fetch" ] && command -v flock >/dev/null 2>&1; then
    flock "$RUN_ALL_OUT/fetch.lock" git "$@"
  else
    command git "$@"
  fi
}
export -f git

run_guard() {
  local name started status
  name="$(basename "$1" .sh)"
  # Emit the start before running so a timeout still identifies the active guard.
  started=$SECONDS
  printf '  START %s\n' "$name"
  bash "$1" >"$RUN_ALL_OUT/$name.out" 2>&1
  status=$?
  printf '  TIME  %s  %ss\n' "$name" "$(( SECONDS - started ))"
  # Written last: a guard with no status here did not finish, and fails below.
  printf '%s' "$status" >"$RUN_ALL_OUT/$name.status"
}
export -f run_guard

together=()
alone=()
for path in "${guards[@]}"; do
  if grep -q '^# run-alone: ' "$path"; then alone+=("$path"); else together+=("$path"); fi
done
if [ ${#together[@]} -gt 0 ]; then
  # In a shell of its own: xargs stops at once, with guards still running, when
  # a child of its own is killed. The killed one has no result and fails below.
  printf '%s\0' "${together[@]}" |
    xargs -0 -n 1 -P "${GUARD_JOBS:-$(nproc 2>/dev/null || echo 2)}" bash -c '(run_guard "$1") || true' run-guard
fi
for path in ${alone[@]+"${alone[@]}"}; do bash -c 'run_guard "$1"' run-guard "$path"; done
echo

# Whole-word, case-sensitive. Deliberately does NOT match `WARN-ONLY`, which
# builder-model-guard prints on clean runs too — see WARN SURFACING above.
WARN_TOKEN='(^|[^[:alnum:]_])WARN(ING|ED)S?([^[:alnum:]_]|$)'

summary=()
failed=0
warned=0

for path in "${guards[@]}"; do
  name="$(basename "$path" .sh)"
  rel="${path#"$REPO_ROOT"/}"

  out_file="$RUN_ALL_OUT/$name.out"
  status="$(cat "$RUN_ALL_OUT/$name.status" 2>/dev/null || echo "no result")"

  if [ "$status" != "0" ]; then
    failed=$(( failed + 1 ))
    summary+=("  FAIL  $name  (exit $status)")
    echo "───── FAIL: $rel (exit $status) ─────"
    cat "$out_file" 2>/dev/null
    echo "───── end $rel ─────"
    echo
  elif grep -qE "$WARN_TOKEN" "$out_file"; then
    # Exit 0 — this does NOT touch $failed and cannot change the run's verdict.
    warned=$(( warned + 1 ))
    summary+=("  WARN  $name")
    echo "───── WARN: $rel (exit 0 — not failing the run) ─────"
    cat "$out_file"
    echo "───── end $rel ─────"
    echo
  else
    summary+=("  PASS  $name")
  fi
done

# ---------------------------------------------------------------------------
# Summarise.
# ---------------------------------------------------------------------------
echo "Guard summary (${#guards[@]} run):"
printf '%s\n' "${summary[@]}"
echo

if [ "$failed" -gt 0 ]; then
  echo "repo-guards FAILED — $failed of ${#guards[@]} guard(s) failed."
  exit 1
fi

# Warnings are reported, never fatal — the exit code below is identical to what
# this branch returned before MEH-1715.
if [ "$warned" -gt 0 ]; then
  echo "repo-guards OK — ${#guards[@]} guard(s) ran, $warned warned (not blocking)."
  echo "A warning is a deadline with the date still ahead of it. Fix it now, not on the day it starts blocking."
  exit 0
fi

echo "repo-guards OK — all ${#guards[@]} guard(s) passed."
exit 0
