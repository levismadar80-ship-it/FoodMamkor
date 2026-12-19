# Keeping /privacy true to the code (MEH-3643, MEH-4435)

The privacy page (`frontend/app/[locale]/privacy/page.js`, texts under `privacy`
in `frontend/messages/he.json`) must say what the site collects, who outside
receives it, and what is shown publicly. Three checks hold it, so nobody has to
remember:

| What can drift | Held by | When it runs |
|---|---|---|
| A new database column (what data is kept) | `columns.tsv` + `tests/test_privacy_column_ledger.py` | pytest, on a PR whose paths match the `backend` filter of `pr-checks.yml` (see below) |
| A new outside service: env var, setting, SDK, or an outside host written in code (who receives data) | `recipients.tsv` + `code-markers.tsv` + `tests/test_privacy_recipients.py` | pytest, on a PR whose paths match the `backend` filter of `pr-checks.yml` (see below) |
| Anything else a change does with personal data: a new use, a new thing shown publicly, a new email | `Privacy:` line in the PR body (`scripts/checks/text-map-guard.sh`, paths in `docs/text-map.tsv`); the rule-5a reviewer reads it against the diff | every PR that touches models, migrations, deps, settings, schemas, the AI connector, sign-in, email / WhatsApp / push, analytics or the page |
| Clauses the industry carries and we never wrote | quarterly scheduled comparison with Wolt, Etsy, Airbnb and the Privacy Protection Authority's guidance, which opens a PR with proposals | every 3 months |


**When pytest runs (as of 18/12/2026).** On an ordinary non-draft code PR, the full pytest suite runs when the
`backend` or `workflows` filter in `.github/workflows/pr-checks.yml` matches
(`backend/**`, `tests/**`, `.github/**`, …). On eligible label or body
updates, CI may reuse results for the same commit and base instead. Until the patch in
[`docs/ci/backend-filter-inputs.patch.md`](../ci/backend-filter-inputs.patch.md)
is applied, a PR that changes only `frontend/package.json`, `frontend/messages/*.json`
or `docs/privacy/*.tsv` skips them, and the break shows first on the next run that
does start pytest, after the merge (PR #6758).
After it is applied, those files start pytest too, and a PR that changes only
frontend source (a new outside host or environment variable in `frontend/app`,
`components`, `lib` or `hooks`) runs `tests/test_privacy_recipients.py` in the
no-database leg `Frontend-reading tests (pytest, no DB)`, which `CI gate` requires
on such a PR. `tests/test_privacy_column_ledger.py` reads only named files, which
the filter lists. If the separate [full-batch proposal](../ci/backend-filter-readers.patch.md)
is applied and its override is enabled, Mergify batches run the full
suite regardless of those filters.

## The three questions behind a `Privacy:` line

1. **Collection:** does the change collect a new kind of data, or the same data
   from a new place?
2. **Movement:** does any of it leave Mehamakor (a service, an AI assistant, a
   business, the public page)?
3. **Control:** can the person see, change or withdraw it, and how long is it kept?

If any answer is new, `/privacy` gets a line in the same PR (Hebrew copy through
`hebrew-content-writer` + `clarify`, then Sapir's word-for-word OK, workflow rule
22), and the line reads `Privacy: /privacy updated — <where>`. Otherwise
`Privacy: n/a — <reason>`.

For question 3, how long each table is kept is in
[`docs/data/retention.tsv`](../data/retention.tsv); a new table without a row
there fails `tests/test_table_rules.py` (MEH-4460). A window `/privacy` promises
must match its row.

## Known gaps

Rows marked `pending:<card>` in `recipients.tsv` are recipients the page does not
name yet (none since MEH-4214 named web push, YouTube and Have I Been Pwned,
09/12/2026). Rows marked `off:<card>` are code that production does not run:
Apple sign-in is built but not offered (Sapir 08/12/2026), so the page does not
name Apple; whoever switches it on names Apple on /privacy in the same PR.
Both kinds count toward one ceiling, and their number only goes down.
