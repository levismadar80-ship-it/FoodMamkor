

## Summary

**Read this first:** twelve finished PRs and one branch of checks, scripts and documents that meet in the same files, as one commit. No page of the site changes; the server gains one hourly check and two public version numbers in the health answer.

- #8583: PR lint reuses its results, and a PR is checked before GitHub.
- #8590: PRs are tested while staging's fix is being checked, and merge only on a green.
- #8615: after a landing on staging only search, order, login and the dashboard run.
- #8619: dates that run out are read every week again, domains included.
- #8622: say it when Meta answers with another API version than ours.
- #8623: a hidden test business on the test site, and a whole order from it.
- #8625: once an hour the live site tries a whole order on the hidden test business.
- #8637: the tracker says what is fine today, and 12 missing rows.
- #8544: wordings Sapir approved on 30/12.
- #8536: wording changes also go to the conversations app.
- #8443: legal papers and account details leave the public repo.
- #8281: work around the likely Chromium fault behind the frozen editor test.
- Branch `feature/meh-4225-services-for-later`: a list of services worth adding later, and two working rules written down. MEH-4225 stays open.

What the join itself decided: the browser check that the keyboard focus is never covered counts a page's own stops in one place, for the three admin lists whose controls come with their rows.

## Members

- #8583 ci: PR lint reuses its results, and a PR is checked before GitHub (MEH-4467) @fd409aaf3810
- #8590 feat(ci): PRs are tested while staging's fix is being checked, and merge only on a green (MEH-4467) @abc6ccfd2422
- #8615 ci(e2e): after a landing on staging only search, order, login and the dashboard run (MEH-4467) @8b3df37985b8
- #8619 fix(ci): dates that run out are read every week again, domains included (MEH-4467) @0b4120aa338b
- #8622 feat(health): say it when Meta answers with another API version than ours (MEH-4467) @cae2d07b0e64
- #8623 test(orders): a hidden test business on the test site, and a whole order from it (MEH-4467) @1cb2b845aa42
- #8625 feat(orders): once an hour the live site tries a whole order on the hidden test business (MEH-4467) @38613884f523
- #8637 feat(checks): the tracker says what is fine today, and 12 missing rows (MEH-4467) @b7370891c9a9
- #8544 docs(outreach): wordings Sapir approved on 30/12 @d19fcbff7ba6
- #8536 docs(outreach): wording changes also go to the conversations app (MEH-4467) @d1b92eb87933
- #8443 docs(security): legal papers and account details leave the public repo (MEH-4467) @f6c1ae977564
- #8281 test(e2e): work around the likely Chromium fault behind the frozen editor test (MEH-4854) @69a36c49fa09

## Type

- [x] Chore
- [x] Bug fix

## Bug fix

Fix proof: #8583: by hand: with the old name the second run took 7:31 and the file was gone; with the new one 0:26. The new test fails on the old name; #8619: by hand: with the old script 3 of the 7 cases in `tests/test_expiry_register.py` went red (a date with words around it, twice, and «none»), and green with the new one (`fix-proof.py` says UNMEASURED: no product file changed)
Prevents: the tests named in each member
Siblings: #8583: `deploy.yml` also uses `.eslintcache`, for one `eslint` run with nothing after it, so the name stays and its results are saved from staging as well; `scripts/product-shots/open-pr.sh` opens a PR from CI with a body it writes itself; left as it is; #8619: looked at the 3 date checks that only the switched-off scan ran, found 3, fixed 3: `access-staleness.sh` and `recheck-date-scan.sh` join the weekly job too. Left: the scan's dead-code, orphan-folder and unlinked-document sections, which are not dates; #8281: the CI scripts that start Chromium themselves; the five above now have the switch. `qa-meh1853-cls.mjs` and Lighthouse are left without it: they measure, and the switch could move the numbers. Local QA scripts are not touched.
Pattern: see each member

## Mutation

Mutation: #8625: by hand: the rollback turned into a commit fails five tests; a buyer side that keeps another status turns «ok» into a named fault

## Reuse

Reuse: the scripts that already existed in `scripts/ci` and `scripts/pr`; named in each member
Existing solution: Mergify's own conditions, ESLint's cache and Playwright's switches; nothing new was written where one of them does it
New tests: #8583: test_meh4467_guards_together.py, order of the report, two at once, one alone, no result, fetches in turn; EslintRatchetCache.test.js, the refused name and one place and key in both workflows;…; #8615: twenty-four cases in the self-test of `staging_health.py` and `AfterLandingList.test.js`, which fails on a file that is gone and on one that skips on the staging server; #8619: `tests/test_expiry_register.py` and `tests/test_graph_version_behind.py`, no file covers these scripts; #8623: three in `tests/test_seed_order_journey_demo.py` and the spec; #8625: nineteen cases in `tests/test_meh4882_practice_order.py`, one row in `tests/test_meh3155_job_heartbeat.py`; #8281: `PlaywrightChromiumSwitch.test.js`, no existing file reads launch options. It catches a new Chromium project without the switch.
New library: n/a

## Big sites

#8590: Uber's queue tests changes ahead and lands them only on a green main; #8625: DoorDash runs whole test orders in production under a separate test tenant (https://careersatdoordash.com/?p=6819), and AWS canaries do a customer's steps on a schedule. Not covered here: they click through the real page, this check does…

## Evidence

Real data: n/a — no screen or business data changes
Screens: n/a, no screen changed
Screen order: n/a
Screenshots: n/a, no screen changed
Self-check: on the join: 159 server tests in the changed files pass; 138 of 140 repo guards pass, and the other two clear once this body is on the PR and once group 1 lands; the full CI had not run yet
CVE check: n/a, no library added or changed
Cookies: n/a, nothing new is kept on a device
Fable: not used
Live site: the health answer only gains two fields; no address or field is removed
Migrations: none
Own pictures: n/a, no picture added
Replaces: nothing — no product decision changes; the papers of #8443 are kept outside the repository
Removed tests: none
Script: named in each member
Skeleton: n/a, no page changed
Cold read: the wordings of #8544 were approved by Sapir, word for word, on 30/12; no text of the site changed
Security review: #8622: read by hand, no findings. The public route adds two public version numbers and a code; no token, phone or header is echoed, no new request and no input is read. The `/security-review` skill was not run; #8443 takes private papers out of the public tree, copies are kept outside it
Privacy: n/a, nothing new is collected, kept or sent
Terms: n/a, unchanged
FAQ: n/a, no answer describes what changed
Guides: n/a, no guide step changed
Outreach: #8544 and #8536: the wordings and where they are copied to
Business types: n/a, no site feature
Announced: n/a, nothing an owner sees
Tracked: #8637 adds the missing rows
Reviewer: each member's own. The join had no second reader
Guardrail change: (1) after a landing on staging only four paths run instead of the whole browser suite, which runs at night, in the queue and before a version; proposed in cmsg_012An1cYf6zVpChkmTfa5HWaTRFmXZ2MyEiQhbjg8YzHCM — Sapir 30/12/2026 cmsg_012An1cYf6zVpChkmTfa5HWaSDK1s3nx8GR3mkmUNw4yex. (2) from #8590, under this PR until it lands: `queue_conditions` accepts a pending `Staging health` — Sapir 30/12/2026 cmsg_012An1cYf6zVpChkmTfa5HWa6uckApW2HewS2vPFYRBWuP
Skills: merge-train not run — this session's Skill tool does not offer it; its file was read and its steps for `## Members` were followed; the members' other skills ran in their own threads
Remaining: MEH-4225: the clean-up of the old photos, by its own thread. #8583: the time saved and how often the saved results are found are to be measured after a few merges; a PR opened with a plain API call skips this; CI still catches it. Refs MEH-4467.; #8590: watch the first red after this lands, to see a batch wait and then merge. Refs MEH-4467.; #8615: watch the first landings and one nightly run; #8619: the AI-visibility test still calls Gemini 2.5 Flash (its replacement has no free Google Search); moving WhatsApp off `v21.0` is not in this PR (`backend/app/config.py` and the Railway variable; asked…; #8622: the move from `v21.0` to `v26.0` itself (`backend/app/config.py` and the Railway variable).; #8623: write the business on staging, then lift the gate of the spec and add it to `frontend/e2e/after-landing.txt`; #8625: after the version is live, read one run in the log (`[ORDER-CHECK] ok`); #8544: the umbrella card stays open; nothing is left from this PR; #8536: the umbrella card stays open; nothing is left from this PR; #8281: MEH-4854 stays open until batches and nightlies pass without a `main-thread: no answer`. This does not claim to fix MEH-4883, where the page still answers.

Refs MEH-4467, MEH-4882, MEH-4854, MEH-4225

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2X5eLHGCSHchuNQU15
