## Summary

- «ההזמנה מוכנה לאיסוף» in WhatsApp can open with a map of the pickup place, above the text and the same two buttons. Sapir chose a map in this message only.
- Nothing changes for anyone yet: `READY_MAP_LIVE` is off.
- The map goes only where the buyer may already see the exact street. An approximate place, a place without coordinates or an order without a pickup number gets the same message without the map, and so does an order whose map Meta refuses.

Privacy: no new data. The same street the order page's navigation shows this buyer, sent to the same phone
Skills: simplify, hebrew-content-writer, clarify
Cold read: fresh Sonnet subagent, the admin table of undelivered WhatsApps, 1 new label, 1 judged, 0 rewritten
Fable: not needed — Sapir 25/12
Reuse: `pickup_navigation_place` (the order page's own rule for who may see the street), the outbox's fallback list
Existing solution: Meta's location header; no library
Copy approved: Sapir, card «רק מפה, כשמוכן לאיסוף» (cmsg_012An1cYf6zVpChkmTfa5HWaGhkDg7jNSdWSsgk72KEBBx)
Announced: n/a — switched off
Business types: pickup only
Real data: n/a — no real message was sent
Reviewer: Sonnet, together with the reminder: no finding on the map; an approximate place cannot reach it
New tests: n/a — cases in `tests/test_order_whatsapp_buttons.py`

## Checks

- 205 related server test files on the tip of `feature/meh-4467-order-ready-map`, which contains both branches: 4,725 passed. All repo guards before the last small fix: 137 of 138, the one being `file-size-ratchet` (see the handover). mypy and ruff clean. The site's own tests, the full CI and a browser were not run: beyond 8242, `frontend/` gets label texts and a list of kinds.
- Not confirmed: the exact shape of the location header. Meta's page could not be opened from here; it is written from a search summary of https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/utility-templates/location-templates/. If it is wrong, Meta refuses it and the message goes out without the map.
- Before the switch: one real message on an iPhone, an Android phone and a computer.

Builder-Model: claude-opus-5-6

Refs MEH-4467
Remaining: the real message and the switch

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2a7vqBuqE3UWeRoFM3
