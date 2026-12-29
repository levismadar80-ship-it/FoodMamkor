#!/bin/bash
# Module:   thread-setup.sh (MEH-4377 / MEH-4467)
# Purpose:  The one line every account's cloud environment runs as its setup
#           script: `bash FoodMamkor/scripts/hooks/thread-setup.sh`. Project
#           threads load only managed settings, so this turns the repo's
#           .claude/settings.json into /etc/claude-code/managed-settings.json.
#           Keeping the body here means both of Sapir's accounts run the same
#           steps, and a change reaches both through the repo.
#           LIMIT (measured 11/12): Claude started before this script ran in a
#           freshly built container, so no hooks loaded. The file may take
#           effect only in threads whose container comes from the
#           environment's cache (unverified). Not a documented method; see
#           security.md «Why it breaks, and what is supported» and the
#           start-of-thread probe there.
# Touches:  /etc/claude-code/managed-settings.json, /root/guardrails-setup.log.
# Does NOT: fail the session. It always exits 0 and logs why it skipped.
# Related:  .claude/hooks/install_thread_settings.py ·
#           .claude/rules/security.md «Runtime guardrails in threads»
LOG=/root/guardrails-setup.log
REPO="$(cd "$(dirname "$0")/../.." 2>/dev/null && pwd)"
# A git hook, not a Claude hook: it runs in every thread, whatever settings loaded.
[ -d "$REPO/scripts/git-hooks" ] && git -C "$REPO" config core.hooksPath scripts/git-hooks
if [ -f "$REPO/.claude/hooks/install_thread_settings.py" ]; then
  mkdir -p /etc/claude-code /tmp/guardrails-out
  if python3 "$REPO/.claude/hooks/install_thread_settings.py" --repo "$REPO" --out-dir /tmp/guardrails-out >>"$LOG" 2>&1; then
    cp /tmp/guardrails-out/.claude/settings.json /etc/claude-code/managed-settings.json \
      && echo "installed from $REPO $(date -u +%FT%TZ)" >>"$LOG"
  else
    echo "installer failed $(date -u +%FT%TZ)" >>"$LOG"
  fi
else
  echo "no checkout at $REPO, skipped $(date -u +%FT%TZ)" >>"$LOG"
fi
exit 0
