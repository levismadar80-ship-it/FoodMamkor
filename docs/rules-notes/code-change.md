# Notes to `.claude/rules/code-change.md`

Sources and precedents, moved out of the rule so that it stays short. The rule
itself is in [code-change.md](../../.claude/rules/code-change.md).

## Rule 50, Sapir's words

23/12/2026: «איך אני יודעת אם באמת תיקנת מהשורש או שמת פלסטר», then «כן ותאמץ
את מה שגוגל עושה». 24/12/2026, on the order for a fix: «לאמץ את השילוב של
מיקרוסופט וגיטהאב ואת גוגל». 30/12/2026, on the `Pattern:` line, the monthly
list of types that came back and the wider post-mortem: «מאשרת הכל».

`Pattern:` is asked for and the skill mehamakor-past-bugs is not: in the trial
of 27/12 a reviewer with the skill and one without it found the same 8 of 15
old bugs (docs/audits/past-bugs-2026-12-27.md).

## Rule 50, «The order for a fix»

Sources, read through search excerpts on 24/12: Microsoft
(«root cause, then find and patch all variants together»,
msrc.microsoft.com/blog/2018/08/vulnerability-hunting-with-semmle-ql-part-1;
in the product and then across products,
azure.microsoft.com/blog/microsoft-azure-security-expands-variant-hunting-capacity-at-a-cloud-tempo)
and GitHub (a known bug as the seed of a search, then a standing query for
it, github.blog/engineering/how-github-uses-codeql-to-secure-github).
Precedent: smooth scrolling that ignored the reduced-motion setting was
fixed in single files; one search on 24/12 found it in 22 more places.

Why design and wording too (24/12/2026): of the 99 `fix` PRs opened since 23/12,
97 carried `Prevents:`, which a guard asks for, and 10 carried `Siblings:`,
which nothing asked for yet. Sapir's card the same day: «כן, גם עיצוב וטקסט».

## Rule 52, orders, prices and stock; review findings

Sapir approved it on 26/12/2026 («כן לשלושתן», to the wording «כל שינוי
בהזמנות, במחיר או במלאי נבדק גם יחד עם מה שהוא נוגע בו, וכל ממצא של ביקורת
הופך לכרטיס או נסגר עם סיבה»). The same day, a comparison with public bug
lists of other shops found bugs such as a price changed mid-order and a
rescue-bag price of 19.90, where one change met a flow its own tests did not
run (project files, bug-comparison-2026-12-26).

Why GitHub issues when Linear is full: the Linear free plan caps non-archived
issues at 250, and creates were refused again on 26/12. The recurring checks
already open GitHub issues for the same reason (docs/ci/recurring-checks.patch.md).

## Rule 50, `Missed by:` and what a check cannot see

Sapir 01/01/2027, «איך אתה תוכל לדעת את זה לפני שאני אגיד לך לבדוק», then
«מאשרת אז תתקן». `bug-history.py --returned` for December: one rule kept in
several places was fixed 39 times (27 in November), a text that promises what the
site does not do 24 times (14). Both types had a check, and both checks read only
the places already listed in them. All fixes rose too (502 to 654), so the share
grew less than the count. So a type that has a check and comes back says why the
check missed it, and every check in scripts/checks says in its header what it
never looks at. The question is asked once per fix, so it holds only the types in
docs/bug-history.tsv; a new type is still found by a person.
