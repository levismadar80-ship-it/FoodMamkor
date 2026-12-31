## Summary

- 21 new WhatsApp texts for orders: a heading, short facts, and a button that opens the order, where today a long link stands in the text. Sapir chose a button in every order message; Meta approved the texts as utility messages.
- Nothing changes for anyone yet. Both switches are off (`ORDER_BUTTONS_LIVE`, `REMINDER_BUTTONS_LIVE`) until one real message has opened the order on a phone and on a computer.
- When they are on: today's text stays behind each new one, so a text Meta refuses costs the button and never the message. The same holds when the code that fills the new text fails.
- When they are on, a buyer who has not answered a change the business proposed gets one reminder (`change_waiting`): about four active hours later, never at night, only with at least half an hour left to answer. If the WhatsApp cannot reach a buyer with an account, the email about the change goes.
- An order the business declined or left unanswered says «לא אושרה» with buttons too (`product_order_declined_v2`).
- When they are on, a buyer's own cancel reaches the business by WhatsApp too, not only by email.
- Buttons go out from production only: Meta keeps the live address inside the text, so from staging one would open an order that is not there.
- The owner's preview shows the text that is sent, also for a business that takes the whole sum ahead.

Privacy: no new data. The link goes to the same phone as today; its key is on the button and no longer readable in the text
Skills: simplify, hebrew-content-writer, clarify
Cold read: fresh Sonnet subagent, the admin table of undelivered WhatsApps, 4 new labels, 4 judged, 0 rewritten
Fable: not needed — Sapir 25/12
Fix proof: the three new cases were run with each fix taken out, and each went red
Reuse: the fields of the message already composed, `pickup_route`, `pays_all_ahead`, `active_deadline`, `buyer_refund_line`, the fallback list of the outbox
Existing solution: extends the outbox's own fallback; Meta's URL buttons
Copy approved: Sapir, card «כן, כפתור בכל הודעות ההזמנה» (cmsg_012An1cYf6zVpChkmTfa5HWaXVxc42StBM51GYHhcuk3wn), 30/12 «מאשרת את כל ההמלצות» (cmsg_012An1cYf6zVpChkmTfa5HWaC3NoGDzg3aiat8VBQupcan) and «מאשרת» for the reminders' buttons (cmsg_012An1cYf6zVpChkmTfa5HWaC5aPNbdzEDV72psdJrZ5gf)
Pause on new order features (27/12): approved by Sapir in those messages, after the pause was set; switched off
Announced: n/a — switched off
Business types: pickup, delivery, parcels, custom requests; a custom request's reminder keeps today's text, because «לאישור או לדחייה» does not fit it
Real data: n/a — no real message was read or sent
Reviewer: Sonnet, twice. The buttons: 4 findings, all fixed with tests. The reminder and its migration: 8 findings; 4 fixed (a send could slip into the night, turning the switch off left waiting reminders to go, a downgrade left rows that would block the queue, a test did not check the hour), one sentence in the docs corrected, 3 answered: a buyer whose WhatsApp fails already had the email with the deadline; a custom request gets the words of the first message, which Sapir approved; the owner's preview shows the reminder only when the switch goes on (in Remaining)
New tests: `tests/test_order_whatsapp_buttons.py`, through the real outbox; no existing file covers these texts
Wording list: two lines added to `brand-lexicon-baseline.txt` for «אני מגיע/ה לאסוף», the button that is already in today's reminders

## Checks

- Migration `f3a8c1e6d4b9`: only widens the CHECK of `product_order_notifications.kind`; no row changes. Its parent is staging's head of 31/12 (`b8d2f6a4c1e7`). After the second group lands the parent becomes `e4a7c1f9b3d6`.
- 205 related server test files on the tip of `feature/meh-4467-order-ready-map`, which contains both branches: 4,725 passed. All repo guards before the last small fix: 137 of 138, the one being `file-size-ratchet` (see the handover). mypy and ruff clean. The site's own tests, the full CI and a browser were not run: beyond 8242, `frontend/` gets label texts and a list of kinds.
- Not checked: a real message. That is the next step, before either switch goes on.
- The `file-size-ratchet` guard fails while group 2 is not on staging (26 lines in `product_order_outbox.py`, part of them from 8242); measured on top of group 2 it is about 17, under the limit of 20.
- `docs/CHANGELOG.md` and `HANDOFF.md` go in a docs PR.

Builder-Model: claude-opus-5-6

Refs MEH-4467
Remaining: on the day the switch goes on, add the reminder to the owner's preview (`WHATSAPP_KINDS`); an English text for the reminder; the test message and the switches; the map in «ready for pickup» (its own branch, after the pause); three texts to businesses that join, still in review at Meta

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2a7vqBuqE3UWeRoFM3
