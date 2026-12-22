# Sync generated-file conflicts (MEH-4440)

`.github/workflows/sync-generated-conflicts.yml` runs on every push to staging. For each open, non-draft, same-repo PR with `merge-queue` that GitHub marks as conflicting, it runs `scripts/merge-staging.sh` (taken from staging). If the only conflicts were generated or append-only files, the merge succeeds, the files are rebuilt, and the bot pushes the merge commit, so CI and the queue pick the PR up again. A PR with any hand-written conflict is left alone and named in the run summary.

It does nothing until two repository secrets exist, because a push made with `GITHUB_TOKEN` does not start CI:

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
