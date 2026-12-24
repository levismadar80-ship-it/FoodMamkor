## Session start (run this first, every session)
The default branch is `staging`. `main` is production: nothing is committed or pushed to it directly.

```
git fetch origin
git branch --show-current   # on main or staging → cut a feature branch:
git checkout -b feature/meh-XX-description origin/staging
```

Claude Code may name `main` as the base branch (GitHub issue #24516); use `staging` instead. See [.claude/rules/workflow.md](./.claude/rules/workflow.md) § Branch-base verification.

---

# מהמקור — CLAUDE.md
> A thin layer for agents. Project context: [docs/CONTEXT.md](./docs/CONTEXT.md). Domain rules: `.claude/rules/`. Long-form: `docs/`. `AGENTS.md` is a symlink to this file, so edit only `CLAUDE.md`.

## Apex SoT
[docs/CONTEXT.md](./docs/CONTEXT.md) is the source of truth; when this file disagrees with it, CONTEXT.md wins. Brand: [docs/BRAND.md](./docs/BRAND.md). Truth hierarchy (highest first): ADRs → `.claude/rules/` → CONTEXT.md → BRAND.md/DESIGN.md → other `docs/*` → HANDOFF.md.

## CC operational locks (full traps: [docs/LOCKED_DECISIONS.md](./docs/LOCKED_DECISIONS.md))
- Production safety (MEH-408): destructive commands are blocked by `.claude/hooks/check-bash-safety.sh`; the deny-list is in [.claude/rules/security.md](./.claude/rules/security.md#production-safety--deny-list-meh-408). Guarded steps (DB writes, migrations, messages or posts outside, deletes outside the checkout) run in a thread on Sapir's PC unless the probe in security.md shows the thread's hooks are live (MEH-4467).
- Schema changes go through Alembic only ([.claude/rules/db.md](./.claude/rules/db.md)); risky ones use Expand-Contract ([ADR-007](./docs/decisions/ADR-007-expand-contract-schema-changes.md)). A revision that only adds waits for its two CI checks; one that deletes or changes existing data waits for Sapir (db.md).
- Branches are `feature/*`; no `claude/*` branches. Keep `Auto-dream` off in Claude Code `/memory` ([ADR-008](./docs/decisions/ADR-008-autodream-defer.md)).
- A new account, GitHub App, token, secret, Worker or connector gets its row in [docs/ACCESS.md](./docs/ACCESS.md) the same day, names only (§10; `access-register-guard.sh` fails a PR that brings one in without it).
- Railway port, the Anthropic `http_client`, Resend, AI fail-open and admin tables on the phone (stacked by default, `.table-keep` opts out) are in LOCKED_DECISIONS.md, [backend.md](./.claude/rules/backend.md) and [docs/ADMIN.md](./docs/ADMIN.md).
- Hebrew in Python comments is allowed, and Hebrew in `detail=` is required ([backend/app/routers/CLAUDE.md](./backend/app/routers/CLAUDE.md)). Automated reviewers flag both; decline those findings (MEH-1823).

## Branch strategy
`feature/* → staging → main`. Branch from `staging`. Hotfixes are back-merged to `staging` at once. Setup: [.claude/rules/deployment.md](./.claude/rules/deployment.md) + [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).
- A PR description ends with `Closes MEH-XX` for Linear auto-close ([docs/CONTRIBUTING.md](./docs/CONTRIBUTING.md)).
- staging → main happens only on Sapir's «go merge» ([docs/RELEASE_CHECKLIST.md](./docs/RELEASE_CHECKLIST.md)).

## Workflow + execution rules
The rules are in `.claude/rules/` (Claude Code loads them; other agents read them by name): workflow and PR review ([workflow.md](./.claude/rules/workflow.md)), security ([security.md](./.claude/rules/security.md)), skills supply chain ([skills.md](./.claude/rules/skills.md)), Sapir's Chrome ([browser.md](./.claude/rules/browser.md): only the keeper thread drives it; read it before any `mcp__claude-in-chrome__*` call), model per task ([model-routing.md](./.claude/rules/model-routing.md)), scripts for recurring steps ([scripts.md](./.claude/rules/scripts.md)), and the rest by file name. Scoped files load only when their `paths:` match, so read them at the moment they name: [ci-and-merge.md](./.claude/rules/ci-and-merge.md) before a PR, CI read or merge; [linear.md](./.claude/rules/linear.md) before queue or card work; [decisions.md](./.claude/rules/decisions.md) before putting a decision to Sapir. `always-loaded-rules-cap-guard.sh` caps what loads in every session. MCPs registered only on Sapir's PC (Resend, Postgres) need a standalone Claude Code there.

## Conditional-UI states (5-state rule)
כל רינדור מותנה (רשימות, filter, reveal, disclosure) מגדיר ב-`acceptance_criteria` את המצבים **0 פריטים / פריט 1 / רבים**, ו**פתוח/סגור** לכל reveal (MEH-1551).
- סופרים את תאי המטריצה (0 / 1 / רבים) × (סגור / פתוח), לא שתי רשימות נפרדות: תא (רבים×פתוח) נשאר בלי spec והגיע ל-production (MEH-1583).
- baseline של טסט VRT חדש הוא מועמד, לא אמת: פותחים את ה-PNG ובודקים אותו לפני merge (MEH-1552).

## Documentation map
Every doc and its content: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) §4 «Linkouts». Sapir's standing working rules: [docs/STANDING_RULES.md](./docs/STANDING_RULES.md). Before a dashboard UI task: [dashboard-field-guidance-audit.md](./docs/audits/dashboard-field-guidance-audit.md) (MEH-1539) and [2026-08-business-shape-matrix.md](./docs/audits/2026-08-business-shape-matrix.md) (MEH-1822).

## Known Bug Patterns / Gotchas

**What the cloud sandbox reaches depends on its environment's allowed hosts** (MEH-2090, MEH-4767): on 21/12 one environment reached `mehamakor.co.il` and staging (with the bypass headers in testing.md), another got proxy 403 for both; `*.up.railway.app` and Vercel URLs are blocked. Measure with one `curl` before relying on it. A smoke check you could not run is reported as "smoke verification deferred to user (CC sandbox limitation, see MEH-2090)".

**A paginated listing proves presence, not absence** (MEH-293, MEH-1797). Before acting on "X doesn't exist", fetch the full set in one window or say it is unverified; for branches, `git ls-remote origin | grep <branch>`.

**VRT-baseline regen (MEH-991) pushes with the VRT bot App token, which starts CI** (measured 21/12: commit f3a840f got 17 check runs). Only when `vrt-update.yml` warns it fell back to `GITHUB_TOKEN` does the PR need a follow-up push (merge staging).

**Append-only logs go in a docs-only PR (MEH-1372, rule 31).** `docs/CHANGELOG.md` and `HANDOFF.md` in a code PR turn `changelog-branch-guard.sh` red. Merge `origin/staging` before every push (rule 25).

## How to update this file
- Cap: ≤ 80 lines (`claude-md-line-cap-guard.sh`). Measure with `wc -l CLAUDE.md` before adding; put more in `.claude/rules/` or `docs/`.
- Only structural decisions land here (`עדכן CLAUDE.md: [decision]`); session work goes in commits and [docs/CHANGELOG.md](./docs/CHANGELOG.md).
