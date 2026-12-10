# Keeping /privacy true to the code (MEH-3643, MEH-4435)

The privacy page (`frontend/app/[locale]/privacy/page.js`, texts under `privacy`
in `frontend/messages/he.json`) must say what the site collects, who outside
receives it, and what is shown publicly. Three checks hold it, so nobody has to
remember:

| What can drift | Held by | When it runs |
|---|---|---|
| A new database column (what data is kept) | `columns.tsv` + `tests/test_privacy_column_ledger.py` | every PR (pytest) |
| A new outside service: env var, setting, SDK, or an outside host written in code (who receives data) | `recipients.tsv` + `code-markers.tsv` + `tests/test_privacy_recipients.py` | every PR (pytest) |
| Anything else a change does with personal data: a new use, a new thing shown publicly, a new email | `Privacy:` line in the PR body (`scripts/checks/text-map-guard.sh`, paths in `docs/text-map.tsv`); the rule-5a reviewer reads it against the diff | every PR that touches models, migrations, deps, settings, schemas, the AI connector, sign-in, email / WhatsApp / push, analytics or the page |
| Clauses the industry carries and we never wrote | quarterly scheduled comparison with Wolt, Etsy, Airbnb and the Privacy Protection Authority's guidance, which opens a PR with proposals | every 3 months |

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
name yet (web push, YouTube video embeds and the Have I Been Pwned password
check, MEH-4214). Rows marked `off:<card>` are code that production does not run:
Apple sign-in is built but not offered (Sapir 08/12/2026), so the page does not
name Apple; whoever switches it on names Apple on /privacy in the same PR.
Both kinds count toward one ceiling, and their number only goes down.
