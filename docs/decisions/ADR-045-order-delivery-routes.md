# ADR-045: A new order reaches the business on every route it works with, with a fallback ladder; the dashboard stays the one place an order is answered

**Status:** Proposed (the phase-1 schema waits for Sapir's OK; Fable reviewed this ADR on 08/12 and its findings are folded in)
**Date:** 2026-12-08
**Deciders:** Sapir Levi (07/12/2026 night: «מאשרת מה שתחליט»)
**Source:** MEH-4424; thread «Send orders to businesses beyond WhatsApp» (07–08/12/2026)

## Context
Sapir asked how a new on-site order should reach a business that already takes orders another way (its own system or POS, email, phone, a tablet), how Wolt and others do it, and for one generic solution with the edge cases thought through.

**Today** (`backend/app/services/product_order_outbox.py`, `_owe_born`): a new order owes `new_order` by WhatsApp to `producers.phone` (or the owner's verified mobile, MEH-3965) and by email to the owner's account; a `business_reminder` follows after 4 active hours (Shabbat and festivals do not count, `product_order_clock.py`); the order expires after the 24-hour answer window (`product_order_sweeper.py`) and the buyer is told. Delivery is an at-least-once outbox with one row per (order, kind, channel). Order staff (`producer_staff`, MEH-3526) can answer orders but receive nothing; a pickup point (`product_orders.pickup_location_id`) does not route to its own phone; a buyer's cancel reaches the business by email only.

**How the big platforms do it.**
- **One app is the source of truth, everything else is a copy with a fallback.** Wolt runs a merchant app on a tablet; an order not accepted in time is rejected automatically, and a closed app makes the venue appear offline ([Wolt: managing orders](https://merchant.wolt.com/en/aze/learning-center/manage-wolt-orders), [Wolt Merchant App](https://merchant.wolt.com/en/est/learning-center/use-wolt-merchant-app)).
- **A POS integration is optional and falls back to the tablet.** Uber Eats sends the order by webhook, the POS must accept or deny within 11.5 minutes, and a robocall to the store fires after 90 seconds without an answer, when enabled ([Uber Eats order notification](https://developer.uber.com/docs/eats/references/api/webhooks.orders-notification)). When the POS does not answer or rejects, the order falls back to the tablet and is typed in by hand ([Doshii](https://support.doshii.com/orders-and-docket-printing/troubleshooting/why-did-order-go-to-uber-eats-tablet)). Deliverect reports an order that expired unaccepted after 7 minutes ([Deliverect](https://help.deliverect.com/en/articles/15069831-uber-eats-solve-issues)).
- **Escalation on silence, then a clean close.** Flipdish phones the store when an order is not accepted within minutes, then rejects and refunds it ([Flipdish](https://help.flipdish.com/en/articles/9585356-how-does-auto-reject-work)). Toast emails the guest «call the restaurant» when an order is not approved within five minutes, and its new-order alerts to specific employees are configured separately ([Toast](https://support.toasttab.com/en/article/Guests-are-receiving-emails-saying-their-online-order-is-not-approved-and-to-contact-the-restaurant-How-do-I-turn-this-off), [Toast notifications](https://support.toasttab.com/en/article/Can-Toast-send-alerts-to-my-app-when-certain-things-occur-1493068611739)).
- **Webhooks to the business's own system** are signed (HMAC over id + timestamp + raw body), retried with backoff, and carry a stable id the receiver de-duplicates on ([Standard Webhooks](https://www.standardwebhooks.com/), summarised in [this guide](https://dev.to/young_gao/building-reliable-webhook-delivery-retries-signatures-and-failure-handling-40ff)).

**What is different here.** Our orders are requests with a 24-hour answer window, not 3-minute hot food, so escalation is measured in hours. 0 of 2,544 leads has a known POS (ADR-044 census), so the routes that matter now are people: the owner, staff, a second location, an email inbox. ADR-044 keeps orders out of the catalog API and writes nothing into a business's system.

## Decision

### 1. The dashboard is the system of record; every route is a copy that links back to it
An order is answered (confirm, propose a change, decline) only on Mehamakor: the dashboard, the button in the WhatsApp message, or the owner MCP. Every route carries the order and a link to answer it. No route can confirm by itself, and nothing is pushed into a business's POS. This is the Wolt shape (app first, POS optional) and keeps ADR-044.

### 2. Destinations: per business, additive, verified
A business can add up to `MAX_ORDER_DESTINATIONS` (5) destinations, each:
- `channel`: `whatsapp` or `email` in phase 1; `push` (the dashboard as the "tablet"), `sms`, `voice` and `webhook` later (section 6);
- `address`, an optional `label` («המטבח», «סניף רמת גן»);
- `step`: 1 = gets every new order at once, 2 = backup, gets it only at the reminder;
- `pickup_location_id`: optional; then it gets only orders for that pickup point;
- `staff_id`: optional; set when the destination is an order-staff member's (`producer_staff`). Revoking or leaving an active membership keeps the staff row (status «revoked»), so the delivery code treats a destination whose member is not `active` as removed, when the order is owed and again at send time; CASCADE covers a deleted pending invite;
- `verified_at`: a destination receives orders only after the person on it confirms it. **WhatsApp:** the person sends a short code to Mehamakor's WhatsApp number, the inbound path MEH-3965 already uses for the owner's mobile (`_owner_mobile`). We never send the first message, so an owner cannot make Mehamakor message an arbitrary number, and the inbound message is the opt-in Meta requires. **Email:** a hashed, expiring token in an email, confirmed by a POST on a page (a GET would be confirmed by link scanners), rate-limited per business. Changing `address` clears `verified_at`. This stops a mistyped address from receiving a buyer's order.

Unique per (business, channel, address), and an address equal to the owner route is refused, so nobody gets the same order twice. A removed destination that already received an order is soft-deleted (`removed_at`); one that never did is hard-deleted, so an add-and-remove loop cannot grow the table past the cap. The soft delete keeps the record of who received `new_order` survives for the cancel fan-out and for support; its unsent deliveries are skipped at send time. Only the owner or an admin manages destinations, never the `orders` staff role, and `pickup_location_id` must belong to the same business. `MAX_ORDER_DESTINATIONS` joins `CAPS` / `OWNED_TABLE_CAPS` in `backend/app/limits.py` (MEH-3022); its Hebrew 409 sentence goes to Sapir for approval (rule 22).

No destinations = exactly today's behaviour. The owner's own route (business phone + account email) stays and is not a destination row in phase 1.

### 3. The ladder, on silence and on failure
| When | Who hears |
|---|---|
| Order made | owner route + every verified step-1 destination for this order |
| 4 active hours, still unanswered | the same reminder as today on the owner route and step 1; step-2 destinations get the full `new_order` message (the reminder template carries no order details), only while the order is still `pending` |
| 20 active hours, still unanswered | owner route once more («last call»), and the order shows in the admin queue so Sapir can phone |
| 24 active hours | expiry as today; the buyer is told |

On failure: each destination has its own delivery row and retries, so one route never blocks the others. A destination is paused (`paused_at`) and the owner gets one email naming it when (a) 3 deliveries in a row failed for a reason tied to that address (an invalid or non-WhatsApp number, a hard email bounce), counted with an atomic `UPDATE … SET failures = failures + 1 RETURNING`, because two workers can finish rows at once; or (b) the person on it opted out («הסר»), at once. `pause_reason` keeps the two apart: the owner can lift a failure pause, never an opt-out. A refusal that hits every recipient (a paused Meta template, a provider outage) is not counted against any destination.

At send time every delivery re-reads its destination: removed, paused or no longer verified means the row ends `skipped`. A step-2 row waits 4 hours, so this matters.

### 4. Duplicates
- One delivery row per (order, kind, destination), unique in the database; the dispatcher keeps the existing lock-send-commit loop (at least once).
- Two staff answering at once: the callers of `product_order_state.apply_transition` lock the order row first (`product_order_actions.py`, `with_for_update`); the second sees the order already answered. Any new answering route must take the same lock.
- The dispatcher takes due rows from both tables oldest-first within one `BATCH`, so neither lane starves the other.
- A webhook (phase 4) carries the delivery row id as its stable `webhook-id`, plus the order's version, so a receiver can drop repeats and out-of-order updates.
- The buyer's own double submit is already held by the order idempotency key (MEH-3263).

### 5. Edge cases, and the answer to each
- **Business offline or on vacation:** vacation and special hours already close ordering. Routing is not the fix.
- **Unconfirmed order:** the ladder above, ending in the existing expiry.
- **Channel failure:** section 3 (per-destination retries, pause after 3, owner told once).
- **Order changed or cancelled after it was sent:** every **email** destination that received `new_order` also receives `buyer_cancelled`, as the owner does today. A WhatsApp destination cannot yet: there is no approved business-side «cancelled» template (`_business_text` has only a placeholder for it), so phase 2 submits one and its copy goes to Sapir (rule 22). Until then the WhatsApp new-order message's link shows the cancelled order. A custom request (`is_custom`) goes by email only, as today. A change the business proposed is answered by the buyer; since MEH-4467 (24/12) the same email destinations hear that she accepted it (`change_accepted`), and that an order expired (`expired`, `change_unanswered`).
- **Auto-confirmed orders:** the owner's WhatsApp is skipped today (`auto_confirmed`), the email still goes. Destinations follow the same rule: email destinations hear, WhatsApp destinations do not (phase 2 may add a «new confirmed order» template). Update 24/12/2026: that template is `product_order_auto_v1`, for the owner and WhatsApp destinations alike, on (`AUTO_APPROVED_LIVE`) since Meta approved it on 25/12/2026.
- **A pickup point removed:** a point is hard-deleted, and a destination tied to it is deleted with it (CASCADE), never widened to every order (orders keep `SET NULL` on the point; a destination must not). Its sent deliveries go too, so a later cancel of that branch's order reaches the owner route only.
- **Quiet hours:** Shabbat and festivals already hold every message of an observant business. A destination may set night quiet hours (phase 2): reminders wait for the morning; the 24-hour window does not stop at night, as today.
- **Several staff, several locations:** step and pickup point per destination; staff destinations come from `producer_staff` phones only after the staff member verifies.
- **Staff member removed:** deleting a destination deletes its unsent deliveries; nothing more is sent to it.
- **The business's own system:** an email destination is an inbox the business chose, the same as the owner's email today; what it does with that inbox is its own. A webhook into its system is phase 4 and needs an amendment to ADR-044 §2 («no … connector that sends or receives orders») and a re-read of the 21/11 legal opinion first. We never write into the POS.
- **Test businesses and staging:** the existing `is_test` and `scheduled_send_blocked` guards apply to destination deliveries too.
- **Owner-entered orders** (`source = owner`) owe the business nothing, as today.

### 6. Phases
1. **Destinations for WhatsApp and email** (MEH-4424): tables, outbox fan-out, ladder steps 1–2, cancel to every destination, pause after failures, owner API. No UI yet. (The owner chooses step 1 or 2 on screen since 26/12/2026, MEH-4467.)
2. **Dashboard screen + verification flow + quiet hours; web push to the dashboard** (`backend/app/services/push.py` exists). Needs approved Hebrew copy.
3. **«Last call» at 20 hours + admin queue.** A new notice kind on the owner route means replacing the `kind` CHECK of `product_order_notifications`, which is not expand-only: its own revision, its own review, and new copy.
4. **Webhook** (Standard Webhooks signing, retries up to 24 hours, auto-pause), only when a business asks.
5. **SMS or a voice call** for a business with no WhatsApp: needs a provider and new env vars, so Sapir decides.

## Amendment 08/12/2026 — verification and owner routes built ahead of the screen (MEH-4432)
Sapir asked (08/12, «מאשרת תתקן את כל מה שאמרת») to close the gaps found after phase 1, so part of phase 2 ships before its screen:
- **Owner routes** `/producers/me/order-destinations` (list, add, remove, new code). The business comes from the token; the owner needs a verified email. An owner's add starts with `verified_at` NULL; an admin add stays attested (verified at once).
- **WhatsApp verification** as §2 says: the owner's screen gets a 6-digit code and a wa.me link to our number, read from Meta (`display_phone_number`, no new env var). The code is an HMAC bound to the destination row and the number, 48 h; the inbound webhook matches it only from that number. A new code kills the old one.
- **Email verification**: a 256-bit token (sha256 stored), 7 days, at most one email per destination every 10 minutes, and only a send that left starts that clock. The page confirms on a button click only.
- **Per business** (§2's «rate-limited per business»): adds and resends share 10 a day per business, on top of the per-IP limits.
- Still phase 2: the screen itself (placement study first), quiet hours, push. The routes sit in `unwired-route-baseline.txt` as `pending-ui` until then.

## Amendment 26/12/2026 — each helper gets one kind of orders (MEH-4467)
Sapir asked why a branch hears about every branch, and approved on a card that staff and couriers are narrowed too. Shopify limits staff to locations and Square limits team members to theirs; one of three choices covers both here: every order, one pickup point's, or deliveries only. It is one rule (`backend/app/services/order_scope.py`) for order staff and for these addresses, so what a person sees and what they are told never differ. `orders_scope` is additive on both tables; the owner's own route always gets everything. The owner may change an address's choice without a new confirmation: the person already agreed to get this business's orders.

## Amendment 26/12/2026 — the admin routes are removed (MEH-4856)
The four routes `/admin/producers/{id}/order-destinations…` (list, add, remove, resume) never got a screen, and the owner's screen covers the need, so they are gone. This replaces «Only the owner or an admin manages destinations» in §2 and «an admin add stays attested» in the 08/12 amendment: **only the owner manages destinations, and every address is confirmed by the person on it.** A destination paused for failures has no resume: the owner removes it and adds it again, and the person confirms again. An opt-out stays final. Rows that an admin added earlier keep their `verified_at` and work as before.

## Schema (phase 1)
Two new tables, expand-only (ADR-007): `producer_order_destinations` (business, channel, address, label, step, pickup_location_id CASCADE, staff_id CASCADE, verified_at, verify_hash, verify_expires_at, failures, paused_at, pause_reason, removed_at, created_at; unique (producer_id, channel, address) among rows not removed) and `product_order_destination_deliveries` (order, destination, kind, outcome, send_after, attempts, last_error, sent_at; unique (order_id, kind, destination_id)). The deliveries live in their own table, not in `product_order_notifications`, because that table's unique index is (order, kind, channel): adding the destination means replacing that index, and the code still running during a deploy infers its `ON CONFLICT` from the old index, so order creation would fail for that window. The dispatcher reads both tables with the same composing code. Contract later: when the owner route becomes destination rows too, the two lanes fold into one (a card when phase 2 starts).

## Consequences
**Positive:** a business is reached where it works; staff and locations get their own orders; no route can silently swallow an order; nothing new is promised to a POS.
**Negative:** a second delivery table until the contract step; two new tables bump `EXPECTED_TABLES` in `pr-checks.yml`, a workflow patch a human or the Chrome keeper applies.
**Mitigations:** the dispatcher shares one composer for both lanes; the delivery table's comment names the contract card. The new `outcome` column follows `product_order_notifications.outcome` (not a status column for docs/STATE_MACHINES.md's sync test), the `EXPECTED_TABLES` patch a row in `docs/ci/patch-register.tsv`, and the outbox header's «Does NOT store a phone» line is corrected (a destination stores an address). The privacy policy gets a line on order details sent to addresses the business adds.

**Single-table alternative, checked and declined (Fable review):** Postgres 18 (`docker-compose.yml`) has `NULLS NOT DISTINCT`, but a four-column index still does not match the three-column `ON CONFLICT` in `_owe`, and a partial index is not inferred without its predicate. Two deploys (first an untargeted `ON CONFLICT`, then the index swap) would work, but a rollback would run the old `_compose`, which ignores `destination_id` and would send every destination's row to the owner. A separate table rolls back to unsent rows that end `stale`.

## Alternatives considered
- **Push orders into the business's POS (Wolt/Deliverect style)** — for: one screen for the business. Against: 0 known POS among 2,544 leads, ADR-044 and the 21/11 «not a marketer» decision.
- **Replace the owner route with destinations at once** — for: one lane, no second table. Against: an index swap on the order path during deploy, and every existing business migrated in one go.
- **A robocall at minute 2, like Uber Eats** — for: fastest answer. Against: our window is 24 hours; a call at the 20-hour mark (phase 5) fits it.
