# Rules notes: why each rule exists

One file per rules file (`workflow.md` here belongs to
`.claude/rules/workflow.md`), with the same headings. It holds what explains a
rule and does not change what to do: the date, Sapir's words, the incident, the
measurement, the source. No session loads this folder; read a rule's note
before you weaken or re-open the rule.

- **Adding a rule:** the rule itself goes in the rules file, in the shape of
  `docs/STANDING_RULES.md` «Where a rule goes». Its story goes here, in the
  same PR.
- **Older stories** are in `docs/rules-history/`: frozen copies of the rules
  files from before each trim. Those are never edited, so new notes go here.
- **What keeps the rules short:** `scripts/checks/always-loaded-rules-cap-guard.sh`
  caps each rules file in bytes (`scripts/checks/rules-size-caps.tsv`), and no
  PR may raise the total.
