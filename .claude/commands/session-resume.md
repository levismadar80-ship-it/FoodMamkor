---
description: Read session-state.md and restore the plan after /clear.
---

Read `session-state.md` from the repo root and restore the prior session's plan. This is the resume-half of the context reset protocol (`.claude/rules/workflow.md` rule 14), paired with `/session-save`.

Steps:

1. **Read `session-state.md`.** If the file doesn't exist, tell the user no saved state was found and run `/session-start` instead.
2. **Verify the branch** — run `git branch --show-current` and confirm it matches the "Branch" section of the state file. If not, and the working tree is clean, `git checkout <saved-branch>`; if it has uncommitted changes, report that and stay on the current branch.
3. **Re-hydrate the todo list** — copy the `## Todos` section into the task list verbatim, preserving statuses. The previously in-progress item stays in-progress.
4. **Re-check the open PR** — if the state file lists a PR, fetch its current state with `gh pr view <N>` (or the GitHub MCP where it is connected) to catch any review comments, CI failures, or merge-state changes that happened while context was reset.
5. **Report to the user** in 3–5 lines: branch, PR state, in-progress todo, next concrete action (from the state file). End with: *"resuming from `<next action>`."*
6. **Continue with the next action** without waiting for a reply (ADR-032). Before it, re-check the card and the PR: if either changed while context was reset (new comments, card moved or closed), follow the current state rather than the saved plan.

Do not delete `session-state.md` after reading — leave it for follow-up `/session-save` calls to overwrite.
