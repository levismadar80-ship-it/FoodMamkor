# .claude/rules/scripts.md: notes

## Scripts for recurring steps — run the script, not the steps

- (Sapir, 16/12/2026): one call that prints only what matters (a failure, a count, a link).

## The index

- landed-check: REMAINING MATCH / CARRIED compare current merge-base-relative postimages only.
  Exit 2 = matches need review, 1 = inconclusive or error. No verdict authorizes closure.
- close-train-members.py: MEH-4440 (26/12/2026). 212 PRs stayed open after trains 39-41, because a squash does not mark its members merged.
- check-body.sh takes ~5 s. Its PASS / FAIL is per guard that reads the body (Skills, Big sites, Reviewer, Closes…).
- release.py `finish`: MEH-4762. `ready` reads checklist rows, recurring_checks_status.py reads last runs: MEH-4821.
- quality_report.py: MEH-4467.
- test_related.py: MEH-4453.
- required-skills-guard.sh: MEH-3816.
- Codemod rule: PR #6658.
- real-session.mjs: MEH-4707.
- map-tiles: MEH-953.
- outside_links.py: MEH-4407.
- usage_report.py: MEH-4731. pick_check.py: 10 of its 28 tasks come from past PRs.
- check_photos.py: MEH-4816.
- Take pictures of pages (Sapir 24/12: do not shoot what is already there).

## The rules

- Read CI once per round: threads do not subscribe to PR activity because (bot comments cost tokens).
