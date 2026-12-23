# Patch — new workflow `squawk.yml`: lint the SQL of every new Alembic revision (MEH-4275)

> **Status: applied 23/12/2026** by an ordinary PR (MEH-4766), with the action pins of the other workflows. Prepared 08/12/2026. Sapir approved squawk in CI on 08/12
> (card «שניהם», thread «Prepare the site to run in another country»). The file
> to paste is [`squawk.yml`](./squawk.yml), byte for byte, as
> `.github/workflows/squawk.yml` (the sandbox cannot write `.github/workflows/**`).
> sha256 of the prepared file:
> `6eb8fd6515053c60994f5af9d2eecb3115c3f04b4ac7a211eb8cd062534109d6`.
> The register row moves to `applied` in the PR that carries the workflow.

## 1 · Why

A migration that takes a strong lock on a busy table stops every read or write
on it until it finishes. The MEH-4275 audit (04/12) found it across the history:
22 plain `CREATE INDEX`, 62 constraints added without `NOT VALID`, one revision
setting `lock_timeout`. History has already run; this checks what comes next.

## 2 · What it adds

- **When:** a PR touching `backend/alembic/versions/**`, `backend/alembic/env.py`
  or the script. No secrets, so fork PRs run it too.
- **What:** `uv sync` for alembic, `squawk-cli` 2.75.0 through `npm ci
  --ignore-scripts` on `scripts/ci/squawk/package-lock.json` (integrity-pinned;
  the binary is an optional per-platform package, no install script). This is
  the unscoped `squawk-cli` and its `@squawk-cli/*` binaries, not the
  compromised `@squawk/` scope listed in docs/SECURITY.md. Then
  `scripts/ci/squawk-new-revisions.sh --self-test` (control) and the lint of each
  revision the PR adds, rendered offline with `alembic upgrade <down>:<rev> --sql`.
- **Fails on:** require-concurrent-index-creation, adding-not-nullable-field,
  adding-required-field, ban-drop-column, ban-drop-table, changing-column-type,
  require-lock-timeout, syntax-error; also a revision it cannot render, a
  missing tool and a bad base ref (nothing reads as clean unchecked).
  **Warns on:** constraint-missing-not-valid,
  adding-foreign-key-constraint, prefer-timestamp-tz (why: the script header).
- **Escape hatch:** `# squawk-ok: <rule> — <why>` in the revision file; a
  waiver without a reason fails, and every waiver is printed.
- **Advisory, not a merge gate:** it is not a leg of `CI gate`. Making it one
  means a job in `pr-checks.yml`; left for later, said in docs/MIGRATIONS.md.

## 3 · Measured before pasting (08/12, local, squawk 2.75.0)

- `--self-test`: 2 failing cases, 1 warning, 1 clean, 1 silenced, 1 unparsable,
  1 real revision rendered (2bfca0f512a7), all as expected.
- `--base no-such-ref` → exit 2.
- Over the 17 revisions added to staging since 04/12: 3 would have failed (a plain
  `CREATE INDEX`), 11 got warnings, 0 could not be rendered.

## 4 · How to apply

Claude in Chrome (keeper thread): GitHub web editor → new file
`.github/workflows/squawk.yml` on this PR's branch, paste `docs/ci/squawk.yml`,
commit. Then check the committed file's sha256 against the one above, run
`python scripts/ci/ci_catalog.py` and commit `docs/CI_CATALOG.md` +
`docs/ci/catalog.tsv` (ci-catalog-guard), and move the register row to
`applied` in the same PR.
