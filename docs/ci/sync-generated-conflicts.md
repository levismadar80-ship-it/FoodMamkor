# Sync generated-file conflicts (MEH-4440)

`.github/workflows/sync-generated-conflicts.yml` runs on every push to staging. For each open, non-draft, same-repo PR with `merge-queue` that GitHub marks as conflicting, it runs `scripts/merge-staging.sh` (taken from staging). If the only conflicts were generated or append-only files, the merge succeeds, the files are rebuilt, and the bot pushes the merge commit, so CI and the queue pick the PR up again. A PR with any hand-written conflict is left alone and named in the run summary.

**Hand-written conflicts: a proposal, never a push (Sapir 21/12, MEH-4440 follow-up; changed the same day after the owner's review of #7086).** A PR whose conflict is in real code goes to a second job: Claude (`anthropics/claude-code-action` with the repo's `CLAUDE_CODE_OAUTH_TOKEN`, Sonnet, read/edit tools and read-only git only, a read-only `GITHUB_TOKEN`) resolves the markers by `.claude/skills/resolve-conflicts/SKILL.md`, taken from staging. The job commits the merge only inside the runner and uploads it as the artifact `conflict-proposal-<PR>` (a git bundle and `git show --remerge-diff`). A third job, which runs no branch code, takes the PR off `merge-queue`, adds the label `conflict-proposal` and posts one comment with the resolution diff and the commands to apply it. A person (or the PR's thread) reads it, pushes it, lets the PR's normal CI and review run, and puts it back on `merge-queue`. When Claude stops (the skill's STOP rules: routers, services, models, auth, components, migrations, more than 3 files), leaves a marker, or edits a file outside the conflict, the PR gets `auto-resolve-failed` and a comment instead. Why no push: a push from an agent run on a PR checkout would reach the queue before any person saw it, and a cap on attempts or a late-minted token is not a review (GitHub Agentic Workflows put the agent in a read-only role and pass its writes through a separate checked step for the same reason). Cost cap: at most 2 PRs per staging push, one at a time; a PR off the queue is not picked again.

**Push token.** A push made with `GITHUB_TOKEN` does not start CI, so the generated-file job mints a GitHub App token (the hand-written job never does). It uses `MEH_SYNC_APP_ID` / `MEH_SYNC_APP_PRIVATE_KEY` when they exist, otherwise the `VRT_BOT_APP_ID` / `VRT_BOT_PRIVATE_KEY` App the repo already has for VRT baselines (its token is limited to `contents: write`). With neither it exits with a notice. A separate App is optional; to create one:

1. GitHub → Settings → Developer settings → GitHub Apps → New GitHub App. Name: `mehamakor-sync`. Homepage: the repo URL. Untick Webhook "Active".
2. Repository permissions: Contents = Read and write. Metadata = Read-only (automatic). Nothing else.
3. "Where can this GitHub App be installed?": Only on this account. Create.
4. On the App page: note the App ID. Generate a private key (a .pem file downloads).
5. Install App → choose this account → Only select repositories → FoodMamkor.
6. Repo → Settings → Secrets and variables → Actions → New repository secret:
   - `MEH_SYNC_APP_ID` = the App ID
   - `MEH_SYNC_APP_PRIVATE_KEY` = the whole content of the .pem file
7. Delete the .pem file from the computer. Never paste it anywhere else.

To try it: Actions → Sync generated-file conflicts → Run workflow.
