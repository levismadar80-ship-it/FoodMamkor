
## Summary

- The update form asks «מתי לפרסם?» after «כמה זמן להציג?»: «עכשיו» (chosen, as today) or «במועד אחר», with a date and an hour up to 90 days ahead. Sapir chose the place from a picture, 30/12/2026 («כן, לפי ההמלצה»).
- Until its time only the owner and the admin see the update. It is listed apart, under «עדכונים מתוזמנים», with the time it goes up, and can be deleted. It holds one of the 10 places.
- A job every 5 minutes puts it on the page once, counts its days from then, and only then sends the alert to followers. The weekly limit per customer is the same.
- The text is checked when it is written. One that the AI check was unsure about goes up with no alert, as an update that goes up at once.
- The owner's AI app shows the time a waiting update goes up, and the times of all updates are on the Israel clock (they were UTC).

## Type

- [x] Feature

Skills: hebrew-content-writer, clarify, simplify, critique, polish, screenshot-review, business-type-check, israeli-privacy-shield
Reviewer: rule-5a (stored data, messages to customers), fresh Sonnet subagent with narrow questions: 4 findings, all fixed: the column type of the migration, UTC times in the AI app, one failing alert that held back the others, the last day the calendar offered. No reader of the table shows a waiting update to a customer
Security review: no findings. The time is checked on the server (not past, at most 90 days), and the routes keep the owner and admin checks they had
Fable: not needed — Sapir 25/12, additions pass on checks
Migration: `c6e9b1d4f8a3`, two new columns on `producer_posts` (`publish_at`, nullable; `alert_held`, default false); no existing row is changed. Not run here, CI runs it forward, back and forward. Its parent is set again when its turn in the merge order comes
Copy approved: «מתי לפרסם?», «עכשיו» and «במועד אחר», Sapir 30/12/2026 («כן, לפי ההמלצה»). The rest is generic form text (rule 22, Sapir 09/12)
Cold read: fresh Sonnet subagent, 6 pictures, the 9 new strings on them judged, 3 changes: waiting updates in a list of their own, the line about the alert says the weekly limit, the missing time is said at the field

## Big sites

Google Business Profile has «Schedule this post» in the update form and then a date and a time. Meta Business Suite publishes now or at a chosen time and lists what waits in its Planner. Read in search results, 30/12/2026 (Google from its help page, Meta from third-party guides).
Existing solution: the update form, `DateTimeField`, the follower alert and the job runner were in the repo and are used

## Real data

Not run on the live database: the thread cannot reach it. Tried with updates that wait, that are due, that the AI was unsure about, and of a business that is not on the site.

Announced: a line in «מה חדש» of the release that carries it; the owner sees the question in the form
Outreach: n/a — not part of what businesses are told
FAQ: n/a — no answer is about it
Guides: n/a — no guide describes updates
Terms: n/a — nothing the terms describe changed
Business types: T1–T10 walked; every type can write an update, and nothing in the question is about products or opening hours
Privacy: no personal data; two facts about the business's own update, with the same deletion after 90 days
Reuse: `PillChoice`, `DateTimeField` (new `min`, `max`, `error`), `israelWallClockToIso`, `fire_alerts`, `job_heartbeat`; new `services/producer_posts_job.py`
New tests: `tests/test_meh4467_scheduled_posts.py` — nothing covered an update that waits
Mutation: n/a — no file of the mutation set changed

Screenshot pages: /producer/dashboard/offer
Screen order: the text, a photo, how long, when, the date and hour, the holiday line, who gets the alert (only «עכשיו»), the button, live updates, scheduled updates; said twice: nothing; removed: nothing
Screens: phone: 390, date and hour share one row; tablet: 768, the same; computer: 1440, the date and hour take up to 448px
Screenshots: https://claude.ai/artifact/2roVbNw4e76YUTQWpDFNu8 (390, 768 and 1440, own local run with sample data)
Own pictures: now, another time, the calendar, a missing time, a chosen time, after the save. CI opens the page with «עכשיו» only. Not pictured: the admin's list, where one date changed
Self-check: six states at three widths captured and read. The measured checks named only the «כלים» tab, which is on staging and is not changed here

Tests: 11 backend test files on updates, alerts, jobs and the AI app, 246 passed, and the AI tool contract, 434 passed; vitest on the form, the admin list, the date field and group buys, 461 passed; 135 of 136 repo guards passed, and the last (a name used twice) passes after a rename

## Remaining risk

- An update goes up to 5 minutes after the time she chose.
- If the server stops between putting an update up and sending its alert, that alert is not sent. It is never sent twice.
- A waiting update can't be edited, only deleted and written again, as every update today.

Refs MEH-4467
Remaining: the approvals screen for the admin, in its own PR

---
_Generated by [Claude Code](https://claude.ai/code)_

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2XhW6qusQDkChKy5Hj
