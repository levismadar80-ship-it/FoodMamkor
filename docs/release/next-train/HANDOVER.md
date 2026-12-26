# Handover: merges and the next version (written 26/12/2026 22:15 Israel time)

Work moves to a session on another account. Read this file first, then `pr-lines.md` (the PR body lines of every joined patch) and `merge-notes.md` (what each patch's thread asked to check after joining), both next to it. This branch (`feature/meh-4467-next-train-notes`) is notes only: never merge it.

## 1. State
- 1.5.51 is live since 21:31 (PR #7955, main `0a88aa9a3`). Rollback target: 1.5.50, commit `156da4545` (docs/release/ROLLBACK.md).
- The next version is ONE branch: `feature/meh-4467-next-train`, head `04ce0ec96`, 43 commits on staging `8ad463228`. No PR yet and no CI run yet. All 39 waiting patches and the hidden-test-business fix are joined; nothing is waiting outside it except the open PRs in section 5.
- One migration in it: `f2d6b9e4a1c7`, the single Alembic head.
- Joined: duplicate-pairs, one-card-row, one-question-block, header-overlap, map-assistant-button, map-route-once, phone-desktop-same-scroll, map-city-row, dashboard-search, messages-after-action, workshop-early-signups, guard-rule-deletions, rare-states, unclear-repeated-wording, chips-on-every-list, assistant-knowledge, assistant-checks, order-message-table, every-screen, one-button-shape, page-links-shape, card-lines-level, screens-one-owner-rules, card-full-labels, sivan fix, staging-check-marks, mcp-filters, cart-delivery-note, simplify-1551, simplify-rule, rules-audit, list-top-bar, workshop-dates, receiving-required, required-mark-note, assistant-signups, missing-screens-checks, missing-screens.
- Left out on purpose: block-customer-types, pattern-checklist, order-old-browsers (already in 1.5.51).

## 2. Checked on the joined branch
Pass: API contract (0 mismatches, 0 orphans), ICU parity, mypy (0 errors), one Alembic head; openapi, CI catalog, server constants and skill hashes regenerated.
NOT run: vitest, pytest, eslint, repo guards, build, Playwright, VRT.

## 3. Known fixes left on the branch
1. tsc ratchet: new error `frontend/e2e/flows/45-card-grid-equal-height.spec.ts` TS2540. Spec 46 went TS7006 5 to 0: lower with `--update`.
2. `always-loaded-rules-cap-guard`: `frontend/e2e/CLAUDE.md` is 9 bytes over (20939 / 20930).
3. `BrowserStorageKeys.test.js` (2 cases): the keys moved to `frontend/lib/nav-gate-cache.js`.
4. `AdminGroupBuysTransitions.test.jsx` (2 cases): OWNER_TRANSITIONS is now in `backend/app/services/group_buy_state.py`.
5. lint:ratchet `no-node-access`: EmptyPageBusinesses, HelpPage, SignInAgain, OrderDestinationsCard:258.
6. `bash scripts/checks/exception-lists-guard.sh --prune`, then read `git diff scripts/checks`: only deletions are allowed.
7. Regenerate: `help-length-guard.sh --update-baseline`; `node scripts/page-dates.mjs --write`; the maps `UPDATE_DB_SCHEMA_DOC=1 UPDATE_ENV_MAP=1 UPDATE_JOBS_MAP=1 UPDATE_MCP_FINGERPRINTS=1 UPDATE_NOTIFICATIONS_MAP=1 UPDATE_ROUTE_ACCESS=1` (the pytest line in scripts/merge-staging.sh). UNBACKED_MAX and copy-repeat-baseline from the real count. TERMS_VERSION 2026-12v13. docs/checks rows of one-button-shape.
8. Test fixtures that publish a business need `by_arrangement=True`.
9. Flaky, fix the cause: BillingReceiptDetails "a change starts from what is saved", RescueRoutines "back closes without saving".
10. list-top-bar made the header a size container: check in the iPhone (WebKit) project that a tap outside closes the filter panel. Specs 46:142, 49:278 and 58:412 fail before it too; 99 needs example events; spec 45 joins `webkit-core.txt`.
11. VRT: many baselines change (home, /map, /producers and lists, business page, group buys, recipes, golden-rescue, /join, footer pages). vrt-update.yml with `ref=<branch>` and `inputs[route]=MEH-991`; then read the PNGs.
12. `/events` script size 785,470 against a maximum of 778,240 (this also failed the post-deploy run 51996208075 of 1.5.51; about 1%). `server-constants.json` is a candidate.
13. Look at, signed in, at 390 and 1280: price fields with the shekel sign in owner forms, admin statement and product price.

Small bug fixes to add: `group_buy_capacity.py` calls `_settle_goal` before `_set_pickup_window` (mails the old pickup time); `next_handover.py:177,180` Pydantic serializer warnings; a check that every email kind with customer details is in CUSTOMER_DETAIL_KINDS; favorites N+1 (Sentry MEHAMAKOR-BACKEND-39). Before charging is ever switched on: `billing_ledger.py` `void()` ignores a closed month; `blocked_customer_orders.py` `_leave_group_buys` deletes a charged join.

Hidden test business: three reads by id (Google rating, kashrut certificate picture, reviews) do not check the hidden flag, and the admin's order and cart links to its public address are 404. Left as is, on purpose.

## 4. From there to the merge
1. Section 3, then the built-in `simplify` skill on the joined diff (approved 26/12 18:02), no behaviour change.
2. Merge staging with `bash scripts/merge-staging.sh`, run `bash scripts/prepush.sh`.
3. PR body: under 64,000 bytes (`pr-lines.md` is 65 KB, shorten it); `Skills:` line near the end. Draft, all labels, ready once (rule 46).
4. Reviews: Sonnet in narrow passes on the migration and on money (RED), a cold read of the Hebrew, `/security-review`, screenshots.
5. Label `merge-queue`: only Mergify merges to staging. Then the release PR staging to main; main only after Sapir writes «go merge» on it.

Waits for Sapir before this PR merges:
- Lint config changes: `frontend/eslint-rules/structural.mjs`, `frontend/eslint.config.mjs`, `eslint-rules/e2e-sticky.mjs`, `eslint-rules/one-owner.mjs`.
- Lines in `backend/pyproject.toml` `[tool.mypy] files` (only Sapir adds them). `app/listing_filters.py` and, under `app/services/`: favorite_undo, chat_search_tools, order_scope, product_order_facts, product_order_business_text, event_views, event_writes, experience_views, experience_writes, group_buy_views, group_buy_writes, group_buy_join_mails, group_buy_state, mcp_listing_args, mcp_customer_signups; from 1.5.51: kashrut_supervision, newsletter_consents, email_quota_wait, email_day_warning, ai_client, blocked_customer_orders, registration_cancel; and `kashrut_supervisors.py`.

Already approved word for word, do not reword: the six missing-screens texts, receiving-required, assistant-signups, and the «מה חדש» line of order-message-table: «יש לכם עובדים, שליח או כמה נקודות איסוף? עכשיו בוחרים לכל אחד אילו הזמנות הוא מקבל: הכול, נקודה אחת או רק משלוחים.»

## 5. Open PRs
- #7966 deploy fix (a push Railway missed is deployed by its own commit). One test failed because ENVIRONMENT.md was stale; fixed and pushed 22:15, CI is running again. It has `merge-queue`. After it merges, watch the first staging Deploy run.
- New, for the next version: #7970, #7969, #7968, #7964, #7963, #7960, #7958, #7957 (ready), #7959 (draft by Sapir). They touch the same screens as the joined branch: expect conflicts, keep both sides.
- Already in 1.5.51, to close: #7947, #7946, #7943.
- Libraries, not merged: #7025, #7505, #7493, #7022, #7949, #7953.
- More than 200 PRs are open. Most are inside 1.5.51 through the trains (lists in the bodies of #7868, #7885, #7893, #7945). Before closing each: `python scripts/pr/landed-check.py <pr>`. No verdict closes a PR by itself.

## 6. After the release of 1.5.51
- NOT done: the health check. `release-check.yml` runs hourly at :41 (21:41 said "too early"). Read its verdict, new Sentry issues, Vercel errors and Railway 5xx, and add the verdict to the body of #7955. No fast scan of the live site: a few seconds between pages.
- GitHub Release and tag v1.5.51 are not made (403 for the session): https://github.com/levismadar80-ship-it/FoodMamkor/releases/new?tag=v1.5.51&target=main&title=v1.5.51
- Docs-only PR: CHANGELOG, HANDOFF, `docs/release/anchors/v1.5.51.md`, `docs/release/verified-features.md`. MCP registry publish check (docs/API_VERSIONING.md). No back-merge is needed.
- Railway misses a push of more than 2,000 files. After every merge to main compare `/api/health` git_sha with main. Until #7966 is in, deploying by hand needs Sapir's word each time.
- The hidden test business stays suspended until the next version is live. Then: re-activate, check signed out first (404), run one real order. After that Sapir pastes TURNSTILE_SECRET_KEY in Railway and one contact form is sent; removing the variable turns the check off.
- When the next version is on staging: recurring-checks `job=ai_golden`, read "The assistant's answers"; try the order scopes for staff and couriers; check on a real iPhone.

## 7. Dates
From 29/12 the page-weight baseline blocks merges. From 30/12 the file-size and complexity ratchets, pr-evidence-guard and fix-proof-guard block. Charging and owner passkeys stay off.
