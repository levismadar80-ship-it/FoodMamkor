# State machines

**Last reviewed:** 2026-11-17 · **Owner:** whoever changes a status column or a transition

Every status in the product, who can move it, and where the move is written.
This is the current picture. How each one was found, and the reasoning behind
each fix, is in the audit:
[docs/audits/2026-11-implicit-state-machines.md](./audits/2026-11-implicit-state-machines.md).

Paths are under `backend/app/`. A line number is where the transition is
written on the day of the review; the function name next to it is what to grep
when the line has moved.

## What does not exist

- **Cart.** There is no cart or basket, in the backend or the browser. Customer
  money never passes through the site (ADR-042). The nearest thing is a
  sessionStorage key that carries a group-buy quantity across a login
  (`GroupBuyDetailClient.jsx`, `group_buy_draft_qty_<id>`).
- **Product orders.** The tables and the transition table exist
  (`models/product_orders.py`, `services/product_order_state.py`), but no route
  creates or moves an order, and every route in `routers/product_orders.py`
  answers 404 while `product_orders_enabled` is false. Add the machine here in
  the PR that mounts the first order route.
  (Stale since MEH-3263 mounted the order routes; the machine still waits for
  its section.) MEH-4200: an order the business adds itself
  (`routers/product_order_owner_add.py`, `source = 'owner'`) is created
  `pending` and moved to `confirmed` by the business in the same request, so
  it never waits for an answer and has no `change_proposed`.
  MEH-2109: the owner MCP server (`services/mcp_owner_orders.py`,
  `POST /mcp/owner`) makes three of the business's moves, through the same
  `services/product_order_actions.py` functions as the dashboard:
  pending → confirmed (`confirm_order`), pending → declined
  (`decline_order`), pending → change_proposed (`propose_order_change`). `update_order_status`
  (`services/mcp_owner_order_status.py`) makes the later ones: ready, handed,
  no_show (and back) and cancelled. Each needs a preview and a confirm token
  first; no new state or transition.
  `edit_order_items` changes an order's lines and never its status.
  The customer MCP server (`services/mcp_customer_orders.py`,
  `POST /mcp/customer`, MEH-2109 step 3) makes the buyer's moves through the
  same functions as the site: it creates an order (`send_order` →
  `create_order`, born `pending` or auto-`confirmed` as on the site),
  cancels one (`cancel_my_order` → `buyer_cancel`) and accepts a change
  (`accept_order_change` → `buyer_accept_change`, change_proposed →
  confirmed). Each needs a preview and a confirm token first; no new state or
  transition.
  One move happens off any route: when a business is taken off the site,
  `booking_cancellations.delist_business` calls
  `product_order_actions.release_unaccepted_orders`, which moves its
  `pending` and `change_proposed` orders to `cancelled` as the system
  (MEH-3768); `confirmed` and `ready` stay open.
  Day orders (MEH-4012, `time_coordinated`): `pending` → `confirmed` is never
  automatic, and the business's confirm, or its `change_proposed` (which the
  buyer's yes turns into `confirmed`), must carry the hand-over hour
  (`services/product_order_handover.py::set_handover`). Such an order can be
  agreed until its day's span ends (`answer_by`), and the buyer's cancel cutoff
  and the business's `no_show` run from the agreed hour (`agreed_start`,
  `agreed_end`), not the span.
  Custom requests (MEH-4390, `is_custom`, `POST /product-orders/custom`): a
  day order with no lines and an estimate of 0, born `pending` with 48 hours
  to answer. `pending → confirmed` by the business is refused (409
  `CUSTOM_NEEDS_PRICE_DETAIL`); the only way to `confirmed` is
  `change_proposed` carrying a total (422 without one) that the buyer accepts.
  MEH-4296: `POST /producers/me/product-orders/bulk` `{action: confirm|ready,
  order_ids}` (owner and order staff, up to 50) makes pending → confirmed or
  confirmed → ready for several orders, one by one through the same
  `business_confirm` / `business_simple_move` as each card's button, each in
  its own savepoint; an order the move is refused for stays as it was and is
  counted as skipped. No new state or transition.
  MEH-4770: `no_show` has one way back, for a mark made by mistake:
  `POST /producers/me/product-orders/{id}/undo-no-show` (owner and order staff)
  returns the order to the status it was marked from (`confirmed` or `ready`,
  read from the event log), clears `closed_at`, logs a row and sends nothing.
  It is `reopen_no_show` in `services/product_order_state.py`, outside
  `TRANSITIONS`, so the confirm and ready routes still refuse a closed order.
  The phone block and the no-show counts read the status and follow. The block
  counts only orders whose last `no_show` row is by the business's own account:
  a mark by the order staff closes the order and does not count towards the
  block (MEH-4467). It still shows in the business's own no-show count for that
  customer and asks for a new phone code on a device that had one. Rescue
  bags and group buys have no such undo. An order whose buyer
  deleted the account stays closed (409, and no button).
  MEH-4034: `confirmed → ready` exists for a pickup only. `apply_transition`
  refuses it for a delivery (409 `READY_NOT_FOR_DELIVERY_DETAIL`), whoever
  asks; a delivery goes from `confirmed` straight to `handed`. MEH-4293: the
  same for a parcel (`fulfilment = shipping`, «משלוח לכל הארץ»): «handed» is
  the day she sent it. MEH-4467: the buyer reads «החבילה יצאה לדרך» and not
  «נמסרה», and is asked for a review only after the days on the way
  (`backend/app/services/product_order_parcel.py`; no carrier reports arrival,
  so there is no «arrived» status).
  MEH-4296: `POST /producers/me/product-orders/sold-out` («נגמר» for a day)
  is one more business way out: an order of that day that held only the
  product moves pending → declined or confirmed / ready → cancelled through
  `business_simple_move`, with the note «אזל המלאי של …». Orders that keep
  other lines keep their status (a line and the total change, no event row).
  Order edit (26/12/2026): `PUT /producers/me/product-orders/{order_id}/lines`
  changes the lines of a `confirmed` / `ready` order and never its
  status; it writes one event row whose `from_status` equals `to_status`, with
  the change in `note` (`backend/app/services/product_order_edit.py`).
  Running late (27/12/2026, MEH-4035): `POST /producers/me/product-orders/{order_id}/late`
  moves the hour of a `confirmed` order to a later one the same day and never
  its status; it writes one event row whose `from_status` equals `to_status`,
  with both hours in `note` (`backend/app/services/product_order_late.py`).
  A request to move (MEH-4467, switched off by `MOVE_REQUESTS_LIVE`): `product_orders.change_asked_at` is
  a timestamp beside the status, not a status. The buyer of a `confirmed` order
  sets it (`POST /product-orders/status/ask-change`, three times at most), the
  business clears it with a yes or a no
  (`POST /producers/me/product-orders/{order_id}/change-request/answer`), and any
  move out of `confirmed` drops it. A yes moves the slot or the address and
  writes one event row whose `from_status` equals `to_status`
  (`backend/app/services/product_order_move_request.py`).
  Paid mark (MEH-3962): `product_orders.paid_at`, a timestamp beside the
  status, not a status, and no event row. The business or its staff set it on
  a `confirmed` / `ready` / `handed` / `no_show` order and clear it on any
  (`POST /producers/me/product-orders/{id}/paid`,
  `services/product_order_paid.py`, row locked). A second writer since
  09/12 (MEH-3962, the payment log): `POST …/{id}/payments` sets it when the
  logged payments reach the price, and `DELETE …/payments/{payment_id}`
  clears it when what is left falls below (`services/product_order_payments.py`,
  the same row lock). "Owed" = no mark and
  `confirmed` / `ready`, or `handed` from 28/11/2026 (`OWED_HANDED_SINCE`).
- **Paid subscription.** `business_billing.state` has five values
  (launch / notice / active / page_only / unpaid). Code writes four of the
  moves (table 6, "Billing state"); nothing writes `unpaid`, and `active`
  is left only for `page_only`. `page_only` is not a track (that was dropped on
  24/12/2026): it is a business whose notice ended with no approval. A monthly
  statement stops at `due`: nothing writes `paid` or `unpaid` until a payment
  provider is connected.
  `BILLING_PHASE` is `"launch"`, so every paid tool is open to everyone.

## 1. Account (`users`)

There is no soft-delete: deletion removes the row.

| Field | Values |
|---|---|
| `role` | consumer · producer · admin |
| `is_blocked` | false · true |
| `email_verified` | false · true |
| `token_version`, `password_changed_at` | counters that invalidate older tokens |

| Transition | Who | Where | Guard |
|---|---|---|---|
| → consumer | anyone | `routers/auth.py` `register` | rate limit per IP and per email |
| consumer → producer (with a draft business, or a page published with her consent, MEH-3945) | the user | `routers/auth_register_producer.py` `register_producer` (moved out of `routers/auth.py` in MEH-3293); claim `routers/producer_claim.py`; invite `routers/producer_owner_invite_existing.py` | an admin account is refused |
| role → consumer / admin | admin | `routers/admin_extra.py` `update_user_role` → `services/admin_user_writes.py` `change_user_role` | `producer` is refused; super-admin protected; no self-demotion; → consumer **and → admin** are both refused (409) while `producer_id` is set (MEH-3376): an account with a business is never an admin |
| blocked ⇄ not blocked | admin | `routers/admin_extra.py` `block_user` → `services/admin_user_writes.py` `toggle_user_block` | no self-block; blocking the only owner of a live business hides it (`hide_business`, MEH-2871); the admin confirms first, shown the count `block_impact` reads (MEH-3375) |
| email verified | the user | `routers/auth.py` `verify_email`; OAuth sign-in; a password reset by the emailed link (`services/verify_session.py` `reset_link_proves_address`, MEH-4467) | token expiry, row lock; the reset only while the account still has the address the link went to |
| new email asked for → waits | the user | `routers/users_me.py` | current password (MEH-3104); 5 wrong per account per hour, row lock (MEH-3425); OAuth and super-admin refused; the account stays on its address |
| new email waits → email changed, verified | the user, from the link in the new mailbox | `routers/auth.py` `verify_email` → `services/address_move.py`, `services/email_change.py` `confirm_move` | 24 hours; dead after a new password, a sign-out everywhere, a block or a linked provider; address free; every device signed out (`token_version`) |
| tokens invalidated | the user | logout-all, password change, password reset, email change (MEH-3425) | checked on every request in `auth.py` `get_current_user` |
| deleted | the user / admin | `services/user_deletion.py` `delete_user_and_data` | admins cannot be deleted; re-authentication required |

A blocked user is refused on every request, login and refresh
(`auth.py` `get_current_user`), so a token that is still valid stops working at
once. If she is the only owner of a live business who can still sign in, the
business goes approved → inactive with her (`services/booking_cancellations.py`
`hide_business`, the same path as an admin pause). Unblocking does not put it
back; an admin un-pauses it through the approval gates.

**What deletion does:** records no-show tombstones (only on a verified address), recomputes the ratings she
contributed to, removes favorites, reports and her contact trail, withdraws her
group-buy commits (a funded group that drops below its minimum goes back to
open), releases her reserved surprise bags back to stock, and, if she owns a
business, delists it (below) and deletes it. Event sign-ups are keyed by email
and stay until the 30-day purge. Billing rows outlive the business.

## 2. Business approval (`producers.status`)

```
            submit                approve
  draft ───────────▶ pending ───────────────▶ approved ⇄ inactive
                        ▲   │ reject             │  ▲      (pause / un-pause)
              resubmit  │   ▼                    │  │
                        └─ rejected ◀────────────┘  │ reject
```

"Live" is one rule, `is_business()` in `services/producer_listing.py`:
approved, `kind='producer'`, not a test row. Events use `is_live_owner_row`
(approved, not a test row, either kind).

| From → to | Who | Where | Guard |
|---|---|---|---|
| → draft | owner registers | `routers/auth.py` | — |
| → approved | admin creates | `routers/admin.py` | pre-approved unless `as_draft`; a page that does not say how customers receive the goods is refused (MEH-4467) |
| draft → pending | owner | `routers/producer_me_review.py` `submit_for_review` | draft only; `submission_missing_items` |
| draft → approved | admin, for an ownerless draft whose owner agreed in writing | `routers/producer_draft_preview.py` `publish_draft_with_consent` | ownerless draft only; consent note required; `_assert_approvable` (phone gate overridden; a missing licence does not block, MEH-3026); `assert_slug_decided` (an English address, MEH-3914) |
| rejected → pending | owner | `routers/producer_me_review.py` `request_producer_review` | row lock; resubmission cap |
| draft (ownerless) → pending or stays draft, and her own draft/pending row → deleted | admin moves a prepared draft to the owner who registered herself (MEH-3865) | `routers/admin_draft_merge.py` `merge_draft_into_owner` | draft ownerless, target draft/pending with one owner, no open orders; pending only if hers was pending and the merged page passes `submission_missing_items` |
| another page of the same business (draft / pending, never public, with its own owner) → deleted; its accounts → consumer; the kept page keeps its status | admin merges two owned pages (MEH-3885) | `routers/admin_owned_merge.py` `merge_owned_into_this` | both owned, no admin linked to the other, the two share a signal (matches_for_producer), same kind / is_test, the other never public (no rejection, resubmission, review, favourite or order), no open orders, caps |
| non-draft → approved | admin | `routers/admin_decisions.py` → `services/producer_approval.py` | `_assert_approvable`; `assert_slug_decided` (an English address, MEH-3914) |
| non-draft → rejected | admin | `routers/admin_decisions.py` `reject_producer` | if it was approved: `delist_business` |
| approved ⇄ inactive | admin | `routers/admin.py` `toggle_status` | un-pause re-runs the approval gates; pause calls `hide_business` → `delist_business` |
| inactive → approved | the owner, accepting an owner invite | `routers/producer_owner_invite.py` `accept_owner_invite`, `routers/producer_owner_invite_existing.py` `accept_owner_invite_existing` (both via `_accept_plan`) | the invite-time gates (`services/invite_gate.py`) re-checked: a missing photo, or no word on how customers receive the goods (MEH-4467), keeps it `inactive` (MEH-3026: the licence is not checked), owner still linked (MEH-3268) |
| approved → inactive | admin blocks the only owner | `routers/admin_extra.py` `block_user` → `services/admin_user_writes.py` `toggle_user_block` → `hide_business` | a co-owner who can sign in keeps it up |
| any → (status via plain edit) | — | refused in `routers/admin.py` | — |
| deleted | admin / owner's account deletion | `routers/admin.py`, `services/user_deletion.py` | `delist_business` first |

**Leaving the live state always goes through `delist_business`**
(`services/booking_cancellations.py`): it cancels the business's active surprise
bags, upcoming sign-ups and group buys, mails each holder, and voids the
billing-ledger rows for what it cancelled. A new path out of `approved` must
call it; `tests/test_meh3227_delist_cascade.py` is the test to extend.

## 3. Event, workshop, sign-up

**Event** (`models/events.py`): `is_active` only. "Past" is derived from the
date. No moderation.

**Workshop / experience:** `status` (pending · approved · rejected ·
changes_requested), `moderation_status` (the model's verdict, shown to the
admin), `is_active` (the host's own cancel). Since MEH-4150 a real APPROVED
verdict on submit, or on a content edit of an approved workshop, publishes it at once (pending →
approved by `services/content_publish.py` `publish_experience`, from
`routers/experiences.py`); FLAGGED and the fail-open APPROVED
(`moderation_common.auto_publishable`) leave it pending for the admin. An edit
of the text, a link or the picture that the model does not really approve sends
an approved workshop back to pending, with a line in the admin's morning digest;
a date, places, price or map pin does not (`experience_writes._needs_review`). Public = approved, active, host
business live, and a future date (a recurring workshop stays open after its
first date).
A reject by the admin also cancels the upcoming sign-ups and the waitlist and
emails each person (`cancel_item_signups(by_the_team=True)`, MEH-4467); a request
for changes leaves them, because the workshop is expected back.

**Sign-up** (`registrations`): registered · cancelled · waitlisted ·
interested (MEH-3314, MEH-4019; the CHECK `ck_registrations_status` holds the
four). No no-show. `interested` = «אני רוצה להשתתף» on a workshop «בתיאום
מראש» (`experiences.by_arrangement`) that has no upcoming date: it holds no
place, writes no ledger row, at most 50 still waiting per workshop (409 `interest_full`),
and `interest_notified_at` marks the one email sent when the host opens a date
(`services/experience_interest.py`).
A waitlist row is an offer queue, not a held spot: a cancel emails the first
waitlisted visitor not yet offered (`waitlist_offered_at` stamped), and whoever
submits the form first takes the place. An owner's edit that opens a workshop
place emails it too (`offer_open_places`, MEH-4801). At most 50 waiting per item
(`services/registration_waitlist.py` `WAITLIST_MAX`, 409 `waitlist_full`).
Places are people: capacity sums `party_size` (MEH-3315). `attendance`
(NULL · attended · no_show) is the owner's note on a registered row, set by
`PATCH /registrations/{id}/attendance`; it moves no status and blocks nothing. A host cannot set fewer places than the active sign-ups (422,
`services/registrations.py` `refuse_too_few_places`, MEH-2871).

| Transition | Who | Where | Guard |
|---|---|---|---|
| → registered | anyone (no account) | `routers/registrations.py` | item row locked; owner live; item active and not past; capacity; a repeat email with nothing to change is a silent success |
| → waitlisted | anyone, on a full item, with `waitlist: true` | `routers/registrations.py` `_signup_row` | item row locked; full; fewer than 50 waiting; no owner email, no ledger row |
| registered or waitlisted (status unchanged, `party_size` changed) | the same email and phone (or the personal link), with another number of people (MEH-4821) | `routers/registrations.py` `_room_for_party`, `_signup_row` | item row locked; capacity without her own places, else 409 and nothing changes; both sides mailed (a waitlisted one: only her); fewer people offers the freed places (`pass_on_freed_places`) |
| waitlisted → registered | the same email with the same phone, or through the personal link in her waitlist email, once a place is free (MEH-4821; otherwise the row stays and the address is mailed the link) | `routers/registrations.py` `_signup_row` | capacity; her row is promoted, not duplicated |
| waitlisted → cancelled | the holder of the emailed link; host cancels the item; business delisted | `cancel_registration` · `services/booking_cancellations.py` | as the registered rows below |
| registered → cancelled | the holder of the emailed link | `routers/registrations.py` `cancel_registration` | row lock; ledger voided when the item is still upcoming; an upcoming item emails the next waitlisted visitor (`registration_waitlist.offer_next`) |
| registered → cancelled | host cancels or deletes the item | `services/booking_cancellations.py` `cancel_item_signups` | items that did not start yet (day and hour, `services/date_rules.py`), a course until its last meeting (MEH-4467), and every recurring workshop (MEH-2871); ledger voided, except for a course that began |
| registered → cancelled | the host removes an upcoming date of a recurring workshop (MEH-3441) | `services/booking_cancellations.py` `cancel_session_signups`, from `services/experience_writes.py` `update_experience` | that date's registered and waitlisted rows only; one cancel email each |
| registered → cancelled | the host gives an item whose date passed a new date | `services/booking_cancellations.py` `_retire_past_signups`, from `after_item_edit` (MEH-4467) | the passed date's sign-ups only; no email; ledger kept; not a recurring workshop, a course with a meeting ahead, or an event still under way |
| registered → cancelled | the business leaves the live state | `services/booking_cancellations.py` `delist_business` | same |
| → interested | anyone (no account), on a workshop «בתיאום מראש» with no upcoming date (MEH-4019) | `services/experience_interest.py` `sign_up`, from `register_for_experience` | item row locked; fewer than 50 interested; a repeat email is a silent success; owner email «מתעניין חדש», no ledger row |
| interested (stamped, status unchanged) | the workshop is public with an upcoming date, after an owner/admin edit or admin approval | `experience_interest.notify_date_opened`, from `services/experience_writes.py` `update_experience_row` and `services/content_publish.py` `publish_experience` (admin approve or auto-publish, MEH-4150) | approved, active, live business; only rows with `interest_notified_at` NULL; one email each, once ever |
| interested → cancelled | the holder of the «הסרה» link | `routers/registrations.py` `cancel_registration` | no ledger, no owner email |
| registered (stamped, status unchanged) | the evening after the last day | `services/registration_reminders.py` `send_review_requests` | one «איך היה» email per person per business (`review_requested_at`); not `no_show`, not who already wrote or was asked after an order (MEH-4467) |
| purged | scheduler | `services/retention_purge.py` | 30 days after the date; an `interested` row 180 days after it was left |

## 4. Surprise bags (`rescue_offers` × `rescue_orders`)

The explicit one, and the model to copy: both columns have CHECK constraints
and every transition re-reads the row under a lock.

- Offer: active · cancelled, with `qty_left ≥ 0`.
- Order: reserved → handed · no_show · cancelled. All three are terminal.
- Paid mark (MEH-3897): `rescue_orders.paid_at`, a timestamp beside the status, not a status. The business (or an admin) sets or clears it on a `reserved` or `handed` order (`POST /rescue/orders/{id}/paid`, `services/rescue_payment.py`, offer locked and status re-read); setting needs a prepay link today. A marked order that is then cancelled, by the buyer or with the whole offer, sends the owners the refund email.

| Transition | Who | Where | Guard |
|---|---|---|---|
| offer → active (created) | the business, by hand, or the hourly routine job for a day in its weekly schedule (MEH-3703) | `routers/rescue.py` `create_offer`; the owner MCP `create_rescue_bag` (`services/mcp_owner_rescue.py`, same `create_offer_for`, preview and confirm token, MEH-2109); `services/rescue_schedule.py` `publish_due` | approved business that sells (an organizer is refused, 403, and its stored routine publishes nothing, MEH-4503), exact address, pilot town, paid tool open; the job skips a day that already has any offer, cancelled included, a skipped or paused day, a window touching Shabbat or a festival when the business keeps Shabbat (MEH-4423; a bag published by hand is not checked), and a window whose reserve cut-off passed |
| active → cancelled | the business, also when it skips a scheduled day whose bag is up (MEH-3703) | `routers/rescue.py` `cancel_offer`; `skip_my_day` (same `cancel_whole_offer`); the owner MCP `cancel_rescue_bag` (`services/mcp_owner_rescue.py`, same `cancel_offer_for`, preview and confirm token bound to the open reservations, MEH-2109) | before `pickup_end`; holders are mailed |
| → reserved | buyer with a verified email | `routers/rescue.py` `create_order` | offer locked; business live; offer active, today or tomorrow (MEH-3702), inside the window; per-buyer cap; stock |
| reserved → handed | the business / admin / the business's order staff (MEH-4461: «נמסר» only; no-show, paid and cancel stay owner / admin) | `routers/rescue.py` | lock + re-read; ledger row counted; 409 on a bag dated after today (MEH-3805) |
| reserved → no_show | the business | `routers/rescue.py` | after the pickup window ends |
| reserved → cancelled | buyer | `routers/rescue.py` | before `cancel_until`; stock returned |
| reserved → cancelled | the business cancels the offer, or leaves the live state | `routers/rescue.py`, `delist_business` | holders are mailed |
| reserved → cancelled | the buyer deletes her account | `services/user_deletion.py` | stock returned |

## 5. Group buy (`group_buys.status`)

open → funded → fulfilled, and open / funded → cancelled. Fulfilled and
cancelled are terminal. `services/group_buy_state.py` holds the one table and
`move`, the only place that writes the status (a pair outside the table raises;
`one-owner-per-job.sh` fails a second writer). Owner and admin share its
`OWNER_TRANSITIONS`. A group buy is born `open`, by
the dashboard or by the owner MCP `create_group_buy` (both through
`create_group_buy_for`, MEH-2109). A commit is a row: it exists or
it does not, and after pickup the business may mark it `handed_at` or
`no_show_at` (timestamps, not a status column; MEH-3735).

| Transition | Who | Where | Guard |
|---|---|---|---|
| join | logged-in user with a verified email | `routers/group_buys.py` | row lock; public; open or funded; before the deadline; joins not stopped by the business (`joins_closed_at`); people cap and units cap (`max_units`, `services/group_buy_capacity.py::refuse_unless_room`); one commit per user |
| leave | the user | `routers/group_buys.py` | open or funded; before the deadline; in the last 24 h a leave that drops a funded group below its minimum is refused (`refuse_last_call_drop`, MEH-3592) |
| stop / reopen joins | owner / admin | `routers/group_buy_capacity.py` `PATCH /settings` | open or funded; before the deadline. Writes `joins_closed_at`, not `status` |
| waitlist row: waiting → offered | automatic, when a place frees (leave, smaller quantity, raised cap, reopened joins) | `services/group_buy_capacity.py::offer_freed_place` | `offered_at` stamped; offered again after 24 h if the place went to someone else; the row is deleted when she joins or leaves the list |
| open → funded → open | automatic, on join / leave / account deletion | `routers/group_buys.py`, `services/group_buy_delist.py` | minimum reached / lost, counting `outside_participants` (MEH-4802); the business gets an email on every drop and return, except a drop by its own off-site number (MEH-4467) |
| open → funded → open, by the off-site number (MEH-4802) | owner / admin | `routers/group_buy_capacity.py::_settle_goal` (`PATCH /settings` `outside_participants`) | before the deadline; minimum reached / lost; in the last 24 h a drop below it is refused |
| → fulfilled, → cancelled | owner / admin; the owner also through the owner MCP `set_group_buy_status` (`services/mcp_owner_group_buys.py`, same `change_group_buy_status`, verified email, preview and confirm token bound to the status and the count, MEH-2109) | `routers/group_buys.py` | transition table; cancel mails the participants; fulfilled freezes a tiered group's price first (`billing_ledger.record_group_buy_fulfilled`, MEH-4416) |
| price: tiers → frozen (`final_price_per_unit`, MEH-4416) | automatic, daily 06:00 UTC | `services/group_buy_expiry.py::freeze_tier_prices` | funded, has `price_tiers` or a big-buyer price (`bulk_min_units`, MEH-4439), deadline passed, not yet frozen; stamped once, never recomputed; mails each participant her own price (`participant_unit_price`). With tiers or a big-buyer price the payment link shows only after it (`group_buy_pricing.payment_open`) |
| commit: unmarked → handed · no_show (MEH-3735) | owner / admin; handed also the business's order staff (MEH-4461), no_show never | `routers/group_buy_pickup.py` → `services/group_buy_no_show.py::mark` | group row lock; `mark_state(gb) == "open"`: funded or fulfilled, not delivery-only, `pickup_ends_at` set and passed less than 14 days ago; once per commit (`group_buy_commits_one_outcome_check`). A no-show mails her; two inside 30 days (groups not later cancelled) refuse her next join (403) until an admin writes `users.group_buy_block_cleared_at`. Separate from the rescue count |

An **open** group buy that passes its deadline below its minimum is not closed
by anything today; only the open tab filters by deadline. Open PR #4625 adds
the job that closes those. A **funded** group buy past its deadline stays
funded on purpose: the owner fulfils or cancels it.

## 6. Smaller machines

| Thing | States | Written by |
|---|---|---|
| Recipe | `published` × `moderation_status`; a real APPROVED on create, or on a content edit of an approved recipe, goes straight to approved + published, FLAGGED / fail-open to pending (MEH-4150, `services/content_publish.py` `publish_recipe`, shared with the admin approve) | owner, admin (`routers/producer_recipes.py`, `routers/admin_recipes.py`); the owner also through the owner MCP `create_recipe` / `update_recipe` / `delete_recipe` (`services/mcp_owner_recipes.py`, the same `*_recipe_for` helpers, preview and confirm token, MEH-2109) |
| Review | visible · hidden, plus the business's rating aggregate; the owner reply carries its own AI verdict APPROVED · FLAGGED, cleared with the reply by `PUT /admin/reviews/{id}/clear-reply` (MEH-3259); each photo on it is visible · hidden by `PUT /admin/review-photos/{id}/hide` / `unhide` (MEH-3034: the hide reaches every row of that author with the same Cloudinary asset; unhide refuses a 4th visible photo, 409) | author, owner reply, admin (`routers/reviews.py`); a rated rescue bag writes one too, through the same writer (MEH-4242, `POST /rescue/orders/{id}/review` → `review_from_rescue_bag`) |
| WhatsApp message (`outbound_messages`) | accepted → sent → delivered / failed; a stuck `accepted` counts as undelivered; outside production a dropped send is born and stays `blocked_nonprod` (MEH-3402 follow-up, `services/whatsapp.py:_record_blocked`), never undelivered | webhook (`routers/whatsapp_webhook.py`, `services/whatsapp.py`) |
| Business availability (`producers.availability_state` + `vacation_until`) | `accepting_orders` ↔ `on_vacation`. On a pause, `vacation_until` set = «בחופשה · חוזרים ב…» until that Israel day (then read as accepting again, `producer_out.py`, and listed again, `producer_listing.py`); `vacation_until` NULL = «סגור זמנית» (MEH-4571), no end by itself. Both pause kinds are hidden from the default listings and take no site orders (`product_order_menu.closed_days`). Values are app-validated (`services/availability_validation.py`, no DB CHECK). Beside it, `producers.opening_date` (MEH-4571): until that Israel day the page and card say «נפתח ב־…» and the business takes no site orders (`product_order_menu.opening_soon`); the day itself is open, no job clears it; set by the owner (`PUT /producers/me`) or the admin | the owner (`POST /producers/me/availability-state`, the owner MCP `set_availability`), admin PUT (`services/admin_producer_writes.py`) |
| Newsletter | subscribed (row) · gone | form, signed unsubscribe link (`routers/marketing.py`) |
| Weekly summary to owners | on · opted out (one way, by link) | `routers/marketing.py` |
| Favorite alerts | per favorite: which alerts, WhatsApp opt-in | `routers/alerts.py`; removing the favorite removes them |
| Queued email (`email_outbox.outcome`, MEH-3535) | pending → sent / skipped (a final non-send answer, or `stale` after 2 days) / failed (5 tries, a provider error or a crash on the row each spending one); a try that fails keeps it pending with a later `send_after`. A mail sent directly (`send_email`) that fails for a passing reason (429, 5xx, network) is put here too, with a time limit for the kinds that go stale (`services/email_quota_wait.py`) | the outbox dispatcher (`services/email_outbox.py:dispatch_due`), run by the worker or the web scheduler; except rows of `kind="admin_digest"` (MEH-4148), which `_claim` skips and only `services/admin_digest.py:send_morning_digest` moves pending → sent, all together, when its 08:00 email was sent |
| Sent email (`email_log.outcome`, MEH-3404) | written once, no transitions: sent / redirected (outside production, to the admin) / failed (Resend refused or did not answer). Whether it arrived is not stored: `services/email_log.py` `_statuses` derives it from `email_events` when the list is read. «Send again» writes a new row and stamps `resent_at` on this one | not within 10 minutes of the first send or of the last resend (`RESEND_COOLDOWN`), claimed in the UPDATE; only kinds marked True in `EMAIL_KINDS`; a customer's details only to an account that still runs the same business; never after a spam complaint |
| Copy of an order to a business's extra destination (`product_order_destination_deliveries.outcome`, MEH-4424) | pending → sent / skipped (removed, paused, unverified, `not_relevant` once the order is answered or closed, `no_template`, `stale` after 6 h) / failed (a refusal at once, or 5 tries) | `services/order_destination_outbox.py:dispatch_due`, in the order tick (worker or web scheduler); rows are owed by `product_order_outbox.py` `_owe_born` and the buyer-cancel branch |
| Extra order destination (`producer_order_destinations`: `paused_at` + `pause_reason`, `removed_at`, MEH-4424) | unverified (the owner's add, `verified_at` NULL) → live (MEH-4432: the code sent back from that very WhatsApp number, or the email link's «מאשרים» press; a new code kills the old one) · live → paused (`failures`: 3 address failures in a row, not counting one the owner route shared; `opted_out`: at once) → no resume: after `failures` the owner removes it and adds it again, and the person confirms again; a removed opted-out address cannot be re-added · live/paused → removed (soft once it received an order, else deleted) | the dispatcher (`order_destination_outbox.py:_count`), the owner routes (`routers/producer_me_order_destinations.py`) and `services/order_destination_verify.py` (called from the WhatsApp webhook and the email page) |
| Order staff (`producer_staff.status`, MEH-3526) | pending → active (the invited person accepts: one conditional UPDATE, `routers/producer_staff.py` `accept_staff_invite`; the token is cleared) · active → revoked (the owner removes, `remove_staff`; the staff member leaves, `leave_staff`; the account becomes a business owner through a claim, an owner invite or a business registration, `services/staff_membership.py` `end_staff_membership`) · a pending invite the owner withdraws is deleted, not revoked (`remove_staff`), so withdrawn invites leave no rows; a pending invite is also deleted when the account of the invited address becomes a business owner, once that address is proved (claim, owner invite, a verified business registration, or `verify_email` for an owner who registered unverified; `end_staff_membership`, MEH-4138). A pending row past `expires_at` (7 days) stays pending, stops counting toward the cap of 5 and is minted again by a new invite to the same address; a year after `expires_at` the nightly job deletes it (`services/retention_purge.py` `_purge_staff_invites`, MEH-4467). An active row grants order access only while the business still has an owner (`services/order_access.py`) | owner, invited person |
| Weekly repeat of an order (`product_order_repeats.state`, MEH-3933) | active → stopped, one way. Stopped by the buyer (`POST /product-orders/status/repeat/stop`), by the business or its staff (`POST /producers/me/product-orders/{id}/repeat/stop`), or by the job after 3 weeks in a row it could not make (`stopped_by` = customer · business · system); also when its pickup point is deleted (`stop_repeats_at_point`, `stopped_by` = business). Born active only from an order sent with `repeat_weekly`. While active, the hourly job (09:00–20:00 Israel) makes next week's order once this week's slot has begun, through `create_order`; a week the business cannot take, or last week's order declined or expired, adds one to `skipped_in_row`, a made one resets it, Shabbat for an observant business waits, weeks missed while the job did not run are passed over uncounted. A week whose sum changed since the last approved week (`price_change`) is born `pending` and stays so until the business answers, also with automatic approval on (24/12/2026). Born only from a logged-in buyer's order without alcohol. Deleted, not stopped, when the buyer deletes her account. Two years after it stopped, the nightly job clears the name and phone (`services/retention_purge.py` `_erase_stopped_repeats`, MEH-4467) | buyer, business, `services/product_order_repeat.py` |
| Praise screenshot (an entry's `status` inside `producers.testimonial_images` JSONB, MEH-4271) | pending → approved / rejected; approved → rejected (the admin takes a live one down, «מופיעים בדפים»); rejected → approved (the same admin route allows it, no screen offers it). Born pending on upload, never set back to pending; deleted (not a state) by the owner, which destroys the asset. Only approved is public (`ProducerDetailOut.testimonial_images`). Never a review and never in the rating | owner uploads and deletes (`routers/testimonials.py`), admin approves, rejects or takes down (`PUT /admin/producers/{id}/testimonials/{tid}`), all through `services/testimonials.py` |
| Holiday campaign (`holiday_campaigns.status`, MEH-4210) | Created as approved, `approved_by` NULL (the hourly job, `services/holiday_campaign_auto.py` `ensure_auto_campaigns`, MEH-4406: one per holiday with a page, written 6–8 days before it for 10:00 Israel a week before, only when its page lists at least 3 businesses and no row for that holiday exists in its season, a cancelled one included) → sending (the hourly job claims it with one conditional UPDATE, `services/holiday_campaigns.py` `_claim_campaign`, and stamps `sent_at`) → sent (after one email to each subscriber whose `consent_version` is a wording that says «פרסומת»; `recipients_count` = how many Resend accepted, the row is finished even when a send raises). sending → sent with `recipients_count` NULL (the job, `_close_stuck`: a run that died mid-send, 2 h after the claim; never re-sent). Also created by an admin's first change of a holiday's email: approved with her id (`PUT /admin/holiday-campaigns/{holiday_key}`; a moved send time is refused in the past, outside the month before the holiday, in a Shabbat/festival window, or when the next run is only on the holiday or later) or cancelled. draft or approved → approved (the same PUT). draft or approved → cancelled (admin, `POST …/{holiday_key}/cancel`). cancelled → approved (admin, `POST …/{holiday_key}/restore`; refused when no run is left within 48 h of `send_at`). Every admin move names the holiday date it was made for (409 once that holiday has passed, so an old card never changes next year's email) and is a conditional UPDATE: 409 if the job claimed the row first; an advisory lock per holiday keeps the job and an admin from each writing a row. approved → cancelled (the job, `_cancel_stale`: still unsent 48 h after `send_at`, the holiday has passed). An approved campaign that is due on Shabbat or a festival, or past the cap of 2 sending or sent in 30 days, stays approved and is retried the next hour. Nothing creates a draft any more | admin (`routers/admin_holiday_campaigns.py`, `services/holiday_campaign_admin.py`), the job (`services/holiday_campaigns.py` `send_due`, `services/holiday_campaign_auto.py`) |
| Catalog source (`catalog_connections.status`, MEH-4422, ADR-044) | active → paused (a run stops at the shrink guard: an empty snapshot or under 70% of the last good one) → active (the owner runs it again, `?confirm_shrink=true` to accept a shorter list; there is no pause button yet); active → error (3 failed reads in a row, `services/catalog_ingest.py` `record_failure`) → active (a read succeeds; the daily run of `services/catalog_daily.py` tries an `error` sheet again until 30 reads in a row failed, and never a paused one); any → revoked (the owner disconnects; the row stays, its products keep their values; connecting the same source again reactivates the same row). One live primary per business. Each run's result is `catalog_sync_runs.outcome` (NULL while running → ok / aborted / error, one open run per connection). `services/catalog_ingest.py` `ingest_snapshot` writes the shrink-guard pause and the run outcome (MEH-4425). The owner's routes (`routers/catalog_connections.py`): connecting a sheet or uploading a CSV creates the row active or brings a revoked one back (cap 3 live); «run now» on a paused or error sheet sets it active and reads again; disconnect sets revoked and hands the primary to the oldest live connection. A synced product the owner deletes becomes a draft (`is_draft` in `owner_edited_fields`) instead of a deleted row, and so does a synced draft the admin deletes. A new synced product (`is_draft`) goes live once the AI approves it, on an approved page (`publish_approved_drafts`, 30/12/2026); the rest waits for the admin | the owner (`routers/catalog_connections.py`), `services/catalog_ingest.py` |
| Social post (`social_posts.status`, MEH-3325, MEH-3324) | queued → published (Sapir approves it on /admin/social-posts, `approved_at`, `POST /admin/social-posts/{id}/approve`, Sapir 16/12; then `services/social_publisher.py` publishes it through Meta at its slot, `published_via` meta; or it was sent by hand through Metricool and recorded; `published_via`, `published_at`; a Facebook refusal after Instagram went out is kept in `error`; the publisher first claims the row, `publish_started_at`, committed before it calls Meta, and a claim still queued after 30 minutes becomes failed «לא ידוע אם הפוסט עלה», never re-sent; it publishes only on the slot's own Israel day, never on Shabbat or a festival; once the post is published and committed, its approved story goes up once, tagging the business, `story_published_at`, and a refused story is kept in `error` and never moves the status, MEH-4467) · queued → cancelled (the owner or admin turned consent off, `services/social_consent.py`; or the business left the site — paused, rejected, deleted, its owner deleted — through `delist_business`, `services/booking_cancellations.py`; or it was marked as a test business) · cancelled → published (only when the post had already gone out before the cancel, so its link is on record) · queued → failed (the channel refused it, `error`; the publisher on an Instagram refusal) · queued → skipped also by the publisher, when the business left the site after the approval · queued → skipped (Sapir said no, or on the day the page was not live or lost its image). The outcomes are recorded by `POST /admin/social-posts/{id}/outcome` (`routers/admin_social_posts.py`, MEH-3327). Otherwise one way; a new post is a new row. At most one queued row per business and one queued or published post per Israel calendar day (the slot is 12:00); a failed row carries its `error`; a deleted business leaves its posts with `producer_id` NULL, so a published one can still be taken down, and a queued one is never published. Consent is `producers.social_consent_at` + `social_consent_source` (register · claim · dashboard · whatsapp_admin), set and cleared together. Rows are made by `services/social_post_queue.py` (MEH-3327) whenever a page goes live: approval (`admin_decisions.approve_producer`), a draft published with consent (`producer_draft_preview`), an owner invite that publishes (`producer_owner_invite`, `producer_owner_invite_existing`), un-pausing (`admin.toggle_producer_status`), a business unmarked as test (`admin_test_business`) — each after its commit, fail-open — and when consent turns from off to on for a business already on the site (in a savepoint). Only with consent, an approved non-test business with a page address and a Cloudinary photo, and no queued, published, skipped or failed post of its own (only cancelled makes room); the slot is the first free day from tomorrow that is not Shabbat or a festival (`hebrew_calendar.is_rest_day`). Recording published mails the owner (not on a late publish). A queued post whose day passed without her «כן» stays queued and moves to the next free day from today (`slide_overdue`, run by the 08:00 admin-digest job before the digest; MEH-3327, Sapir 16/12) | the approve and un-pause hooks and the consent toggle (queue), `delist_business` and consent off (cancel), the admin outcome route (published / failed / skipped), the approve route (`approved_at`), and the publisher job `social-publish-noon` (published / failed / skipped, only for an approved post whose slot came, production only) |
| Billing ledger (`billable_events`) | counted · voided | `services/billing_ledger.py`, on sign-up, bag handover, product-order handover (MEH-4320), group-buy fulfilment; voided when the booking is cancelled. A product order, a reserved bag or a funded group buy the business never marked is counted by `services/billing_unmarked_orders.py`, two active days after its reminder left, only while `pricing.UNMARKED_ORDERS_COUNT` is on (off today); a no-show or a cancel marked later voids that row, and a hand-over after that counts it again unless a report removed it (MEH-3180) |
| Billing state (`business_billing.state`, MEH-3180) | no row = launch → notice (the admin sends the written notice, `POST /admin/producers/{id}/billing/notice`, only while `pricing.BILLING_NOTICES_OPEN`; only once the email left) → active the day after the notice period ends, on the track the owner approved (`POST /producers/me/billing/track`; a launch joiner approves the one reduced track), or → page_only with no approval: no charge, and no new paid orders. page_only → active the moment the owner approves. active → page_only when the notice on the end of the reduced months ends with no approval. Every move writes a `billing_state_changes` row | `services/billing_track.py` `move_state`, called by `services/billing_notice.py` (the admin route and the daily 09:10 job) |
| Monthly statement (`billing_statements.status`, MEH-3180) | no row → draft (a finished month; `nothing_due` when the total is 0) → sent (only once the summary email left; `dispute_until` is set) → due the day after `dispute_until`, once no report is open (`nothing_due` when the corrections brought it to 0, also by an admin lowering a `due` one). sent → draft when Resend reports that the summary email did not arrive, its days had not ended and the business had not answered it: `sent_at` and `dispute_until` are cleared, and it goes again after 7 days, a wait that doubles each time (`services/billing_mail.py`). An owner who leaves: every month left is computed, summarised and queued in `email_outbox` in the delete's own transaction, and becomes sent when that email leaves (`billing_closing.last_summary_left`); one that came back goes again by the same waits, three tries counted from the delete, to the address kept in `billing_last_letters`, and one that never arrives stays a draft and is never charged. A page that ever had a booking, a subscription or a charge is not merged into another owned one (`admin_owned_merge._was_live`); when an admin gives the page to the draft prepared for it, its account moves along (`draft_merge_policy._repoint`). Under the smallest charge, what is left after the credits is forgiven (`services/billing_closing.py`). No row for a month before `pricing.CHARGING_FROM`. Nothing while `pricing.BILLING_NOTICES_OPEN` is False | `services/billing_month.py`, the daily 09:20 job |
| Bill to a business (`billing_payment_requests.status`, MEH-3180) | no row → open (the business owes at least the list's smallest charge; one open per business) → paid (everything charged up to it is covered and money arrived for it) / cancelled (the sum it owes moved: a new month, a credit, a part paid; another bill replaces it). paid → cancelled when its payment was written by mistake and taken back. The status does not move when the bill's email or its reminder comes back: `sent_at` / `due_on` / `reminded_on` are cleared, so no days run. The same three and `reminder_email_id` are cleared when a payment is taken back, on every bill of which payments and credits had left less than `pricing.DEBT_STOPS_FROM_AGOROT` (`services/billing_debt.py` `forget_covered`): that debt is told again and has all its days before orders stop. A later bill that was not covered keeps its own days. No reminder leaves on the day a bill for the same charges left. A business marked as a test has no open bill. Nothing while `pricing.payments_are_open()` is False | `services/billing_payments.py` `refresh_request`, called by the daily 09:20 job and after every payment, credit and reversal |
| Correction to a statement (`billing_adjustments.status`, MEH-3180) | a reported booking or refund: open → accepted (the ledger row is voided, or keeps only what was not refunded, and the total goes down) / rejected, by the admin, with a written answer. An admin's own lowering, and bookings cancelled before the close, are written as accepted | `services/billing_report.py`, `services/billing_month.py` |

## Every status column

`tests/test_state_machines_doc_sync.py` reads the models and fails when a
status column is missing from this table, or a row names a column that no
longer exists. A new status column therefore lands with its row here, and a
section above when it has transitions worth drawing.

| Column | Section |
|---|---|
| `producers.status` | 2 |
| `producers.availability_status` | legacy column, replaced by the availability enum and waiting for its drop migration |
| `experiences.status` | 3 |
| `experiences.moderation_status` | 3 |
| `registrations.status` | 3 |
| `rescue_offers.status` | 4 |
| `rescue_orders.status` | 4 |
| `group_buys.status` | 5 |
| `holiday_campaigns.status` | 6 |
| `producer_recipes.moderation_status` | 6 |
| `producer_reviews.ai_moderation_status` | 6 |
| `producer_reviews.reply_ai_moderation_status` | 6 |
| `outbound_messages.status` | 6 |
| `billable_events.status` | 6 |
| `producer_staff.status` | 6 |
| `business_billing.state` | 6 |
| `billing_statements.status` | 6 (`paid` / `unpaid`: "What does not exist") |
| `billing_adjustments.status` | 6 |
| `billing_payment_requests.status` | 6 |
| `product_orders.status` | "What does not exist" (no route yet) |
| `product_orders.payment_status` | "What does not exist" (no route yet) |
| `product_order_repeats.state` | 6 |
| `product_order_events.from_status` | log of `product_orders.status` |
| `product_order_events.to_status` | log of `product_orders.status` |
| `home_products.moderation_status` | router not mounted (audit §8) |
| `category_requests.status` | pending → approved / rejected, admin only (`routers/category_requests.py`) |
| `products.packaging_stamp_status` | NULL (nothing submitted) → pending (owner uploads a stamp photo or edits the body name) → approved / rejected (admin, `/admin/kashrut`). pending → approved also by the AI check queued after the owner's save (`services/packaging_stamp_auto.py`, MEH-4406), only when the photo is a package stamp whose printed body is the one she typed, and only for the same photo and name still pending; it never rejects, and approves nothing for a business an admin once rejected (MEH-4900). approved → pending also when the product gets a new name (MEH-4900). Only `approved` shows «כשרות: X» on the page (MEH-4254) |
| `kashrut_badge_requests.status` | pending → approved / rejected, approved → revoked, admin only (`routers/admin_kashrut.py`); MEH-3081: an admin may also create a row already approved (`POST /admin/producers/{id}/kashrut`, a certificate for a business with no account). MEH-4159: a certificate-badge code (`CERT_BADGE_CODES`) moves the same way but writes only its own row (`expires_on`), never `producers.kashrut_*`, and approve/reject/revoke send it no mail. MEH-4467: any kashrut code but `rabanut` is approved only while `rabanut` is live, and `rabanut` is revoked last. Every move holds the business row and then the request row, so of two at once the second one gets the 409 |
| `producer_name_change_requests.status` | (new) → approved in the owner's own request when the AI approves the name of an approved business with no checked document (Sapir 30/12/2026), shown on screen and in the admin's morning digest; otherwise (new) → pending → approved / rejected, admin only (`routers/producer_name_requests.py`). The admin's two decisions mail the owner (MEH-4467) |
| `reports.status` | open → resolved / dismissed, admin only (`routers/reports.py`), under the row lock. The reports page resolves a business's open reports after «השהה עסק», only when toggle-status answered `inactive` (MEH-3524) |
| `outreach_leads.status` | admin's own pipeline label (`routers/admin_outreach.py`, and the admin MCP tool `admin_update_lead` in `services/mcp_admin_writes.py`, which may not set `registered` nor move a lead out of `declined`); → `registered` automatically when the owner signs up through the lead's prefill link (`services/outreach_lead_registration.py`, MEH-3026), which also burns the link (MEH-4105); the public own-business form (`POST /business-suggestions` with `own_business=true`) never moves a `declined` lead: the request is written in its note for the admin (`routers/business_suggestions.py` `_update_existing_for_own_request`, MEH-4399, MEH-4900). Every move stamps `status_changed_at` (MEH-2638); 180 days after `declined`/`registered` the daily retention job clears the suggester's name, email and reason (`services/retention_purge.py` `_erase_old_suggesters`) |
| `catalog_connections.status` | 6 |
| `social_posts.status` | 6 |
| `ai_visibility_runs.status` | running → done (every question asked, or each model stopped at its limit) / failed (an error outside a single call, `error`); one way, a new test is a new row. Written only by `services/ai_visibility_runner.py` `run_one`; a `running` row older than 3 hours no longer blocks a new batch (`running_run`) |
| `producers.video_status` | liveness of the live video only: `unchecked` (set on every new link, approve or remove) → `ok` / `broken` by a liveness check that is phase 2 of MEH-339 and NOT built yet (today nothing writes `ok` or `broken`); `broken` hides the video (`Producer.video`, models.py). Since 30/12/2026 the owner's link (`PUT /producers/me/video`, or the AI tool) goes straight to `video_provider`/`video_id`, with no review (Sapir), and clears `video_pending_*`. Links that waited before that date still sit in `video_pending_*`: copied to `video_provider`/`video_id` on approve, or cleared with `video_rejection_reason` on reject (`routers/producer_video.py`, MEH-339) |

## Combinations that are still open

Each needs a decision or new copy, so none was fixed in code. Four more were
closed on Sapir's decision of 18/11 (MEH-2871): blocking the only owner,
changing an owner's role, fewer places than sign-ups, and a recurring workshop
past its first date — `tests/test_meh2871_open_combinations.py`. A sign-up on the day, after the
start time, is closed too: refused by `has_started` (MEH-3288).

| Combination | What happens today | What is needed |
|---|---|---|
| Rating recompute runs in a second, unlocked commit | Two reviews at once can leave the aggregate one behind until the next write. | Post-launch (audit §6.1). |
