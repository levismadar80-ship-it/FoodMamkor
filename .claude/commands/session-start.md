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
5. **Same-card check** — several threads work in parallel, and that is normal. Look for an open PR or a `feature/meh-<N>-*` branch on the card you are about to take. If there is one: **stop and report before proceeding**. Otherwise go on.
6. **Report findings to the user** in a concise summary: open PRs + their state, feature branches that look stale or continuable, any drift between staging and main, any open PR on the same card.

Then start on the queue or the task you were given; the report does not wait for a reply (ADR-032). The one exception is step 5: on an open PR on the same card, stop and wait. Never skip this audit even if the user jumps straight to a task description.
