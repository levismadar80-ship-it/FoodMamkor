# Trial week: a model answers for Sapir on basic PRs

Sapir, 24/12/2026: basic things should be checked and approved by a stronger
model, by fixed rules, without asking her. She approved the split below and
chose a trial week first. **Until she says otherwise after the trial, she still
decides every PR.** The model only writes what it would have decided, next to
her decision. Rule 30 stands: nobody but her clears `do-not-merge`.

## Who answers

| A model may judge | Stays with Sapir |
|---|---|
| A look she already approved, on more screens (link her approval) | A new page, a new look, a new term, marketing text |
| Layout fixes, a missing error or empty state | Money, terms, privacy |
| Generic copy in buttons, errors and empty screens | The database, deleting, sign-in, security |
| Tests and internal docs | Messages to businesses or customers |
| | The rules, checks and CI themselves; the live site |

`scripts/pr/model-approval.py check <pr>` decides the column from the changed
files and added lines. It is an allowlist: a path it does not know goes to
Sapir, and no model overrides that. It answers for held PRs only (label
`do-not-merge`, or screens about to be sent to her); a PR that needs no word
from her today still needs none.

## Each held PR, 24/12 to 31/12/2026

1. The thread that is about to show the screens to Sapir runs
   `python scripts/pr/model-approval.py check <pr>`. SAPIR: stop here, ask her
   as usual.
2. MODEL: start one fresh subagent on a stronger model than the author's
   (`model: fable`), with the text of `… brief <pr>`, the diff and the before
   and after screenshots. Never the author, never the author's opinion.
3. Post its three answer lines as they came, as one comment on the PR, before
   she answers. Do not tell her the verdict first: it would steer her answer.
4. Ask her as usual.

## At the end of the week

`python scripts/pr/model-approval.py report 2026-12-24` lists each verdict and
what happened next. Read by hand every PR it calls «changed after the
verdict». Send Sapir the count and each case where the model said OK and she
did not. She decides then whether the model may answer alone. Bring at least 20
verdicts; with fewer, say so and offer another week.

Why 20 and not a promise of safety: 20 agreements in a row still leave room
for about 1 wrong OK in 7 (95% bound, 3 divided by 20). What limits the harm is
that staging is not the live site, and going live still waits for her.

## What this copies

Vercel, Cursor, Rootly and Rewind describe the same shape: fixed rules first,
the model second, unsure goes to a person, a new push drops the answer, the
author never approves. Rewind ran a week without power first and asked for 90%
agreement. Read 24/12/2026 through search excerpts, not in full: Vercel's post
answered 404 and the other hosts are not on our list of allowed sites. None of
them says a model approves design, so the design rows here are ours.
