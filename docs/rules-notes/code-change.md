# Notes to `.claude/rules/code-change.md`

Sources and precedents, moved out of the rule so that it stays short. The rule
itself is in [code-change.md](../../.claude/rules/code-change.md).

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
