# Next version: what each patch's thread asked to check after joining

## assistant-checks
### assistant-checks
- Apply after one-question-block, assistant-knowledge AND map-assistant-button: without the last, 4 cases of 100-assistant-on-every-page.spec.ts are red (/map and /favorites from 768 up).
- Commit title: ci(chat): real questions after every change, one way in on every page (MEH-4467)
- Edits .github/workflows/post-deploy-checks.yml (one step, staging only, existing secrets) and adds a reasoned row to TWICE_ON_PURPOSE in scripts/ops/recurring_checks_drift.py, as its guard asks.
- keep scripts/ai_golden/touched.sh executable (it is called with bash either way).
- After the first deploy to staging: read the step «The assistant's answers» in the Post-deploy checks run. A wrong answer goes back to the thread "Decide how FAQ and AI assistant show together".
- The chat allows 30 questions an hour per address: two deploys within an hour give a warning, not a verdict.

## assistant-knowledge
### assistant-knowledge
- Apply after one-question-block (both touch ChatWidget.jsx and docs/features/chat.md). Plain `git diff`. Checked together with one-question-block, assistant-checks, header-overlap and map-assistant-button on 088d453d.
- Commit title: feat(chat): the assistant knows the help answers and finds businesses (MEH-4467)
- No migration, env var, dependency or message key.
- Shares files with: messages-after-action (schemas/site.py, openapi.json), rare-states (openapi.json), unclear-repeated-wording (routers/chat.py), dashboard-search (cases.json); `git apply --check` passes with each on those files. After the merge regenerate, don't merge by hand: `bash scripts/checks/openapi-codegen-drift-guard.sh --write`, and `WRITE_CHAT_KNOWLEDGE=1 npx vitest run __tests__/ChatFaqSync.test.js` if a help answer changed.
- backend/pyproject.toml is locked for threads: app/services/chat_search_tools.py should join [tool.mypy].files; the file carries a guard-ok line until then (mypy passes on it).
- Ran 26/12: 216 chat and search backend tests, vitest of the touched files, mypy, ruff, tsc, eslint 0 errors. NOT run: the real model.

## assistant-signups
### assistant-signups

The Hebrew is in the patch and approved (Sapir 26/12 delegated it after an Opus check). Ready for the next train.

- Apply after mcp-filters (either of its two patches). `git apply --cached --check` passed on staging + mcp-filters.patch. Built and tested on staging + duplicate-pairs + workshop-early-signups + order-message-table + mcp-filters.
- Add to `[tool.mypy].files` in backend/pyproject.toml (a thread can't): `"app/services/mcp_customer_signups.py",` (passes `mypy --strict`).
- Touches routers/registrations.py and routers/rescue.py, services/rescue_writes.py: keep both sides if another patch edits them.
- TERMS_VERSION goes to 2026-12v13 (constants.py and the two rows in test_meh3413). If another patch bumps it first, take the next number. After applying, run `node scripts/page-dates.mjs --write`.
- `scripts/checks/copy-repeat-baseline.txt` loses one line (customer_business_note).
- Also applies on staging + duplicate-pairs + workshop-early-signups + order-message-table + mcp-filters.after-order-message-table. unclear-repeated-wording does not apply on that chain, in files this patch does not touch.
- Tests (on that chain): 2176 passed, 2 xfailed, 1 failed: `test_meh4454_route_access_map` (ROUTE_ACCESS.md is behind on the stacked base; this patch adds no route). Regenerate: `UPDATE_ROUTE_ACCESS=1 pytest tests/test_meh4454_route_access_map.py`. Frontend: 23 files / 997 tests passed. Repo guards: only typed-new-modules fails (the pyproject lines above).
- Not tried on a live assistant or on staging.
- Before opening the PR (required-skills.json, for the one-line change in OAuthAuthorizeClient.jsx): run web-design-guidelines, critique, polish, arrange, screenshot-review; a phone and a desktop screenshot of the consent screen (5 sentences in the new line) with a `Screenshots:` line; run /security-review on the routers; add `Guides:`/`Outreach:`/`Cookies:` lines if text-map-guard asks.
- Terms §7 advance notice for the §12 change: none needed. Sapir 26/12 19:23Z (cmsg_012An1cYf6zVpChkmTfa5HWaNE43bC1umTZVnLgs1vSj3k): no users on the site now, so no notice; once the site grows, notify.
- Files shared with other patches: he.json/en.json (most patches); routers/rescue.py + services/rescue_writes.py (missing-screens, order-message-table); routers/registrations.py (rare-states edits `_signup_row` and around line 693, this patch splits the two route functions); OAuthAuthorizeClient.jsx (every-screen); mcp_output_docs.py, MCP.md, mcp-tool-fingerprints.json (mcp-filters, workshop-dates; regenerate fingerprints after both); docs/SECURITY.md (order-message-table); ledger.js, unbacked.txt, page-dates.json (unclear-repeated-wording, which does not apply on the tested chain).
- Counters: set `UNBACKED_MAX` and copy-repeat-baseline from the real count after merging, not by picking a side. test_meh3413 has the version in two rows and in the self-test.

## block-customer-types
Base: feature/meh-4467-merge-train-41 at 0b0836aaf.

## card-full-labels
Base (checked again 26/12, 18:35 IL): origin/staging at 3cc2f904 (train 41 merged), AFTER these three, in this order: one-card-row, card-lines-level (final, 18:28 IL), screens-one-owner-rules (cut again). Apply with `git apply --index card-full-labels.patch`. If card-lines-level is replaced and this no longer applies, tell the thread "Check the screens' code" and it will be cut again.
On that base card-lines-level itself fails on one file, frontend/e2e/visual/bulk-offer-capture.spec.ts: staging changed two lines there (`/6 \u2068?צנצנת/`). Everything else applies.
On the final stack: 1,802 related vitest tests passed, type check 0 errors, build passed.
Message keys, he and en: added `group_buys.card.joins_closed`, `events.no_places`, `closed_note_unlisted` (beside `closed_note` in the group-buy owner settings); REMOVED `registration.cta.full` (same words, now `events.no_places`; both readers in RegistrationCta.jsx moved). A patch that still reads `registration.cta.full` breaks.
Migration: none. Server: one filter in `group_buy_tab_query`, backend/app/services/offer_supply.py, and two new fields (`joins_closed`, `full`) in GET /users/me/group-buys. backend/openapi.json changed: after the merge run `npm run codegen` in frontend/, or the browser drops the new fields and two tests in MyOrdersPage fail. Central components: none.
VRT: business page and list baselines change only if their seeded data has a full or closed row; not checked.
New file: frontend/components/group-buy/GroupBuyTimeLeft.jsx.

Shared files with the other patches in next-train (each shared file tried alone, 26/12): applies cleanly after all, except one not measurable: chips-on-every-list does not itself apply to GroupBuysClient.jsx on this base (its part near line 356, fails without this patch too); this patch's lines there are higher in the file.

Tested: 1,765 related vitest tests, one failure (a second reader of the removed key) fixed, then the 163 tests of that file's group passed; type check 0 errors; ESLint 0 errors on the changed files; `npm run build` passed.
Screens: local production build with example data, Chromium 390 and 1280, WebKitGTK 2.52.6 447 and 1280. Known and not from here: low contrast in the faded «עברו» part of saved items.
Server tests on a throwaway local PostgreSQL: 544 passed in the 20 files that read open group buys.
Not run: Playwright specs, the full suites, a real iPhone. 

Closed group tried in a browser, 26/12 (local build, local server and database, example data, Chromium 390 and 1280): open, stopped by the business, reopened. The list and its count, the business page and the map filter lose it and get it back; its page and «ההזמנות שלי» keep it. Found there and fixed in this patch: «ההזמנות שלי» still tagged it «פתוחה להצטרפות». After that fix: 27 server tests, 61 vitest tests, the 127 guards, type check, ESLint and the build passed; applies alone after each patch that shares openapi.json, DATA.md, client-messages.js or MyOrdersRow.jsx.


## card-lines-level
Base: origin/staging at 3cc2f904 (train 41 is in it) **with next-train/one-card-row/one-card-row.patch applied first**. Then `git apply --index card-lines-level.patch`.
It is a plain diff, not a commit: it was built on train 41 before that was merged, where the repo's branch check refuses a commit. Cut again on staging 26/12 18:35 IL: only bulk-offer-capture.spec.ts changed, to keep staging's bidi check on the group-buy row. That spec was not re-run after this.
Message keys: two removed, `producers.card_order_channel.whatsapp` and `producer.card.favorites_count_short` (he, en); no text added. Migration: none. New env vars: none.
Central components: ProducerCard.jsx and CardFulfillmentLine.jsx (shorter card: town + rating on one line, a sign per fact), globals.css (one grid rule, and one card in a row on phones with enlarged text).
No card reads `bulk_offer` any more: frontend/components/CardBulkOffer.jsx, its three `producer.card.bulk_*` messages, its cases in BulkPriceOutsideGroupBuys.test.jsx and the server field can go in a later clean-up (deleting files is blocked in this thread).
VRT baselines change and need a new run: home, /map, /producers and its list pages, business page (products), group buys, recipes, golden-rescue, /join/tools. Look at the new pictures before approving them. Expected: text lines level in each row, town and rating on one line, signs before the facts.
Spec 45 joins the blocking Safari-engine list (frontend/e2e/webkit-core.txt). It has not run in WebKit yet: this machine has no WebKit. If it is red there, it is a real finding: write to this thread.
A later patch that adds a card: `data-row-card` on the card and `data-row-card-body` with two children under the photo (docs/DESIGN.md).

Tested, both patches together: related tests 10,130 run: 10,127 passed at once; two needed `delivers: true` in their example business and pass now; BillingReceiptDetails (focus, not touched here) failed once and then passed 3 of 3 alone, cause not found. Browser: specs 44, 45 and home-03 42 passed, 2 skipped, on a local build of the final code. tsc, eslint, knip and every guard in scripts/checks clean
Not finished here: the full vitest run (1,882 files) was stopped at 30 minutes on this machine with no summary; CI has to run it. The fresh review read the version before the enlarged-text rule.
check-body.sh against staging still fails four guards because the whole train is in its diff (file-size-ratchet, guardrail-shrink, hebrew-copy-skills, pr-evidence); none names a file of this patch.
Seen with example data at 390 and 1280: favourites (guest, signed in, shared), the holiday shelf and page, rescue bags. Not seen: a real diet page, the region fallback with a day line, Safari and Firefox.


## cart-delivery-note
Base: origin/staging at 3cc2f904 (train 41 merged). Apply: `git am cart-delivery-note.patch` (or `git apply --index`).
Message keys, he and en: added `cart.delivery_fee_later`.
Migration: none. Server: none. Central components: none.

## chips-on-every-list
### chips-on-every-list
- For the version after 1.5.51. Slot 2. Goes in AFTER one-card-row and phone-desktop-same-scroll; the desktop top-bar work of "Remove duplicate route button on map" goes on top of it.
- A plain `git diff`, cut on feature/meh-4467-merge-train-41 at 0b0836aaf with phone-desktop-same-scroll applied. Checked: 0b0836aaf + one-card-row + phone-desktop-same-scroll + this one apply cleanly, and map-city-row then still applies.
- No migration, env var or dependency. Message keys: none new; removed from he and en, no reader left: events.list.filter_city_label, events.list.filter_city_placeholder, group_buys.list.filter_status_label, filters.sheet.apply_group_buys.
- Conflicts to expect, keep both sides:
  - duplicate-pairs: FilterSheet.jsx and RecipeDetail.jsx (import lines), RescueFilterSheet.jsx (the bag types left the panel here, so their icons are in RescueList.jsx).
  - map-assistant-button 0001: Header.jsx near 597. Here only "/group-buys" leaves the `reserveFilter` list.
  - "Run remaining skills" (every-screen): EventsClient, ProducersClient, Header, HomeProducersGrid, mostly dynamic-import lines.
- frontend/components/CLAUDE.md is 7 bytes under its cap of 28,810. one-card-row and messages-after-action add rows there too: shorten a row if the cap guard fails.
- docs/CI_CATALOG.md: regenerate or take staging's side.
- docs/checks: 4 marks (/events, /experiences, /group-buys, /rescue), naming 0b0836aaf, the base. docs/checks/skills.tsv is left out, because every patch adds a line at its end; to add this one: `project-files:next-train/chips-on-every-list/evidence<TAB>normalize,screenshot-review`.
- Changes pixels on a phone: /events, /experiences, /group-buys, /rescue. On a computer: icons on the kinds, the city button of /rescue. VRT baselines for those need regenerating.
- Tests on this patch: production build passed; e2e 46-hub, 48, 58, 61, 66, 69, 76, 99 on it: 213 passed, 0 failed; 160 related Vitest files passed; tsc, eslint and the 127 repo guards passed. Spec 49 on «/» fails locally with and without the patch (surprise bags are switched on locally only). Not run: CI (no push, as agreed), a real iPhone.
- Closes the 56px jump that phone-desktop-same-scroll lists as open.

## dashboard-search
REPLACED 26/12 17:00 IL (Sapir asked for five more things in the same thread). Use this patch, not an earlier copy.

Base: feature/meh-4467-merge-train-41 at 0b0836aaf. Also applies cleanly on 088d453de, the train's head at 16:50 IL. Migration: none. Env vars: none.


## duplicate-pairs
Order: first in the next train. One patch, base feature/meh-4467-merge-train-41 at 088d453d3. Apply: `git apply -3 --index duplicate-pairs.patch`. Commit text: commit.txt.

Message keys: removed `merge_page_not_found` (he, en). None added or changed.

Expect these in review:
- `tests/test_business_lookup_owner.py` is a new blocking test inside pytest: it fails when a new copy of the business lookup is written. A later patch that adds one should call `get_producer_or_404(db, id)`. Same way, a group: `group_or_404(db, id, lock=True)`.
- Some 404 answers changed: product groups, testimonials, menu-import publish, name requests, handover link, customer messages, order-menu preview, page fill and product describe answered a plain sentence, and now `{code, message, params}`; a missing business reads «בית עסק לא נמצא», the site's existing sentence.
- `clear_other_primaries` writes every other row on purpose (not only the primary ones): it closes a race that leaves two primaries.
- Opening hours keep the loose clock in `day-ranges.js`: «24:00» is legal there.
- The seven windows keep their own `if (e.key === "Tab")`: the dialog rule looks for it.
- `.claude/rules/frontend.md`: three rows added, trimmed elsewhere to fit its size cap. `scripts/checks/duplicate-name-baseline.txt` changed with the merged names.
- LabelScopeContract.test.js: ProducerCard is loaded at the top; loading it inside the test took 4.7 of its 5 seconds and it timed out here.

Tested: 14,280 server tests (full related list, on train head 0b0836aaf; the later commits touch no file of this patch except he/en.json); three failed. One was the train's own consent wording, fixed there since. Two were test_text_draft_worker_lanes.py, adjusted to the changed 404; that file and the new tests pass on 088d453d3. On 088d453d3: mypy, 127 guards, OpenAPI identical to the base, tsc and ESLint ratchets, and 7,623 + 821 site tests. Playwright on a local build with the seeded demo data: 60 spec files on windows, menus, keyboard, admin and owner screens, 1,404 passed, 11 failed, all in 88-focus-not-covered. Ten of them fail the same way on 088d453d3 without this patch; the eleventh (/admin/audit-log, desktop) failed once and passed on the second run. Not run: VRT and the other specs. No picture should change.
Reviewed: permissions, locks, email links and send-once stamps, by one separate review; its one finding is fixed.


## every-screen
### every-screen (after rare-states)

Base: 63085e3b63 = rare-states. Apply unseen-states and rare-states first. No backend, migration, env var or route.

New shared pieces
- components/ui/window-chunk.jsx: `dynamic(windowChunk(() => import(…), "Name"), { ssr: false, loading: WindowLoading })`. A window's code that did not download says so and is fetched again on the next press. lib/optional-chunk.js stays for add-ons nobody asked for. A test that mocks `@/lib/optional-chunk` for one of these windows now needs the window-chunk mock (see ProducerSectionsOrder.test.jsx).
- `.own-direction` in globals.css: on every line that is one name cut with `truncate`. CutNameKeepsItsStart.test.js fails for a new one without it, so a patch that adds a truncated name after this one needs the class.
- tailwind token `toast-over-window` (9600) with its row in rtl.md. rtl.md is exactly at its cap (13646 bytes).

Message keys: added dashboard.producer.orders.actions.slots_failed (he, en); en only, values: «rescue bag» → «surprise bag» in about 15 keys.

Same files as other next-train patches; keep both sides
- messages-after-action: Toaster.jsx (theirs: onClick on the link; mine: the position of the stack), CardHeart, OrderDialogs, ProductOrganizer, VisitRoute
- duplicate-pairs: EmailLinkConfirm, Header, OrderDialogs, ProductOrganizer, ProductsSection, RecipeDetail
- card-lines-level, phone-desktop-same-scroll: ProducersClient, HomeProducersGrid, EventsClient, globals.css
- one-card-row: HomeOrderAgain, ProducerSections
- header-overlap, dashboard-search, map-assistant-button: Header.jsx (mine: one class on the name, HeaderSearchSheet's loader)
- docs/CI_CATALOG.md: take staging's, then regenerate

If a file was split or renamed by an earlier patch, what must survive is: the class on the name line, `windowChunk` on the window, and the retry on the failed read. The tests name the missing one.

Tested: 4,720 vitest, 73 browser tests (flows 78, 80, 98), tsc, eslint, two production builds, 127 guards, fix proof (24 tests fail without it). Pictures: after.png, README.md.

Replaced 26/12: the first version of the patch made 4 tests red (RouteMessagesScope read an example in a comment of window-chunk.jsx as an import; ComponentCatalogGuard wanted a row for that file). Both fixed; components/CLAUDE.md is at 28,808 of 28,810 bytes, so a patch that adds a row there must shorten another.

## guard-rule-deletions
### guard-rule-deletions
- Cut on feature/meh-4467-merge-train-41 at 0b0836aaf. One commit, one patch: `git am 0001-guard-rule-deletions.patch`.
- Files: .claude/commands/adversarial-review.md .github/pull_request_template.md docs/CI_CATALOG.md docs/audits/rules-enforcement.md scripts/checks/README.md scripts/checks/guardrail-shrink-guard.sh scripts/checks/lib/guardrail_shrink.py scripts/pr/model-approval.py tests/test_meh4467_model_approval.py 
- Message keys: none. No migration, no new env var, no page.
- docs/CI_CATALOG.md is generated: on a conflict run `python3 scripts/ci/ci_catalog.py --write`.
- Order: anywhere; it shares no file with the screens. From then on a train body needs the `cmsg_…` id beside each [needs Sapir] row, a date alone is red.
- Tested: guard self-test 81, model-approval 137 cases and 40 pytest tests, all 127 repo guards before the reviewer's fixes, the touched ones again after.
- Not run: CI (no push, as agreed).
- Needs tests/test_meh4467_model_approval.py and scripts/pr/model-approval.py, which arrive with PR 7945.

## header-overlap
### header-overlap
- For the version after 1.5.51. A plain `git diff`: `git apply --index header-overlap.patch`. Applies on feature/meh-4467-merge-train-41 at 088d453d, alone or after one-question-block.
- Commit title: fix(header): the assistant's button no longer covers the search on a tablet (MEH-4467)
- Header.jsx is also in dashboard-search, other lines. No message keys, migration, env var or dependency.
- VRT: business page shots from 768 to about 1100px change in the header.
- Measured on a local dev build with mock data at 768, 820, 900, 1024, 1280, at 768 on /en, and with 150% and 200% text: no overlap. At 1024 with 200% text the page scrolls 16px sideways, and it does without this change too.
- Ran: the two new tests, 129 related vitest tests, ESLint 0 errors. In the same spec «submitting the header search» failed here: /producers crashed on the mock data. CI has to run it.

## list-top-bar
### list-top-bar
- From "Remove duplicate route button on map", 26/12/2026. For the version after 1.5.51. A plain `git diff`, no commit message.
- Apply order: header-overlap, map-assistant-button (0001, 0002, 0003), map-route-once, phone-desktop-same-scroll, map-city-row, chips-on-every-list (as replaced at 17:33 IL), then this one. It replaces the desktop row of map-city-row, but is cut on top of it, so both are needed.
- Applies cleanly together with one-card-row, dashboard-search, messages-after-action, one-question-block and unclear-repeated-wording (each tried alone on top).
- duplicate-pairs conflicts in FilterSheet.jsx, RescueFilterSheet.jsx and RecipeDetail.jsx. RecipeDetail.jsx is not in this patch. In RescueFilterSheet.jsx take this one's version (the file is now only what the panel holds) and re-do the pair's change on it.
- every-screen, card-lines-level and screens-one-owner-rules share files with this one; tried alone they fail on files that are not in this patch, so they need their own bases first. Not tried together.
- Message keys: `rescue.list.filters.apply` moved to `filters.sheet.apply_bags` in he and en, same words. Nothing else.
- frontend/components/CLAUDE.md is 6 bytes under its cap. Another row there needs a shorter one elsewhere.
- docs/CI_CATALOG.md left out: regenerate.
- No migration, env var or dependency. lib/home-filter-anchor.js became lib/discovery-filter-anchor.js.
- Leftover that can be deleted later: `DiscoveryEntryRow.jsx` and the `limit` mode of RescueList.jsx (no page uses that mode).
- VRT: every list page and the map change from 768px up. Regenerate and look at them; a phone changes nothing on purpose.
- Tests, on all the patches above together: the whole vitest suite in three parts, about 22,300 tests; 9 failed. 7 were fixed. 2 in RescueRoutines.test.jsx failed once while other heavy runs shared the machine, and passed in three later runs with no change to them; the cause was not found. The whole suite was not run again, only the related files (849 tests, passed). Production build, tsc and eslint clean; repo guards passed except the CI catalogue above.
- Browser specs: 76 passes. 99 fails 5 cases, all /events, because the live site had no events to filter; check them in CI. Nine phone cases of 46, 49, 58 and 80-en fail the same way before and after this patch when run against live data.
- Not run: CI (no push, as agreed), Safari, a real iPhone or iPad.
- The header is now a size container (`container-type: inline-size`). Older Safari may then keep the filter panel's invisible close area inside the header: on a computer or tablet landscape a click on the page would not close the panel there; X, Escape and the results button do. Not tested in Safari.
- 26/12 19:05 IL: the remaining checks (the filter button on /events and /experiences with example rows, the live-data failures with example data, Safari) move to Sapir's other account; other-account/instructions.md. A small follow-up patch may come. Until then the iPhone project in CI has to cover Safari.
- Correction: of the nine phone failures, two layout shifts (46:142, 49:278) and 58:412 are not explained by empty data. They fail before this patch too; cause not found.

## map-assistant-button
From "Remove duplicate route button on map", 26/12/2026. For the version after 1.5.51.
Approved by Sapir 26/12 16:34 IL (cmsg_012An1cYf6zVpChkmTfa5HWaA5jmGA2L2DbxtLqqWAqeQ1): fix all the problems and what was recommended.

Apply AFTER next-train/header-overlap/header-overlap.patch, in number order:
- 0001 assistant button on a computer on /map and /favorites (reuses header-overlap's column rule, same line in Header.jsx).
- 0002 first close of the assistant returns focus to its button (plain diff, no commit message; also fixes the phone).
- 0003 map zoom buttons 32px on a computer, were 30 (plain diff).


## map-city-row
From "Remove duplicate route button on map", 26/12/2026. For the version after 1.5.51. A plain diff, no commit message.
Apply order: header-overlap, map-assistant-button (0001, 0002, 0003), map-route-once, phone-desktop-same-scroll, then this one.

## map-route-once
Base: the patch is cut on origin/staging (b245adfe), because the commit hook refuses a branch 87 commits ahead of staging. `git apply --check` passes on feature/meh-4467-merge-train-41 at 75de63a9.

## mcp-filters
### mcp-filters
- For the version after 1.5.51. Plain diff, cut on staging 3cc2f904 (tree = train-41 head). If order-message-table is in the train (it moves _serialize_list and _enrich), apply mcp-filters.after-order-message-table.patch INSTEAD of mcp-filters.patch (tried after duplicate-pairs, workshop-early-signups, order-message-table; 1178 MCP and group-buy tests passed). Otherwise apply mcp-filters.patch (wip.patch in this folder is an old draft; do not apply it).
- NEEDS TWO LINES the thread could not add (pyproject.toml is locked for it): in backend/pyproject.toml [tool.mypy].files add "app/listing_filters.py" and "app/services/mcp_listing_args.py". Both pass `mypy --strict`. Without them typed-new-modules.sh is red.
- Checked: applies after duplicate-pairs and unclear-repeated-wording. card-full-labels edits offer_supply.group_buy_tab_query, which this tool starts from: no file overlap.
- No migration, env var or dependency. No message keys.
- Wording left as is: «Group buys you can still join» (item_search_group_buys) describes the default; the tool can now also list funded and fulfilled ones.
- Files: backend/app/{listing_filters.py, routers/group_buys.py, services/mcp_{activities,listing_args,output_docs}.py, services/offer_search.py}, scripts/shared_constants.py, frontend/lib/{server-constants.json, rescue-filters.js, rescue-sort.js, webmcp-search-tool.json}, components/WebMcpTools.jsx (comments), public/.well-known/mcp/server-card.json, docs/{MCP.md, mcp-tool-fingerprints.json}, tests.
- Tests: 1135 backend tests of the touched areas passed (81 MCP tests again after the review fixes), check_api_contract clean, related vitest passed.
- Note for "Decide how site code should be written": if the event/workshop/group-buy services move, mcp_activities imports move with them.

## messages-after-action
Base: feature/meh-4467-merge-train-41 at 0b0836aa. Checked 26/12: also applies on 088d453d, and alongside the other patches in next-train/ (checked 16:26 IL). One overlap: `docs/checks/skills.tsv` with rare-states, keep both lines. `card-lines-level` and `rare-states` don't apply on the base by themselves either, so that is not from this patch. Migration: none. Env vars: none.

**One line to add by hand.** `typed-new-modules` is red until `"app/services/favorite_undo.py",` is in `[tool.mypy].files` of `backend/pyproject.toml`. That file is locked for this thread, so the line is not in the patch. The module itself passes mypy.


## missing-screens-checks
### missing-screens-checks (MEH-4467)

**Order: last of all, with only missing-screens after it.** Cut on feature/meh-4467-merge-train-41 at fdbd7fdf2 plus duplicate-pairs, workshop-early-signups and order-message-table (the copy of 26/12 16:06 UTC).
Apply: `git apply -3 --index missing-screens-checks.patch`.

**After every patch is joined, missing-screens too, once:** `bash scripts/checks/exception-lists-guard.sh --prune`, then read `git diff scripts/checks`. Other patches fix things without shortening their list, and from now on that is red. Only deletions and smaller numbers may appear; an added line is new debt. For a list with no command the guard names the line to delete.
A conflict inside a `*baseline*` file: keep either side, then run the command above.
Regenerate after joining: backend/openapi.json (the field check reads it), docs/CI_CATALOG.md.

Red without missing-screens: `help-length-guard.sh` (`dashboard.producer.orders.destinations.intro`). With it, all 128 guards are green on the joined tree (26/12 evening).

Message keys, migrations, env vars, dependencies: none.
Tests: 4 vitest files and 4 pytest files got an assertion each; run and green. Every guard in scripts/checks was run on the joined tree; see above.
`exception-lists-guard.sh` takes about 75 seconds on 4 CPUs when it probes everything, as it does for this PR; a normal PR probes only the guards it changed.

## missing-screens
### missing-screens (MEH-4467)

**Order: after duplicate-pairs, workshop-early-signups, order-message-table and missing-screens-checks.** Tried in that order on staging f16851a6b: every patch applies cleanly.
Apply: `git apply -3 --index missing-screens.patch`.

If missing-screens-checks goes last instead, apply this one first and keep this side of `help-length-baseline.txt`; `unwired-field-baseline.txt` arrives with the checks, then run its `--prune`.

Message keys (he, en):
- `rescue.review`: `public_note` changed; `private_note`, `comment`, `photo_hint` new
- `dashboard.producer.orders.destinations`: `intro`, `forward_message` changed; `status.backup`, `when.*` new
- `orders_guide.more_copy_body` changed

Approved word for word by Sapir on 26/12: `public_note`, `private_note`, `forward_message`, `destinations.intro`, `when.backup_hint`, `more_copy_body`. Don't reword.

Same files as other patches (keep both sides):
- `docs/features/rescue-bags.md`: chips-on-every-list, screens-one-owner-rules, unclear-repeated-wording
- `frontend/__tests__/RescueBuyerFlow.test.jsx`: chips-on-every-list
- `frontend/__tests__/BillingTrackPage.test.jsx`: required-mark-note
- `frontend/lib/client-messages.js`: messages-after-action, one-question-block, card-full-labels
- `scripts/shared_constants.py`, `server-constants.json`: mcp-filters (regenerate the json with the script)
- `backend/openapi.json`, `docs/DATA.md`: several; regenerate openapi with `npm run codegen` in frontend

Migrations, env vars, dependencies: none.
Tests: tests/test_meh4242_one_review.py, test_meh4424_order_destinations.py, test_meh4467_order_scope.py; vitest RescueReviewWords, RescueBuyerFlow, RescueOfferReserveFlow, OrderDestinationsCard.
Lint findings that come from order-message-table, not from here: `OrderDestinationsCard.test.jsx` line 258 (`no-node-access`).

Red on the joined tree, from other patches, not from here. They need a fix when joining:
- `BrowserStorageKeys.test.js` (2 cases): duplicate-pairs moved the menu keys into `frontend/lib/nav-gate-cache.js`, where the key is a variable the test cannot read.
- `AdminGroupBuysTransitions.test.jsx` (2 cases): order-message-table moved `OWNER_TRANSITIONS` to `backend/app/services/group_buy_state.py`; the test still reads `routers/group_buys.py`.
- `lint:ratchet` `testing-library/no-node-access`: EmptyPageBusinesses, HelpPage, SignInAgain and OrderDestinationsCard (line 258) tests.

Once it is on staging: record the bag page and the order settings with `scripts/ops/check_tracker.py mark` (it needs the commit the site runs).

## one-button-shape
### one-button-shape (right after every-screen)

Base: 63085e3b63 (rare-states) + every-screen.patch as REPLACED on 26/12 after 18:00 IL. Order: unseen-states, rare-states, every-screen, this. NEEDS dashboard-search in the same train: the new test in flows/98 («the row of tabs is never wider than the page») passes only with its tab row. If dashboard-search is left out, leave that one test out and tell this thread. No backend, migration, env var or route.

Without every-screen first, two hunks in admin/outreach/page.jsx are rejected and flows/98-owner-dashboard-in-english.spec.ts is missing: both come from every-screen.
docs/checks/rows/site.tsv and skills.tsv are rejected after any patch that also adds lines at their end: add my lines by hand (2 rows in site.tsv, 1 in skills.tsv).
page-links-shape goes right after this one: it takes ProducersPageLinks off QUIET_ALLOWED.

New
- components/admin/AdminEmpty.jsx: the «nothing here» box of an admin list. AdminEmptyGuard.test.js fails for one drawn by hand.
- ActionShapeGuard now also reads Pressable, LocaleLink and ExternalLink, and fails for a new square quiet button. A patch that adds one needs `<Button variant="outlined" size="sm">` or `buttonLook("outlined", "sm")`; the few that stay are in QUIET_ALLOWED with a count.

Message keys removed (he, en): admin.users.pagination.* (the screen uses the shared Pagination). None added.

Same files as other next-train patches; keep both sides
- dashboard-search: dashboard page.js (mine: the look of one link)
- docs/DESIGN.md: one paragraph on quiet buttons
- docs/checks/rows/site.tsv, skills.tsv: lines at the end; keep all
- docs/CI_CATALOG.md: not in the patch; take staging's, then regenerate (one new test file)

AiNoticeCoverage is red on this old base and already fixed on merge-train-41.

Tested: about 12,000 vitest tests of the touched and shared parts, 49 browser tests (98, admin users/reviews/categories), tsc, eslint, production build, 127 guards, fix proof (8 tests fail without it). Picture: after.png. README.md has what was measured.

## one-card-row
Base: feature/meh-4467-merge-train-41 at 75de63a9. Apply with `git apply --index one-card-row.patch`.
It is a plain diff, not a commit: the repo's branch check refuses a commit on a branch cut from train 41 (87 commits away from staging), and I did not go around it. The commit message is in commit-message.txt.
Message keys: none. Migration: none.
Central component: ProducerCard.jsx, one class on the no-photo tile.
VRT baselines will change and need a new run: home (what's on, recipes, categories at tablet width) and the business page. Look at the new pictures before approving them.
Order: "Align city names across business cards" cuts its patch on top of this one.
HomeCategoryGrid.jsx: md:grid-cols-6 became 7; tell "Fix differences between phone and desktop" if it touches the same line.

Tested on that base: 148 related vitest files (2,657 tests), build, repo guards, knip and e2e lint ratchets, spec 69's two row tests and spec 94 (200% text) on /producers/season only against a local build with mock data.
Not finished here: the full ESLint ratchet (over 8 minutes in this machine); the changed files were compared with the base instead. CI has to run it.
Not run: spec 69's «a business page» test failed locally on /pri-teva over three product buttons that only the computer shows (ProductPhotoGrid preview, not touched here). CI's seeded business decides.
Not seen in a browser: the holiday shelf, «להזמין שוב», Safari.


## one-question-block
### one-question-block
- For the version after 1.5.51. A plain `git diff`, not a commit: `git apply --index one-question-block.patch`. Cut on feature/meh-4467-merge-train-41 at 75de63a9; `git apply --check` also passes on 088d453d.
- Commit title: feat(business-page): questions and assistant in one box (MEH-4467)
- Message keys: only `chat.prompts` in he.json and en.json (what_is removed, seven added; the Hebrew words are the questions already in backend/app/routers/chat.py). No migration, env var or dependency.
- Added 26/12 after Sapir pointed at two suggestion guidelines: new components/AssistantQuestions.jsx, used by BusinessChatPrompt, ChatWidget and BusinessChatAfterAnswer. docs/features/chat.md is also in map-assistant-button (another line).
- Also new: lib/site-chat-prompts.js + __tests__/SiteChatPrompts.test.js (three questions by page; the questions approved by Sapir 26/12 16:52 IL). messages-hygiene-baseline.txt loses one stale line, as its guard asks.
- Search: HeroSearch.jsx, HeaderSearchSheet.jsx, lib/hero-search-model.js, lib/business-chat.js: a typed question goes to the assistant. HeroSearch.jsx is also in duplicate-pairs, no clash when applied together. HeaderSearchSheet.jsx clashes with dashboard-search in one place, the props comment and signature (lines 80-90): keep both, `onAskAssistant` gains an optional second argument `ask`.
- lib/client-messages.js: the root ships one more key, whatsapp.question_chips.ordering_q.
- Order: right after one-card-row (merge thread, 26/12).
- Overlap with the patches in next-train on 26/12: docs/DESIGN.md with one-card-row, different sections. docs/features/chat.md with map-assistant-button.
- VRT: `producer-detail-disclosure-open-mobile` must be regenerated (that section looks different on purpose), and other business page shots that include the questions; also the assistant's block in the desktop side column and any shot with the assistant's window open. Look at the new pictures before approving them.
- Ran: vitest related, 73 of 74 files green in one run; the 74th (quickAnswers, still expected the old pills) was updated and passes on its own. Build with a mock API address, type check, API contract, repo guards on the working tree: pass. ESLint on the changed files: 0 errors.
- Playwright on a local build with mock data, business page cases only: axe, first-frame controls, phone and desktop parity, no empty held space, section tabs, 200% text: pass (the last look re-ran axe, parity and 200% text). Failed for lack of data here, not judged: axe on /stories and /organizers, two cases of spec 94.
- Not run: the other Playwright specs, the full ESLint ratchet, pytest (not installed here, no backend file changed), Safari. Rule-5a: see the PR body. Guards that compare commits have not seen this diff, since it is not committed.
- Screens: local build with a copy of a public business and made-up questions, 320, 390, 768 and 1440.
- check-body.sh here compared the whole train, not this diff: re-run it once the patch is committed. `Screenshots:` needs an https link from the PR's screenshots job.

- 26/12, last: the assistant row in the empty search shows at every width (AssistantButton.jsx, HeroSearch.jsx). Two more patches stand on this one: assistant-knowledge, assistant-checks.
- 26/12 evening: 559 related and 770 message/locale vitest tests pass; ESLint 0 errors; no type errors in the touched files; messages-hygiene passes.


## order-message-table
### order-message-table (MEH-4467)

**Apply only `order-message-table.patch`, never `*.patch`: `WIP.patch` in this folder is an old draft inside the same work** (a thread may not delete files).

Order: after duplicate-pairs.patch and workshop-early-signups, base feature/meh-4467-merge-train-41 at 088d453d3.
Apply: `git apply -3 --index order-message-table.patch`. Checked: applies without conflict on 088d453d3 plus those two patches as they stand now.

**Migration:** `20261226_1800_f2d6b9e4a1c7_meh4467_order_scope.py`, three columns, additions only. If another migration enters first, change its `down_revision`. Sapir approved the columns on a card, 26/12/2026 18:32 IL.
New env var: none. New dependency: none.

New routes: `PATCH /producers/me/staff/{staff_id}`, `PATCH /producers/me/order-destinations/{destination_id}`.

Message keys (he + en). Added: `dashboard.producer.orders.scope.{label,one_point,one_point_hint,deliveries,lost,lost_hint}`. Changed: `dashboard.producer.orders.destinations.intro`, `orders_guide.{more_staff_body,more_copy_title,more_copy_body,more_courier_body}`. Removed: none.

Lines only Sapir can add, in backend/pyproject.toml `[tool.mypy].files`. They don't block: each file carries the usual `guard-ok` line, and all eleven pass mypy by hand:
"app/services/order_scope.py", "app/services/product_order_facts.py", "app/services/product_order_business_text.py", "app/services/event_views.py", "app/services/event_writes.py", "app/services/experience_views.py", "app/services/experience_writes.py", "app/services/group_buy_views.py", "app/services/group_buy_writes.py", "app/services/group_buy_join_mails.py", "app/services/group_buy_state.py"

Conflicts to expect with patches that land beside it (tried one by one):
- rare-states and every-screen, `OrderWindowsCard.jsx`: both write a small `pointPlace` for «label, city». Keep one: `pickupPointName` in lib/producer-points.js (this patch), and let every-screen's city label go inside it.
- messages-after-action, `routers/saved_items.py`: imports only. Keep this patch's imports and add `SavedUndoIn` and `saved_moment`.
- messages-after-action, `.claude/rules/frontend.md`: not a file of this patch; it comes from duplicate-pairs.
- chips-on-every-list, map-assistant-button (first patch): files this patch does not touch.
- No conflict: assistant-checks, assistant-knowledge, block-customer-types, guard-rule-deletions, one-question-block, screens-one-owner-rules, unclear-repeated-wording.

Any patch that imports from `app.routers.events`, `experiences` or `group_buys` a helper that builds or saves: it now lives in `services/*_views.py` or `*_writes.py`.
Regenerate after joining: backend/openapi.json, docs/DB_SCHEMA.md, docs/CI_CATALOG.md.

Line for «מה חדש», approved (Sapir 26/12/2026 18:11 IL, cmsg_012An1cYf6zVpChkmTfa5HWaS5TybsuLwKoLbsH1dkHj24):
«יש לכם עובדים, שליח או כמה נקודות איסוף? עכשיו בוחרים לכל אחד אילו הזמנות הוא מקבל: הכול, נקודה אחת או רק משלוחים.»

Tested, on commit 6c9bba41b (everything but the last fixes): 258 server test files, 4,623 passed, 1 failed (docs/DB_SCHEMA.md was out of date), 1,176 skipped (random-request tests that run only on request). The doc was regenerated and its test passes.
After it came small fixes in producer_staff.py, producer_me_order_destinations.py, schemas/order_destinations.py, business_push.py, order_destination_outbox.py, and one type comment in group_buy_capacity.py. Then four shorter texts (he + en), and a fix that keeps an address's request to stop when its pickup point is deleted or it is removed (order_scope.py `forget_point`, order_destinations.py, producer_me_locations.py; all 21 pickup-point test files pass). Re-run for them: test_meh4467_order_scope, test_meh4424, test_meh4432, test_meh4650, test_producer_staff, test_meh4461_staff_hand_over, test_owner_mcp_group_buys, test_order_emails_one_family, the OpenAPI, privacy-column and DB_SCHEMA tests: all pass.
Site: the tests of the touched cards, the orders guide, the messages and the site-claims ledger pass; eslint clean. mypy clean, the eleven new files included.
All 127 repository guards pass on the final code; 2 warn: doc-freshness-guard and guardrail-shrink-guard (two test files the train itself deletes).
Body check: the failures that remain come from the whole train's difference from staging (two deleted test files, file sizes) and from `Screenshots:`, which needs the CI link of a real PR.
Not run: the production build, Playwright, VRT, the full site suite.


## page-links-shape
### page-links-shape
- For the version after 1.5.51. A small leftover of one-button-shape; goes in AFTER it (it lowers a count in its ActionShapeGuard list). No other order.
- What: «previous / next» under /producers use the shared outlined button (`buttonLook("outlined", "sm")`). They were square, with a 36px target on a phone, now 44px.
- Left on purpose: the town tiles (PopularCityChips) and the date tiles (EventsClient) are equal tiles in a grid; HubAlertHint is already a round outlined button, so rewriting it changes nothing a visitor sees, and it would lower the control count of ActionShapeGuard.
- Two files, no message keys. PaginationCounter and EmptyPageBusinesses pass. ActionShapeGuard was run with one-button-shape but without every-screen, which it needs first: its only failure there was a button of admin/outreach from the missing patch. Run it again once every-screen is in. Not looked at in a browser: the look is the shared button's own.
- Can be folded into the one-button-shape PR; no pr-body of its own.

## phone-desktop-same-scroll
### phone-desktop-same-scroll
- For the version after 1.5.51. Slot 2 (card rows and phone/desktop).
- A plain `git diff`, not a commit (the branch-base hook refuses a commit on the train): cut on feature/meh-4467-merge-train-41 at 0b0836aaf, `git apply 0001-phone-desktop-same-scroll.patch`, then commit with the pr-body summary.
- Message keys: none. No migration, no env var, no new dependency.
- Shared files: globals.css (top-bar focus rules, thin scrollbar), DiscoveryBar, FilterSheet, ListingHubTabs, ProducersClient, HomeProducersGrid, ProductSheet, EventsClient, GroupBuysClient, SmoothScrollProvider, RescueList, RescueRowPrice (two React keys). Specs 46, 69, 76 changed; 98, 99 new.
- Checked to apply cleanly on top of one-card-row.patch.
- Changes pixels: /, /producers, /events, /experiences, /group-buys, /rescue once scrolled; /rescue on a computer also has its two rows of controls in one, the open filter panel, the product window on a computer. VRT baselines for those need regenerating.
- docs/checks: 4 new rows and 4 marks. They name 0b0836aaf, the base the patch ran on.
- Tested locally against staging data: see the last lines. Not run: CI (no push, as agreed), real iPhone.
- Vitest, 54 related files: 820 passed. tsc: clean. Production build: passed. Repo guards: 127 passed before the review fixes, the touched ones again after.
- E2E against `next dev`: 46, 69-viewport, 76, 98, 99: 85 passed, 5 failed. Three (46, Back and nav link) come from a React message that only a dev server prints, and fail the same without the patch. Two (76, same filter choices): the test skipped the panel when «סינון» was drawn late. It now waits; rerun 8 of 9, the ninth hit the jump below.
- Specs 69-send-once (3 tests) and 93 fail locally with and without this patch.
- Found, not caused by this patch, fixed in next-train/chips-on-every-list: when a page's scripts take over 4 s (reveal-gate-inline.js), /producers shows its no-script search form and drops it once ready, so the filter row moves 56px down and back up. Measured 6 of 6 with and without the patch, scripts delayed by 6 s.

## rare-states
### rare-states (6th and last in the order)

Base: 0e421717f2 = merge-train-41 plus train3/unseen-states. If unseen-states is not in the base, apply it first.
No migration, no env var, no new route.


## receiving-required
Base: origin/staging at f16851a6. `git apply --index receiving-required.patch`. One plain diff.

The wording is approved (two cards, 26/12); the ids are on the `Copy approved:` line.
Also to fill when the PR opens: a link on the `Screenshots:` line (mobile-sheet.png and desktop-sheet.png here: all details missing, then only this one missing).

Message keys, he and en. New: dashboard.producer.draft.missing.receiving, error.api.approve_no_receiving, error.api.admin_create_no_receiving, error.api.receiving_required. Changed: auth.register.producer.success.next, step2_text of the join page, the chat's quick answer on how to register. None removed.
Migration: none. New env vars: none.

Same files as other patches: chat.py (assistant-knowledge, unclear-repeated-wording), pending_nudge.py (duplicate-pairs, unclear-repeated-wording), admin_producer_writes.py and producer_owner_update.py (duplicate-pairs), owner_assistant.py and OwnerAssistant.test.jsx (dashboard-search), server-constants.json (mcp-filters), test_meh997_e2e_journeys.py (order-message-table), DATA.md, STATE_MACHINES.md. Keep both sides. Not tried against them.

A test or seed in another patch that approves or publishes a business must now give it an answer (`by_arrangement: true` is the shortest), or the server returns 422 approve_no_receiving. make_producer in tests/conftest.py does it by default when images are given.

On a live page, a save or a deleted place that removes the last way returns 422 receiving_required (producer_approval.assert_still_says_how, called in the owner and admin page saves and in both locations routers). A patch that adds another save route for hours, delivery, stores or places must call the pair too.

Not run: flows 19, 22 and 40 (need the test site), the nightly form check (97), the full server and browser suites, WebKit. Step 2 on /join is longer, so its VRT baseline may change.


## required-mark-note
### required-mark-note

One patch, cut on staging 3cc2f904. Message keys: common.required_note and common.optional_suffix (he, en), both in lib/client-messages.js CORE_SUBTREES; settings.common.optional_suffix removed; one group_buys placeholder shortened. No migration.
In a conflict: keep the other change and re-add the <RequiredNote /> or <OptionalMark /> and its import.
Tests: related run 16,718 of 16,718 before the last small change (settings page reuses the mark, catalog text trimmed), then 146/146 in the touched guards and settings files. ts-check 0 errors. Repo guards: 2 failed (catalog size cap, copied string), both fixed and rerun alone. ESLint 0 errors and next build passed on the final patch.

Picture list (behind sign-in or in windows, not photographed): group-buy new form, event form, workshop form, product add and edit, order windows (confirm, decline), settings profile, and every other starred form except contact, recommend, register.


## rules-audit
### rules-audit (26/12, "Clean up old rules and skills")
Patch: 0001-rules-audit.patch, cut on origin/staging 3cc2f9049. PR text: pr-body.md.


## screens-one-owner-rules
Base (cut again 26/12, 18:35 IL): origin/staging at 3cc2f904 (train 41 merged), AFTER one-card-row and the final card-lines-level (18:28 IL). Apply with `git apply --index screens-one-owner-rules.patch` (plain diff; the branch check refuses a commit on a branch cut from the train). Commit message: commit-message.txt.
RatingCompactGuard.test.js now holds both decisions of 26/12: at 1-2 reviews the list and map cards say nothing, every other place says how many. Without card-lines-level this test fails.
Message keys: none. Migration: none. Central components: none. VRT: no baseline should change.

Shared files with other patches (checked 26/12, about 17:30 IL):
- every-screen: ExperienceDetailClient.jsx and DeliveryCard.jsx, different lines, applies cleanly.
- chips-on-every-list: RescueOfferPage.jsx, GroupBuyDetailClient.jsx, ExperienceDetailClient.jsx, group-buys.md, rescue-bags.md; tested on those files, applies cleanly after it.
- messages-after-action: GroupBuyCapacity.test.jsx, applies cleanly after it.
"Decide how site code should be written" works on the group-buy services: if the join rule moves, tests/fixtures/group_buy_join_cases.json still has to pass.
New file: frontend/lib/group-buy-join.js. `isGroupBuyLive` moved there from lib/seo.js; a new import of it from seo.js will fail.

Run on 26/12 against a throwaway local PostgreSQL 16: the whole of tests/test_meh3592_group_buy_capacity.py, 41 passed, the 12 new join cases among them.
Screens opened in a local production build with example data, in Chromium (390 and 1280) and in WebKitGTK 2.52.6, Safari's engine family (447 and 1280; its window does not go narrower). Same 16 screens in both, the three load failures and their «נסו שוב» included; no sideways scroll, no difference found. WebKitGTK is not an iPhone: touch and the iOS address bar were not checked.
Not run: Playwright specs, the full suites; CI runs them.
Tested: 181 related vitest files (2,513 tests) before the customers-list change, then 22 files (612 tests) that reach it; after the bag, delivery, admin and sold-out fixes 429 and 391 tests passed; type check 0 errors; ESLint 0 errors on the changed files; repo guards passed before the last change; one-owner-per-job caught a probe copy.
Build: `npm run build` passed (exit 0). The server was not reachable from this thread, so pages were built without live data.
check-body on this base also fails for other changes of the train (auth, he.json, deleted tests), not for this one.


## simplify-1551
### simplify-1551
Cut on feature/meh-4467-merge-train-41 at fdbd7fdf24. 35 files. Four are also in waiting patches (checked 26/12 19:20 IL): admin/emails/page.jsx in one-button-shape; billing_month.py, billing_notice.py and BillingStatementsAdmin.jsx in unclear-repeated-wording. This patch applies cleanly after each of them, tried on the shared files only. No message keys, no migration, no change to the API.
If a hunk does not apply, drop that file: each is independent, except these pairs:
- backend/app/services/billing_track.py + billing_notice.py
- frontend/lib/photo-coach.js + photo-rank.js; photo-coach-browser.js + photo-rank-browser.js
- frontend/components/DeliveryChecker.jsx + its test

Left on purpose: dead guards in sign-in screens (OwnerInviteClient, settings/page.jsx, VerifyEmailClient), and admin_delete_faq's own query (moving the ownership check out of SQL is not worth it).
Not covered: the 341 changed files that waiting patches touch, files with under 40 added lines, scripts/, tests, CSS, migrations, docs.

Run on 26/12, on the change itself: vitest, every test related to the changed files: 743 files, 9,260 passed. pytest, 518 files: 9,001 passed, 1,172 skipped, 22 failed; all 22 are the Hebrew spelling tests, which fail the same way without the change on a database with a C locale and pass (55 of 55) with it on a UTF-8 one. ruff, mypy, ESLint (0 errors), npm run build (server not reachable, no live data). Not run: Playwright, screenshots.
Commit: refactor: simplify code changed in 1.5.51, no behaviour change (MEH-4467)
Applies cleanly on origin/staging 3cc2f9049a too (checked 26/12 19:20 IL).

## simplify-rule
### simplify-rule
Cut on feature/meh-4467-merge-train-41 at fdbd7fdf24. Files: the skill and its symlink, skills-lock.json, .claude/skills-allowlist.json, one line in workflow.md's skills table, rule 51 in code-change.md (under its size cap, no cap raised).
rare-states.patch also edits .claude/rules/workflow.md; this patch applies cleanly after that part (checked 26/12 18:20 IL). If the SKILL.md text changes, recompute the hash: `bash .claude/scripts/compute-skill-hash.sh .agents/skills/simplify`.
The allowlist verdict is `review_needed`, as skills.md asks for a first commit.
Overlap: the agent .claude/agents/code-simplifier.md does the same reading and only suggests, at the end of a feature. With this skill it is no longer needed. It was not removed: that is Sapir's choice.
Commit: chore(skills): simplify changed code before each commit (MEH-4467)
Applies cleanly on origin/staging 3cc2f9049a too (checked 26/12 19:20 IL).

## staging-check-marks
Records only: three new files under docs/checks/marks. No conflict expected, no tests to run. Fold into any docs PR of the next train.

## unclear-repeated-wording
### unclear-repeated-wording (5th in the order)

Base: 0b0836aaf (merge-train-41). One patch: `git apply --3way unclear-repeated-wording.patch`. No migration, no env var, no new route.


## workshop-dates
### workshop-dates
- For the version after 1.5.51. Plain diff, cut on staging with one-card-row, phone-desktop-same-scroll, chips-on-every-list and mcp-filters applied. Goes in after chips-on-every-list and mcp-filters.
- The desktop top-bar work of "Remove duplicate route button on map" also sits on chips; if it edits EventsClient, keep both.
- No migration, env var, dependency or message key. Changes pixels only for a recurring workshop whose first date passed and that has coming dates.
- Files: frontend/lib/{event-date-filter.js, event-entry.js}, app/[locale]/{events/EventsClient.jsx, experiences/[id]/ExperienceDetailClient.jsx, favorites/savedItems.js}, backend/app/services/mcp_{activities,listing_args,output_docs}.py, docs/mcp-tool-fingerprints.json, tests/test_meh2109_mcp_activities.py, __tests__/{EventsDateChips.test.jsx, WorkshopDates.test.js}, tests/{fixtures/workshop_dates_cases.json, test_meh2109_workshop_dates.py}, docs/features/events.md.
- Not from this patch: on that stack always-loaded-rules-cap-guard fails frontend/components/CLAUDE.md by 4 bytes (one-card-row, chips).
- Tested on that stack: 1175 backend MCP tests + contract (289), 673 related vitest.
- Also not from this patch: lint:ratchet testing-library/no-node-access is 1 over the baseline on that stack (same count in every file of this patch before and after it).
- list-top-bar shares EventsClient.jsx, events.md and EventsDateChips.test.jsx: this patch applies cleanly after it (checked). Patch regenerated 17:45 UTC after a second review (a moved card was re-dated to an earlier session).

## workshop-early-signups
### workshop-early-signups (MEH-4801)

Cut on feature/meh-4467-merge-train-41 at 0b0836aaf. One patch: `git am 0001-*.patch`.
MEH-4799 (PR 7727) is already on staging through train 2; PR 7727 can be closed (not closed by this thread). This is the part that was waiting for it.

- Migration: none. New env var: none. New route: none.
- Files: backend/app/routers/experiences.py, services/content_publish.py, experience_interest.py (`_page_is_up` is now `page_is_up`), experience_sessions.py, registration_waitlist.py; frontend/components/RegistrationsList.jsx; docs DATA, STATE_MACHINES, features/experiences; tests/test_meh4801_workshop_undated_signups.py (new), ExperienceSessionsUi.test.jsx.
- Message keys added (he + en), none changed: `workshop_own_date_missing` (api errors), `undated_group` (sign-ups list).
- Adapted to the train: registration_waitlist.py was merged by hand with MEH-4800, and offers now stop for a business stopped under MEH-3180 (new test, fails without it).
- Regenerate after joining: docs/CI_CATALOG.md (one new test file).
- Checked on 0b0836aaf: 1,345 related backend tests in 4 parts (one failure, the date text in the refusal, fixed; that file and the sessions file re-run: 55 passed), 61 screen tests, ruff, mypy, eslint and the repo guards. Not run: the build, the full suites, a hand capture of the screen.
- Merges without conflict on the train's newer head 75de63a9f.
- Linear: MEH-4799 is still In Review; it closes once 1.5.51 is live. MEH-4801 closes with this patch.
