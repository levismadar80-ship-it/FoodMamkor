# A model approves basic PRs

Sapir, 24/12/2026: basic things should be checked and approved by a stronger
model, by fixed rules, without asking her. She approved the split below. She
first chose a trial week, and the same evening replaced it: «אני מעדיפה
שהמודל יאשר וייבדוק לבד הוא יותר חכם ממני». So for the left column a model's
OK is her approval. The right column still waits for her, and so does going live.

## Who answers

| A model decides | Stays with Sapir |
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

## Each held PR

1. The thread that owns the PR runs `python scripts/pr/model-approval.py check <pr>`.
   SAPIR: ask her as usual.
2. MODEL: start one fresh subagent on a stronger model than the author's
   (`model: fable`), with the text of `… brief <pr>`, the diff and the before
   and after screenshots. Never the author, never the author's opinion.
3. Post its answer as it came, as one comment on the PR.
4. FIX: fix it, and run the model again on the new commit. ASK HER: ask her.
5. OK: run `… answer <pr>`. Only when it prints APPROVED may the thread take
   off a `do-not-merge` label that was there for Sapir's look, and hand the PR
   to the merge list. A hold with any other reason (another PR first, a red
   check, her own «wait») stays: rule 30 is otherwise unchanged.

`answer` checks again that the PR is on the model's side, that the verdict was
written from the project's own account and that it is about the newest commit. Any later push,
a merge from staging too, needs a new verdict.

## What keeps it safe

- **Off switch.** A file named `OFF` in `/mnt/project-files/model-approval/`
  sends every PR to Sapir at once, in every thread. So does a thread that
  cannot see that folder. Sapir says «תפסיק» and any thread creates it. A thread
  also creates it itself after one serious mistake, and tells her.
- **Every week** `… report <date>` lists the verdicts, which PRs changed or were
  reverted afterwards, and three approved ones picked at random. Sapir gets those three.
  First report: 31/12/2026.
- The model never edits its own rules. A change to them is a PR that waits for her.

## What this copies

Read 24/12/2026 in the owner's Chrome, as notes: Cursor's approval-agent docs
(now at docs.grok.com), Rootly (17/11/2026) and Rewind. Vercel's post answers 404.

- **Fixed rules decide, the model only judges** (all three). Always a person:
  sign-in, permissions, migrations, billing, CI, dependencies, the policy itself.
- **Anything cut short or unfinished goes to a person; an answer belongs to one
  commit; the author never approves** (Rootly). There, 43% of approvals by people
  were on an older commit than the one that merged.
- **Rewind first ran a week without power** and asked for 90% agreement. Sapir
  chose to skip that week. Later there about 40% of PRs
  were approved by the model, with 0 reverts so far; Rewind calls the sample small.
- **Why the list stays narrow:** Rootly tried a wide rule, with no kept subjects,
  on its history. Of 8 PRs where a person had raised something real, the model
  fully raised 1, partly 4, and missed 3, two of them in migrations or sign-in.
- None of them says a model approves design, so the design rows here are ours.
