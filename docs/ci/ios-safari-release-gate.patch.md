# Patch — `ios-safari-check.yml` becomes the iPhone gate on release PRs (MEH-4167)

> **Status: applied** 10/12/2026 (commit b9005b9, sha256 matched). Prepared 10/12/2026. Sapir approved a required iPhone
> check on every release PR, free (thread «לעצור את ההבהוב באייפון», 10/12
> 10:41 IL, after she set the Actions budget to $0 with «Stop usage»).

The file to paste is [`ios-safari-check.yml`](./ios-safari-check.yml), byte
for byte, over `.github/workflows/ios-safari-check.yml` (the sandbox cannot
write `.github/workflows/**`). sha256 of the prepared file:
`61d87774afe0e508b4b83bfa7e9c6fdb0a1ff8a8f5c970ed447ee654611caafa`.

What changes and why: [ios-safari-check.patch.md](./ios-safari-check.patch.md)
§5b. In short: `pull_request` to `main` instead of the Monday cron, runs in
private mode too, gate mode on PRs (one device, no example.com baseline, about 11 minutes of sessions within a 12-minute budget; 11/12: a warm-up launch, and a launch silent for 45 s is cut and retried), staging
reached with the bypass secret in a request header of the host app.

After the paste, in the same PR:
- `UPDATE_JOBS_MAP=1 pytest tests/test_meh3599_jobs_map.py` (the cron row
  goes), and the CI catalog rows for the new trigger.
- This row moves to `applied` in `docs/ci/patch-register.tsv`.

After the PR is on `staging`: add the check `ios-safari` to the `main`
ruleset as required (not before, or a release PR waits for a check that
never reports).
