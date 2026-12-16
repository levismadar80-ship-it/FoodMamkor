# Apps Script — recurring checks that run in Google, for free

Workflow rule 49 (Sapir 16/12/2026): a recurring check is code on a free
clock, not a Claude scheduled task. These scripts run in Sapir's Google
account, so they reach Drive and the sheets without any secret in the repo.
Each one has its row in [docs/ops/recurring-checks.md](../../docs/ops/recurring-checks.md).

| Script | Replaces | Trigger |
|---|---|---|
| `linear-backup.gs` | «גיבוי כרטיסי Linear לדרייב» | time-driven, Tuesday and Saturday, 23:00–24:00 |
| `outreach-queue.gs` | «בוקר פניות» (inside the leads sheet's own Apps Script project) | time-driven, every day 08:00–09:00; it sends only Sunday–Thursday when a row is due |

## Setting one up (once, about 5 minutes)

1. script.google.com → New project → paste the file → Save.
2. Project settings → Script properties: add the properties named at the top
   of the file. The values are never written in the repo (it is public).
3. Run the function once by hand and allow the permissions it asks for.
4. Triggers (clock icon) → Add trigger → the function, «Time-driven», the
   day and hour in the table. One trigger per row.
5. In `docs/ops/recurring-checks.md`, set the row to «Apps Script, פעילה».

A script emails its owner only when it fails. A run that finds nothing sends
nothing.
