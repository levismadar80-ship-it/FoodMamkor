# Next version: the PR body lines of every joined patch

Working notes for the session that opens the PR of `feature/meh-4467-next-train`. This branch is never merged.

#### duplicate-pairs
Business types: no change for any of them; the same rules run from one place.
Fix proof: n/a, a refactor. `test_business_lookup_owner.py` fails when a new copy of the business lookup is written; `test_email_link_one_copy.py` and `OneOwnerSmallHelpers.test.jsx` hold what each copy did.
Siblings: the whole list was read, 85 of 85. Left apart: 30, reasons in the list.
Reuse: existing owners were extended (`producer_queries.py`, `tab-stops.js`, `send_stamp.py`, `email_link_token.py`); new site files only where no owner existed.
Skills: none run
Announced: n/a - nothing changes for users
#### one-card-row
Prevents: lint rule `structural/card-rail-owner` and spec 69 (rows measured at 1280, 1024, 768: one line, no card missing). The lint rule does not see a row that wraps (`md:flex-wrap`) or classes joined from variables; spec 69 sees those, on the pages it opens
Fix proof: by hand: the row check of spec 69, run on the live site's old code on 26/12, answered «other-businesses: 4 cards on 2 lines» and passes on this code; the lint rule reports the old class strings in its own test
Siblings: the lint rule over app and components, before its two marked exceptions: two hits left, HomeCategoryGrid (seven tiles, seven columns) and ProducerStrip (a grid by choice); found 5 rows, fixed 5; not seen in a browser: the holiday shelf (no holiday now) and «להזמין שוב» (needs sign-in)
Reuse: hooks/useScrollAffordance.js (arrows), ProducerCard, RecipeCard; ChipScrollRow is for chips and ProducerStrip for a grid of small cards
New tests: CardRail.test.jsx, a new component no file covers — a card left out or a row that loses its arrow
Skills: arrange, critique, web-design-guidelines, screenshot-review, polish, business-type-check (used as checklists; no separate critique report)
Business types: T1–T10: nothing to fill in; types with no photo gain the most, types with no recipes or events show no such row, as before
Reviewer: Sonnet, one fresh pass; 5 findings: a source-text test, a prop that did nothing, a prefixed class the lint rule missed and a stale header are fixed; `seen > 0` in spec 69 stays, because which rows exist depends on the data
Real data: n/a — layout only; measured on the site's public businesses with made-up events and recipes
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (the PR screenshots job of this PR; local pictures were read by hand: project-files audits/card-rows)
Announced: n/a — nothing new to use
Privacy: no change
Terms: unchanged
Cookies: no change
Guides: no guide says this
Outreach: no change needed
#### one-question-block
Reuse: `components/FaqRow.jsx` and `FaqList`; the local pill disclosure is deleted. New `AssistantQuestions.jsx` replaces three copies of the same list; `site-chat-prompts.js` is the one table of questions by page
New tests: `SiteChatPrompts.test.js`: three questions per page, words present in what the site layout ships, each one answered by the assistant's knowledge. Everything else extends existing files
Skills: arrange, screenshot-review, hebrew-content-writer, clarify
Cold read: the nine suggested questions, by a reader without context: all understood. «יש משלוחים?» and «איך מזמינים?» do not say whose; the answer does
Business types: T1–T10: nothing to fill in; checked with one answer, many, WhatsApp questions, assistant only and neither
Reviewer: Fable checked the design before the build; its must-fix points are in, except the green row, which Sapir turned down on 26/12. Rule-5a code review by a second agent on 26/12, in two parts (the questions, then the search): findings fixed, among them a typed question that waited when the window was already open. Left: OwnerAssistantPanel draws its suggestions its own way (dashboard, not touched)
Self-check: opened every state on 390, 768 and 1440 on a local build; list below
FAQ: n/a, no site FAQ describes this section's look
Real data: the live site's 34 businesses, 26/12: 19 have an answer on the page (18 exactly one), 26 have assistant questions, 15 both, 4 neither, none has a WhatsApp question today
Screenshots: project-files business-questions-one-box (built-phone-2.png, built-desktop-2.png, assistant-by-page.png, question-in-search.png, question-in-search-desktop.png)
Announced: n/a, a better way into a tool that exists
Privacy: no change: what a visitor typed goes to the assistant only on their tap, and the window says it goes to Anthropic; it is not counted
Terms: unchanged
Cookies: no change
Guides: no guide says this
Outreach: no change needed
Remaining: the card's other site work; this change is complete
#### header-overlap
Fix proof: by hand, with the class put back: the new signed-out test goes red at 768 («חיפוש בעסק / שאלו את עוזרת ה-AI»); with the fix 6 of 6 pass. Signed in did not overlap before either (14px apart), so that test only guards
Prevents: e2e/flows/02-search-producer «business page: no header control covers another», at 768, 820, 900 and 1024, signed in and out
Siblings: one of a kind, only a business page adds this button from md up; /about measured, no overlap
New tests: none, two cases in an existing file
Skills: screenshot-review
Reviewer: rule-5a review by a second agent on 26/12: no blocker; it asked that the test also require a search field wide enough to use, added
Business types: n/a, the site's header only
Announced: n/a, a fix
Big sites: n/a, a covered button is a fault, not a design choice
Real data: n/a, layout only
Remaining: the card's other site work; this change is complete
#### map-assistant-button
Skills: screenshot-review; critique, polish, web-design-guidelines not run — the existing button is shown on two more pages, no new look
Reuse: AssistantButton; `assistantInHeaderOnly` replaces `isMap` and the /favorites check in ChatWidgetLazy
New tests: cases in the existing `Header.test.jsx` and `AssistantEntries.test.jsx`, no new file; two `map-01.spec.ts` cases now check the floating button by test id and that the header's is there
Fix proof: PROVEN at 479e95bcb - 1 test(s) fail without the fix: the map and the favourites, with no corner button, keep the assistant's button on a computer. The focus case was seen failing on the old ChatWidget.jsx by hand. The zoom size was measured, no test.
Prevents: the corner button and the header button read one list, so a page cannot lose both
Siblings: pages without the corner button are /map, /favorites, a business page (has its button) and the dashboard and admin (site chat off on purpose); found 2, fixed 2, left 0
Real data: n/a — no business data is read
Business types: n/a — the same for every type
Privacy: no change
Terms: unchanged
Announced: n/a — an existing feature on two more pages
Self-check: 768, 820, 1024, 1440, signed in and out: no header control covers another, no sideways scroll. Chromium only.
Reviewer: none — small fix, automatic checks only (Sapir, 25/12/2026 00:33)
#### map-route-once
Skills: screenshot-review; critique, polish, web-design-guidelines not run — the phone's existing row is reused, no new look
Reuse: MapPickedCardPanel only groups MapPickedCardExtras, MapPickupPointPanel, VisitRouteTile and MapRescueRow, moved out of MobileSheetSelectedCard; VisitRouteRow is deleted
New tests: cases in the existing `VisitRoute.test.jsx`, no new file; `map-back-restore.spec.ts` looks for the X inside the phone shell, because the hidden computer list now has one too
Fix proof: PROVEN at 263cb1ded - 6 test(s) fail without the fix: which business can be a stop the list passes the tapped pin on
Prevents: both screens render one component, and a new case in `VisitRoute.test.jsx` compares the text of the two action rows; two more hold no actions in the phone's list and no ring on a picked card
Siblings: `hoveredProducerId === \w+\.id \?` hit the old bug in frontend/app/[locale]/map/components/MapCardList.jsx; found 1, fixed 1, left 0. The bag row (`MapRescueRow`) is also in both the picked card and the list; left, it is an offer with a price and shows only for a business with a bag today.
Real data: n/a — layout only, no business data is read or computed
Business types: n/a — the same for every type
Privacy: no change
Terms: unchanged
Announced: n/a — nothing new to meet
Self-check: phone (Pixel 5) with the list down and up, and desktop 1440, on a local production build of the merge-train-41 base with fixture businesses; read by eye and measured. Chromium only.
Reviewer: none — small fix, automatic checks only (Sapir, 25/12/2026 00:33)
Remaining: count the route button's use a month after release (visit-route-map)
#### phone-desktop-same-scroll
Fix proof: by hand, with the source changes stashed: 98 fails 3 of 3 (the new page rests at 3,000 to 4,200px), 99 fails on /, /producers, /events, /experiences and /group-buys rows that lost their controls; both pass with the change (98 9/9, 99 25/25).
Prevents: e2e/flows/99-controls-stay-while-scrolling (every discovery page at 390, 768, 1024, 1280, read after a scroll) and e2e/flows/98-glide-gives-way
Siblings: looked at every element with `sticky` or `fixed` in frontend/app and frontend/components. Fixed the six list pages. Left as they are, on purpose: the group-buy detail (bar below lg, sticky side card from lg), the pricing bar (pinned at every width already), the admin edit tabs (they wrap on a phone, so they scroll away), the breadcrumb (desktop only, Sapir 15/12).
Reuse: `DiscoveryBar`, `discovery-chip.js` (the pinned classes live there once), `data-top-bar`, `scrollBehavior()`
New tests: 98 and 99: 69 and 76 compare what a phone and a computer have with the page at its top, so both stayed green while the bar scrolled away.
Skills: screenshot-review. web-design-guidelines, critique, polish: not run, no new design; the existing bars and panel keep their look
Reviewer: Sonnet ×1 pass (fresh subagent). 3 findings, all fixed: /rescue still lost its controls on a computer; spec 46 looked at a box that no longer draws; spec 99 skipped a control that never arrived
Business types: n/a, lists and navigation only
Announced: n/a, a fix of existing behaviour
Screenshots: project-files next-train/phone-desktop-same-scroll/evidence
Real data: read on the test site's own businesses, events and workshops through a local build; /rescue with 14 sample bags
Self-check: opened the 390 and 1280 captures of home, /producers, /events, /rescue and the open «סינון»; controls visible, no sideways scroll
Remaining: the 56px jump on /producers when scripts take over 4 s to start is fixed in the PR that follows (chips-on-every-list)
#### map-city-row
Skills: screenshot-review; critique, polish, web-design-guidelines not run — the other lists' row is reused, no new look
Reuse: both; no new component
New tests: a case in `FilterChipsBarSingleRow.test.jsx` and a one-line check in `map-01.spec.ts`, no new file
Fix proof: by hand, the new vitest case fails on the old FilterChipsBar.jsx and passes on the new one (no commit to run fix-proof on)
Prevents: map-01.spec.ts measures that the city and «סינון» are on one line
Siblings: the other five list pages already have the city in the row; found 1 (/map, computer and tablet), fixed 1, left 0
Real data: n/a — layout only
Business types: n/a — the same for every type
Privacy: no change
Terms: unchanged
Announced: n/a — nothing new to meet
Self-check: 768, 1024, 1280, 1440, with the three list widths, with no city and with a long city plus delivery; no sideways scroll. Chromium only.
Reviewer: none — small fix, automatic checks only (Sapir, 25/12/2026 00:33)
#### dashboard-search
Skills: critique, hebrew-content-writer, clarify, screenshot-review, web-design-guidelines, polish, business-type-check
Reuse: `useMobileDiscoveryToolbar` scopedSearch, `HeaderSearchSheet`, `dashboardGuideRows`, `openOwnerAssistant`, `Dialog`
New tests: a walk over every dashboard route for the header label; every guide and account row found by its own name in both languages; draft handed to the assistant unsent; the guides per gap and per tool; an opened guide leaves the list; an empty search counted once and without the words; `read_guide` and its data in sync; each guide holds the facts the weekly questions look for; a self-test for the row check
Business types: T1–T10 walked; no gap found, the search lists tools by what is live and «הזמנות» only while it is shown; a workshop host with no products is not recommended guides on pricing, orders or payment
Cold read: Sonnet, 27 strings; «לא מצאנו תוצאות.» and «זמינה בכל שעה» changed after it
Announced: pending, a «מה חדש» line for the next version (wording in MERGE-NOTES.md)
Copy approved: generic interface wording, under Sapir's rule of 09/12/2026 (common wording needs no approval); «מה תרצו לעשות?» and «צרו קשר» are the existing texts
Self-check: every screen viewed at 390 and 1440, «צרו קשר» also at 320 and with text at 200%
Guides: texts unchanged; the assistant now reads them
FAQ: n/a — the FAQ does not describe the dashboard search
Outreach: n/a — not mentioned there
Real data: n/a — no business text is read or changed
Guardrail change: two lines added to `brand-lexicon-baseline.txt` for «אימייל», a word an owner may type in the search; it is never shown
Privacy: one new event, `owner_search_no_result` (cookie consent only; the screen, never the words); browser storage `mehamakor.guides_read` keeps the addresses of opened guides, nothing about who, never sent; listed in docs/SYSTEM_MAP.md
Terms: unchanged
Reviewer: Sonnet, one pass over the diff; two real findings fixed with tests (a card result on «עריכה» itself opened nothing; words sent to an already open assistant were lost). Left: while sign-in loads, order staff see the owner's label for a moment
Screenshots: /mnt/project-files/owner-search-help/ (390 and 1440, before and after)
Remaining: the 21 questions have not run against the real model yet (they need staging); the design check's two notes are in; the payment page is not in the search, because nothing links to it before a billing notice is sent
#### messages-after-action
Skills: hebrew-content-writer, clarify, screenshot-review
Reuse: `showToast` action, `UNDO_MS`, `useAskFirst`, `favorite-save.js`; three hand-made copies of the heart message became one
New tests: `RemovalUndo.test.jsx` (34 cases) and `test_meh3135_unsave_undo.py` (10)
Siblings: looked at 1784 of 1784 frontend files, found 15, fixed 15, left 0, not seen: emails and messages the server writes. 28 other removals were judged right as they are, each with its reason in `scripts/checks/lib/undo_and_way.mjs`
Fix proof: PROVEN at f6b9fad5d - 37 test(s) fail without the fix
Reviewer: Sonnet, one pass on the undo code (privacy, data, races). Three findings fixed with tests: a tap during «ביטול» lost the update settings and counted twice, a failed group undo had no retry, a made-up year gave a 500. Left: a guest who signs in during the 8 seconds and then presses «ביטול» gets the business back in the browser's guest list
Cold read: Sonnet, the new strings, nothing unclear; «יציאה מהרשימה» came after it, a shorter form of the existing «יציאה מרשימת ההמתנה» so the button stays on one line
Copy approved: generic interface wording, under the 9/12 generic-copy rule
Business types: n/a — no new field or rule; the two owner screens (product group, opening date) put back whatever value was there
Announced: n/a — a fix of existing messages
Privacy: a removal answers its own user with that user's own update settings, push subscription included, kept only in the open page; nothing new is stored. WhatsApp updates return only while the account has a phone
Terms: unchanged
Guardrail change: one check added, none loosened
Guides: n/a — no guide describes these messages
FAQ: n/a — not mentioned there
Real data: n/a — no business text is read or changed
Outreach: n/a — no outreach text describes this
Self-check: every state below driven in a browser against a local server with demo data, phone 390 and desktop 1280
Screenshots: /mnt/project-files/next-train/messages-after-action/shots/ (a link is needed when the PR opens)
Prevents: `undo-and-way-guard.sh`
Security review: the Sonnet pass asked about another person's data, alerts without consent, a planted push address and leaks to logs; nothing found
Remaining: one look at the live site after the release
#### workshop-early-signups
Fix proof: PROVEN at f08a78cc8 - 1 test(s) fail without the fix: RegistrationsList — grouped per date many dates → one group each in date order, undated rows last under «בלי תאריך»; with the backend change taken out by hand, 11 tests of `test_meh4801_workshop_undated_signups.py` fail and 8 do not start
Prevents: `tests/test_meh4801_workshop_undated_signups.py` holds both rules from the API: places still taken after dates are added, and every edit that opens a place offers it.
Reuse: `offer_places`, `send_waitlist_offer`, `experience_sessions.scope` / `public_list`, `registered_counts`; no new file.
Skills: hebrew-content-writer, clarify, business-type-check, security-review not run — read by hand against its list, mehamakor-dod (related tests and guards ran locally; the full suites are left to CI)
Cold read: Sonnet subagent that did not write the copy, the owner's sign-up list and the form error, 2 strings, 2 fixed (the heading did not say why there is no date; the error did not say nothing was saved)
Business types: T1–T10 walked; T8 (workshop host) and farm tours (T1/T2/T6) are the ones it serves; workshops with sign-up on WhatsApp have no waitlist and are untouched; T10 hosts no workshops
Privacy: no new personal data and no new recipient: the waiting visitor gets the one «התפנה מקום» email she asked for when she joined the list, at most once
Copy approved: approved under the 09/12 generic-copy rule (a heading, an error), after the Hebrew skills and a cold read
Security review: no findings, read by hand (no new route or table; the same owner and admin checks run first; an offer goes only to an address already on that waiting list, never to the caller)
Guides: n/a — the guides do not describe adding dates after sign-ups
Terms: no change — the terms do not describe it
Announced: n/a — a fix inside existing screens
Big sites: n/a — a bug fix that restores what the waiting list promises («אם יתפנה מקום, נשלח מייל»)
Real data: n/a — production lists 0 workshops (24/12)
Screenshots: https://github.com/levismadar80-ship-it/foodmamkor/actions (the `PR screenshots` job of this PR)
Self-check: one heading, read in its component test (0, one and many groups); no screen was captured by hand
Reviewer: Sonnet, one fresh pass over this PR and #7727, 10 findings. Fixed with a test each: the two-step save that lost the day, an old offer that swallowed a new place, a later edit that put early sign-ups on a full date, an offer for a business that is not on the site, a test that passed for the wrong reason; the field that kept an old number (in #7727). Left, on purpose:
#### guard-rule-deletions
Skills: none fit — repo guards and tests; no page, copy or user data
Reuse: `guardrail_shrink.py` readers and `verdict_in`
Reviewer: Sonnet ×1 pass (fresh subagent). 5 findings, fixed: an objection shown as an OK in the report, rules that left in silence, false alarms on a renamed or reworded rule, natural forms of the approval refused, two docs. Replacing a rule with other text stays open and is written down
Fix proof: UNMEASURED at e788d096b - no existing product file changed; by hand, the reviewer's inputs passed or failed wrongly before the fix and are self-test cases now
Prevents: 20 new self-test cases in guardrail-shrink-guard.sh, 4 new tests in tests/test_meh4467_model_approval.py
Siblings: every list a guard or the send gate reads for rules was looked at (rules files, RETIRED.txt, banned phrases, rules caps); not seen: baseline files, which the reviewer reads
Announced: n/a — internal checks
Remaining: none
#### rare-states
Reuse: InlineMessage, api_error_detail, order_places.expand_to_points (unchanged), oauth_verifiers; new: email_taken_error in signup_race.py, one answer for the three sign-in routes
Business types: T1–T10 walked: hours card changes only for a business with a pickup point or a stand (farm, market, bakery); T7 and T8 see nothing new; a business with no order hours sees nothing new
Self-check: 550 backend tests around sign-in, tokens and registrations, 169 vitest tests of the touched screens, tsc and eslint with no errors, a production build, all 127 repository guards (4 failed on the first run, fixed, and those 4 pass)
Real data: n/a — checked on a local copy with seeded businesses, as a visitor, a customer and an owner; the sign-in answers were made by changing the API's reply in the browser, and are covered end to end by backend tests
Reviewer: fresh Opus review of the sign-in, waitlist and hours code, 8 findings, 7 fixed, 1 answered (the spot page does not know the spot was taken, so the text says what to do then)
Fable: not needed — Opus reviewed the sign-in change
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (taken from a local build at 390 and 1280 and read by hand)
Announced: n/a — repairs, nothing new to use
FAQ: no question says this
Guides: the order guide already says pickup hours apply to every pickup point
Copy approved: generic interface wording
Cold read: fresh subagent, 6 new strings in 4 screens, 5 found, 5 reworded; the lines were then shortened to 14 words
Privacy: n/a — no change in what is collected
Terms: n/a — no change in rules or prices
Cookies: n/a — none added
Outreach: n/a — the outreach text does not describe these screens
Big sites: n/a — repairs of rare states
Prevents: a test per fix; a new sign-in route has one function to answer from
Fix proof: PROVEN at e4d3afec9 - 16 test(s) fail without the fix: cancel page MEH-4467 a spot was already offered
Siblings: looked at 18 of 23 screens (states after an action included), found 6, fixed 6, left 0, not seen: an ownership code that expired, windows and rows that fail or load slowly, and English, dark, offline and a long name on every screen. All three sign-in routes, both providers, both waitlists (group buys offer again, so their text is true)
Skills: screenshot-review, clarify, hebrew-content-writer, business-type-check
Remaining: the states still unchecked in docs/checks
#### unclear-repeated-wording
Fix proof: by hand, in a worktree with the product files as before and the new tests: 9 tests fail in BusinessInfo, BusinessTwinFacts and CopyVariantsGuard, and pass with the fix; the rendered check reports «3 יישובים» on /ruach-hasadeh at 1280 on the old code and nothing on the new
Prevents: frontend/e2e/flows/68-repeated-copy.spec.ts (repeatedFactChecks, 6 pages on a phone and a desktop), CopyVariantsGuard.test.js, two rows in scripts/checks/retired-wording.tsv
Siblings: looked at 136 of 139 pages at 390 and 1280, and 777 texts read by a non-author; found the delivery row and about 70 texts, fixed them, left owner and admin prose with «העסק שלכם»; second round: 768 and 1024 on 144 pages, 1,467 opened windows, bag pages with example bags in 6 states, all English and email texts; about 20 email lines and 91 English texts fixed. Also 10 email wordings about money, consent and accounts, approved by Sapir (table in the report); amounts, dates and conditions in the code are unchanged. The same sentences on the billing screen and the order-address
Guardrail change: none smaller. help-length-baseline.txt: 6 fixed lines out, the order-address privacy line re-accepted in its new words (privacy stays visible). messages-hygiene-baseline.txt has more duplicate values, because wording that was in two forms is now one
New tests: FieldAction.test.jsx (new shared field) and PriceFieldCurrencyGuard.test.js (reads all of he.json and en.json; no existing guard looks at field names); 13 changed texts left site-claims/unbacked.txt and are backed in ledger-business-word.js
Reuse: InfoDisclosureRow (one new prop, closedSummary), infoRowSummary, DELIVERY_DAYS, screenChecks, ui/Input startAdornment (now also in compact fields), ui/Button and ui/IconButton; one new component, ui/FieldAction.jsx, because two places need the same field
Skills: hebrew-content-writer, clarify, israeli-privacy-shield, israeli-billing-receipts
Self-check: after the shared field and ₪: 2,527 vitest tests in 222 related and guard files (one fails, the same EnglishSentenceCase), tsc, eslint, all repository guards. Before that: 11,048 vitest tests in the 840 files that read the texts or these rows (one fails, EnglishSentenceCase «legal pages by their titles», and it fails on merge-train-41 without this change too), tsc, eslint, all 127 repository guards; the full 22,294 ran earlier, while texts were still changing. A production build before the last text and delivery-day edits, Playwright self-tests and the public pages of spec 68 o
Real data: the rows were looked at on two businesses of the test site, one with a list of three towns and nine pickup points, one that delivers to the whole country
Screenshots: project files, audits/repeated-unclear-wording-2026-12-26 (390 and 1280; the newsletter form also looked at on a local dev server at 320, 390, 768 and 1280, dark, and English; the search window at 390 and 1280; the price field on the component gallery in Hebrew and English, not on the signed-in dashboard screens); the link is the PR screenshots comment once CI runs
Guides: n/a, no guide names a changed button
Terms: n/a, nothing a rule describes changed
Outreach: n/a
Reviewer: fresh Sonnet review of the whole diff, 8 findings, 7 fixed; left: a product name and its description that say the same number inside one card are reported by the new check, as a real repeat
Business types: T1-T10: the rows change for whoever delivers or has pickup points; a business with neither sees nothing new
Announced: n/a, repairs
FAQ: two questions about not picking up an order are now told apart
Copy approved: the newsletter texts by Sapir on a card, 26/12 16:04 UTC, the form's look (version 2) on a card, 26/12 16:16 UTC, and the button inside the field at Sapir's request, 16:24 UTC; the same field in the search window and ₪ inside price fields follow Sapir's requests of 16:25 and 16:30 UTC to adopt it elsewhere, without a yes on each name (only «(₪)» and «בשקלים» were removed, «הצגת תוצאות» became «חיפוש»); the 10 email wordings on a card, 26/12 16:07 UTC; the rest approved under the 9/12 generic-copy rule. Some of these strings were approved word for
Cold read: fresh Sonnet subagent, 492 customer and 285 owner texts plus the changed lines
Privacy: the collection line is shorter; sender, purpose, the word advertising, the way out and the link to the policy stay, and the confirmation email keeps the full text. Checked against the law's text, not by a lawyer.
#### chips-on-every-list
Fix proof: the new checks against a build without this patch: 99 fails on /events and /group-buys at 390 and on /group-buys at 768, 1024 and 1280; 48 fails on /events; 61 «scripts slower than the gate» fails on both projects. With the patch all pass. The jump by hand, scripts delayed 6 s: 6 of 6 loads moved before, 0 of 6 after.
Prevents: e2e/flows/99 (the kinds are on the page at every width, stay after a scroll, and the row lines up with the tabs), e2e/flows/61 (slow scripts, and scripts that never arrive), discovery-bar-guard (a component that is sticky at some widths only, outside the two shared files)
Siblings: every element with `sticky` or `fixed` at some widths only in frontend/app and frontend/components. Five side columns moved to the shared constant. Left on purpose, each named in the guard with its reason: the month beside the calendar, the consent page buttons, the admin edit tabs, the business page contact card, the feature list of /join
Reuse: `DiscoveryBar`, `ChipScrollRow`, `DiscoveryEntryRow`, `LocationModal`, `FILTER_TRIGGER_CLASS`, `CATEGORY_ICON`
New tests: none in a new file; the cases are added to 99, 61 and the unit files of these pages
Skills: normalize, screenshot-review. web-design-guidelines, critique, polish: not run, the row is home's own and its look was approved
Reviewer: Sonnet ×1 pass (fresh subagent). Fixed: no way back to «פתוחות להצטרפות» when no group is open; no row for bags of one kind beside bags of no kind; a picked kind that was not named after a new location; leftover message keys; the guard missed four ways to write the class. Left: see Remaining
Business types: n/a, public lists only
Announced: n/a, the filters that were there, in one place
Screenshots: project-files next-train/chips-on-every-list/evidence
Real data: a local build reading the test site; /rescue with sample bags, because the test site had none for today
Self-check: opened every capture above
Remaining: when a request on /producers never ends, the search form for a page without scripts waits with it (before: it showed after 4 s)
#### assistant-knowledge
Reuse: `search_service.search_result`, `mcp_activities`; the FAQ file follows `chat_business_features.json`
New tests: `tests/test_meh4467_chat_search_tools.py`, `ChatFaqSync.test.js`; cases in `ChatSiteLinks.test.jsx`; six questions in `scripts/ai_golden/cases.json`
Reviewer: rule-5a by a second agent on Sonnet, 26/12: ten findings. Fixed: lookups blocked for every question on a business page, full or closed group buys offered, one link for two workshops with one name, words sent to Google, extra paid calls, a missing allergy note, the site's notes inside the untrusted block. Not a fault: a business on a break is already left out of text search
Privacy: words go to Anthropic only, as the window says
Real data: n/a, tests use made-up businesses
Business types: n/a, nothing for an owner to fill in
Terms: unchanged
Announced: n/a, the assistant exists
#### assistant-checks
Fix proof: without map-assistant-button the new spec fails on /map and /favorites at 820 and 1280 (4 of 30); with it, those 4 pass. The other 26 pass either way
Reuse: `scripts/ai_golden/run.py`, `_assistant.ts`
New tests: the spec; `touched.sh --self-test`, which runs in the workflow
Reviewer: none for this part, checks only
#### order-message-table
Migration: `f2d6b9e4a1c7`, three new columns, additions only (`producer_staff.orders_scope`, `producer_staff.pickup_location_id`, `producer_order_destinations.orders_scope`). No env var, no dependency.
Reuse: the destinations card, the staff card, `ui/Select`, `producer_points`, `offer_supply`, the email outbox and `one_owner_per_job.mjs` were extended; `order_scope.py` and `lib/order-scope.js` are new because no place owned «which orders does this person handle» (code index: scope, branch, staff orders)
New tests: `test_meh4467_order_scope.py`, no file covers staff, addresses, alerts and pickup codes together; it catches a branch worker opening another branch's order. `test_group_buy_state.py`: a status move the table does not allow
Skills: hebrew-content-writer, clarify, israeli-privacy-shield, business-type-check, screenshot-review; not run: critique, polish, web-design-guidelines — one existing select added to two existing cards
Business types: T1-T10 walked. T1, T3 and T9 with several pickup points choose a point; anyone who also delivers can choose deliveries only; T2, T4, T5 and T7 with one place and no delivery see no new field; T6 with deliveries only sees none; T8 and T10 without orders see none. Left on purpose: orders collected at the business's own address are not a group of their own
Privacy: israeli-privacy-shield. Collection: nothing new about people, only which orders a helper gets. Movement: less leaves, a helper can now be limited to the orders they handle. Control: the owner changes or removes it at any time and it applies at once, also to a copy already waiting. The privacy page already says invited staff see order details
Terms: n/a — no change in rules or prices
Cookies: n/a — none added
Guides: the orders guide says how to choose a branch or deliveries for staff, copies and couriers
Outreach: n/a — the outreach text does not describe these screens
FAQ: no question says this
Announced: the orders guide and the two cards; the approved line for «מה חדש» is in MERGE-NOTES.md
Copy approved: the guide sentences and the «מה חדש» line by Sapir 26/12/2026 18:11 IL, cmsg_012An1cYf6zVpChkmTfa5HWaS5TybsuLwKoLbsH1dkHj24; labels are generic interface wording
Cold read: fresh Sonnet subagent, 2 screens and the guide section, about 25 strings, 9 reworded, all 4 last ones read again and clear
Reviewer: one Opus access review (staff, addresses, alerts, codes): no route lets a limited person read or act on another branch's order; 3 defects found and fixed (a copy already waiting, a person removed mid-send, an empty change)
Fable: not needed — Opus settled the access questions
Screenshots: the CI job's artifact link goes here once the PR exists; taken by hand at 390 and 1280, in order-message-table/screens of the project files
Self-check: server tests around orders, staff, addresses, events, workshops, group buys and emails; screen tests of the touched cards; tsc, eslint, ruff, mypy; the repository guards
Real data: n/a — checked with stubbed answers and server tests; not tried on staging before the merge
Siblings: every place that lists, alerts, sends or acts on orders was read; the bag list of the day was found unfiltered and fixed
Remaining: the backup recipient's screen, in «Add missing screens for existing features»
#### every-screen
Reuse: ListLoadError, ButtonSpinner, showToast, useKeptDraft, useAdminAction.isBusy, useCityLabel, optional-chunk's isChunkLoadError; new: windowChunk in components/ui/window-chunk.jsx, one way to load a window's code; `own-direction` in globals.css
Business types: T1–T10 walked: only the way existing screens show a failure, a wait or a long name changed; no field, rule or text of an offer changed for any type
Self-check: 4,720 vitest tests of the touched screens, 73 browser tests of cut words and English names, tsc and eslint with no errors, two production builds, all 127 repository guards
Real data: n/a — checked on a local copy with seeded businesses, as a visitor, a customer, an owner and an admin; failures and waits were made by cutting or holding the browser's requests
Reviewer: n/a — no money, sign-in, privacy or data rule changed; checked by tests and by eye on every changed screen
Fable: not needed — no money, sign-in or data change
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (taken from a local build at 390 and 1280 and read by hand)
Announced: n/a — repairs, nothing new to use
FAQ: no question says this
Guides: no guide describes these states
Copy approved: generic interface wording
Cold read: one new line, «לא הצלחנו לטעון את המועדים», built like the site's other load errors
Privacy: n/a — a report's text is kept in the same browser until it is sent, as other forms already do
Terms: n/a — no change in rules or prices
Cookies: n/a — none added
Outreach: n/a — the outreach text does not describe these screens
Big sites: n/a — repairs of failure states
Prevents: CutNameKeepsItsStart, WindowChunk, FailedReadIsSaid, a busy sign for every admin action (useAdminAction.test), and flows/98 for the English dashboard, which caught two more places the day it was written
Fix proof: PROVEN at dbb2e1d7d - 24 test(s) fail without the fix: the request and a 409 a 409 shows the server's message and reloads the list
Siblings: looked at 161 of 161 screens (states after an action included), found 57, fixed 55, left 2: product pickers that hide when their read fails, and the workshop code check, which is only a hint, not seen: a real iPhone and Safari. By class: code by phone 3, hidden failed reads 7, windows whose code can be lost 11, presses with no sign 7, names cut at the start 22, long names that broke a screen 5; Hebrew names on English pages are not counted
Skills: screenshot-review, clarify, hebrew-content-writer
New tests: CutNameKeepsItsStart, FailedReadIsSaid, NewCodeEmptiesTheBox, WindowChunk, flows/98-owner-dashboard-in-english
Remaining: normalize and extract on the admin, customer, billing and rescue screens
#### one-button-shape
Reuse: Button, buttonLook, ActionRow, Pagination, tap-area; new: components/admin/AdminEmpty.jsx, the empty box ten admin lists drew by hand
Business types: T1–T10 walked: only the look and width of existing controls changed; no field, rule or text of an offer changed for any type
Self-check: about 12,000 vitest tests, 49 browser tests, tsc and eslint with no errors, a production build, all 127 repository guards
Real data: n/a — checked on a local copy with seeded businesses, as a customer, an owner and an admin
Reviewer: n/a — no money, sign-in, privacy or data rule changed; checked by tests and by eye
Fable: not needed — no money, sign-in or data change
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (taken from a local build at 390, 640, 768 and 1280 and read by hand)
Announced: n/a — repairs, nothing new to use
FAQ: no question says this
Guides: no guide describes the shape of these buttons
Copy approved: n/a — no new wording
Cold read: n/a — no new Hebrew
Privacy: n/a — nothing collected
Terms: n/a — no change in rules or prices
Cookies: n/a — none added
Outreach: n/a — the outreach text does not describe these screens
Big sites: n/a — an existing rule of ours applied everywhere
Prevents: ActionShapeGuard now reads links and pressables and fails for a new square button, AdminEmptyGuard, and flows/98 measures the row of tabs at six widths in both languages
Fix proof: PROVEN at 16a2a3b40 - 8 test(s) fail without the fix: MEH-3058 — actions are pills on every element no new quiet square button (MEH-4467)
Siblings: looked at 161 of 161 screens (as they open, at 13 widths and in two languages), found 57, fixed 40, left 17: tiles, full rows, page-number cells and the discovery pages, which another task covers; not seen: a real iPhone and Safari
Skills: normalize, extract, screenshot-review
New tests: AdminEmptyGuard
Remaining: the discovery pages, in their own change
#### card-lines-level
Reuse: the subgrid rule that home and /producers already had, widened to every card grid; no new component
Business types: T1–T10 walked: a card with no photo, no rating, no town or no order line still lines up with its neighbour
Self-check: related tests 10,130 run: 10,127 passed at once; two needed `delivers: true` in their example business and pass now; BillingReceiptDetails (focus, not touched here) failed once and then passed 3 of 3 alone, cause not found. Browser: specs 44, 45 and home-03 42 passed, 2 skipped, on a local build of the final code. tsc, eslint, knip and every guard in scripts/checks clean
Reviewer: fresh Sonnet review of the alignment part, 5 findings and a note, 5 fixed; the shorter card was reviewed as a design by Fable, its code by tests only
Fable: checked the proposal and picked the description line, at Sapir's request; its three changes are in
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (taken from a local build at 390 and 1280 and read by hand)
Announced: n/a — a tidier card, nothing new to use
FAQ: no question says this
Guides: no guide describes the lines of a card
Copy approved: no new text, two keys removed (producers.card_order_channel.whatsapp, producer.card.favorites_count_short)
Privacy: n/a — no change in what is collected
Terms: n/a — no change in rules or prices
Cookies: n/a — none added
Outreach: n/a — the outreach text does not describe cards
Prevents: spec 45 makes an uneven row on / and /producers and measures it, and checks one card a row at 200% text
Fix proof: by hand: on the old code spec 45 went red in four of four cases (22 and 28px), and with two columns forced at 200% text it went red in two of two
Siblings: looked at 20 of 22 screens (states after an action included), found 15, fixed 15, left 0, not seen: a real diet page, the region fallback with a day line
Skills: screenshot-review
Remaining: delete CardBulkOffer.jsx, its messages and its test cases, now unused; the two screens listed as not seen; WebKit runs in CI (spec 45 is now in frontend/e2e/webkit-core.txt)
#### screens-one-owner-rules
Prevents: job `group-buy-full` in `scripts/checks/one-owner-per-job.json` fails a new file that works out by itself whether a group is full, and `tests/fixtures/group_buy_join_cases.json` holds the page and the server to one list of cases. `RatingCompactGuard` now holds the bag page too. The course rule, the «few places» line and the load messages are held by tests only; no guard finds a new copy of those
Fix proof: by hand: with the new tests and the old code, 5 tests failed and 80 passed in the four files of the first three fixes, and the customers-list test failed; with the fix all pass. Later fixes: 6 tests (rating, delivery card, admin users) and 3 tests (sold-out group) failed on the old code and pass now
Siblings: a one-line `.catch` that turns a failed read into an empty value hit the old bug in OrderCustomersCard.jsx; about 30 such lines in app, components, lib and hooks were read by eye; found 4, fixed 3, left 1: the free times in OrderActions.jsx, fixed by the every-screen patch of this train; not seen: a catch written over several lines. Cards in lists that do not say «full» or «closed»: fixed by the card-full-labels patch of this train
Reuse: lib/owner-lists.js extended, ui/ListLoadError used as is; group-buy-join.js is new and holds what seo.js had, joined with the page's rule for units and stopped joins; group-buy-progress.js counts and group-buy-deadline.js counts days, neither says whether joining is possible
New tests: no new file; cases added to existing vitest files and to tests/test_meh3592_group_buy_capacity.py, and one new list of cases
Big sites: n/a — fixes that restore what each screen was meant to say
Skills: screenshot-review; the other screen skills not run — no new screen, copy or layout
Business types: T1–T10: matters to those who run group buys, courses and workshops, or take orders; nothing new to fill in
Reviewer: no model review: small display fixes outside money, sign-in, privacy and data (owner's rule of 25/12/2026)
Real data: n/a — not run on live businesses; the cases in the tests are made up
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (the PR screenshots job of this PR; the local ones were read, not uploaded)
Self-check: tests, type check and ESLint on the changed files; the 41 server tests of group-buy capacity on a local PostgreSQL; production build opened with example data in Chromium (390 and 1280) and WebKitGTK, Safari's engine family (447 and 1280): group buy open, closed, full, ended; workshop open, past, cancelled, course; bag with 1, 2, 3 and 12 reviews; saved items; business page; admin experiences; the three load failures and their «נסו שוב»
Announced: n/a — nothing new to use
Privacy: no change
Terms: unchanged
Cookies: no change
Guides: no guide says this
Outreach: no change needed
Remaining: the card-full-labels patch of this train
#### card-full-labels
Prevents: the group cards read `groupBuyJoinState`, held by one-owner-per-job and by the shared list of cases; the event rule has one home, `noPlacesLeft` in `frontend/lib/event-entry.js`, held by tests. No guard finds a new card that forgets to say it
Fix proof: by hand: 10 of the new card cases, the server test of the open lists and 3 cases of «ההזמנות שלי», failed on the old code and pass with the fix
Siblings: looked at the list cards of group buys, events and workshops (their own lists, business page, saved items), fixed all; every server read of open group buys that the public sees goes through the one query; not seen: rows in emails and in the chat
Reuse: lib/group-buy-join.js and the existing days texts; GroupBuyTimeLeft.jsx is new because the list and the business page each wrote that line
New tests: no new file; two cases in tests/test_meh3128_group_buy_counts.py, one in tests/test_meh3609_my_group_buys.py, and cases added to MyOrdersPage, ProducerGroupBuyCard, GroupBuyCardFulfillment, EventEntryRow and FavoritesSavedItems
Big sites: n/a — a fix: the card says what its own page already says
Skills: hebrew-content-writer, clarify, screenshot-review; critique, polish and web-design-guidelines not run — one line of text in an existing place, no new layout
Business types: T1–T10: matters to those who run group buys, events or workshops; nothing new to fill in
Copy approved: generic status words, the exception in workflow rule 22 (Hebrew skills and a cold read); not shown to the owner word for word; `closed_note_unlisted` approved by the owner word for word on a card, 26/12/2026
Cold read: a fresh Sonnet reader, 6 cards from the lists, 2 new strings and the text around them, both understood, 0 fixed (`closed_note_unlisted` came after it and was read by the owner); two notes on older text, not changed: «פג התוקף» does not say what expired, and «המחיר הקבוצתי בתוקף» beside a closed group can sound like an offer
Reviewer: no model review: small display fix outside money, sign-in, privacy and data (owner's rule of 25/12/2026)
Real data: n/a — not run on live businesses; the example rows are made up
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (the PR screenshots job of this PR; the local ones were read, not uploaded)
Self-check: tests (544 server tests on a local PostgreSQL among them), type check, ESLint on the changed files, production build; five screens with example data in Chromium (390 and 1280) and WebKitGTK, Safari's engine family (447 and 1280): group buys, events, workshops, business page, saved items; no sideways scroll; and a group stopped and reopened by its business, against a real local server, in Chromium 390 and 1280: list and count, business page, map filter, «ההזמנות שלי»
Announced: n/a — nothing new to use
Privacy: two yes/no facts about a group the person already joined; no new personal data
Terms: unchanged
Cookies: no change
Guides: no guide says this
Outreach: no change needed
Remaining: other patches of the next version carry this card
#### staging-check-marks
Skills: none fit — records only
Remaining: none
#### mcp-filters
New tests: frontend/__tests__/ListingFilters.test.js; the rest joins existing files.
Real data: n/a, the local test database only; the assistants reach the live site after release.
Privacy: the tools read only what the public pages already show; nothing new is collected, kept or sent.
Terms: n/a, read-only search. Guides: n/a. Outreach: n/a.
Business types: n/a, search over what is already listed.
Announced: n/a, the assistants' search is already announced; only its filters grew.
Reviewer: Sonnet x1 pass.
Big sites: n/a, no screen changes.
#### cart-delivery-note
Reuse: `fulfilmentsOffered` and `withShippable` from `frontend/lib/order-sheet.js`, the rule the order window uses
New tests: no new file; four cases in `frontend/__tests__/CartPage.test.jsx` (two fail without the line)
Skills: hebrew-content-writer, clarify, screenshot-review, web-design-guidelines, arrange, critique, polish
Business types: T1–T10: matters to any type that delivers or ships; nothing new to fill in; a pickup-only business sees no change
Copy approved: the owner chose this exact line on a card, 26/12/2026
Cold read: a fresh Haiku reader, the cart page, 18 strings, 0 fixed; it read «אם יש» as open to two readings (approved wording, kept) and had notes on older strings, not changed here (MEH-4467)
Reviewer: no model review: small display line outside money charged, sign-in, privacy and data (owner's rule of 25/12/2026)
Real data: n/a — a fixed line shown by the business's delivery settings; example rows only
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (the PR screenshots job of this PR; the local ones were read, not uploaded)
Self-check: cart page tests; two carts with example data (one that delivers, one pickup only) in Chromium at 390 and 1280, no sideways scroll; not on a real iPhone
Announced: n/a — one explaining line, nothing new to use
Privacy: no change
Terms: unchanged
Cookies: no change
Guides: no guide says this
Outreach: no change needed
Remaining: the rest of the card; this PR is one line in the cart
#### simplify-1551
Reuse: only existing helpers, named above
New tests: none; DeliveryChecker.test.jsx now reads `days`, the field the page uses, and not the removed `day`
Skills: simplify
Reviewer: eight Sonnet readers by area, each finding checked in the code by Opus before the edit
Screenshots: none — the rendered markup is the same
Big sites: n/a — nothing a visitor sees changes
Business types: n/a — nothing to fill in or show
Real data: n/a — no change in behaviour
Announced: n/a — nothing new to use
Privacy: no change
Terms: unchanged
Cookies: no change
Guides: no change
Outreach: no change needed
#### simplify-rule
Skills: none fit — a skill and a rule, no product code
Reuse: replaces the built-in skill of the same name
New tests: none
Reviewer: no model review: rules and skill text only
Screenshots: none
Big sites: n/a — nothing a visitor sees changes
Business types: n/a — nothing to fill in or show
Real data: n/a — no change in behaviour
Announced: n/a — nothing new to use
Privacy: no change
Terms: unchanged
Cookies: no change
Guides: no change
Outreach: no change needed
#### rules-audit
Guardrail change: a model review only for money, sign-in, privacy and data, no Fable review (designs are approved by Opus too: her 25/12 message cmsg_012An1cYf6zVpChkmTfa5HWaGHLuJr1mpuNQqgGdLQEQAk), simple commits on Sonnet, two writing habits dropped (code-execution), stale lines replaced or removed — Sapir 26/12 cmsg_012An1cYf6zVpChkmTfa5HWa1mQra2Pw9YK3VwNK7uRLvL
Reviewer: not needed — rules and docs only; no money, sign-in, privacy or data
Security review: not needed — the only change under routers/ is its CLAUDE.md
Skills: none fit — rules and docs text only
Remaining: the webfetch hook line (hooks are Sapir-only) and the open questions in MERGE-NOTES.
#### list-top-bar
Skills: screenshot-review
Reuse: `DiscoverySearchBar`, `FilterSheet`, `DiscoveryBar`; no new component
New tests: cases in `76-discovery-bar-parity.spec.ts` (one bar on every route and width, no cut words, 200% text); `__tests__/helpers/top-bar.jsx` is a helper, not a test
Fix proof: n/a — a design change
Prevents: `discovery-bar-guard.sh` fails any page that draws its own city or «סינון» button
Siblings: 6 list pages and the map's two layouts looked at; all moved, left 0
Real data: live businesses; events, workshops and group buys had no live rows, so those were read with one stubbed row (spec 76); bags with 14 stubbed ones
Business types: n/a — the same for every type
Privacy: no change
Terms: unchanged
Announced: n/a — the same choices in another place
Self-check: 390, 768, 1024, 1280, 1440; Hebrew, English, a long city name; 150% and 200% text; no sideways scroll, no cut words. Chromium only.
Reviewer: none — no money, sign-in, privacy or data (Sapir, 25/12/2026 00:33)
#### workshop-dates
Fix proof: by hand: with the old filter back, the new case in EventsDateChips went red. Seen in a browser with example data before (a weekly workshop with a date tomorrow was missing from «מחר») and after.
Prevents: tests/fixtures/workshop_dates_cases.json, read by both the site's test and the assistants' test.
Siblings: the date shortcuts are the only date filter on the site; the calendar gets the same rows. Left: a recurring workshop with a schedule in words and no dates set has no next date to show, so its card keeps the first date.
New tests: WorkshopDates.test.js and test_meh2109_workshop_dates.py, one shared case file; the render case joins EventsDateChips.
Big sites: n/a, a listing shows the next occurrence.
Business types: workshop hosts with recurring dates gain; one-off and by-arrangement workshops and events are unchanged.
Real data: n/a, local example data only.
Announced: n/a, bug fix.
Reviewer: Sonnet x1 pass.
Screenshots: project-files next-train/workshop-dates (before.png, after.png)
#### receiving-required
Reuse: the existing submit gate (submission_gate.py and lib/submission-gate.js), one more requirement in it; no new component
Business types: T1–T10 walked: farm, cakes to order and home cook answer with «בתיאום מראש» or a pickup point; shop and bakery with hours; shelf products with delivery areas; market stand with its stand; workshop host (T8) and organizer (T10) are exempt, a host who also sells jars is asked
Self-check: 441 server test files that touch a business page ran on a local PostgreSQL: 7,824 passed, 24 failed on fixtures that published or emptied a page without an answer (and one inventory list); the fixtures were fixed and those files pass (287 tests, of test_rescue.py only the class that failed); related browser unit tests pass; flow 34 passed 24 of 24 on phone and desktop. ruff, mypy, eslint and the guards in scripts/checks clean. Flows 19, 22 and 40 need the test site and were edited but not run
Reviewer: fresh Sonnet review of the first part (the refused saves on a live page were added after it and were not reviewed by a fresh reader), 4 findings: 2 fixed (invite and approval gave different answers, a wrong line in DATA.md), 2 kept and explained under Remaining
Screenshots: no link yet. Taken from a local run with example data at 390 and 1280 and read by hand; the files are in the hand-over folder and need a link when the PR opens
Announced: n/a — a requirement, shown to the owner in the checklist itself
FAQ: updated, the chat's answer on how to register, and step 2 on /join
Guides: the admin's approval checklist in /admin/settings needs no row, the server refuses by itself
Copy approved: Sapir 26/12, two cards: cmsg_012An1cYf6zVpChkmTfa5HWa5NBAp3yEXkAHFzEs3g7XwU (checklist line, reminder) and cmsg_012An1cYf6zVpChkmTfa5HWa7i9jhkEqfXYTVJg647rkXb (sign-up line, /join step 2, the refused-save error). Not shown to Sapir: the two admin refusals and the chat's quick answer, which use the same words. After the yes, «בעמוד מפורסם» in the refused-save error became «בחנות שכבר באתר»: owner-word-guard asks for «חנות». The three refusals are over 14 words and are in help-length-baseline.txt as limits that block saving
Privacy: n/a — nothing new is collected
Terms: n/a — no change in rules or prices
Cookies: n/a — none added
Outreach: n/a — the outreach text does not say what a page must have
Prevents: tests/fixtures/receiving_cases.json, 21 cases read by the server test and the browser test, so the two sides can't drift
Skills: hebrew-content-writer, clarify, business-type-check, screenshot-review, mehamakor-business-page
Cold read: a fresh Sonnet and then Fable (at Sapir's request) read the lines. Fable: the rule fits all ten business types; the sign-up line, the /join step and the refused-save error were reworded as it proposed; it found that a point naming no place counted as an answer, fixed. Kept: «מקבלים מכם», the question already asked at sign-up; the short checklist line leaves out the market stand and other shops
Security review: no findings (/security-review instructions followed by the builder, without its sub-agents)
New tests: tests/test_meh4467_receiving_gate.py (every way to the site), test_meh4467_receiving_kept.py (every save on a live page, owner and admin), ReceivingCasesShared.test.js (the shared cases in the browser)
Remaining: (1) not checked on a live page: turning site orders off when collection of orders is the only way, and adding a first product to a page of workshops only; (2) the checklist link goes to opening hours unless delivery is ticked, and «בתיאום מראש» is on the delivery card next to it; (3) an older page already waiting for approval without an answer does not ping the admin again when only hours are added; (4) deleting a place shows the refusal as a toast, as other delete errors there; the new error was not photographed
#### required-mark-note
Reuse: no line that explains the star existed (searched `he.json` and `components/ui`); the star itself stays in `ui/field.jsx` and `ui/Input`
New tests: `RequiredNote.test.jsx` and `OptionalFields.test.js` (no file covered either whole-site rule); each failed with its mark removed from one form
Skills: hebrew-content-writer, clarify, screenshot-review, web-design-guidelines, arrange, critique, polish
Business types: T1–T10: the same line for every type; nothing new to fill in
Copy approved: generic field wording («(לא חובה)» is the site's existing text; one group-buy placeholder lost its doubled «לא חובה.»), approved without the owner (workflow rule 22 exception, 09/12)
Cold read: a fresh Haiku reader, top of the contact form, 6 strings, 0 fixed; it understood the line
Reviewer: no model review: a display line outside money, sign-in logic, privacy and data (owner's rule of 25/12/2026)
Real data: n/a — a fixed line of text
Screenshots: https://github.com/levismadar80-ship-it/FoodMamkor/actions (the PR screenshots job of this PR; the local ones were read, not uploaded)
Self-check: contact, recommend and register in Chromium at 390 and 1280, no sideways scroll; the other forms (behind sign-in or in windows), including every «(לא חובה)» added, were not photographed; not on a real iPhone
Announced: n/a — one explaining line
Privacy: no change
Terms: unchanged
Cookies: no change
Guides: no guide says this
Outreach: no change needed
Remaining: the rest of the card; this PR is the line that explains the star
#### assistant-signups
Reviewer: Sonnet ×1 (security and privacy); 10 findings, fixed except: the per-address cap is counted apart from the site's limit and without a lock across different items (documented in docs/SECURITY.md).
Privacy: her name, phone and email go to the business on a sign-up, as on the site's form; a bag shows the pickup code only; the AI app receives what the preview shows. The privacy page's AI-connect paragraph says what the assistant now sees.
Terms: section 12 now covers sign-ups and bag reservations; TERMS_VERSION 2026-12v13, «עודכן» dates restamped. No re-consent. Whether §7 (notice before a material change) applies was not decided.
Cold read: Sonnet subagent, strings only; consent screen, AI-connect customers section, terms §12, privacy paragraph; 9 findings, 6 fixed (the last small fixes not re-read). Left: the older line «לענות לבית העסק על שינוי», «העוזר» in the section title, and «שום דבר לא נשלח» on two consent lines (each can show without the other).
Skills: hebrew-content-writer, clarify, israeli-privacy-shield. security-review not run — a Sonnet security review ran instead. web-design-guidelines, critique, polish, arrange, screenshot-review not run — see MERGE-NOTES.
Business types: every type with events, workshops or surprise bags gets the same path as its site form; nothing new for an owner to fill.
Real data: n/a — no live business or customer data was used; checked with tests only.
FAQ: n/a — the chatgpt_how answer speaks only about orders and stays true.
Big sites: n/a — no new screen; one consent line.
New tests: tests/test_meh2109_customer_signups.py — a new module.
Reuse: the site's sign-up and reserve functions, mcp_confirm_token.
Announced: the AI-connect page, «ללקוחות: מזמינים ונרשמים דרך העוזר».
#### missing-screens-checks
Fix proof: by hand: `exception-lists-guard.sh --probe` on the old guards passed 12 made-up lines; on the new ones it passes none
Prevents: the two guards above; both run on every PR, and the weekly run probes every list
Siblings: looked at 44 of 44 list files and at the exemption lists inside unit tests; left: the four Playwright ones above
Guardrail change: two exemption entries, one exemption key and 35 stale baseline lines were deleted, so more is checked, not less
Reuse: `run_static()` of `check_api_contract.py`, `pr-base.sh`, `merge-queue-batch.sh`
Real data: n/a, internal checks
Big sites: n/a, internal checks
Announced: n/a, nothing changes for users
Skills: none fit, repo checks only
Remaining: the fields and paths that still have no screen are listed on their own card, 4856
#### missing-screens
Big sites: Etsy asks for stars first, then text and an optional photo (help.etsy.com/hc/en-us/articles/115013197687). Escalation when nobody answers is the standard of PagerDuty (support.pagerduty.com/docs/escalation-policies) and Opsgenie; Wix Restaurants sends to several recipients (support.wix.com/en/article/wix-restaurants-managing-notifications-for-online-orders)
Real data: n/a, no real bag review or backup recipient exists yet; tried end to end on a local copy with the demo business: a rating with words sent from the form appeared on the page as a review
Business types: T1–T10 walked; T8/T10 take no product orders and never see the recipient card; T4: a custom request goes to email recipients only, as before
Privacy: reviewed by a fresh reader. No new kind of data; the note says the name as it is shown (first name and last initial, as terms 11.1); the photo leaves with the account; a recipient confirms once before getting anything
Terms: checked, no change: 11.1 already describes who may review and how the name is shown
FAQ: checked, no change
Guides: `orders_guide.more_copy_body` names the backup option
Outreach: n/a
Announced: the orders guide (/join/orders)
Reuse: `python3 scripts/code_index.py` searched; `OrderSendWhenSelect.jsx` is new because the add form and the list row need the same select
New tests: 11 pytest, `RescueReviewWords.test.jsx`, 3 cases in OrderDestinationsCard
Prevents: `unwired-field-guard` (missing-screens-checks) fails when a request field has no control
Siblings: icon buttons with a size and no centring: searched every IconButton, found 3, fixed 3
Copy approved: Sapir 26/12/2026, on three cards: `rescue.review.public_note`, `private_note`, `destinations.forward_message`, `destinations.intro`, `when.backup_hint`, `orders_guide.more_copy_body`; the rest are generic labels after the Hebrew skills and a cold read
Cold read: fresh Sonnet reader; acted on the intro, the Shabbat hint, the status word and the photo in the public note; declined: business name in the forward message, a longer guide
Screenshots: https://claude.ai/artifact/CqMyQB7rvP4Us5fCerBCCF (phone and desktop, read; Chromium only)
Self-check: pytest: the changed files plus everything about account deletion, uploads and the API contract (906) and test_api.py (271), green; mypy, ruff on app and tests, ts-check, RTL scan and the frontend build green; all 128 guards in scripts/checks green on the joined tree; lint:ratchet red only on files of other patches (MERGE-NOTES); vitest: full run, 22,325 of 22,330 passed; 4 of the 5 come from other patches (named in MERGE-NOTES), the fifth was a timing fault in BillingTrackPage, fixed here (card 4879)
Reviewer: fresh Sonnet, privacy and data; 4 findings, 3 fixed, 1 intended (turning a recipient into a backup drops an unsent copy of an answered order)
Skills: critique, arrange, polish, web-design-guidelines, design-review:design-principles, harden, israeli-accessibility-compliance, business-type-check, israeli-privacy-shield, hebrew-content-writer, clarify, screenshot-review, mehamakor-dod (its gates run one by one, not through check.sh)
Remaining: the other fields without a screen are on their own card, 4856
#### sivan (hidden test business is 404)
Fix proof: by hand: `test_by_slug_is_404_for_everyone` and `test_nobody_else_can` expect 404 where the old code answers 200
Prevents: `tests/test_meh2952_is_test_guards.py` now refuses `include_test=True` in every file but the order menu
Siblings: looked at 2 of 2 callers that keep hidden businesses (the page by address, the order menu), found 1 open to visitors, fixed 1, left 0, not seen: none
Guardrail change: `test_producers_router_keeps_test_rows_in_by_slug_only` is deleted with the one call it watched; the allowlist it belonged to is now one file shorter, so the check is stricter
Reuse: `?preview=1` (lib/owner-preview.js), `useTestBusinessIds`
CVE check: no library added or changed
Business types: not affected, only a business marked as a test
Privacy: less is shown: a hidden business's phone is no longer public
Announced: none, an admin-only screen
Skills: none fit — a visibility fix with no new screen or text; web-design-guidelines, critique, polish, screenshot-review not run — no visual change
Big sites: DoorDash opens its test stores to designated logins only
Reviewer: Sonnet ×1 pass (who can still see a hidden business; can an admin still order)
Fable: not needed — small and covered by tests
