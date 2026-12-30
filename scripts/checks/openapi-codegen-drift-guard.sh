#!/usr/bin/env bash
#
# Module:   openapi-codegen-drift-guard.sh
# Purpose:  Keep the codegen chain honest —
#             backend Pydantic  →  backend/openapi.json  →  frontend/lib/generated/
#           backend/openapi.json is the committed, reviewable contract.
#           frontend/lib/generated/ is NOT committed since MEH-4440: it is made at
#           install by frontend/scripts/postinstall.mjs (orval), so it can never be
#           stale against the spec and two PRs can never conflict on it.
# Touches:  reads backend/openapi.json and the git index. Writes NOTHING unless
#           invoked with --write.
# Does NOT: validate the CONTENT of the generated schemas (that is orval's job),
#           and does NOT check the hand-written lib/schemas.js (MEH-1891's
#           backend-contract-parity.test.js owns that).
# Related:  frontend/orval.config.js (the generator), frontend/scripts/postinstall.mjs,
#           docs/audits/codegen-phase1-comparison.md, scripts/checks/README.md.
# History:  MEH-1748 Phase 1 (committed output + hash manifest). MEH-4440 (Sapir
#           08/12): the output leaves git — 420 of 4,469 staging commits in 30
#           days touched it, each a merge conflict waiting to happen.
#
# ── TIERS ───────────────────────────────────────────────────────────────────
#   TIER A  ALWAYS runs, hermetic: the spec exists, and no file under
#           frontend/lib/generated/ is tracked by git (a generated file committed
#           again would bring the conflicts back and could be hand-edited).
#   TIER B  Where orval is installed: the spec still generates (orval exits 0).
#   TIER C  Where the backend venv is importable: regenerates openapi.json and
#           diffs it. THE ONLY CHECK OF LINK 1, and it does not run in the
#           `Repo guards` job (no venv there) — the honest limit of MEH-1748.
#   Tiers B and C announce whether they ran; a skipped tier prints WARNING.
#
# USAGE
#   bash scripts/checks/openapi-codegen-drift-guard.sh              # check
#   bash scripts/checks/openapi-codegen-drift-guard.sh --write      # regenerate
#   bash scripts/checks/openapi-codegen-drift-guard.sh --self-test  # prove it bites
#
# run-alone: it rebuilds backend/openapi.json and frontend/lib/generated in place, and other guards read them

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1   # SC2164: without this the guard greps the wrong tree and passes

SPEC="backend/openapi.json"
GEN_DIR="frontend/lib/generated"
REGEN_HINT="bash scripts/checks/openapi-codegen-drift-guard.sh --write"

MODE="check"
case "${1:-}" in
  --write)     MODE="write" ;;
  --self-test) MODE="self-test" ;;
  "")          ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
esac

sha_of() { sha256sum "$1" | cut -d' ' -f1; }

regen_spec() {
  ( cd backend && uv run --frozen python -c '
import json, pathlib
from app.main import app
pathlib.Path("openapi.json").write_text(
    json.dumps(app.openapi(), indent=2, ensure_ascii=False, sort_keys=True) + "\n",
    encoding="utf-8",
)
' ) >/dev/null 2>&1
}

regen_zod() {
  ( cd frontend && node node_modules/orval/dist/bin/orval.mjs --config orval.config.js ) >/dev/null 2>&1
}

# ---------------------------------------------------------------------------
# TIER A — hermetic. Returns 0 = ok, 1 = a generated file is in git / no spec.
# ---------------------------------------------------------------------------
tier_a() {
  local bad=0 tracked
  if [ ! -f "$SPEC" ]; then
    echo "$SPEC:1: missing — the committed OpenAPI artifact does not exist."
    return 1
  fi
  tracked="$(git ls-files -- "$GEN_DIR")"
  if [ -n "$tracked" ]; then
    while IFS= read -r f; do
      echo "$f:1: committed, but $GEN_DIR/ is made at install (MEH-4440)."
      echo "    Remove it from git: git rm -r --cached $GEN_DIR"
    done <<<"$tracked"
    bad=1
  fi
  return "$bad"
}

# ---------------------------------------------------------------------------
# Self-test — runs the REAL tier_a in a throw-away git repo holding a copy of
# the real spec, control first (testing.md, MEH-1619 / MEH-1909).
# ---------------------------------------------------------------------------
self_test() {
  local tmp rc fails=0 ran=0
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  mkdir -p "$tmp/backend" "$tmp/$GEN_DIR"
  cp "$SPEC" "$tmp/$SPEC"
  ( cd "$tmp" && git init -q && git add "$SPEC" ) || return 1

  run_case() {
    local name="$1" want="$2"
    ran=$(( ran + 1 ))
    ( cd "$tmp" && tier_a ) >/dev/null 2>&1
    rc=$?; [ "$rc" -ne 0 ] && rc=1
    if [ "$rc" -eq "$want" ]; then echo "  ok    $name (expected $want, got $rc)"
    else echo "  FAIL  $name (expected $want, got $rc)"; fails=$(( fails + 1 )); fi
  }

  echo "self-test: exercising the real tier_a in a scratch repo with the real spec"
  run_case "control — spec committed, nothing generated in git" 0
  if [ "$fails" -ne 0 ]; then echo "self-test ABORTED: the control failed."; return 1; fi

  echo "// generated" > "$tmp/$GEN_DIR/api.zod.js"
  run_case "generated file on disk but untracked" 0
  ( cd "$tmp" && git add -f "$GEN_DIR/api.zod.js" )
  run_case "generated file committed again" 1
  ( cd "$tmp" && git rm -q --cached "$GEN_DIR/api.zod.js" )
  run_case "...removed from the index" 0
  mv "$tmp/$SPEC" "$tmp/spec.bak"
  run_case "spec missing" 1
  mv "$tmp/spec.bak" "$tmp/$SPEC"
  run_case "...spec restored" 0

  echo
  echo "self-test: $ran case(s) run, $fails failed"
  [ "$fails" -eq 0 ]
}

if [ "$MODE" = "self-test" ]; then self_test; exit $?; fi

if [ "$MODE" = "write" ]; then
  echo "regenerating $SPEC from the FastAPI app ..."
  if regen_spec; then echo "  ok"; else
    echo "  FAILED — is the backend venv installed? (cd backend && uv sync)" >&2; exit 1
  fi
  echo "regenerating $GEN_DIR from $SPEC (not committed, MEH-4440) ..."
  if regen_zod; then echo "  ok"; else
    echo "  FAILED — is orval installed? (cd frontend && npm ci)" >&2; exit 1
  fi
  echo
  echo "Review the diff of $SPEC, then commit it."
  exit 0
fi

# ── check mode ──────────────────────────────────────────────────────────────
status=0
tier_a || status=1

if [ -f frontend/node_modules/orval/dist/bin/orval.mjs ]; then
  if regen_zod; then echo "  tier B ran: $SPEC generates."
  else echo "$GEN_DIR:1: orval exited non-zero — the committed spec no longer generates."; status=1; fi
else
  echo "  WARNING: tier B did not run (orval not installed), so nothing here checked"
  echo "  that $SPEC still generates. Every install step runs it anyway."
fi

if ( cd backend && uv run --frozen python -c "import fastapi" ) >/dev/null 2>&1; then
  before="$(sha_of "$SPEC")"
  if regen_spec; then
    after="$(sha_of "$SPEC")"
    if [ "$before" != "$after" ]; then
      echo "$SPEC:1: the backend app no longer serialises to the committed spec —"
      echo "    a Pydantic model or a route changed. Run: $REGEN_HINT"
      status=1
    else
      echo "  tier C ran: the backend app reproduces the committed spec exactly."
    fi
  else
    echo "$SPEC:1: could not import the backend app to regenerate the spec."
    status=1
  fi
else
  echo "  WARNING: tier C did not run (backend venv not importable), so NOTHING in"
  echo "  this run checked backend Pydantic against $SPEC. See this file's header."
fi

if [ "$status" -ne 0 ]; then
  echo
  echo "openapi-codegen-drift-guard FAILED."
  exit 1
fi
exit 0
