# Notes to `.claude/rules/testing-specs.md`

Reasons and measurements, moved out of the rule so that it stays short. The rule
itself is in [testing-specs.md](../../.claude/rules/testing-specs.md).

## Three questions before a new test file

In the 30 days to 24/12/2026 the suite grew from 1,768 to 3,012 test files, as
fast as the product code, and 46 were deleted. Each one costs CI time on every
full run and a read whenever the code it covers changes.

## Monthly clean-up of tests

In one study about a fifth of the deletions of tests that looked spare lost
coverage (hifromajay.github.io/papers/msr25.pdf, summary only). That is why a
case is proven spare before it is deleted.
