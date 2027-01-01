# Known technical debt — the register

Things we know are not best practice, chose not to fix yet, and must not
forget. One row per item. Kept in the repo so every session and every account
sees the same list (Linear is at its free issue limit; project memory is per
account).

How the big teams do it: a **tech-debt register** next to the code (Atlassian,
«Technical debt register»), each item with its risk and a **trigger** that
says when it must be fixed, not only a date (Martin Fowler, «Technical Debt
Quadrant»: deliberate debt is fine when it is recorded); a risk register with
an owner and a review date (ISO 31000). Google files each one as a tracker bug
and links it from a `TODO(b/…)` in the code.

## Rules

- **Add a row** when an audit, a review or a PR decides not to fix something
  real. Say where it is (`file:line`), what breaks if it is left, why not now,
  and what makes it due.
- **Remove the row in the PR that fixes it.** The PR body names the row.
- **Reviewed monthly** with the skills scan in `docs/ops/recurring-checks.md`:
  a row whose trigger has fired becomes work (a card, or a PR).
- A security finding that is exploitable is never parked here; it is fixed.

## Open items

| # | Item | Where | Risk if left | Why not now | Due when |
|---|---|---|---|---|---|
| 4 | Calls to outside services open a new `httpx` connection each time | `password_policy.py`, `google_code_exchange.py`, `whatsapp.py`, `routers/google_rating.py`, `page_revalidate.py`, `indexnow.py`, `credential_probes.py`, `google_profile.py` | About 10 ms of setup per call (measured 29/12/2026), plus the TLS handshake | A shared client would not save the handshake: `httpx` closes an idle connection after 5 s, and these calls are minutes apart. The hot one (semantic search) shares a client since PR #6780 | A caller that sends many in a row, such as WhatsApp alerts to a long list |
| 5 | `settings.anthropic_model` (`claude-opus-4-6`) is declared but read by no call site | `backend/app/config.py`, `docs/ENVIRONMENT.md`, `docs/env-registry.toml`, `docs/privacy/code-markers.tsv` | Misleading docs; the privacy marker names the wrong model | Removing an env var touches Railway and docs; needs Sapir's OK (no env changes without asking) | Next env-vars cleanup |
| 7 | No second model when Opus refuses: a safety refusal ends the read with «could not read» | every caller of `ai_client.log_stopped` | Rare refusals show the owner the manual path | Checked 29/12/2026: none in Sentry in 90 days, none in the server log (kept 7 days), and server-side fallback is still beta ([docs](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback)). Until then a refusal was a warning, which never reached Sentry; it is an error now | First «[AI] the model refused to answer» in Sentry from a reader of files (not `chat`, where any visitor can cause one) |
| 9 | apt packages in the backend Dockerfile are not pinned to versions (hadolint DL3008) | `backend/Dockerfile` | A rebuild can pull a different package version | Debian security updates would need manual bumps; the base image is pinned by digest | Next base-image bump |
| 10 | Workflow hygiene from the zizmor scan: no fork guard on the self-hosted `runs-on`. Done since: `head_ref` goes through `env:`, and every checkout states `persist-credentials` (MEH-4252) | `.github/workflows/*.yml` `runs-on` with `CI_MODE == 'private'` | None today: the repo is public and runs on GitHub-hosted runners | Matters only once the repo is private with the self-hosted runner | Decide it with the switch to private |

Source audits (17/12): project files `best-practices-audit/` (fastapi,
anthropic-sdk, github-actions, rest).

## Found open in old audits (29/12/2026)

132 documents that no living file named were read against the code and deleted (MEH-4467); git keeps them.
What was still open in them moved here; the eleven rows fixed or decided on 01/01/2027 are gone. Read in the code, not tried in a browser.

| Item | Where | Due when |
|---|---|---|
| The «see it on the page» link is missing from the edit cards for categories and kashrut, which have no section of their own on the page to open at | `producer/dashboard/edit/` | Next change to the edit page |
| The cookie banner's two buttons are 12px; 14px makes the banner taller on a 320px phone, where it already covers the page's foot | `CookieBanner.jsx` | The next pass over text sizes |
| The privacy policy promises a copy of the reader's data; there is no download, so a request is answered by hand | `messages/he.json`, `backend/app/routers/` | The first such request |
| Signing up as a business reads only a name and a phone from the link that invited it | `RegisterProducerClient.jsx` | Next change to the sign-up |
| A WhatsApp click is stored without the part of the page it came from (MEH-1219) | `backend/app/models/analytics.py` | When the clicks are used for a decision |
| The real-iPhone check is not a required check on `main` | `.github/workflows/ios-safari-check.yml`; the ruleset | Sapir's decision |
| `token_guard.py` has no line in the hooks' README, and two texts still say that `check-bash-safety.sh` lets a command through without `jq` (it blocks) | `.claude/hooks/README.md`, `check-artifact-location.sh` | The next time Sapir changes a hook |
| ADR-029 asks for a scan of production for demo data before a release (`backend/scripts/check_no_demo_data.py`); the step is not in the release list since 07/11, and nothing runs it | `docs/RELEASE_CHECKLIST.md` | The next change to the release script |

## Other lists of known gaps (not copied here)

Each of these is already its own register, held by a test or a guard. This
file points to them so nothing is out of sight:

- **Strict xfail tests**: a known bug held by a test that turns red when the
  bug is fixed. `grep -rn "xfail(" tests` (none on 29/12/2026).
- **Mutation survivors**: `backend/mutation-survivors.txt`, each explained.
- **Weak tests waiting for a rewrite**: `scripts/checks/test-honesty-baseline.txt`
  (only shrinks).
- **What no tool can prove**: the «סיכון שנותר» list in
  `docs/RELEASE_CHECKLIST.md`, section ד׳.
- **Header links that arrive after the first frame**: the `KNOWN` list in
  `frontend/e2e/flows/57-first-frame-controls.spec.ts` (only shrinks).
- **Earlier audits**: `docs/audits/`.

Swept 18/12: `TODO`/`FIXME` in `backend/app` and `frontend` (none real), skipped
tests in `tests/`, `frontend/e2e` and vitest (the E2E skips depend on the
browser, the screen size or seed data, by design).
