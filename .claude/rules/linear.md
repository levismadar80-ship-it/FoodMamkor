---
paths:
  - ".claude/scripts/check-linear-mentions.sh"
  - "scripts/checks/linear-close-line-guard.sh"
  - "docs/rules-history/**"
---

# Linear: the queue and card hygiene, full text

Moved verbatim from `workflow.md` on 20/12/2026 (same reason as
[ci-and-merge.md](./ci-and-merge.md)). **Read this file before you take a card
from the Linear queue, open, split or close a card, or treat a `MEH-` id as
missing.**

---

## Working the queue

**Linear is the channel. Nothing arrives by chat.** At session start and after
each item, run **both** lanes. Lane A first, then Lane B, each Urgent → High →
Normal → Low. The card description is the full spec (§4 = the XML prompt);
authority is ADR-032: **§2.5** RED items stop before merge until the
adversarial reviewer (the fresh reviewer subagent, rule 5a) runs; **§2.6**
exploit-proving tests assert **behaviour**, never that the prescribed change
was applied.

### Lane A — `In Progress`: opt-in only

`state = In Progress · team = Mehamakor · labeled cc-queue`. In Progress means
started-and-unfinished, not assigned-to-CC. **An unlabeled card is not yours.**

### Lane B — `Todo` / `Backlog`: opt-out, then content-gated

`state = Todo OR Backlog · team = Mehamakor`, minus B1–B4. Labels exclude,
never admit.

- **B1 label:** `not-cc` · `post-launch` · `blocked-needs-sapir` · `needs-sapir`
- **B2 title substring:** `decision-first` · `HIGH-RISK` · `RED` · `SIGNAL-GATED` · `[מגירה]` · `ספיר מריצה` · `[ספיר` · `ידני`
- **B3 read the FULL description; skip silently (do not park) if:** an open
  question to Sapir · the fix needs a denied action (alembic
  `upgrade`/`downgrade`/`stamp`, prod mutation, force-push, editing
  `.claude/settings.json`) · it needs a brand/copy/design ruling not locked in
  BRAND.md or an ADR · you cannot state a pass/fail check you run yourself.
- **B4:** no open PR on the same files, no `feature/meh-<N>-*` branch on `origin`.

### On taking any card

Label it **`cc-queue` before the first edit**, either lane. Never on a card you
opened yourself. Empty Lane A is normal; empty Lane B = sweep done — say so, stop.

### Finishing, blocking, handing off

| Situation | Action |
|---|---|
| Finished | Card **Done** + batch summary as a card comment |
| Blocked | Back to **Backlog**, one-paragraph why, take the next item |
| Needs Sapir's hands (secrets, `.github/`, Railway, GitHub settings, VRT baselines) | Label **`not-cc`**, comment exactly what she must do, move on |

**Never idle, never wait for a message.**

---

## An unresolvable `MEH-XXXX` is archived-because-Done at least as often as missing — check the repo before treating it as open (MEH-1519 · MEH-1146)

`get_issue` returns the same "not found" for never-existed and archived-Done.
Before treating it as open, missing, or a Sapir action, run all three:

```bash
grep -n "MEH-<N>" HANDOFF.md docs/CHANGELOG.md
git log --oneline --all --grep="MEH-<N>"
git merge-base --is-ancestor <sha> origin/staging   # settles it
```

The tie is broken in the repo, never in Linear. The answer goes into the card
DESCRIPTION and any registry that carried the stale gate (rule 34).

### The two cases, because one of them is a near-miss and the other is not

Only the three commands resolve it (`MEH-360` never existed; `MEH-1948` was
archived).

---

28. **Single-dispatch rule — one prompt per ticket, from the ticket.** No ticket
    → numbered plan only; the prompt lives in the description; changes edit the
    description. Before dispatch: live Linear check, already-merged check,
    umbrella vs split (close one first), read the card's live attachments and
    `git ls-remote origin | grep <branch>`. **Read the branch number off the
    created card — never predict it.**

---

36. **Multi-PR work is split into Linear sub-issues, one per chunk — each PR
    `Closes` its sub-issue; the parent carries no `Closes` and is closed by
    Linear's auto-close-parent setting (MEH-2244).** **A sub-issue is opened
    just in time — when work on that chunk starts, right before its branch —
    never up front for every chunk** (MEH-4048: pre-opened chunk cards that
    nobody started filled the 250-card Linear limit; 21 were merged 29/11).
    Until then the chunks are a list (A/B/C) in the parent's description.
    Slug = sub-issue id; body ends `Closes MEH-<sub>` on its own
    line. Auto-close-parent is ON — so a parent that must stay open (e.g. a
    drain control card) never gets its docs sub-issue as a child.
    **The PR that finishes a card says `Closes`; a PR that leaves work on the
    card says `Refs` and adds `Remaining: <what is still open>`** (Sapir
    09/12: 27 of 38 merged PRs said `Refs`, and their cards stayed open after
    the last one). `linear-close-line-guard.sh` holds the line.
