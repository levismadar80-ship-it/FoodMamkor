# Site scripts (thread H)
Order, from the repo root on fresh staging (after 8232 and 8171), one commit each:
1. `test-debt.mjs` → copy to `scripts/codemods/`, add its row to `.claude/rules/scripts.md`, run with node. This one stays in the repo.
2. `duplicate-names.mjs` → copy to `scripts/codemods/`, run with node, take the copy out before the commit (one-off).
3. `clone-pairs.py` → same, with python3. It writes nothing if any place looks different; then fix its pattern, not its output.
Then: `clone-ratchet.sh --update-baseline`, `duplicate-name-guard.sh`, `eslint-ratchet.mjs --update-baseline`, tsc-ratchet, all vitest (many tests read source files, so «related» is not enough), `run-all.sh`.
A new worktree first needs `node scripts/postinstall.mjs` in `frontend`.
Docs PR (separate): `docs-cleanup.py` + `docs-decisions.tsv`, body `pr-docs-body.md`.

29/12: apply `patches/H/1-complexity.patch` (own PR, first), then `patches/H/2-item9.patch`, then the scripts above. `clone-pairs.py` expects item 9 to be in. Then `market-hardcode-guard.sh --write-baseline` if it says STALE.
