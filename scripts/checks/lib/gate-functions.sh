# shellcheck shell=bash
# Module:   gate-functions.sh
# Purpose:  Run the CI gate's own functions, cut out of pr-checks.yml, over
#           every job result. ci-gate-selftest.sh and ci-gate-cancelled-
#           selftest.sh used to test a copy of them: strict_ok() could return 0
#           for everything in the workflow and both stayed green (MEH-4467).
# Touches:  nothing; reads the workflow file it is given. Source it.

# Print the functions of the gate as the workflow has them.
gate_functions() { # <workflow>
  awk '
    /^          (ok|strict_ok|is_cancelled|check|check_ran|heavy)\(\) *\{/ { on = 1 }
    on { sub(/^          /, ""); print }
    on && /^}|\} *$/ && ($0 == "}" || $0 ~ /^[a-z_]+\(\) *\{.*\} *$/) { on = 0 }
  ' "$1"
}

# function | FULL | result of the job | may the gate stay green?
GATE_MATRIX='check|true|success|yes
check|true|skipped|yes
check|true|failure|no
check|true|cancelled|yes
check_ran|true|success|yes
check_ran|true|skipped|no
check_ran|true|failure|no
check_ran|true||no
check_ran|true|cancelled|yes
heavy|true|success|yes
heavy|true|skipped|no
heavy|true|failure|no
heavy|false|success|yes
heavy|false|skipped|yes
heavy|false|failure|no'

# 0 when every row holds; prints the rows that do not.
gate_matrix() { # <workflow>
  local body fn full result want got bad=0
  body="$(gate_functions "$1")"
  while IFS='|' read -r fn full result want; do
    got="$(FULL="$full" bash -c "$body"'
fail=0; declare -F "$1" >/dev/null || exit 3; "$1" job "$2" >/dev/null; exit "$fail"' _ "$fn" "$result" 2>/dev/null; echo $?)"
    case "$got" in 0) got=yes ;; 1) got=no ;; *) got="not found" ;; esac
    [ "$got" = "$want" ] && continue
    echo "$1:1: $fn (full run: $full) with a job that is «${result:-missing}»: green=$got, wanted $want"
    bad=1
  done <<<"$GATE_MATRIX"
  return "$bad"
}

# The matrix must go red on a gate that lets everything through.
gate_matrix_bites() { # <workflow>
  local tmp from to ok=0
  tmp="$(mktemp)"
  while IFS='|' read -r from to; do
    sed "s/$from/$to/" "$1" > "$tmp"
    if cmp -s "$1" "$tmp"; then echo "$1:1: no line «$from» to break, so the matrix is not proven"; ok=1
    elif gate_matrix "$tmp" >/dev/null; then echo "$1:1: a gate with «$to» passed the matrix"; ok=1; fi
  done <<'CASES'
^          strict_ok() {$|          strict_ok() { return 0;
^          is_cancelled() {.*|          is_cancelled() { return 1; }
^          is_cancelled() {.*|          is_cancelled() { return 0; }
CASES
  unlink "$tmp"
  return "$ok"
}
