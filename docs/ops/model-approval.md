# A model approves basic PRs

Sapir, 24/12/2026: basic things should be checked and approved by a stronger
model, by fixed rules, without asking her. She approved the split below. She
first chose a trial week, and the same evening replaced it: «אני מעדיפה
שהמודל יאשר וייבדוק לבד הוא יותר חכם ממני». So for the left column a model's
OK is her approval. The right column still waits for her, and so does going live.

## Who answers

| A model decides | Stays with Sapir |
|---|---|
| Every design, new pages and new looks too (Fable only) | A new term, marketing text, a page she did not ask for |
| Layout fixes, a missing error or empty state | Money, terms, privacy |
| Generic copy in buttons, errors and empty screens: labels, not a sentence already on the site, and nothing on a page that presents the site (home, about, join, pricing) | Changing or deleting data that exists, sign-in, security |
| Tests and internal docs | Messages to businesses or customers; order totals; claims about a business (kosher, licence, allergens, reviews); admin screens |
| | The rules, checks and CI themselves; the live site |

`scripts/pr/model-approval.py check <pr>` decides the column from the changed
files and added lines. It is an allowlist: a path it does not know goes to
Sapir, and no model overrides that. It answers for held PRs only (label
`do-not-merge`, or screens about to be sent to her); a PR that needs no word
from her today still needs none.

A database change that only adds passes after the checks and waits for nobody
(Sapir 24/12/2026, card). No model approves one: on a held PR `check` still says
SAPIR for a migration, and the thread then looks whether it changes or deletes.

Whoever puts `do-not-merge` on only for her look writes a line `Hold: look` in
the PR body. Without it `answer` refuses, because nobody can tell why the label
is there. A hold with one more reason does not get that line.

## Each held PR

1. The thread that owns the PR runs `python scripts/pr/model-approval.py check <pr>`.
   SAPIR: ask her as usual.
2. MODEL: start one fresh subagent on a stronger model than the author's
   (`model: fable`), with the text of `… brief <pr>`, the diff and the before
   and after screenshots as image files, every changed screen at both widths. A
   claude.ai link is not enough: the judge cannot open it and must then answer
   ASK HER (tried 24/12). Never the author, never the author's opinion.
3. Post its three lines as they came, as one comment on the PR with nothing
   else in it. Never edit it: an edited or decorated verdict does not count.
4. FIX: fix it, and run the model again on the new commit. ASK HER: ask her.
5. OK: run `… answer <pr>`. Only when it prints APPROVED may the thread take
   off a `do-not-merge` label that was there for Sapir's look, and hand the PR
   to the merge list. A hold with any other reason (another PR first, a red
   check, her own «wait») stays: rule 30 is otherwise unchanged.

`answer` checks again that the PR is on the model's side, that the verdict was
written from the project's own account and that it is about the newest commit. Any later comment
from that account cancels the OK, because it may be an objection. Any later push,
a merge from staging too, needs a new verdict. GitHub does not check this after
the label is gone, so a thread that pushes puts the label back first.

## Designs: Fable decides

Sapir, 24/12/2026: «פייבל מאשר לבד יכול להיות עוד עיצובים שאישרתי ולא בדקתי». So
Fable approves every design without her, and a design she approved earlier goes
through the same round and is not passed on that approval. All designs go through the thread
"Improve site design by Emil's skill", which runs the round:

1. The page starts from two different directions, not one that is polished.
2. A page that explains a feature shows the real thing on its first screen.
3. Pictures as image files: the phone screen by screen (390x844), the desktop,
   every changed state, next to a good page of ours. Not one long picture: PR
   7643 was approved from one on 24/12 and withdrawn minutes later.
4. A PR on the model's side: the steps above. A PR that `check` calls SAPIR:
   one fresh Fable subagent gets the text of `… look <pr>`, and its three lines
   go on the PR as a comment. FIX goes back to the thread that built it.
5. A look OK answers the look and nothing else; `… answer <pr>` says whether it
   stands on the newest commit. If `check` named something that
   is hers, the label stays until she has said yes to that too, and the card asks
   only about that. Her earlier yes on a card about the same PR still counts for
   its words and subjects, as long as those did not change since; it does not
   count for the look. Any later push needs a new look verdict.

Screens that repair a fault she pointed at, new or not, come with one more line:
where else on the site the same fault was looked for, what was found, and which
screens or states were not seen (Sapir 24/12/2026, card).

When the screen check's comment on the PR has a section whose title starts
«הערה, לא חוסם:», every card to her about that PR carries it too, one line per
page or screenshot. Today there are two: «דף שנראה כללי» and «חלקים שלא נראים
כמו מסך אחד». They are notes and never block (Sapir 24/12/2026); the judging
model is told the same.

## What keeps it safe

- **Off switch.** `/mnt/project-files/model-approval/switch.txt` holds one word
  and one id.
  Unless it is `on`, with the id of her message on the second line, every PR goes
  to Sapir, in every thread; so does a thread
  that cannot read it. Sapir says «תפסיק» and any thread writes `off`. A thread
  also writes `off` itself after one serious mistake, and tells her.
- **Every week** `… report <date>` lists the verdicts, which PRs changed or were
  reverted afterwards, and three approved ones picked at random. Sapir gets those three.
  First report: 31/12/2026.
- **On trust:** every thread posts from one account, so the script cannot tell a
  judge from an author who typed the three lines. The judge is a fresh subagent,
  always, and the weekly report shows her what was passed.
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
- None of them says a model approves design, so the design rows here are ours, and
  the weekly report shows Sapir what Fable approved and what it sent back.
