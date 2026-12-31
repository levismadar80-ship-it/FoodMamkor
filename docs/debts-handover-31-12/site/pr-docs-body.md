<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWa8Fzc91BjNeiCVNLyLnL25t)_

## Summary

Docs only. 181 documents were named by no living file. Each was read against the code on staging:

- **133 deleted**, with 4 `.diff` files only they used. Git keeps them; the removal is a plain `git rm`.
- **What was still open in them moved first** to `docs/TECH_DEBT.md`.
- **The ones that stay** are linked from `docs/ARCHITECTURE.md` §4, so they can be found.
- `docs/decisions/README.md` gets the missing row of ADR-029.
- `docs/ci/patch-register.tsv` loses the rows of the deleted patch documents.
- `docs/STANDING_RULES.md` gets Sapir's rule of 29/12 (examples from our own businesses sheet). The file was at its size cap, so its opening says the same in fewer words.

No ADR, legal text or incident record is deleted.

**Why:** nobody could find what was still true in them, and a search returned old plans as if they were current.
**How to check:** `doc-paths-guard`, `patch-register-guard`, `rules-inventory-guard`, `always-loaded-rules-cap-guard`.
**Script:** `docs/debts-handover-31-12/site/docs-cleanup.py` with `docs-decisions.tsv`. A document that a living file names by then is kept.

Skills: none (docs only)
Refs MEH-4467

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2XqZ2aZCj31SNMSST4
