# Patch — `vrt-update.yml` pushes with a GitHub App token, so the gates run on the regen commit (MEH-4249)

> **Status: applied 03/12** (commit 8a84b0d9f, web editor, sha256 matched).
> Target `.github/workflows/vrt-update.yml`. The prepared file (removed after the
> apply) was (sha256 `014ce9882ebac1c2dbf35615d75725f281ca0d71a29d875b0e847ddaddcd7dfe`;
> current file `3d7fbba051ce69ef8c9f8531e5f3836ae6bfcf87af31bde62bfc47808071fe1e`).
> Applied by Claude in Chrome through the web editor, sha256 checked in the page.

## Why

A push made with `GITHUB_TOKEN` starts no workflow
([GitHub docs](https://docs.github.com/en/actions/concepts/security/github_token)).
The bot commits the regenerated baselines that way, so after every regen someone
pushed a follow-up commit by hand to run `CI gate` and `Deploy gate`
(CLAUDE.md «VRT-baseline regen needs a manual re-trigger push»). Measured 03/12
over the last 30 days: 27 successful regen runs, 22 baseline commits.

GitHub's documented way out is a GitHub App or a personal token. An App is
preferred: its token lives one hour, is scoped to the repos it is installed on,
and is not tied to Sapir's account. `actions/create-github-app-token` is
GitHub's own action for it (pinned: v3.4.0, `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`,
read with `git ls-remote` on 03/12).

## What changes

1. Job env `HAS_VRT_APP`: whether both secrets are set (a step `if:` cannot read
   secrets).
2. New step **Mint push token (GitHub App)**, right before the commit step, only
   when the secrets exist.
3. The commit step pushes with that token. It uses an empty `extraheader` so the
   checkout's `GITHUB_TOKEN` header does not win, and `core.hooksPath=/dev/null`
   so no hook the PR's build left behind runs beside the token. Without the
   secrets it pushes as before and prints a `::warning::` naming the manual
   re-push.
4. The protected-ref error text no longer tells the reader to re-push.

What does **not** change:
- The checkout and build still use `GITHUB_TOKEN`, so no PR code ever holds the
  App token. It is minted after the build.
- The commit author stays `github-actions[bot]`, so the baseline-only exemption
  in `scripts/checks/builder-model-guard.sh` applies unchanged.
- No loop: this workflow starts on `labeled` and dispatch only, never on a push.
- Fork PRs: the job already requires a same-repo head, and forks get no secrets
  anyway.

## Sapir's part (secrets are hers; a key never passes through Claude)

1. GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**.
   Name `mehamakor-vrt-bot`, Homepage the repo URL, **Webhook: uncheck Active**.
2. Repository permissions: **Contents: Read and write**, **Pull requests: Read
   and write**. Nothing else. «Only on this account». Create.
3. On the App page: note the **App ID**; **Generate a private key** (a `.pem`
   downloads).
4. **Install App** → only the `FoodMamkor` repository.
5. Repo → Settings → Secrets and variables → Actions → New repository secret:
   `VRT_BOT_APP_ID` = the App ID, `VRT_BOT_PRIVATE_KEY` = the whole `.pem` text.
   Then delete the `.pem` file.

## Check

After the secrets exist, add the label `vrt-regen:home` to a PR. The run's
**Mint push token** step runs, the commit appears on the branch, and a
`PR Checks` run starts on that commit with no further push.

## Diff

```diff
--- .github/workflows/vrt-update.yml	2026-12-03 15:13:27.341444340 +0000
+++ docs/ci/meh-4249-vrt-update.yml	2026-12-03 22:00:04.936214821 +0000
@@ -67,6 +67,9 @@
         )
       )
     env:
+      # MEH-4249: 'true' once Sapir has added the GitHub App secrets. Secrets
+      # cannot appear in a step `if:`, so their presence is read here.
+      HAS_VRT_APP: ${{ secrets.VRT_BOT_APP_ID != '' && secrets.VRT_BOT_PRIVATE_KEY != '' }}
       # MEH-2278: on a `pull_request` event github.ref is the synthetic
       # refs/pull/N/merge and github.ref_name is N/merge — checking that out
       # and pushing to it would regenerate the PNGs and throw them away at the
@@ -95,10 +98,8 @@
           echo "                  Branch: the FEATURE branch whose PR is red"
           echo "                  route:  the single baseline to regen (e.g. home)"
           echo ""
-          echo "  The baselines land as a commit on that branch. Because the bot"
-          echo "  pushes with GITHUB_TOKEN, no workflow re-runs on it — push a"
-          echo "  follow-up commit as yourself to re-trigger the gates"
-          echo "  (MEH-1112/1113)."
+          echo "  The baselines land as a commit on that branch, pushed with the"
+          echo "  repo's GitHub App token so the gates run on it (MEH-4249)."
           exit 1
 
       - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
@@ -228,6 +229,21 @@
           PLAYWRIGHT_BASE_URL: http://localhost:3000
           CI: "true"
 
+      # MEH-4249: a push made with GITHUB_TOKEN starts no workflow, so every
+      # regen used to need a follow-up push by hand to run the gates. A token
+      # from the repo's own GitHub App does start them. It is minted here, after
+      # the PR's code has been built and run, and used only by the push below:
+      # the checkout keeps GITHUB_TOKEN, so no PR code ever sees this token.
+      # Without the secrets the step is skipped and the push falls back to
+      # GITHUB_TOKEN (the behaviour before MEH-4249).
+      - name: Mint push token (GitHub App)
+        id: app-token
+        if: ${{ (success() || failure()) && steps.scope.outputs.skip != 'true' && env.HAS_VRT_APP == 'true' }}
+        uses: actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3.4.0
+        with:
+          app-id: ${{ secrets.VRT_BOT_APP_ID }}
+          private-key: ${{ secrets.VRT_BOT_PRIVATE_KEY }}
+
       - name: Commit updated baselines
         # MEH-1295: run even if the Regenerate step "failed" on an unrelated,
         # non-target spec (e.g. the /producer/[id] nav flake). --update-snapshots
@@ -238,6 +254,8 @@
         # — cancel-in-progress is true — can't commit a partially-rendered
         # snapshot set mid-`--update-snapshots`. (PR #1891 review.)
         if: ${{ (success() || failure()) && steps.scope.outputs.skip != 'true' }}
+        env:
+          PUSH_TOKEN: ${{ steps.app-token.outputs.token }}
         run: |
           git config user.name "github-actions[bot]"
           git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
@@ -247,7 +265,17 @@
             exit 0
           fi
           git commit -m "test(vrt): regenerate visual parity baselines (MEH-991)"
-          git push origin HEAD:"$TARGET_REF"
+          if [ -n "$PUSH_TOKEN" ]; then
+            # The empty extraheader drops the GITHUB_TOKEN header the checkout
+            # stored, so the App token in the URL is the one that authenticates.
+            # hooksPath=/dev/null: the build ran the PR's code, which could have
+            # left a .git/hooks/pre-push behind; none runs beside this token.
+            git -c http.https://github.com/.extraheader= -c core.hooksPath=/dev/null push \
+              "https://x-access-token:${PUSH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" HEAD:"$TARGET_REF"
+          else
+            echo "::warning::No GitHub App token (VRT_BOT_APP_ID / VRT_BOT_PRIVATE_KEY): pushed with GITHUB_TOKEN, so no workflow runs on this commit — push a follow-up commit to run the gates (MEH-4249)."
+            git push origin HEAD:"$TARGET_REF"
+          fi
 
       # MEH-2278 (reviewer #3483, Minor): `steps.scope.outputs.skip` is EMPTY
       # when the scope step itself failed, and '' != 'true', so this used to
```
