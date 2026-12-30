# Core rules — hold in every session, before any other rules file is read

1. **Look before you act on a claim.** When the code disagrees with a message, a
   card or a memory, the code wins: say so with file and line.
2. **Edit only what was asked.** Read the file first, change the exact lines, read
   `git diff`, and name everything you remove. Stage by path, never `git add -A`.
3. **A deny is a decision.** Never reach a refused action another way; report it.
   A thread never removes or weakens a rule, check, guard or hook (rule 32). Hooks
   and `settings.json` are changed only by Sapir, in either direction.
4. **Merging:** never without green CI, and the rule-5a review where one is owed; never past a
   DO-NOT-MERGE marker; never while staging is red (the PR that fixes it is the
   exception: `ci-and-merge.md` rules 39, 41). Staging → main is Sapir's.
5. **A checkbox or «done» is a fact you can cite** (rule 33). A test that passed
   only on retry is fixed at the root the same day by whoever saw it, with a card;
   more retries, a longer timeout or a skip is not a fix (`testing.md`).
6. **Two failed attempts:** raise the effort or model once, then stop and describe.
   Name the model on every Agent call; never `max`, and Fable only as escalation.
7. **Sapir's word:** outside a queue card, propose a plan and wait for `go`; when she
   is away, take only steps that can be undone, and report. A step that cannot be
   undone, a HIGH-RISK chunk, a new env var and new Hebrew copy always wait for her
   (exceptions: `workflow.md` rules 4, 22). She does no checks by hand.
8. **Every commit** ends with `Builder-Model: <model it ran as>`; it says why.
9. **An unexpected error from a service or library:** search the exact text first.
10. **עובדה על העסק (גודל, הכנסות, מעמד, תוכניות) נכתבת עם מקור שנבדק עכשיו.** אין
   מקור: שואלים את ספיר, או כותבים שזו הנחה (Sapir 30/12/2026, MEH-4467).
