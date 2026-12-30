#!/usr/bin/env bash
# List every changed file of a PR, or fail. Used by pr-screenshots.yml, whose
# «no UI file in the diff» green is only true if the list is whole.
#
#   bash scripts/ci/pr-changed-files.sh <pr-number> [<head-sha>] > files.txt
#   gh api repos/O/R/commits/SHA/status | bash scripts/ci/pr-changed-files.sh --cached-green
#   bash scripts/ci/pr-changed-files.sh --self-test
#
# Fails closed (exit 1, nothing judged) when:
#   - fewer paths come back than the PR's `changed_files` (a page lost, or
#     GitHub's 3,000-file limit on pulls/N/files),
#   - the head moved while listing (the list would describe another commit).
# MEH-4467: the loop read pages 1-3 only (300 files); release train #8046
# had 1,157 files with its UI files on page 7, and both evidence statuses
# went green with «no UI file in the diff».
set -euo pipefail

GH_BIN="${GH_BIN:-gh}"
REPO="${GITHUB_REPOSITORY:-}"
MAX_PAGES=30   # 30 x 100 = GitHub's documented maximum of 3,000 files

# One GitHub read. Asked once more only when the connection broke or GitHub
# answered 5xx; any other failure (404, 401, a bad query) is final at once.
ask() {
  local out err rc=0
  out=$(mktemp); err=$(mktemp)
  "$GH_BIN" api "$@" >"$out" 2>"$err" || rc=$?
  if [ "$rc" -ne 0 ] && grep -qiE 'other side closed|connection (reset|refused)|unexpected EOF|timeout|timed out|TLS handshake|HTTP 5[0-9][0-9]' "$err"; then
    echo "::warning::GitHub read broke off, asking once more: $(head -1 "$err")" >&2
    sleep "${RETRY_WAIT:-3}"
    rc=0; "$GH_BIN" api "$@" >"$out" 2>"$err" || rc=$?
  fi
  cat "$err" >&2
  # Nothing of a failed read goes on, so half a page is never taken for a page.
  if [ "$rc" -eq 0 ]; then cat "$out"; fi
  rm -f "$out" "$err"
  return "$rc"
}

list_files() {
  local number="$1" want_sha="${2:-}" total head got page chunk out
  read -r total head < <(ask "repos/${REPO}/pulls/${number}" --jq '"\(.changed_files) \(.head.sha)"')
  if [ -n "$want_sha" ] && [ "$head" != "$want_sha" ]; then
    echo "::error::PR #${number} head is ${head:0:7}, not ${want_sha:0:7}; refusing to judge another commit" >&2
    return 1
  fi
  out=$(mktemp)
  for page in $(seq 1 "$MAX_PAGES"); do
    chunk=$(ask "repos/${REPO}/pulls/${number}/files?per_page=100&page=${page}" --jq '.[].filename')
    [ -z "$chunk" ] && break
    printf '%s\n' "$chunk" >> "$out"
  done
  got=$(grep -c . "$out" || true)
  uniq=$(grep . "$out" | sort -u | grep -c . || true)
  # Unique paths, not lines: a page that shifted while listing repeats paths
  # and hides others behind an equal line count.
  if [ "$got" -ne "$total" ] || [ "$uniq" -ne "$total" ]; then
    echo "::error::read ${got} paths (${uniq} unique) of ${total} changed files of PR #${number}; refusing to judge an incomplete diff" >&2
    rm -f "$out"; return 1
  fi
  local total2
  read -r total2 head < <(ask "repos/${REPO}/pulls/${number}" --jq '"\(.changed_files) \(.head.sha)"')
  if { [ -n "$want_sha" ] && [ "$head" != "$want_sha" ]; } || [ "$total2" != "$total" ]; then
    echo "::error::PR #${number} changed while listing (head ${head:0:7}, ${total2} files); refusing" >&2
    rm -f "$out"; return 1
  fi
  cat "$out"; rm -f "$out"
}

# cached_green < commit-status JSON: how many of «PR screenshots» and «Visual
# review» are a green that can be reused. Not one whose screen states were not
# checked, and not a «no UI file in the diff» green: before MEH-4467 that came
# from a list cut at 300 files, so the listing has to run again.
cached_green() {
  jq '[.statuses[] | select(.context == "PR screenshots" or .context == "Visual review")
       | select(.state == "success")
       | select((.description // "") | startswith("screen states not checked") | not)
       | select((.description // "") | startswith("no UI file in the diff") | not)
       | .context] | unique | length'
}

self_test() {
  local dir fails=0
  dir=$(mktemp -d)
  # A fake gh: pulls/N answers "<total> <sha>", pulls/N/files pages from $dir/files.
  cat > "$dir/gh" <<'STUB'
#!/usr/bin/env bash
url="$2"
if [ -n "${STUB_BREAKS:-}" ]; then
  n=$(cat "$STUB_DIR/breaks" 2>/dev/null || echo 0)
  if [ "$n" -lt "$STUB_BREAKS" ]; then echo $((n + 1)) > "$STUB_DIR/breaks"; echo "half/a/page"; echo "${STUB_ERROR:-other side closed}" >&2; exit 1; fi
fi
case "$url" in
  */files\?*)
    page=${url##*page=}
    start=$(( (page - 1) * 100 + 1 )); end=$(( page * 100 ))
    [ "$page" -gt "${STUB_PAGES_SERVED:-99}" ] && exit 0
    sed -n "${start},${end}p" "$STUB_DIR/files" ;;
  *) n=$(cat "$STUB_DIR/count" 2>/dev/null || grep -c . "$STUB_DIR/files"); echo "$n ${STUB_SHA:-abc1234}" ;;
esac
STUB
  chmod +x "$dir/gh"
  export GH_BIN="$dir/gh" STUB_DIR="$dir" REPO="o/r"

  # 1. 300 non-UI paths, then a UI file on page 4: the UI file must be listed.
  { for i in $(seq 1 300); do echo "backend/app/f$i.py"; done; echo "frontend/app/[locale]/map/MapClient.jsx"; } > "$dir/files"
  if list_files 1 abc1234 2>/dev/null | grep -qx 'frontend/app/\[locale\]/map/MapClient.jsx'; then echo "ok   UI file past 300 paths is listed"; else echo "FAIL UI file past 300 paths is missed"; fails=$((fails+1)); fi

  # 2. Incomplete: GitHub serves 3 pages of a 301-file PR.
  if STUB_PAGES_SERVED=3 list_files 1 abc1234 >/dev/null 2>&1; then echo "FAIL incomplete list judged"; fails=$((fails+1)); else echo "ok   incomplete list fails closed"; fi

  # 3. Over GitHub's limit: 3,000 served of 3,500.
  for i in $(seq 1 3000); do echo "x/f$i"; done > "$dir/files"; echo 3500 > "$dir/count"
  if list_files 1 abc1234 >/dev/null 2>&1; then echo "FAIL over-limit PR judged"; fails=$((fails+1)); else echo "ok   over GitHub's 3,000 limit fails closed"; fi
  rm -f "$dir/count"

  # 4. Head moved: asked for abc1234, PR is at def5678.
  echo "frontend/app/page.jsx" > "$dir/files"
  if STUB_SHA=def5678 list_files 1 abc1234 >/dev/null 2>&1; then echo "FAIL moved head judged"; fails=$((fails+1)); else echo "ok   moved head fails closed"; fi

  # 5. Duplicate paths: 301 lines, but page 4 repeats a page-3 path and the UI file is lost.
  { for i in $(seq 1 300); do echo "backend/app/f$i.py"; done; echo "backend/app/f300.py"; } > "$dir/files"
  if list_files 1 abc1234 >/dev/null 2>&1; then echo "FAIL duplicate paths judged"; fails=$((fails+1)); else echo "ok   duplicate paths fail closed"; fi

  # 6. A reused green: real captures count, a pre-fix «no UI» green does not.
  st() { printf '{"statuses":[{"context":"PR screenshots","state":"success","description":"%s"},{"context":"Visual review","state":"success","description":"%s"}]}' "$1" "$2"; }
  if [ "$(st "6 pages captured" "no visible defect" | cached_green)" = 2 ] && [ "$(st "no UI file in the diff, no screenshots needed" "no UI file in the diff, no visual review needed" | cached_green)" = 0 ]; then
    echo "ok   a «no UI» green is not reused, a real one is"
  else echo "FAIL cached green"; fails=$((fails+1)); fi

  # 7. A dropped connection is asked once more; twice in a row, or a 404, is final.
  echo "frontend/app/page.jsx" > "$dir/files"
  if [ "$(RETRY_WAIT=0 STUB_BREAKS=1 list_files 1 abc1234 2>/dev/null)" = "frontend/app/page.jsx" ]; then echo "ok   one dropped connection is asked again"; else echo "FAIL one dropped connection"; fails=$((fails+1)); fi
  echo 0 > "$dir/breaks"
  if RETRY_WAIT=0 STUB_BREAKS=2 list_files 1 abc1234 >/dev/null 2>&1; then echo "FAIL two dropped connections judged"; fails=$((fails+1)); else echo "ok   two dropped connections fail closed"; fi
  echo 0 > "$dir/breaks"
  if RETRY_WAIT=0 STUB_BREAKS=1 STUB_ERROR="HTTP 404: Not Found" list_files 1 abc1234 >/dev/null 2>&1; then echo "FAIL a 404 was asked again"; fails=$((fails+1)); else echo "ok   a 404 is not asked again"; fi

  rm -rf "$dir"
  [ "$fails" -eq 0 ] && echo "pr-changed-files self-test: 9 cases OK" || { echo "pr-changed-files self-test: $fails failed"; return 1; }
}

if [ "${1:-}" = "--self-test" ]; then self_test; exit $?; fi
if [ "${1:-}" = "--cached-green" ]; then cached_green; exit $?; fi
[ $# -ge 1 ] || { echo "usage: $0 <pr-number> [<head-sha>] | --self-test" >&2; exit 2; }
list_files "$1" "${2:-}"
