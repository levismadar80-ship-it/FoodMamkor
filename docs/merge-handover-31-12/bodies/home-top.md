# Handover: feature/meh-3080-home-top-nav (31/12/2026)

Last commit 18961c844, pushed, nothing left on a machine. No PR (pause until fewer than 30 are open).

## PR text
Title: feat(home): new home top, required menu buttons, a scan of every page, one name for each thing (MEH-3080)

- Home top: lighter dark layer, big search on the computer, «גלו» and «מפה» back in the header, photo a third of the screen on tablet and computer.
- One required list of menu buttons, with a browser check.
- Specs 90, 94, 96 read every page for broken labels, covered menus, long names and lost values. What they found is fixed.
- scripts/checks/concepts.tsv + replaced_wording.py: a changed name or fact lists every text that says it in any of its names.
- «כניסה» and «דמי משלוח» are the one name each, in the site, server messages and chat.
- Approved by Sapir in the thread "Choose best home page top design" (31/12: 14:10, 14:57, 15:48, 16:36, 16:53, 17:58, 18:12, 18:59 IL).

Replaces: nothing — run `python3 scripts/checks/replaced_wording.py origin/staging`; leftovers are ordinary words, or names of assistants inside instructions.
Privacy: two lines of /privacy changed in wording only («כניסה»); what is collected did not change.
Closes MEH-3080

Add the project attribution lines, `Skills:` and the rest of the template when opening. Label: vrt-regen:home.

## Checked
- Site tests that read the changed texts: pass (13,427, then the 4 that failed were fixed and rerun). Text guards pass.
- Public pages scan, locally, before the wording change: only sample pages missing on live data failed.

## Not checked
- Server tests (no FastAPI in the cloud container): many `detail=` texts changed. They run when the PR opens.
- The whole vitest suite, Safari and Firefox locally, the review of Header.jsx (central component).
- Page scan with the new words: read the run below.

## Page scan
E2E Tests, manual run on commit 1682e2a6a: https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/53002149595
Read once when it ends: `gh api repos/levismadar80-ship-it/foodmamkor/actions/runs/53002149595/jobs --jq '.jobs[]|[.name,.conclusion]|@tsv'`
Expected red: visual/parity.spec.ts for home (label vrt-regen:home), and maybe pictures of screens whose words changed. An earlier run also died once in the gallery tool with "reg-cli: memory access out of bounds"; it did not repeat. Anything else is real. 18961c844 came after it and changes two privacy lines only.

## Overlap with PR 8696
Its home jump fix does not clash with ours. When it is on staging, a trial merge (before the wording change) conflicted in 8 files: backend/app/data/chat_guides.json, frontend/__tests__/IntentPrefetchChrome.test.jsx, components home/HomeHero.jsx and Header.jsx, e2e/CLAUDE.md, e2e 94-every-page-big-text.spec.ts, messages/en.json, messages/he.json. The wording change may add more.
After merging: regenerate the chat files with `WRITE_CHAT_KNOWLEDGE=1 npx vitest run __tests__/ChatFaqSync.test.js __tests__/ChatKnowledgeSync.test.js`, and run tests/test_meh3080_replaced_wording.py: it fails if a text from 8696 says «התחברות» or «עלות משלוח»; change the text, not the test.
