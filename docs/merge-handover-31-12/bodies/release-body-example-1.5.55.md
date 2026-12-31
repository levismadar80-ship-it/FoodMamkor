
**Approval:** Sapir, 30/12 23:40 (Israel), asked for a version by 09:00, and at 23:41, on the conditions written back (ready on staging, every check green, a good backup, charging off, no data deleted or changed): «מאשרת הכל». The speed budget was found spent afterwards (see below); that needs a word of its own: {BUDGET}

**א׳, gates** (commit `d1bdf0b35d`)
- [x] Queue batch of this commit: green
- [x] [Deploy](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52900387803) and [Post-deploy checks](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52900387746) on staging: success
- [ ] [Browser suite on staging, push](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52900387692): {PUSH}
- [ ] [Full run by hand, with every form](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52901064383): {FULL}
- [ ] [A whole order on two real phones](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52901091648): {PHONES}
- [x] Backup of this night: «Backup OK», 30/12 23:01 UTC, 1.8 MB. Restore drill: [28/12 04:12 UTC](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52222411330), success
- [x] Sentry, new in the last 12 hours, staging: four «N+1 query» notes on /producers (known, a speed task) and one refused WhatsApp test key of staging. No new error in the code
- [x] «מה חדש»: the entry for 1.5.55 (#8675), wording approved by Sapir

**ב׳, round on staging** (on this commit, 31/12)
- [x] Home, list, map, about and pricing, 390 and 1440: 200, no sideways scroll, no console error. The map shows businesses
- [x] The visitor's assistant: «מי מוכר לחם מחמצת?» gave bakeries with their towns
- [ ] Home pictures of this PR: the tool measured nothing new, but could not confirm which site version it photographed. By hand: staging's page names deployment `EGZnN9e3`, which is this commit's

| Feature | Done with a demo account | Result |
|---|---|---|
| A wording suggestion (#8644) | Eight real requests, the example of «מה חדש» three times | seven answers with every fact kept; one draft with no comma or «יום» was refused, with the message to write it by hand |
| Copy a product (#8638) | Menu of a product, «שכפול», 390 and 1280 | the form opens filled in, the name marked. Not saved: a new product writes to the shop's followers |
| A link copied by the icon at its end (#8526), Google guide (#8604) | Opened at 390 and 1440 | shown; the copying itself is held by its tests |
| «מה חדש» (#8675) | Owner's page, 390 and 1440 | both entries and their links |
| Order page in cards (#8420), video at once (#8567), message to the WhatsApp group (#8582), diet tags (#8470), who an update reaches (#8467) | Not done by hand | covered by their tests and by the browser suite |

**ג׳, switches:** no new environment variable that production needs before it goes up. One migration, `b8d2f6a4c1e7`, only adds one empty column (`alert_log.post_id`). Charging stays switched off.

**ד׳:** not repeated by hand: Google sign-in in Chrome, a WhatsApp code to a real number, emails to a real inbox.

## Behaviour that changed

- Views and clicks of businesses are counted from 31/12/2026, without our own test browsers
- A business's video is on its page at once, with no wait for approval
- New business photos are kept in our own storage
- An owner's followers get at most one alert a week
- The robot check of sign-up starts while a person types

## Reliability and speed (31/12)

- `SPENT: error budget spent 30%, speed budget spent 102%. Only reliability and security fixes are released`. Mostly 7/12 (about 1,400 slow answers) and 28/12 (about 1,330); 30/12 had about 70 of 13,900
- Vitals, everyone: `MET` (main content 1.9 s, jumps 0.013, tap response 150 ms)
- Vitals, Safari on iPhone: `MISSED`: tap response 504 ms (240 readings). It does not stop a release

## Not checked (no tool can)

Smoothness on a real device, the system share window, the Gmail app's own view, Safari's painting on Back.

Remaining: tag, GitHub release and back-merge of main to staging, by `release.py finish` after the merge.

Refs MEH-4467, MEH-3200
