# Patch: E2E skips on draft PRs (MEH-4226, part A)

Part A of [meh-4226-ci-waste.patch.md](./meh-4226-ci-waste.patch.md), which holds the measurement, the
diff and the sha256 values. It has its own row in `patch-register.tsv` because it
targets another file (`.github/workflows/e2e.yml`) than part B (`pr-checks.yml`),
so each half is checked for being applied on its own.
