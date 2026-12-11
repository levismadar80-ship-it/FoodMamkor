---
description: Run the Session Start Protocol audit from .claude/rules/workflow.md rule 1.
---

Run the **Session Start Protocol** from `.claude/rules/workflow.md` rule 1 before doing any other work. It runs at the beginning of every session because it prevents duplicate PRs, stale branches, and lost work across sessions.

Execute these steps in order:

1. **Read the core docs** — `HANDOFF.md` first, then `CLAUDE.md`, plus [docs/DESIGN.md](../../docs/DESIGN.md) if the upcoming work is UI, or [docs/DATA.md](../../docs/DATA.md) if it's backend. Don't guess which — ask the user if the task domain is ambiguous.
2. **Fetch + list remote feature branches:**
   ```bash
   git fetch --prune origin
   git branch -r | grep -v 'HEAD\|main\|staging'
   ```
3. **List open PRs** with `gh pr list --state open` (or the GitHub MCP where it is connected). Note their branch, title, and `mergeable_state`.
4. **Check if `staging` drifted from `main`:**
   ```bash
   git log --oneline origin/staging..origin/main
   git log --oneline origin/main..origin/staging
   ```
5. **Single-session check** — scan the branch list for evidence of a parallel session: `claude/*` prefixed branches, branches with timestamps within the last hour that you didn't create, or conflicting work in flight. If any: **stop and report to the user before proceeding** (per the Single Session Rule). Parallel sessions caused PRs #71/#72/#77 to be re-applied.
6. **Report findings to the user** in a concise summary: open PRs + their state, feature branches that look stale or continuable, any drift between staging and main, any parallel-session red flags.

Then start on the queue or the task you were given; the report does not wait for a reply (ADR-032). The one exception is step 5: on evidence of a parallel session, or an open PR on the same card, stop and wait. Never skip this audit even if the user jumps straight to a task description.
