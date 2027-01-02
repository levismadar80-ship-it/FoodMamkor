# What holds each rule

> MEH-4467 · measured 24/12/2026 on staging `b172a828d`. Covers `.claude/rules/*`
> and `docs/STANDING_RULES.md`. Ordered by harm if the rule is missed.

**Why this list exists.** The repo's hooks and deny-list load only in some cloud
threads (security.md «Runtime guardrails in threads»), so a rule that only a
hook holds may not be held at all. What counts is a check that runs on the PR.

- **Blocks**: a red check stops the merge to staging.
- **Warns**: a check prints a line and the PR can still merge.
- **Hook only**: runs in a thread where the hooks loaded, never on the PR.
- **Nothing**: a person or the rule-5a reviewer has to notice.

A blocking check on a `Label:` line proves that the line is there, not that it
is true. Those are marked «line». The reviewer checks the claim
(`.claude/commands/adversarial-review.md`).

## Found on 24/12

- **CODEOWNERS is not enforced.** The GitHub rulesets of staging and main both
  have `require_code_owner_review: false` and 0 required approvals. A PR that
  edits `/.claude/` or `/.github/` can merge with nobody's approval.
- **«staging → main only on Sapir's word» is held by nothing technical.** Every
  merge is made by the account the threads use. A GitHub setting could hold it:
  one required approval on main, from Sapir's own account.
- Of about 880 merges between 25/11 and 24/12, 23 made a protection smaller; 7
  of them removed a deny entry, a guard or a merge condition (first version of
  the guard; the stricter one was re-run on the 200 merges since 18/12: 11, and 4
  need Sapir). Whether each was
  meant could be learned only by reading the whole diff. From now on the PR says it.

## High harm: security, data, production

| Rule | Held by | State |
|---|---|---|
| Never weaken a guardrail (32) | `guardrail-shrink-guard.sh` | Blocks since this PR (line), also for a deleted rule, a retired one and a dropped banned phrase. A guard rewritten to check less: reviewer |
| Login limits: 15 minutes, 14 days, HS256, four checks on every request | `tests/test_meh4467_login_limits_pinned.py` | Blocks since this PR for the code. A value set in Railway wins over it and is not checked |
| CVE search on sign-in, upload and permission code | `pr-evidence-guard.sh` | Warns, blocks from 30/12 (line) |
| `/security-review` on routers and `auth.py`; Fable on RED | `pr-evidence-guard.sh` | Blocks (line) |
| Ownership check on every record (IDOR) | per-feature tests; `tests/test_meh4454_route_access_map.py` covers who may call, not whose record | **Nothing general**: reviewer |
| Open write says what stops a robot | `tests/test_meh4454_route_access_map.py` | Blocks |
| Rate limits, list caps, table caps | `tests/test_meh3022_resource_caps.py` | Blocks |
| Alembic only, one head, no `create_all` | `prose-rules-guard.sh`, `alembic-head-guard.sh`, squawk, migrations on a copy of staging | Blocks |
| A revision that changes or deletes data waits for Sapir's OK (additions pass on checks, 24/12) | none | **Nothing**: reviewer |
| No secret in the repo | `secret-scan-guard.sh`, `secrets-scan-guard.sh` | Blocks |
| New environment variable is listed | `Env drift` job | Blocks |
| New account, token or service has a row in ACCESS.md | `access-register-guard.sh` | Blocks |
| No legal paper or account detail in the repo | `private-docs-guard.sh` | Blocks |
| Personal data is declared | privacy tests, `text-map-guard.sh` | Blocks |
| Destructive commands: delete, drop, force push, production database | `check-bash-safety.sh`, deny-list | **Hook only**, cannot move to a PR check |
| Messages to businesses only after Sapir's yes; opt-outs; volume | `agent_guardrails.py` gate | **Hook only**, cannot move to a PR check |
| staging → main only on Sapir's word | none | **Nothing**: needs the GitHub setting above |
| Workflow edits are checked | `Workflow lint` as a merge condition | Blocks |

## Medium harm: a bug or false text reaches users

| Rule | Held by | State |
|---|---|---|
| Green CI before merge (21); nothing merges on red staging (41) | rulesets, Mergify, `Staging health` | Blocks |
| do-not-merge label (30) | `do-not-merge-gate`, Mergify | Blocks |
| Full browser suite before staging (40) | Mergify batch, `E2E gate` | Blocks |
| Fresh reviewer (5a) | `pr-evidence-guard.sh` | Blocks (line) |
| Money code is always reviewed, against the money list (5a) | `pr-evidence-guard.sh`; scenarios: `tests/test_money_scenarios.py` | Blocks since 31/12/2026 (line); the scenarios block (test) |
| Screenshots and self-check on UI (23, 38) | `pr-evidence-guard.sh`, `PR screenshots`, `Visual review` | Blocks |
| Hebrew copy approved, skills, cold read (22, 43) | `pr-evidence-guard.sh`, `hebrew-copy-skills-guard.sh` | Blocks (line) |
| Skills line (43) | `skills-line-guard.sh` | Blocks (line) |
| Skills that the changed files need | `required-skills-guard.sh` | Warns, by an earlier decision; `Visual review` runs the visual ones |
| Reuse line (43) | `reuse-line-guard.sh` | Warns |
| Big sites, existing solution, real data, business types, announced (37, 45, 47, 48) | the guard of each name | Blocks (line) |
| Bug fix is proven (50) | `fix-proof-guard.sh` | Blocks since 30/12; the `Pattern:` line since 31/12/2026 |
| A test is not skipped, hollow or misplaced | `test-honesty-guard.sh`, `e2e-self-skip-guard.sh`, `test-location-guard.sh` | Blocks |
| A test is not deleted | `guardrail-shrink-guard.sh` | Blocks since this PR (line) |
| A new guard was shown failing | `shown-failing-guard.sh` | Warns |
| RTL, z-index, raw colours, emoji, long dash, brand words | one guard each | Blocks |
| Text and code agree (terms, cookies, guides, outreach, claims) | `text-map-guard.sh`, `SiteClaimsEnforced.test.js` | Blocks |
| Clocks, order-day picks, seeded ids, `networkidle` | `test-clock-guard.sh`, `e2e-order-day-guard.sh`, `e2e-seeded-id-guard.sh`, `prose-rules-guard.sh` | Blocks |
| 0 / 1 / many × open / closed states | none | **Nothing**: reviewer |
| Notification channel and urgency | channel tests; urgency none | Partly: reviewer |

## Low harm: order and cost

| Rule | Held by | State |
|---|---|---|
| Branch name (3), branched from staging (2) | `Branch name gate` goes red, but no merge condition or ruleset names it; base partly | Shows red, does not block |
| CHANGELOG and HANDOFF in their own PR (31) | `changelog-branch-guard.sh` | Blocks |
| Closes or Remaining line (29, 36) | `linear-close-line-guard.sh` | Blocks (line) |
| Pages, feature docs and status columns are documented (11) | `features-route-guard.sh`, `feature-docs-guard.sh`, `test_state_machines_doc_sync.py` | Blocks |
| STATE_MACHINES transitions, SYSTEM_MAP services, diagrams (12) | none | **Nothing**: reviewer |
| Scheduled check has a row in the register (49) | `recurring-checks-row-guard.sh` | Blocks since this PR (was a weekly scan) |
| File size and growth (exec 16) | `file-size-ratchet.sh` | New files block; growth of a listed file from 30/12 |
| New files are typed and have a header (exec 14, 17) | `typed-new-modules.sh`, `tests/test_meh3604_code_index.py` | Blocks |
| Always-loaded rules and CLAUDE.md stay short | `always-loaded-rules-cap-guard.sh`, `claude-md-line-cap-guard.sh` | Blocks |
| No waiting or polling CI in a turn | `token_guard.py` | Hook only |
| Look for a current picture before taking one | `picture_guard.py` | Hook only; Bash captures, not Chrome |
| Session start and end, tone, language, when to ask, model per task, documents in Drive | none | **Nothing**: cannot be seen on a PR |

## Keeping this true

A PR that adds, removes or changes a guard updates its row here. The table was
filled by reading each guard and workflow, not by breaking every one of them.
