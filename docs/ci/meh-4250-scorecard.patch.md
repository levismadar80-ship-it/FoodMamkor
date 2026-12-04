# Patch: OpenSSF Scorecard workflow (MEH-4250)

**Status:** pending. **Target:** new file `.github/workflows/scorecard.yml`. **Staged copy:** `docs/ci/meh-4250-scorecard.yml`, sha256 `4a04dab55f91e7c3c0d5e47cc374c4a808ce8bc2fc1da5ddfbcb2104f67e6bac`.

Sapir approved adding Scorecard on 03/12 («אפשר גם לעשות את 2 ו5»). It scores the repo's supply-chain practice: pinned actions, token permissions, branch protection and dangerous workflows. It runs weekly, on staging pushes, and on branch-protection changes. Results go to the repo's Security tab. `publish_results: false` keeps the score off the public OpenSSF API; turning that on is a separate decision.

Every action is pinned to a commit. Each pin was resolved with `git ls-remote` on 04/12 to the dereferenced commit (`^{}`), not the tag object:

| Action | Tag | Commit |
|---|---|---|
| ossf/scorecard-action | v2.6.0 | 23f22cd43608bae7a1f1fa2603d7314dee9538a5 |
| github/codeql-action/upload-sarif | v4.39.5 | 915412ff23e8b7659517e607487dbeae018f2934 |
| actions/checkout | v7.0.1 | the repo's existing pin |

Checks on the staged copy: `actionlint` 1.7.12 exit 0; `zizmor` 1.33.1 at `--min-severity medium` reports no findings.

Apply: the Chrome keeper commits the staged copy as `.github/workflows/scorecard.yml`, and the sha256 is checked against the value above. Then this row goes to `applied`, the staged copy is deleted, and `docs/ci/catalog.tsv` gets a row.
