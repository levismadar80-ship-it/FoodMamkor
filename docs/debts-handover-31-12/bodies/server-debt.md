<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaJew8vJFtXRASkk2qk4xG67)_

## Summary

No change in behaviour. Four mechanical commits, made by scripts (`docs/debts-handover-31-12/server/chain.sh`), one per kind of debt:

- Models: every `Column` is `Mapped[...] = mapped_column(...)`. `type: ignore` in `backend/app` 1,320 → 100, old-style columns 1,343 → 0.
- Shared functions move from route files to `services/`, text unchanged. Backend imports in the wrong direction about 80 → 31, `import-direction-baseline.txt` 98 → 57 lines.
- Copied columns, checks and the order statuses get one owner. Backend clone pairs 15 → 4; each one left has its reason in the baseline.
- Eleven hand-written market values (₪, domain, country, clock) read `app/market.py`.

How proved: the Postgres DDL, the routes with their dependencies and rate limits, and the OpenAPI document are identical before and after each step; mypy finds nothing in 563 files; outside the models the first commit changes only casts, comments, imports and annotations, plus two array filters written as `any_()` with the same SQL (`casts_only.py`); in the second commit only the address of a name or an import line differs in any function body (`bodies_same.py`). Rehearsal on the 8232 branch: 3,642 related tests and 132 guards green; one full server run before it, 21,125 passed.

Tests: the `is_test` scan now also skips `models/users.py` and `Mapped[...]` lines, which declare the column, with a case of its own.

## Type

- [ ] Feature
- [ ] Bug fix
- [ ] Docs / config only (skip mobile testing)
- [ ] Hotfix (direct to `main` — back-merge to `staging` immediately after)

## Reuse

Reuse: none fit — the new service files hold functions that already existed in route files; where a service for the job existed and no cycle came of it, they went there.
New tests: none; existing tests follow the moved names.

Still open: the new files need lines in `[tool.mypy].files` (`backend/pyproject.toml`, closed to Claude); mypy already checks them through imports.
Where lists name a file (test inventories, `owner-word.json`, `backend-error-copy-baseline.txt`), the row moved with the code: same count, same reason. The error-copy total is 294 before and after.

Business types: not relevant, no screen or answer changes.
Announced: no, nothing changes for a user.
Big sites: n/a — nothing on the screen changes
Real data: n/a — no answer changes
CVE check: searched sqlalchemy 2.0.59, fastapi 0.168.1, starlette 1.11.0, pydantic 2.14.4 on 29/12: no sqlalchemy, fastapi or pydantic advisory found. Starlette: the high multipart one (GHSA-g2cf-gvmv-xqv6) is fixed in our 1.11.0. Two moderate ones are fixed only in 1.11.1 and 1.11.2 and do not fit this app: GHSA-r9ph-x68w-rx5r needs access control by path in a proxy (ours is in route dependencies), GHSA-c375-xmjr-3hg8 (CVE-2026-156195) needs two parameters in one path segment (none of the 695 routes has that). No library changes. In the sign-in and upload files only casts and comments change.
Money review: FILL on the final diff (billing_month, prepay_refunds, business_order_access)
Skills: FILL (only skills run in the session)
Screenshots: no visual change

Reviewer: Opus, fresh, given the scripts and 20 random places without an explanation: no behaviour change; it found one script and four tests that still named the old file, and weak self-checks. Fixed in the scripts, except one row of the action map report, below.
Still open: `scripts/release/action_map.py` (a report, not a gate) finds the route of a state change only inside route files, so one row more reads GAP (9 → 10).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2b6oQCVahTg92Cz29j
