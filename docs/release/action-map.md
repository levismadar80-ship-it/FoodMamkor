<!-- GENERATED — do not edit; run python scripts/release/action_map.py --write -->
# Action map

> **GENERATED — do not edit; run `python scripts/release/action_map.py --write`**
> (with `PYTHONPATH=backend:.`, `ENV=test` and a `SECRET_KEY` set). Guarded by
> `tests/test_action_map_complete.py`. Spec: MEH-2892 §B — anchor-plan.md on PR #4284 (card MEH-2894).
>
> **A report, not a gate.** Each cell is `file:line` evidence or `GAP` — a static match, never a
> claim that a test passes. Citations are information: nothing checks them, and they drift as
> tests are edited until the next `--write`. Coverage = a test that calls the route and asserts
> its result; `weak` = named only, or no success asserted. `e2e-mock` (a Playwright `page.route`
> mock — the backend never ran) is shown as information and never counts. The one guard,
> `tests/test_action_map_complete.py`: every backend route and every business tool has a row.

## Summary

| Rows | Count | covered | weak | GAP | n/a |
|---|---|---|---|---|---|
| API routes (actor actions) | 612 | 575 | 21 | 16 | 0 |
| — negative cell of gated routes (401/403) | 453 | 291 | 0 | 162 | 0 |
| Internal routes (allowlisted) | 10 + 4 docs | — | — | — | — |
| Business tools | 76 | 73 | 2 | 1 | 0 |
| Pages — public | 104 | 88 | 0 | 16 | 0 |
| Pages — dashboard | 31 | 28 | 0 | 3 | 0 |
| Pages — admin | 27 | 26 | 0 | 1 | 0 |
| State-machine rows (audit, every non-exempt section) | 45 | 33 | 4 | 8 | 0 |
| Mandatory extra rows (§B.3) | 25 | 23 | 1 | 1 | 0 |

Pages opened by a CI-run Playwright spec: **60 / 162** — the rest are covered only by a Vitest import (which may test no more than the page's metadata).

**GAP cells in total: 208** (route positive 16 · route negative 162 · tools 1 · pages 20 · machine rows 8 · extra rows 1). Not a gate yet — the plan's gate is "no *new* GAP" (a ratchet), later.

## Top gaps by risk

Score: see «Risk score» at the end. Routes whose verdict is not `covered` or whose 401/403 cell is a GAP, plus extra rows that are not `covered`.

| # | Score | Route / row | Actor | Why it is risky | Evidence |
|---|---|---|---|---|---|
| 1 | 13 | `POST /admin/producers/{producer_id}/owner-invite/resend` | admin | sends email/WhatsApp, no test, no 401/403 test | pos GAP · neg GAP |
| 2 | 13 | `POST /producers/me/order-destinations/{destination_id}/sample` | business/organizer | object id in path (IDOR-shaped), no test, no 401/403 test | pos GAP · neg GAP |
| 3 | 12 | `DELETE /admin/producers/{producer_id}/owner-invite` | admin | delete, no test, no 401/403 test | pos GAP · neg GAP |
| 4 | 12 | `POST /admin/settings/test/{service}` | admin | site-wide settings, only weak, no 401/403 test | pos weak `tests/test_meh2899_admin_service_test.py:91` (path literal) · neg GAP |
| 5 | 11 | [negative] a rejected business acting (business mutation → 403/409) | — | negative row on `business mutations` | GAP |
| 6 | 11 | `PATCH /group-buys/{group_buy_id}/commit` | registered user | money-like, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_meh3592_group_buy_capacity.py:142` · neg GAP |
| 7 | 11 | `POST /admin/experiences/{experience_id}/request-changes` | admin | sends email/WhatsApp, public visibility, no 401/403 test | pos `tests/_test_experiences__p01.py:853` · neg GAP |
| 8 | 11 | `POST /admin/producers/{producer_id}/story-card` | admin | public visibility, only weak, no 401/403 test | pos weak `tests/test_admin_error_no_leak.py:52` (only error-path calls) · neg GAP |
| 9 | 11 | `POST /admin/producers/{producer_id}/video/reject` | admin | sends email/WhatsApp, public visibility, no 401/403 test | pos `tests/test_meh339_producer_video.py:167` · neg GAP |
| 10 | 11 | `POST /admin/recipes/{recipe_id}/request-changes` | admin | sends email/WhatsApp, public visibility, no 401/403 test | pos `tests/test_indexnow.py:547` · neg GAP |
| 11 | 11 | `POST /auth/logout-all-devices` | registered user | auth, sends email/WhatsApp, no 401/403 test | pos `tests/_test_api__p06.py:181` · neg GAP |
| 12 | 11 | `POST /auth/owner-invite/accept-existing` | registered user | auth, sends email/WhatsApp, no 401/403 test | pos `tests/test_meh3256_owner_invite_existing.py:48` · neg GAP |
| 13 | 11 | `POST /auth/owner-invite/accept` | anonymous | public write, auth, sends email/WhatsApp, only weak | pos weak `tests/_test_producer_owner_invite__common.py:117` (no success asserted) · neg n/a |
| 14 | 11 | `POST /order-destinations/verify` | anonymous | public write, auth, no test | pos GAP · neg n/a |
| 15 | 11 | `POST /rescue/orders` | registered user | money-like, sends email/WhatsApp, no 401/403 test | pos `tests/test_english_rescue_bags.py:84` · neg GAP |
| 16 | 11 | `POST /upload/person-photo/consent` | admin | no test, no 401/403 test | pos GAP · neg GAP |
| 17 | 10 | [time] the 24 h WhatsApp customer-service window | — | time row on `POST /webhook/whatsapp` | weak `tests/test_meh2122_otp_failure_visibility.py:66` (grep, no route call) |
| 18 | 10 | `DELETE /producers/me/option-groups/{group_id}` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_meh4572_dish_options.py:222` · neg GAP |
| 19 | 10 | `DELETE /producers/me/order-destinations/{destination_id}` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_meh4424_order_destinations.py:397` · neg GAP |
| 20 | 10 | `DELETE /producers/me/posts/{post_id}` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_meh4569_producer_posts.py:326` · neg GAP |
| 21 | 10 | `DELETE /producers/me/products/{product_id}/multi-buy` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_product_multi_buy.py:170` · neg GAP |
| 22 | 10 | `DELETE /producers/me/products/{product_id}/quantity-discounts` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_product_multi_buy.py:272` · neg GAP |
| 23 | 10 | `DELETE /producers/me/products/{product_id}/sale` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_product_sale_price.py:156` · neg GAP |
| 24 | 10 | `DELETE /producers/me/products/{product_id}` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_catalog_sheet_door.py:351` · neg GAP |
| 25 | 10 | `DELETE /producers/me/testimonials/{testimonial_id}` | business/organizer | delete, object id in path (IDOR-shaped), no 401/403 test | pos `tests/test_meh4271_testimonials.py:125` · neg GAP |
| 26 | 10 | `POST /owner-emails/unsubscribe/one-click` | anonymous (token in request) | public write, sends email/WhatsApp, no test | pos GAP · neg n/a |
| 27 | 10 | `POST /producers/me/verify-phone/confirm` | business/organizer | auth, no 401/403 test | pos `tests/test_meh2231_otp_test_numbers.py:117` · neg GAP |
| 28 | 10 | `POST /producers/me/verify-phone` | business/organizer | auth, no 401/403 test | pos `tests/_test_meh2952_send_layer__p01.py:183` · neg GAP |
| 29 | 10 | `POST /reports/{kind}/{item_id}` | registered user | sends email/WhatsApp, object id in path (IDOR-shaped), only weak | pos weak `tests/test_meh1266_guest_reports.py:164` (no success asserted) · neg `tests/test_meh1266_guest_reports.py:167` |
| 30 | 10 | `PUT /admin/settings` | admin | site-wide settings, no 401/403 test | pos `tests/_test_api__p03.py:228` · neg GAP |

## API routes

Registration order of the app. Actor from the dependency tree: `require_admin` → admin; `require_producer` / `require_verified_producer` → business (organizers are producers with `kind == "organizer"` and pass unless the handler refuses that kind); `get_current_user` → registered user; otherwise anonymous.

| # | Method | Path | Handler | Actor | Positive | Negative (401/403) | E2E | Score |
|---|---|---|---|---|---|---|---|---|
| 1 | POST | `/auth/refresh` | `auth.refresh_token` | anonymous | `tests/_test_api__p06.py:79` | n/a | e2e-mock `frontend/e2e/flows/manual/dashboard-edit.spec.ts:570` | 7 |
| 2 | POST | `/auth/logout` | `auth.logout` | anonymous | `tests/_test_api__p06.py:163` | n/a | e2e-mock `frontend/e2e/flows/30-login-journey-c.spec.ts:464` | 7 |
| 3 | POST | `/auth/register` | `auth.register` | anonymous | `tests/_test_api__p01.py:24` | n/a | e2e-mock `frontend/e2e/flows/29-register-journey-a.spec.ts:174` | 9 |
| 4 | POST | `/auth/google` | `auth.google_auth` | anonymous | `tests/test_email_verified_creation_paths.py:112` | n/a | — | 9 |
| 5 | POST | `/auth/login` | `auth.login` | anonymous | `tests/_test_api__p01.py:546` | n/a | e2e-mock `frontend/e2e/flows/30-login-journey-c.spec.ts:246` | 7 |
| 6 | GET | `/auth/me` | `auth.get_me` | registered user | `tests/_test_api__p01.py:292` | `tests/_test_api__p01.py:570` | e2e-mock `frontend/e2e/flows/00-load-guard-selftest.spec.ts:344` | 5 |
| 7 | POST | `/auth/logout-all-devices` | `auth.logout_all_devices` | registered user | `tests/_test_api__p06.py:181` | GAP | — | 11 |
| 8 | POST | `/auth/apple` | `auth.apple_auth` | anonymous | `tests/test_email_verified_creation_paths.py:119` | n/a | — | 9 |
| 9 | POST | `/auth/check-password` | `auth.check_password` | anonymous | `tests/test_auth.py:291` | n/a | e2e-mock `frontend/e2e/flows/29-register-journey-a.spec.ts:153` | 7 |
| 10 | POST | `/auth/forgot-password` | `auth.forgot_password` | anonymous | `tests/_test_meh2952_send_layer__p01.py:287` | n/a | e2e-mock `frontend/e2e/flows/30-login-journey-c.spec.ts:573` | 9 |
| 11 | POST | `/auth/reset-password` | `auth.reset_password` | anonymous | `tests/_test_api__p05.py:700` | n/a | — | 9 |
| 12 | POST | `/auth/reset-password/check` | `auth.check_reset_token` | anonymous | `tests/_test_api__p05.py:738` | n/a | — | 7 |
| 13 | POST | `/auth/verify-email` | `auth.verify_email` | anonymous | `tests/test_meh3095_email_change_reverify.py:105` | n/a | — | 7 |
| 14 | GET | `/auth/verify-email` | `auth.verify_email_by_get` | anonymous | `tests/test_meh4467_request_origin.py:65` | n/a | — | 4 |
| 15 | POST | `/auth/resend-verify` | `auth.resend_verify` | registered user | `tests/test_meh2901_resend_verify.py:61` | `tests/test_meh2901_resend_verify.py:108` | e2e-mock `frontend/e2e/flows/manual/dashboard-draft-submit.spec.ts:251` | 9 |
| 16 | POST | `/auth/me/delete` | `auth.delete_account` | registered user | `tests/_test_meh2952_send_layer__p01.py:302` | `tests/test_meh3248_account_delete_safeguards.py:48` | — | 9 |
| 17 | POST | `/auth/register/producer` | `auth_register_producer.register_producer` | anonymous (optional auth) | `tests/_test_api__p01.py:117` | n/a | e2e-mock `frontend/e2e/flows/18-producer-register-wizard.spec.ts:43` | 9 |
| 18 | POST | `/auth/register/producer/oauth` | `auth_register_producer.register_producer_oauth` | anonymous | `tests/test_email_verified_creation_paths.py:132` | n/a | e2e-mock `frontend/e2e/flows/10-producer-oauth-409.spec.ts:31` | 7 |
| 19 | GET | `/auth/passkey` | `admin_passkey.list_passkeys` | admin | `tests/test_meh3305_admin_passkeys_routes.py:386` | GAP | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:196` | 8 |
| 20 | POST | `/auth/passkey/step-up/options` | `admin_passkey.step_up_options` | admin | `tests/test_refusals_reached.py:215` | `tests/test_admin_mcp.py:255` | — | 8 |
| 21 | POST | `/auth/passkey/register/options` | `admin_passkey.register_options` | admin | `tests/test_meh3305_admin_passkeys_routes.py:179` | `tests/test_meh3305_admin_passkeys_routes.py:252` | — | 10 |
| 22 | POST | `/auth/passkey/register/verify` | `admin_passkey.register_verify` | admin | `tests/test_meh3305_admin_passkeys_routes.py:184` | `tests/test_meh3305_admin_passkeys_routes.py:637` | — | 10 |
| 23 | POST | `/auth/passkey/{passkey_id}/delete` | `admin_passkey.delete_passkey` | admin | `tests/test_meh3305_admin_passkeys_routes.py:409` | `tests/test_meh3305_admin_passkeys_routes.py:406` | — | 10 |
| 24 | POST | `/auth/passkey/recovery-codes` | `admin_passkey.regenerate_codes` | admin | `tests/test_meh3305_admin_passkeys_routes.py:548` | `tests/test_meh3305_admin_passkeys_routes.py:558` | — | 10 |
| 25 | POST | `/auth/passkey/login/verify` | `admin_passkey.login_verify` | anonymous | `tests/test_meh3305_admin_passkeys_routes.py:234` | n/a | — | 7 |
| 26 | POST | `/auth/passkey/login/recovery` | `admin_passkey.login_recovery` | anonymous | `tests/test_meh3305_admin_passkeys_routes.py:363` | n/a | — | 9 |
| 27 | GET | `/auth/owner-passkey` | `owner_passkey.list_owner_passkeys` | business/organizer | `tests/test_meh4467_owner_passkey.py:128` | GAP | — | 8 |
| 28 | POST | `/auth/owner-passkey/register/options` | `owner_passkey.owner_register_options` | business/organizer · verified email | `tests/test_meh4467_owner_passkey.py:73` | `tests/test_meh4467_owner_passkey.py:141` | — | 8 |
| 29 | POST | `/auth/owner-passkey/register/verify` | `owner_passkey.owner_register_verify` | business/organizer · verified email | `tests/test_meh4467_owner_passkey.py:78` | `tests/test_meh4467_owner_passkey.py:412` | — | 10 |
| 30 | POST | `/auth/owner-passkey/{passkey_id}/delete` | `owner_passkey.delete_owner_passkey` | business/organizer | `tests/test_meh4467_owner_passkey.py:174` | `tests/test_meh4467_owner_passkey.py:144` | — | 12 |
| 31 | POST | `/auth/owner-passkey/login/options` | `owner_passkey.owner_login_options` | anonymous | `tests/test_meh4467_owner_passkey.py:92` | n/a | — | 7 |
| 32 | POST | `/auth/owner-passkey/login/verify` | `owner_passkey.owner_login_verify` | anonymous | `tests/test_meh4467_owner_passkey.py:100` | n/a | — | 7 |
| 33 | GET | `/cities` | `cities.list_cities` | anonymous | `tests/test_english_places.py:73` | n/a | e2e-mock `frontend/e2e/flows/00-load-guard-selftest.spec.ts:341` | 1 |
| 34 | GET | `/cities/center` | `cities.city_center` | anonymous | `tests/test_meh2480_city_centroid.py:246` | n/a | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:132` | 1 |
| 35 | POST | `/cities/match` | `cities.match_cities` | anonymous | `tests/test_meh3867_cities_match.py:29` | n/a | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:132` | 4 |
| 36 | GET | `/partner-stores` | `partner_stores.list_partner_stores` | anonymous | `tests/test_meh4272_known_partner_stores.py:21` | n/a | — | 1 |
| 37 | GET | `/producer-name-check` | `producer_name_check.producer_name_check` | anonymous | `tests/test_meh3086_name_check.py:26` | n/a | e2e-mock `frontend/e2e/flows/manual/admin-producer-form-licence.spec.ts:224` | 1 |
| 38 | POST | `/producer-identity-check` | `producer_identity_check.producer_identity_check` | anonymous (optional auth) | `tests/test_meh3884_business_identity.py:46` | n/a | e2e-mock `frontend/e2e/flows/28-register-success-state.spec.ts:71` | 4 |
| 39 | POST | `/producer-access-request` | `producer_access_request.producer_access_request` | anonymous (optional auth) | `tests/test_meh4096_request_access.py:54` | n/a | — | 4 |
| 40 | GET | `/producers/me` | `producer_me.get_my_producer` | business/organizer | `tests/_test_api__p05.py:466` | `tests/_test_api__p05.py:475` | e2e-mock `frontend/e2e/flows/102-printed-pages.spec.ts:116` | 3 |
| 41 | PUT | `/producers/me` | `producer_me.update_my_producer` | business/organizer | `tests/_test_api__p04.py:413` | `tests/test_meh4837_people_photos.py:582` | e2e-mock `frontend/e2e/flows/102-printed-pages.spec.ts:116` | 5 |
| 42 | PUT | `/producers/me/dismissed-hints` | `producer_me.set_dismissed_hint` | business/organizer | `tests/test_meh3506_unanswered_topics.py:290` | `tests/test_meh4463_customer_questions.py:419` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 43 | POST | `/producers/me/availability-state` | `producer_me.set_availability_state` | business/organizer | `tests/_test_api__p04.py:773` | `tests/test_expansion_availability.py:201` | e2e-mock `frontend/e2e/flows/69-send-once-and-offline.spec.ts:235` | 5 |
| 44 | POST | `/producers/me/availability-confirm` | `producer_me.confirm_availability` | business/organizer | `tests/test_meh2697_availability_confirmed.py:53` | `tests/test_meh2697_availability_confirmed.py:101` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 45 | GET | `/producers/me/dashboard` | `producer_me.dashboard` | business/organizer | `tests/_test_api__p04.py:73` | `tests/test_expansion_auth_jwt.py:56` | e2e-mock `frontend/e2e/flows/34-draft-submit-review.spec.ts:184` | 3 |
| 46 | POST | `/producers/me/bio/generate` | `producer_me.generate_bio_endpoint` | business/organizer | `tests/_test_api__p03.py:349` | `tests/_test_api__p03.py:359` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:138` | 5 |
| 47 | GET | `/producers/me/alert-reach` | `producer_me.my_alert_reach` | business/organizer | `tests/test_meh4281_alert_reach.py:88` | `tests/test_meh4281_alert_reach.py:129` | e2e-mock `frontend/e2e/flows/manual/dashboard-images-contact.spec.ts:113` | 3 |
| 48 | GET | `/producers/me/products` | `producer_me.list_my_products` | business/organizer | `tests/test_admin_product_import.py:198` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 5 |
| 49 | POST | `/producers/me/products` | `producer_me.create_my_product` | business/organizer | `tests/test_catalog_sheet_door.py:669` | `tests/test_meh3247_own_uploads_only.py:218` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 5 |
| 50 | PUT | `/producers/me/products/{product_id}` | `producer_me.update_my_product` | business/organizer | `tests/test_meh2662_product_ingredients_allergens.py:105` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 9 |
| 51 | DELETE | `/producers/me/products/{product_id}` | `producer_me.delete_my_product` | business/organizer | `tests/test_catalog_sheet_door.py:351` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 10 |
| 52 | GET | `/producers/me/analytics` | `producer_me_analytics.producer_analytics` | business/organizer | `tests/_test_api__p05.py:447` | `tests/test_analytics.py:437` | e2e-mock `frontend/e2e/flows/34-draft-submit-review.spec.ts:201` | 3 |
| 53 | POST | `/producers/me/verify-phone` | `producer_me_review.send_phone_otp` | business/organizer | `tests/_test_meh2952_send_layer__p01.py:183` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-draft-submit.spec.ts:148` | 10 |
| 54 | POST | `/producers/me/verify-phone/confirm` | `producer_me_review.confirm_phone_otp` | business/organizer | `tests/test_meh2231_otp_test_numbers.py:117` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-draft-submit.spec.ts:148` | 10 |
| 55 | POST | `/producers/me/kashrut-request` | `producer_me_review.request_kashrut_badge` | business/organizer | `tests/test_meh3081_admin_kashrut_grant.py:177` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-trust-cards.spec.ts:117` | 7 |
| 56 | PUT | `/producers/me/kashrut-none` | `producer_me_review.set_kashrut_none` | business/organizer | `tests/test_meh4476_no_kashrut_certificate.py:29` | `tests/test_meh4476_no_kashrut_certificate.py:69` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 57 | GET | `/producers/me/kashrut-requests` | `producer_me_review.list_kashrut_requests` | business/organizer | `tests/_test_api__p07.py:48` | `tests/_test_api__p07.py:84` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 3 |
| 58 | GET | `/producers/me/review-link` | `producer_me_review.get_review_invite_link` | business/organizer | `tests/test_reviews.py:967` | `tests/test_reviews.py:957` | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:110` | 3 |
| 59 | POST | `/producers/me/request-review` | `producer_me_review.request_producer_review` | business/organizer | `tests/_test_api__p03.py:433` | `tests/_test_api__p03.py:458` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 60 | POST | `/producers/me/submit-for-review` | `producer_me_review.submit_for_review` | business/organizer | `tests/_test_meh2952_send_layer__p01.py:218` | `tests/test_meh2100_draft_submit.py:386` | e2e-mock `frontend/e2e/flows/34-draft-submit-review.spec.ts:334` | 7 |
| 61 | GET | `/producers/me/locations` | `producer_me_locations.list_my_locations` | business/organizer | `tests/test_admin_locations.py:164` | `tests/test_producer_locations_crud.py:181` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 3 |
| 62 | POST | `/producers/me/locations` | `producer_me_locations.create_my_location` | business/organizer | `tests/test_meh1938_ch5_strict_followup.py:64` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 7 |
| 63 | PUT | `/producers/me/locations/{location_id}` | `producer_me_locations.update_my_location` | business/organizer | `tests/test_meh1938_ch5_strict_followup.py:221` | `tests/test_producer_locations_crud.py:150` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 7 |
| 64 | DELETE | `/producers/me/locations/{location_id}` | `producer_me_locations.delete_my_location` | business/organizer | `tests/test_meh1938_ch5_strict_followup.py:151` | `tests/test_producer_locations_crud.py:165` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 8 |
| 65 | GET | `/producers/me/catalog-connections` | `catalog_connections.list_catalog_connections` | business/organizer | `tests/test_catalog_sheet_door.py:281` | `tests/test_catalog_sheet_door.py:685` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 66 | POST | `/producers/me/catalog-connections/sheet` | `catalog_connections.connect_sheet` | business/organizer | `tests/test_catalog_sheet_door.py:183` | `tests/test_catalog_sheet_door.py:692` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 67 | POST | `/producers/me/catalog-connections/csv` | `catalog_connections.upload_catalog_csv` | business/organizer | `tests/test_catalog_sheet_door.py:271` | `tests/test_catalog_sheet_door.py:705` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 68 | POST | `/producers/me/catalog-connections/{connection_id}/run` | `catalog_connections.run_catalog_connection` | business/organizer | `tests/test_catalog_sheet_door.py:309` | `tests/test_catalog_sheet_door.py:713` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 69 | DELETE | `/producers/me/catalog-connections/{connection_id}` | `catalog_connections.revoke_catalog_connection` | business/organizer | `tests/test_catalog_sheet_door.py:250` | `tests/test_catalog_sheet_door.py:720` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 70 | GET | `/producers/me/order-destinations` | `producer_me_order_destinations.list_my_order_destinations` | business/organizer | `tests/test_meh4424_order_destinations.py:395` | `tests/test_meh4432_order_destination_verify.py:268` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 71 | POST | `/producers/me/order-destinations` | `producer_me_order_destinations.add_my_order_destination` | business/organizer · verified email | `tests/test_meh4424_order_destinations.py:411` | `tests/test_meh4432_order_destination_verify.py:272` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 72 | POST | `/producers/me/order-destinations/{destination_id}/send-code` | `producer_me_order_destinations.resend_my_order_destination_code` | business/organizer · verified email | `tests/test_meh4432_order_destination_verify.py:175` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 73 | POST | `/producers/me/order-destinations/{destination_id}/sample` | `producer_me_order_destinations.send_my_order_destination_sample` | business/organizer · verified email | GAP | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 13 |
| 74 | PATCH | `/producers/me/order-destinations/{destination_id}` | `producer_me_order_destinations.change_my_order_destination` | business/organizer | `tests/test_meh4467_order_scope.py:496` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 75 | DELETE | `/producers/me/order-destinations/{destination_id}` | `producer_me_order_destinations.remove_my_order_destination` | business/organizer | `tests/test_meh4424_order_destinations.py:397` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 10 |
| 76 | POST | `/order-destinations/verify` | `producer_me_order_destinations.confirm_order_destination` | anonymous | GAP | n/a | — | 11 |
| 77 | GET | `/producers/me/weekly-summary` | `producer_me_weekly_summary.get_weekly_summary_setting` | business/organizer | `tests/test_meh3212_weekly_summary_toggle.py:48` | `tests/test_meh3212_weekly_summary_toggle.py:91` | e2e-mock `frontend/e2e/flows/manual/dashboard-shell.spec.ts:253` | 3 |
| 78 | PATCH | `/producers/me/weekly-summary` | `producer_me_weekly_summary.set_weekly_summary_setting` | business/organizer | `tests/test_meh3212_weekly_summary_toggle.py:58` | `tests/test_meh3212_weekly_summary_toggle.py:90` | e2e-mock `frontend/e2e/flows/manual/dashboard-shell.spec.ts:253` | 5 |
| 79 | POST | `/producers/me/menu-import/read` | `menu_import.read_my_menu` | business/organizer | `tests/test_meh3430_menu_import.py:62` | `tests/test_meh3430_menu_import.py:170` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 80 | POST | `/producers/me/menu-import/publish` | `menu_import.publish_my_menu` | business/organizer | `tests/test_meh3430_menu_import.py:185` | `tests/test_meh3430_menu_import.py:344` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 81 | POST | `/register/producer/import/scan` | `signup_import.scan_for_signup` | anonymous | `tests/test_meh297_signup_import.py:168` | n/a | e2e-mock `frontend/e2e/flows/79-register-import-back.spec.ts:33` | 7 |
| 82 | POST | `/register/producer/import/read` | `signup_import.read_for_signup` | anonymous | `tests/test_meh297_signup_import.py:241` | n/a | — | 7 |
| 83 | POST | `/producers/me/product-description/suggest` | `product_describe.suggest_my_product_description` | business/organizer | `tests/test_meh3479_product_description.py:43` | `tests/test_meh3479_product_description.py:61` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 84 | POST | `/admin/producers/{producer_id}/product-description/suggest` | `product_describe.admin_suggest_product_description` | admin | `tests/test_meh3479_product_description.py:138` | `tests/test_meh3479_product_description.py:136` | — | 5 |
| 85 | POST | `/reviews/{review_id}/reply/suggest` | `review_reply_suggest.suggest_review_reply` | registered user | `tests/test_meh3480_review_reply_suggest.py:46` | `tests/test_meh3480_review_reply_suggest.py:66` | — | 6 |
| 86 | POST | `/producers/me/page-fill/read` | `page_fill.read_my_page_text` | business/organizer | `tests/test_meh3483_page_fill.py:243` | `tests/test_meh3483_page_fill.py:260` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 87 | POST | `/admin/producers/{producer_id}/page-fill/read` | `page_fill.admin_read_page_text` | admin | `tests/test_meh3483_page_fill.py:281` | `tests/test_meh3483_page_fill.py:299` | — | 5 |
| 88 | GET | `/producers/me/testimonials` | `testimonials.list_my_testimonials` | business/organizer | `tests/test_meh4271_testimonials.py:87` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-shell.spec.ts:299` | 5 |
| 89 | POST | `/producers/me/testimonials` | `testimonials.upload_my_testimonial` | business/organizer | `tests/test_meh4271_testimonials.py:34` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-shell.spec.ts:299` | 7 |
| 90 | DELETE | `/producers/me/testimonials/{testimonial_id}` | `testimonials.delete_my_testimonial` | business/organizer | `tests/test_meh4271_testimonials.py:125` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 10 |
| 91 | GET | `/admin/testimonials` | `testimonials.admin_testimonial_queue` | admin | `tests/test_meh4271_testimonials.py:172` | `tests/test_meh4271_testimonials.py:186` | — | 3 |
| 92 | PUT | `/admin/producers/{producer_id}/testimonials/{testimonial_id}` | `testimonials.admin_set_testimonial_status` | admin | `tests/test_meh4271_testimonials.py:48` | GAP | — | 7 |
| 93 | POST | `/chat/owner` | `chat_owner.owner_chat` | business/organizer | `tests/test_owner_assistant.py:90` | `tests/test_owner_assistant.py:79` | — | 5 |
| 94 | POST | `/chat/owner/confirm` | `chat_owner.owner_chat_confirm` | business/organizer | weak `tests/test_bulkhead_mcp_cap.py:208` (path literal) | GAP | — | 9 |
| 95 | POST | `/chat/owner/product-photo` | `chat_owner_photo.owner_product_photo` | business/organizer | `tests/test_meh4013_owner_photo.py:41` | `tests/test_meh4013_owner_photo.py:76` | — | 5 |
| 96 | POST | `/producers/me/ai-fill/{form}` | `form_fill.fill_my_form` | business/organizer | `tests/test_meh3740_form_fill.py:176` | `tests/test_meh3740_form_fill.py:240` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 97 | POST | `/admin/producers/{producer_id}/ai-fill/{form}` | `form_fill.admin_fill_business_form` | admin | weak `tests/test_meh3751_event_fill.py:83` (path literal) | GAP | — | 9 |
| 98 | POST | `/producers/me/ai-fill-image` | `form_fill.read_my_post_image` | business/organizer | `tests/test_meh3751_post_image.py:89` | `tests/test_meh3751_post_image.py:120` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 99 | POST | `/admin/producers/{producer_id}/ai-fill-image` | `form_fill.admin_read_post_image` | admin | weak `tests/test_meh3751_event_fill.py:85` (path literal) | GAP | — | 9 |
| 100 | POST | `/pricing/ai-fill` | `form_fill.fill_pricing_calculator` | anonymous | `tests/test_meh4124_pricing_ai_fill.py:258` | n/a | — | 4 |
| 101 | POST | `/pricing/ai-fill-image` | `form_fill.read_pricing_photo` | anonymous | `tests/test_meh4124_pricing_ai_fill.py:368` | n/a | — | 4 |
| 102 | GET | `/producers/me/google-profile` | `producer_google_profile.get_google_profile` | business/organizer | `tests/test_meh3641_owner_google_profile.py:91` | `tests/test_meh3641_owner_google_profile.py:128` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 103 | GET | `/producers/me/google-profile/candidates` | `producer_google_profile.search_google_profile` | business/organizer | `tests/test_meh3641_owner_google_profile.py:152` | `tests/test_meh3641_owner_google_profile.py:133` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 104 | PUT | `/producers/me/google-profile` | `producer_google_profile.put_google_profile` | business/organizer | `tests/test_meh3641_owner_google_profile.py:182` | `tests/test_meh3641_owner_google_profile.py:127` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 105 | GET | `/producers/me/google-profile/check` | `producer_google_profile.check_google_profile` | business/organizer | `tests/test_meh3641_owner_google_profile.py:355` | `tests/test_meh3641_owner_google_profile.py:134` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 106 | GET | `/producers/me/product-groups` | `product_organize.list_my_product_groups` | business/organizer | `tests/test_admin_product_organize.py:86` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 107 | PUT | `/producers/me/product-groups` | `product_organize.replace_my_product_groups` | business/organizer | `tests/test_meh3055_product_organize.py:50` | `tests/test_meh3055_product_organize.py:160` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 108 | PUT | `/producers/me/product-order` | `product_organize.set_my_product_order` | business/organizer | `tests/test_admin_product_organize.py:161` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 109 | PUT | `/producers/me/products/{product_id}/group` | `product_organize.set_my_product_group` | business/organizer | `tests/test_meh3055_product_organize.py:71` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 9 |
| 110 | PUT | `/producers/me/product-groups/assign` | `product_organize.move_products_between_groups` | business/organizer | `tests/test_meh3477_group_moves_and_suggest.py:47` | `tests/test_meh3477_group_moves_and_suggest.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 111 | POST | `/producers/me/product-groups/suggest` | `product_organize.suggest_product_groups` | business/organizer | `tests/test_meh3477_group_moves_and_suggest.py:125` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 112 | GET | `/producers/me/billing/summary` | `billing.my_billing_summary` | business/organizer | `tests/test_meh3181_billing_summary.py:210` | `tests/test_meh3181_billing_summary.py:220` | e2e-mock `frontend/e2e/flows/34-draft-submit-review.spec.ts:14` | 3 |
| 113 | GET | `/admin/billing/overview` | `billing.admin_billing_overview` | admin | `tests/test_meh3180_refund_report.py:144` | `tests/test_meh3181_billing_summary.py:227` | — | 3 |
| 114 | GET | `/admin/billing/signals` | `billing.admin_billing_signals` | admin | `tests/test_meh3180_billing_signals.py:291` | `tests/test_meh3180_billing_signals.py:288` | — | 3 |
| 115 | GET | `/producers/me/billing/account` | `billing.my_billing_account` | business/organizer | `tests/test_meh3180_billing_notice.py:114` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 116 | POST | `/producers/me/billing/track` | `billing.choose_billing_track` | business/organizer · verified email | `tests/test_meh3180_billing_notice.py:102` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 117 | POST | `/producers/me/billing/receipt-details` | `billing.save_billing_receipt_details` | business/organizer · verified email | `tests/test_meh3180_receipt_details.py:64` | `tests/test_meh3180_receipt_details.py:200` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 118 | GET | `/admin/billing/notices` | `billing.admin_billing_notices` | admin | `tests/test_meh3180_notice_reach.py:53` | `tests/test_meh3180_notice_reach.py:183` | — | 3 |
| 119 | POST | `/admin/producers/{producer_id}/billing/notice` | `billing.admin_send_billing_notice` | admin | `tests/test_meh3180_billing_notice.py:95` | GAP | — | 7 |
| 120 | GET | `/producers/me/billing/statements` | `billing_statements.my_billing_statements` | business/organizer | `tests/test_meh3180_debt_stop.py:239` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 121 | GET | `/producers/me/billing/statements/{statement_id}` | `billing_statements.my_billing_statement` | business/organizer | `tests/test_meh3180_monthly_summary.py:287` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 122 | GET | `/producers/me/billing/receipts` | `billing_statements.my_billing_receipts` | business/organizer | `tests/test_meh3180_receipts_list.py:50` | `tests/test_meh3180_receipts_list.py:106` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 123 | POST | `/producers/me/billing/statements/{statement_id}/reports` | `billing_statements.report_billed_booking` | business/organizer · verified email | `tests/test_meh3180_monthly_summary.py:154` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 124 | GET | `/admin/billing/statements` | `billing_statements.admin_billing_statements` | admin | `tests/test_meh3180_monthly_summary.py:515` | `tests/test_meh3180_monthly_summary.py:646` | — | 3 |
| 125 | POST | `/admin/billing/reports/{report_id}/answer` | `billing_statements.admin_answer_billing_report` | admin | `tests/test_meh3180_monthly_summary.py:162` | GAP | — | 7 |
| 126 | POST | `/admin/billing/statements/{statement_id}/lower` | `billing_statements.admin_lower_billing_statement` | admin | `tests/test_meh3180_monthly_summary.py:653` | GAP | — | 7 |
| 127 | GET | `/admin/billing/accounts` | `billing_payments.admin_billing_accounts` | admin | weak `tests/test_meh3180_admin_payments.py:45` (no success asserted) | GAP | — | 7 |
| 128 | POST | `/admin/billing/accounts/{producer_ref}/payments` | `billing_payments.admin_record_billing_payment` | admin | `tests/test_meh3180_admin_payments.py:37` | GAP | — | 7 |
| 129 | POST | `/admin/billing/payments/{payment_id}/reverse` | `billing_payments.admin_reverse_billing_payment` | admin | `tests/test_meh3180_admin_payments.py:69` | GAP | — | 7 |
| 130 | POST | `/admin/producers/{producer_id}/claim-link` | `producer_claim.create_claim_link` | admin | `tests/test_admin_mcp_outward.py:261` | `tests/test_meh2496_claim_link_sent_at.py:117` | — | 8 |
| 131 | POST | `/producer-claim/preview` | `producer_claim.preview_claim` | anonymous (token in request) | `tests/test_meh3865_draft_twin_merge.py:662` | n/a | — | 7 |
| 132 | POST | `/producer-claim/phone-code` | `producer_claim.send_claim_phone_code` | registered user · verified email | `tests/test_meh4370_preview_code_claims.py:81` | `tests/test_meh4370_preview_code_claims.py:307` | — | 7 |
| 133 | POST | `/producer-claim/new-link-request` | `producer_claim.request_new_claim_link` | anonymous (token in request) | `tests/test_meh3122_claim_new_link.py:85` | n/a | — | 9 |
| 134 | POST | `/producer-claim` | `producer_claim.claim_producer` | registered user · verified email | `tests/test_meh3258_review_conflicts.py:198` | `tests/test_meh4106_claim_verified_and_revoked.py:59` | — | 9 |
| 135 | POST | `/admin/producers/{producer_id}/products` | `producer_claim.admin_create_draft_product` | admin | `tests/test_admin_draft_products.py:72` | `tests/test_admin_draft_products.py:168` | — | 5 |
| 136 | DELETE | `/admin/producers/{producer_id}/products/{product_id}` | `producer_claim.admin_delete_draft_product` | admin | `tests/test_admin_draft_products.py:235` | `tests/test_admin_draft_products.py:266` | — | 6 |
| 137 | PATCH | `/admin/producers/{producer_id}/products/{product_id}` | `producer_claim.admin_rename_product` | admin | `tests/test_admin_draft_products.py:332` | `tests/test_admin_draft_products.py:443` | — | 5 |
| 138 | POST | `/admin/producers/{producer_id}/preview-link` | `producer_draft_preview.create_preview_link` | admin | `tests/test_meh3896_share_links.py:95` | `tests/test_producer_draft_preview.py:110` | — | 5 |
| 139 | GET | `/producer-preview/{token}` | `producer_draft_preview.read_draft_preview` | anonymous (token in request) | `tests/test_admin_mcp_draft_sections.py:378` | n/a | — | 4 |
| 140 | GET | `/producer-preview/{token}/events` | `producer_draft_preview.read_draft_preview_events` | anonymous (token in request) | `tests/test_meh4181_draft_events.py:87` | n/a | — | 4 |
| 141 | POST | `/admin/producers/{producer_id}/publish-with-consent` | `producer_draft_preview.publish_draft_with_consent` | admin | `tests/test_meh3327_social_post_queue.py:654` | `tests/test_producer_draft_preview.py:250` | — | 7 |
| 142 | POST | `/admin/producers/{producer_id}/owner-invite` | `producer_owner_invite.create_owner_invite` | admin | `tests/test_admin_mcp_outward.py:112` | GAP | — | 9 |
| 143 | POST | `/admin/producers/{producer_id}/owner-invite/resend` | `producer_owner_invite.resend_owner_invite` | admin | GAP | GAP | — | 13 |
| 144 | DELETE | `/admin/producers/{producer_id}/owner-invite` | `producer_owner_invite.cancel_owner_invite` | admin | GAP | GAP | — | 12 |
| 145 | POST | `/auth/owner-invite/email-code` | `producer_owner_invite.send_owner_invite_email_code` | anonymous | `tests/_test_producer_owner_invite__common.py:107` | n/a | e2e-mock `frontend/e2e/flows/46-owner-invite.spec.ts:168` | 9 |
| 146 | POST | `/auth/owner-invite/accept` | `producer_owner_invite.accept_owner_invite` | anonymous | weak `tests/_test_producer_owner_invite__common.py:117` (no success asserted) | n/a | e2e-mock `frontend/e2e/flows/46-owner-invite.spec.ts:179` | 11 |
| 147 | GET | `/auth/owner-invite/{token}` | `producer_owner_invite.get_owner_invite` | anonymous (token in request) | `tests/test_meh3945_claim_after_consent_publish.py:100` | n/a | — | 4 |
| 148 | POST | `/auth/owner-invite/email-code-existing` | `producer_owner_invite_existing.send_owner_invite_code_existing` | registered user · verified email | `tests/test_meh3256_owner_invite_existing.py:35` | `tests/test_meh3256_owner_invite_existing.py:147` | — | 9 |
| 149 | POST | `/auth/owner-invite/accept-existing` | `producer_owner_invite_existing.accept_owner_invite_existing` | registered user · verified email | `tests/test_meh3256_owner_invite_existing.py:48` | GAP | — | 11 |
| 150 | POST | `/admin/producers/{producer_id}/detach-owner` | `producer_owner_detach.detach_owner` | admin | `tests/test_detach_ends_order_access.py:39` | GAP | — | 7 |
| 151 | POST | `/weekly-summary/unsubscribe/one-click` | `producer_me_weekly_summary.one_click_unsubscribe` | anonymous (token in request) | `tests/test_meh3212_weekly_summary_toggle.py:111` | n/a | — | 4 |
| 152 | GET | `/weekly-summary/unsubscribe/one-click` | `producer_me_weekly_summary.one_click_landing` | anonymous (token in request) | `tests/test_meh3212_weekly_summary_toggle.py:122` | n/a | — | 3 |
| 153 | POST | `/owner-emails/unsubscribe` | `owner_email_unsubscribe.unsubscribe_owner_email` | anonymous (token in request) | `tests/test_owner_email_prefs.py:165` | n/a | — | 6 |
| 154 | POST | `/owner-emails/unsubscribe/one-click` | `owner_email_unsubscribe.one_click_owner_email` | anonymous (token in request) | GAP | n/a | — | 10 |
| 155 | GET | `/owner-emails/unsubscribe/one-click` | `owner_email_unsubscribe.one_click_owner_email_landing` | anonymous (token in request) | GAP | n/a | — | 7 |
| 156 | POST | `/order-destinations/unsubscribe` | `order_destination_unsubscribe.unsubscribe_order_copies` | anonymous (token in request) | `tests/test_meh4424_order_destinations.py:669` | n/a | — | 4 |
| 157 | POST | `/order-destinations/unsubscribe/one-click` | `order_destination_unsubscribe.one_click_unsubscribe_order_copies` | anonymous (token in request) | GAP | n/a | — | 8 |
| 158 | GET | `/order-destinations/unsubscribe/one-click` | `order_destination_unsubscribe.one_click_landing_order_copies` | anonymous (token in request) | GAP | n/a | — | 7 |
| 159 | POST | `/page-freshness/confirm` | `page_freshness.confirm_page_freshness` | anonymous | `tests/test_meh3506_stale_faqs.py:117` | n/a | — | 4 |
| 160 | GET | `/producers/me/holiday-hours` | `holiday_hours.holiday_hours_question` | business/organizer | `tests/test_meh4568_holiday_hours.py:395` | `tests/test_meh4568_holiday_hours.py:411` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 161 | POST | `/producers/me/holiday-hours` | `holiday_hours.answer_holiday_hours` | business/organizer | `tests/test_meh4568_holiday_hours.py:404` | `tests/test_meh4568_holiday_hours.py:413` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 162 | POST | `/holiday-hours/confirm` | `holiday_hours.confirm_holiday_hours` | anonymous | `tests/test_meh4568_holiday_hours.py:269` | n/a | — | 4 |
| 163 | GET | `/producers` | `producers.list_producers` | anonymous | `tests/_test_api__p03.py:27` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 164 | GET | `/producers/count` | `producers.producers_count` | anonymous | `tests/_test_api__p05.py:213` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 165 | GET | `/producers/random` | `producers.random_producer` | anonymous | `tests/test_catalog_count_consistency.py:119` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 166 | GET | `/producers/holiday-order-by` | `producers.get_holiday_order_by` | anonymous | weak `tests/test_meh4870_holiday_order_by.py:313` (only error-path calls) | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 167 | GET | `/producers/by-slug/{slug}` | `producers.get_producer_by_slug` | anonymous | `tests/test_admin_product_import.py:188` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 168 | GET | `/producers/{producer_id}` | `producers.get_producer` | anonymous (optional auth) | `tests/_test_api__p03.py:53` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 169 | POST | `/producers/{producer_id}/view` | `producers.record_producer_view` | anonymous (optional auth) | `tests/test_analytics.py:127` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 6 |
| 170 | POST | `/producers/search-impressions` | `producers.record_search_impressions` | anonymous | `tests/test_meh4613_search_terms.py:38` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 4 |
| 171 | POST | `/producers/{producer_id}/item-click` | `producers.record_item_click_beacon` | anonymous (optional auth) | `tests/test_meh4623_item_interest.py:41` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 6 |
| 172 | POST | `/producers/{producer_id}/whatsapp-click` | `producers.record_whatsapp_click` | anonymous (optional auth) | `tests/_test_api__p04.py:37` | n/a | e2e-mock `frontend/e2e/flows/04-whatsapp-click.spec.ts:30` | 6 |
| 173 | POST | `/producers/{producer_id}/contact-click` | `producers.record_contact_click` | anonymous (optional auth) | `tests/_test_api__p05.py:386` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 6 |
| 174 | POST | `/producers/{producer_id}/delivery-waitlist` | `producers.join_delivery_waitlist` | anonymous (optional auth) | `tests/test_delivery_waitlist.py:38` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 6 |
| 175 | POST | `/delivery-waitlist/host-confirm` | `producers.confirm_delivery_waitlist_host` | anonymous (token in request) | `tests/test_delivery_waitlist.py:418` | n/a | — | 4 |
| 176 | POST | `/delivery-waitlist/unsubscribe` | `producers.unsubscribe_delivery_waitlist` | anonymous (token in request) | `tests/test_delivery_waitlist.py:303` | n/a | — | 4 |
| 177 | GET | `/categories` | `producers.list_categories` | anonymous | `tests/test_meh1456_category_is_system.py:70` | n/a | e2e-mock `frontend/e2e/flows/18-producer-register-wizard.spec.ts:29` | 1 |
| 178 | GET | `/producers/{producer_id}/kashrut-cert/{badge_code}` | `producers.get_kashrut_cert` | anonymous | `tests/test_meh1672_kashrut_cert_public.py:98` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 179 | GET | `/organizers` | `organizers.list_organizer_slugs` | anonymous | `tests/test_meh2952_is_test_exclusion.py:392` | n/a | — | 1 |
| 180 | GET | `/organizers/{slug}` | `organizers.get_organizer` | anonymous | `tests/test_event_fallback_photo.py:111` | n/a | — | 1 |
| 181 | GET | `/users/me/favorites` | `favorites.get_favorites` | registered user | `tests/test_favorites_badge_parity.py:65` | `tests/test_meh997_e2e_journeys.py:656` | e2e-mock `frontend/e2e/flows/02-search-producer.spec.ts:96` | 2 |
| 182 | POST | `/users/me/favorites/{producer_id}` | `favorites.add_favorite` | registered user | `tests/_test_api__p04.py:482` | GAP | e2e-mock `frontend/e2e/flows/28-register-success-state.spec.ts:77` | 6 |
| 183 | DELETE | `/users/me/favorites/{producer_id}` | `favorites.remove_favorite` | registered user | `tests/test_meh3222_unfavorite_stops_alerts.py:35` | GAP | e2e-mock `frontend/e2e/flows/28-register-success-state.spec.ts:77` | 7 |
| 184 | GET | `/users/me/favorites-share` | `favorites_share.get_share` | registered user | `tests/test_meh4783_favorites_share.py:50` | GAP | e2e-mock `frontend/e2e/flows/31-favorites-journey-d.spec.ts:214` | 4 |
| 185 | POST | `/users/me/favorites-share` | `favorites_share.start_share` | registered user | `tests/test_meh4783_favorites_share.py:37` | GAP | e2e-mock `frontend/e2e/flows/31-favorites-journey-d.spec.ts:214` | 6 |
| 186 | DELETE | `/users/me/favorites-share` | `favorites_share.stop_share` | registered user | `tests/test_meh4783_favorites_share.py:96` | GAP | e2e-mock `frontend/e2e/flows/31-favorites-journey-d.spec.ts:214` | 7 |
| 187 | GET | `/shared-favorites/{token}` | `favorites_share.get_shared_favorites` | anonymous (token in request) | `tests/test_meh4783_favorites_share.py:43` | n/a | — | 4 |
| 188 | GET | `/users/me/saved/ids` | `saved_items.get_saved_ids` | registered user | `tests/test_meh2557_saved_items_api.py:120` | `tests/test_meh2557_saved_items_api.py:95` | e2e-mock `frontend/e2e/flows/02-search-producer.spec.ts:97` | 2 |
| 189 | GET | `/users/me/saved` | `saved_items.get_saved` | registered user | `tests/test_meh2557_saved_items_api.py:110` | `tests/test_meh2557_saved_items_api.py:94` | — | 2 |
| 190 | POST | `/users/me/saved/{item_type}/{item_id}` | `saved_items.save_item` | registered user | `tests/test_meh2557_saved_items_api.py:107` | `tests/test_meh2557_saved_items_api.py:96` | — | 4 |
| 191 | DELETE | `/users/me/saved/{item_type}/{item_id}` | `saved_items.unsave_item` | registered user | `tests/test_meh2557_saved_items_api.py:255` | `tests/test_meh2557_saved_items_api.py:97` | — | 5 |
| 192 | GET | `/admin/producers/pending` | `admin_decisions.pending_producers` | admin | `tests/_test_api__p03.py:316` | GAP | — | 5 |
| 193 | POST | `/admin/producers/{producer_id}/approve` | `admin_decisions.approve_producer` | admin | `tests/_test_api__p03.py:120` | `tests/test_expansion_admin_authz.py:76` | e2e-mock `frontend/e2e/flows/manual/admin-producers-decisions.spec.ts:214` | 9 |
| 194 | GET | `/admin/producers/rejection-presets` | `admin_decisions.list_rejection_presets` | admin | `tests/test_meh226_rejection_reason.py:303` | `tests/test_meh226_rejection_reason.py:332` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:220` | 6 |
| 195 | POST | `/admin/producers/{producer_id}/reject` | `admin_decisions.reject_producer` | admin | `tests/_test_producer_owner_invite__p03.py:116` | `tests/test_expansion_admin_authz.py:28` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-producers-decisions.spec.ts:220` | 9 |
| 196 | POST | `/admin/producers/{producer_id}/request-changes` | `admin_decisions.request_producer_changes` | admin | `tests/test_changes_requested_whatsapp.py:59` | `tests/test_producer_request_changes.py:105` | e2e-mock `frontend/e2e/flows/manual/admin-producers-decisions.spec.ts:221` | 9 |
| 197 | POST | `/admin/producers/{producer_id}/grant-verified` | `admin_decisions.grant_verified` | admin | `tests/test_meh_762_verification_stamping.py:34` | `tests/test_meh_762_verification_stamping.py:149` | — | 7 |
| 198 | POST | `/admin/producers/{producer_id}/revoke-verified` | `admin_decisions.revoke_verified` | admin | `tests/test_meh_762_verification_stamping.py:118` | `tests/test_meh_762_verification_stamping.py:159` | — | 7 |
| 199 | GET | `/admin/producers` | `admin.list_producers` | admin | `tests/_test_api__p03.py:326` | `tests/test_meh2495_admin_draft_owner.py:214` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:222` | 3 |
| 200 | POST | `/admin/producers` | `admin.admin_create_producer` | admin | `tests/_test_api__p04.py:331` | `tests/test_meh3883_admin_create_duplicates.py:189` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:222` | 5 |
| 201 | GET | `/admin/license-expiry-reminders` | `admin.license_expiry_reminders` | admin | `tests/test_license_expiry.py:223` | `tests/test_license_expiry.py:328` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:201` | 3 |
| 202 | PUT | `/admin/producers/{producer_id}` | `admin.admin_update_producer` | admin | `tests/test_admin_approval_transitions.py:529` | `tests/test_meh3475_admin_delivery_payment.py:179` | — | 5 |
| 203 | POST | `/admin/producers/{producer_id}/toggle-status` | `admin.toggle_producer_status` | admin | `tests/_test_producer_owner_invite__p03.py:56` | `tests/test_expansion_admin_authz.py:29` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-recipes-kebab.spec.ts:232` | 7 |
| 204 | DELETE | `/admin/producers/{producer_id}` | `admin.admin_delete_producer` | admin | `tests/_test_producer_owner_invite__p03.py:623` | `tests/test_expansion_admin_authz.py:30` (table row) | — | 6 |
| 205 | GET | `/admin/producers/{producer_id}` | `admin.admin_get_producer` | admin | `tests/_test_producer_owner_invite__p03.py:502` | `tests/test_license_expiry.py:393` | — | 3 |
| 206 | POST | `/admin/producers/{producer_id}/story-card` | `admin.upload_story_card` | admin | weak `tests/test_admin_error_no_leak.py:52` (only error-path calls) | GAP | — | 11 |
| 207 | GET | `/admin/stats` | `admin.get_stats` | admin | `tests/test_meh2952_is_test_exclusion.py:202` | GAP | — | 5 |
| 208 | POST | `/admin/seed-cities` | `admin.seed_cities` | admin | `tests/test_meh2241_admin_seed_cities.py:55` | GAP | — | 7 |
| 209 | GET | `/admin/producers/{producer_id}/product-groups` | `admin_product_organize.admin_list_product_groups` | admin | `tests/test_admin_product_organize.py:88` | `tests/test_admin_product_organize.py:48` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-producer-form-licence.spec.ts:248` | 3 |
| 210 | PUT | `/admin/producers/{producer_id}/product-groups` | `admin_product_organize.admin_replace_product_groups` | admin | `tests/test_admin_product_organize.py:82` | `tests/test_admin_product_organize.py:49` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-producer-form-licence.spec.ts:248` | 5 |
| 211 | PUT | `/admin/producers/{producer_id}/product-order` | `admin_product_organize.admin_set_product_order` | admin | `tests/test_admin_product_organize.py:144` | `tests/test_admin_product_organize.py:50` (table row) | — | 5 |
| 212 | PUT | `/admin/producers/{producer_id}/products/{product_id}/group` | `admin_product_organize.admin_set_product_group` | admin | `tests/test_admin_product_organize.py:98` | `tests/test_admin_product_organize.py:51` (table row) | — | 5 |
| 213 | PUT | `/admin/producers/{producer_id}/product-groups/assign` | `admin_product_organize.admin_move_products_between_groups` | admin | `tests/test_meh3477_group_moves_and_suggest.py:93` | `tests/test_meh3477_group_moves_and_suggest.py:104` | — | 5 |
| 214 | POST | `/admin/producers/{producer_id}/product-groups/suggest` | `admin_product_organize.admin_suggest_product_groups` | admin | `tests/test_meh3477_group_moves_and_suggest.py:165` | GAP | — | 7 |
| 215 | PUT | `/admin/producers/{producer_id}/products/{product_id}/price` | `admin_product_organize.admin_set_product_price` | admin | `tests/test_meh3926_admin_hide_product.py:184` | `tests/test_meh3942_admin_product_price.py:76` | — | 5 |
| 216 | PUT | `/admin/producers/{producer_id}/products/{product_id}/hidden` | `admin_product_organize.admin_set_product_hidden` | admin | `tests/test_meh3926_admin_hide_product.py:65` | `tests/test_meh3926_admin_hide_product.py:151` | — | 5 |
| 217 | PUT | `/admin/producers/{producer_id}/products/{product_id}/source` | `admin_product_organize.admin_set_product_source` | admin | `tests/test_meh3977_product_source.py:43` | `tests/test_meh3977_product_source.py:111` | — | 5 |
| 218 | GET | `/admin/producers/{producer_id}/product-source-suggestions` | `admin_product_organize.admin_product_source_suggestions` | admin | `tests/test_meh3977_product_source_match.py:138` | `tests/test_meh3977_product_source_match.py:153` | — | 3 |
| 219 | POST | `/admin/producers/{draft_id}/merge-owner` | `admin_draft_merge.merge_draft_into_owner` | admin | `tests/test_meh3865_draft_twin_merge.py:244` | `tests/test_meh3865_draft_twin_merge.py:465` | — | 7 |
| 220 | GET | `/admin/producers/{producer_id}/identity-matches` | `admin_owned_merge.admin_identity_matches` | admin | `tests/test_meh3885_owned_merge.py:615` | GAP | — | 5 |
| 221 | POST | `/admin/producers/{keep_id}/merge-owned` | `admin_owned_merge.merge_owned_into_this` | admin | `tests/test_meh3180_left_open.py:62` | `tests/test_meh3885_owned_merge.py:440` | — | 7 |
| 222 | GET | `/admin/test-businesses` | `admin_test_business.list_test_businesses` | admin | `tests/test_meh2952_test_business_toggle.py:103` | `tests/test_meh2952_test_business_toggle.py:74` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:194` | 3 |
| 223 | PUT | `/admin/test-businesses/{producer_id}` | `admin_test_business.set_test_business` | admin | `tests/test_meh2952_test_business_toggle.py:45` | `tests/test_meh2952_test_business_toggle.py:67` | — | 5 |
| 224 | POST | `/admin/producers/{producer_id}/review-link` | `admin_review_link.create_admin_review_link` | admin | `tests/test_meh4026_admin_review_link.py:26` | `tests/test_meh4026_admin_review_link.py:100` | — | 5 |
| 225 | GET | `/admin/product-stamps` | `admin_product_stamps.list_pending_product_stamps` | admin | `tests/test_meh4254_packaging_stamp.py:246` | `tests/test_meh4254_packaging_stamp.py:317` | — | 3 |
| 226 | POST | `/admin/product-stamps/{product_id}/approve` | `admin_product_stamps.approve_product_stamp` | admin | `tests/test_meh4254_packaging_stamp.py:257` | `tests/test_meh4254_packaging_stamp.py:310` | — | 7 |
| 227 | POST | `/admin/product-stamps/{product_id}/reject` | `admin_product_stamps.reject_product_stamp` | admin | `tests/test_meh4254_packaging_stamp.py:273` | `tests/test_meh4254_packaging_stamp.py:319` | — | 7 |
| 228 | POST | `/auth/google/code` | `auth_google_code.google_code` | anonymous | `tests/test_meh3690_google_code_exchange.py:68` | n/a | — | 7 |
| 229 | GET | `/admin/users` | `admin_extra.list_users` | admin | `tests/_test_api__p01.py:300` | `tests/test_meh2900_admin_role_endpoint.py:158` | e2e-mock `frontend/e2e/flows/manual/admin-settings-licence-actions.spec.ts:261` | 5 |
| 230 | PUT | `/admin/users/{user_id}/role` | `admin_extra.update_user_role` | admin | `tests/_test_api__p03.py:156` | `tests/test_meh2900_admin_role_endpoint.py:118` | — | 13 |
| 231 | POST | `/admin/users/{user_id}/block` | `admin_extra.block_user` | admin | `tests/_test_api__p03.py:168` | `tests/test_expansion_admin_authz.py:41` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-settings-licence-actions.spec.ts:264` | 13 |
| 232 | GET | `/admin/users/{user_id}/block-impact` | `admin_extra.block_impact` | admin | `tests/test_meh3375_block_impact.py:31` | `tests/test_meh3375_block_impact.py:189` | e2e-mock `frontend/e2e/flows/manual/admin-settings-licence-actions.spec.ts:263` | 3 |
| 233 | GET | `/admin/audit-log` | `admin_extra.list_audit_log` | admin | `tests/test_meh3306_admin_audit_log.py:377` | `tests/test_meh3306_admin_audit_log.py:374` | — | 3 |
| 234 | DELETE | `/admin/users/{user_id}` | `admin_extra.admin_delete_user` | admin | `tests/test_meh2585_admin_delete_user.py:26` | `tests/test_meh2585_admin_delete_user.py:109` | — | 14 |
| 235 | GET | `/admin/users/{user_id}/favorites` | `admin_extra.user_favorites` | admin | GAP | GAP | e2e-mock `frontend/e2e/flows/28-register-success-state.spec.ts:77` | 9 |
| 236 | GET | `/admin/categories` | `admin_extra.list_categories_admin` | admin | `tests/_test_api__p03.py:188` | GAP | e2e-mock `frontend/e2e/flows/18-producer-register-wizard.spec.ts:29` | 5 |
| 237 | POST | `/admin/categories` | `admin_extra.create_category` | admin | `tests/_test_api__p03.py:180` | GAP | e2e-mock `frontend/e2e/flows/18-producer-register-wizard.spec.ts:29` | 7 |
| 238 | PUT | `/admin/categories/{category_id}` | `admin_extra.update_category` | admin | `tests/_test_api__p03.py:191` | GAP | e2e-mock `frontend/e2e/flows/manual/admin-producers-queue.spec.ts:175` | 7 |
| 239 | DELETE | `/admin/categories/{category_id}` | `admin_extra.delete_category` | admin | `tests/_test_api__p03.py:198` | `tests/test_expansion_admin_authz.py:42` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-producers-queue.spec.ts:175` | 6 |
| 240 | GET | `/admin/pages/{slug}` | `admin_extra.get_static_page` | admin | `tests/_test_api__p03.py:255` | GAP | — | 5 |
| 241 | PUT | `/admin/pages/{slug}` | `admin_extra.update_static_page` | admin | `tests/_test_api__p03.py:258` | GAP | — | 7 |
| 242 | GET | `/admin/analytics` | `admin_extra.get_analytics` | admin | `tests/_test_api__p03.py:246` | `tests/test_meh4098_search_misses.py:79` | — | 3 |
| 243 | GET | `/admin/analytics/liquidity` | `admin_extra.get_liquidity` | admin | `tests/test_meh4553_admin_liquidity.py:21` | `tests/test_meh4553_admin_liquidity.py:28` | — | 3 |
| 244 | GET | `/admin/settings` | `admin_extra.get_settings` | admin | `tests/_test_api__p03.py:220` | GAP | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:224` | 5 |
| 245 | PUT | `/admin/settings` | `admin_extra.update_settings` | admin | `tests/_test_api__p03.py:228` | GAP | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:224` | 10 |
| 246 | GET | `/admin/settings/vacation` | `admin_extra.get_vacation_mode` | admin | `tests/test_meh_509_pr2a_vacation.py:27` | `tests/test_meh_509_pr2a_vacation.py:34` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:227` | 3 |
| 247 | POST | `/admin/settings/vacation` | `admin_extra.set_vacation_mode` | admin | `tests/test_meh_509_pr2a_vacation.py:50` | `tests/test_meh_509_pr2a_vacation.py:118` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:227` | 8 |
| 248 | POST | `/admin/settings/test/{service}` | `admin_extra.test_service` | admin | weak `tests/test_meh2899_admin_service_test.py:91` (path literal) | GAP | — | 12 |
| 249 | GET | `/admin/dashboard` | `admin_extra.get_dashboard` | admin | `tests/_test_api__p03.py:132` | `tests/_test_api__p03.py:94` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:213` | 3 |
| 250 | POST | `/producers/{producer_id}/report` | `reports.report_producer` | anonymous (optional auth) | `tests/test_integrity_constraints.py:43` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 251 | POST | `/reports/{kind}/{item_id}` | `reports.report_item` | registered user | weak `tests/test_meh1266_guest_reports.py:164` (no success asserted) | `tests/test_meh1266_guest_reports.py:167` | — | 10 |
| 252 | GET | `/admin/reports` | `reports.get_flagged_producers` | admin | `tests/test_meh1266_guest_reports.py:56` | GAP | e2e-mock `frontend/e2e/flows/manual/admin-settings-licence-actions.spec.ts:258` | 5 |
| 253 | POST | `/admin/reports/{report_id}/resolve` | `reports.resolve_report` | admin | `tests/test_report_lifecycle.py:82` | `tests/test_report_lifecycle.py:122` | — | 5 |
| 254 | POST | `/admin/reports/{report_id}/dismiss` | `reports.dismiss_report` | admin | `tests/test_report_lifecycle.py:70` | GAP | e2e-mock `frontend/e2e/flows/manual/admin-settings-licence-actions.spec.ts:259` | 7 |
| 255 | POST | `/reports/producer-info` | `report_info.report_producer_info` | anonymous | `tests/test_email_logo.py:128` | n/a | — | 6 |
| 256 | POST | `/reports/review` | `report_info.report_review` | anonymous (optional auth) | `tests/test_meh3260_report_review.py:51` | n/a | — | 6 |
| 257 | POST | `/upload/image` | `upload.upload_image` | registered user | `tests/test_meh2551_upload_off_event_loop.py:50` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-images-contact.spec.ts:115` | 6 |
| 258 | POST | `/upload/avatar` | `upload.upload_avatar` | registered user | `tests/test_avatar_upload.py:33` | `tests/_test_api__p04.py:255` | — | 4 |
| 259 | POST | `/upload/owner-photo` | `upload.upload_owner_photo` | registered user | `tests/_test_api__p04.py:683` | `tests/_test_api__p04.py:708` | — | 4 |
| 260 | POST | `/upload/owner-photo/{producer_id}` | `upload.admin_upload_owner_photo` | admin | `tests/test_admin_owner_story.py:71` | `tests/test_admin_owner_story.py:40` | — | 5 |
| 261 | POST | `/upload/kashrut-cert` | `upload.upload_kashrut_cert` | registered user | `tests/_test_api__p07.py:96` | `tests/_test_api__p07.py:162` | e2e-mock `frontend/e2e/flows/manual/dashboard-trust-cards.spec.ts:118` | 4 |
| 262 | POST | `/upload/product-image/{product_id}` | `upload.admin_upload_product_image` | admin | `tests/test_admin_product_image.py:121` | `tests/test_admin_product_image.py:53` | — | 5 |
| 263 | POST | `/upload/review-photo` | `upload.upload_review_photo` | registered user | `tests/test_meh3034_review_photos.py:150` | `tests/test_meh3034_review_photos.py:186` | — | 4 |
| 264 | POST | `/upload/person-photo/orders` | `upload.upload_order_photo` | registered user | `tests/test_meh2551_upload_off_event_loop.py:86` | `tests/test_meh4837_people_photos.py:612` | — | 4 |
| 265 | POST | `/upload/person-photo/consent` | `upload.upload_consent_screenshot` | admin | GAP | GAP | — | 11 |
| 266 | POST | `/upload/request-photo` | `upload.upload_request_photo` | anonymous | `tests/test_meh4399_request_photos.py:84` | n/a | — | 4 |
| 267 | GET | `/stats` | `marketing.get_stats` | anonymous | `tests/_test_api__p06.py:811` | n/a | — | 1 |
| 268 | GET | `/opportunities-tab` | `marketing.get_opportunities_tab` | anonymous | `tests/test_opportunities_tab.py:16` | n/a | — | 1 |
| 269 | POST | `/newsletter` | `marketing.subscribe_newsletter` | anonymous | `tests/test_meh2611_newsletter_resend_sync.py:42` | n/a | — | 6 |
| 270 | POST | `/newsletter/confirm` | `marketing.confirm_newsletter` | anonymous | `tests/test_meh2611_newsletter_resend_sync.py:46` | n/a | — | 6 |
| 271 | POST | `/newsletter/unsubscribe` | `marketing.unsubscribe_newsletter` | anonymous (token in request) | `tests/test_meh2611_newsletter_resend_sync.py:61` | n/a | — | 6 |
| 272 | POST | `/weekly-summary/unsubscribe` | `marketing.unsubscribe_weekly_summary` | anonymous (token in request) | `tests/test_meh3079_weekly_owner_summary.py:420` | n/a | — | 4 |
| 273 | POST | `/contact` | `marketing.submit_contact` | anonymous | `tests/_test_api__p03.py:631` | n/a | e2e-mock `frontend/e2e/flows/94-every-page-big-text.spec.ts:198` | 6 |
| 274 | GET | `/events` | `events.list_events` | anonymous (optional auth) | `tests/_test_experiences__p02.py:525` | n/a | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 1 |
| 275 | GET | `/events/upcoming` | `events.upcoming_events` | anonymous | `tests/test_meh1161_event_producer_gate.py:119` | n/a | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 1 |
| 276 | GET,HEAD | `/events/calendar.ics` | `events.events_calendar` | anonymous | `tests/test_event_feed.py:40` | n/a | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 1 |
| 277 | GET | `/events/mine` | `events.list_my_events` | business/organizer | `tests/test_events_mine.py:46` | `tests/test_events_mine.py:69` | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 3 |
| 278 | GET | `/events/{event_id}` | `events.get_event` | anonymous (optional auth) | `tests/test_event_end_time.py:63` | n/a | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 1 |
| 279 | POST | `/events` | `events.create_event` | business/organizer · verified email | `tests/test_event_end_time.py:53` | `tests/test_meh3180_billing_state.py:537` | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 5 |
| 280 | PUT | `/events/{event_id}` | `events.update_event` | business/organizer | `tests/test_event_end_time.py:119` | `tests/test_meh3180_billing_state.py:586` | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 7 |
| 281 | DELETE | `/events/{event_id}` | `events.delete_event` | registered user | `tests/test_event_feed.py:151` | GAP | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 9 |
| 282 | POST | `/experiences/validate` | `experiences.validate_endpoint` | registered user | `tests/_test_experiences__p01.py:224` | `tests/_test_experiences__p01.py:238` | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:152` | 4 |
| 283 | GET | `/experiences` | `experiences.list_experiences` | anonymous | `tests/_test_experiences__p01.py:404` | n/a | — | 1 |
| 284 | GET | `/experiences/count` | `experiences.count_experiences` | anonymous | `tests/_test_experiences__p01.py:267` | n/a | e2e-mock `frontend/e2e/flows/37-outreach-prefill.spec.ts:254` | 1 |
| 285 | GET | `/experiences/mine` | `experiences.list_my_experiences` | registered user | `tests/_test_experiences__p02.py:96` | `tests/_test_experiences__p02.py:101` | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:136` | 2 |
| 286 | GET | `/experiences/{experience_id}` | `experiences.get_experience` | anonymous (optional auth) | `tests/_test_experiences__p01.py:626` | n/a | — | 1 |
| 287 | POST | `/experiences` | `experiences.submit_experience` | business/organizer · verified email | `tests/_test_experiences__p01.py:49` | `tests/_test_experiences__p01.py:26` | — | 5 |
| 288 | PUT | `/experiences/{experience_id}` | `experiences.update_experience` | registered user | `tests/_test_experiences__p01.py:882` | GAP | — | 8 |
| 289 | DELETE | `/experiences/{experience_id}` | `experiences.delete_experience` | registered user | `tests/_test_experiences__p02.py:80` | GAP | — | 9 |
| 290 | GET | `/admin/experiences` | `admin_experiences.admin_list_experiences` | admin | `tests/_test_experiences__p01.py:772` | `tests/_test_experiences__p01.py:758` | — | 3 |
| 291 | POST | `/admin/experiences/{experience_id}/approve` | `admin_experiences.approve_experience` | admin | `tests/_test_experiences__p01.py:797` | `tests/test_expansion_admin_authz.py:36` (table row) | — | 7 |
| 292 | POST | `/admin/experiences/{experience_id}/request-changes` | `admin_experiences.request_changes` | admin | `tests/_test_experiences__p01.py:853` | GAP | — | 11 |
| 293 | POST | `/admin/experiences/{experience_id}/reject` | `admin_experiences.reject_experience` | admin | `tests/_test_experiences__p01.py:826` | `tests/test_expansion_admin_authz.py:37` (table row) | — | 9 |
| 294 | GET | `/events/{event_id}/seller` | `registrations.event_seller` | anonymous | `tests/test_meh4467_seller_details.py:56` | n/a | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 1 |
| 295 | GET | `/experiences/{experience_id}/seller` | `registrations.experience_seller` | anonymous | `tests/test_meh4467_seller_details.py:105` | n/a | — | 1 |
| 296 | POST | `/events/{event_id}/registrations` | `registrations.register_for_event` | anonymous | `tests/test_meh2109_customer_signups.py:209` | n/a | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 8 |
| 297 | POST | `/experiences/{experience_id}/registrations` | `registrations.register_for_experience` | anonymous | `tests/test_meh2763_registrations.py:230` | n/a | — | 8 |
| 298 | GET | `/events/{event_id}/registrations` | `registrations.list_event_registrations` | registered user | `tests/test_meh2763_registrations.py:330` | `tests/test_meh2763_registrations.py:350` | e2e-mock `frontend/e2e/flows/08-calendar-view.spec.ts:35` | 2 |
| 299 | GET | `/experiences/{experience_id}/registrations` | `registrations.list_experience_registrations` | registered user | `tests/test_meh2763_registrations.py:356` | GAP | — | 4 |
| 300 | PATCH | `/registrations/{registration_id}/attendance` | `registrations.set_registration_attendance` | registered user | `tests/test_meh3315_party_size_attendance.py:85` | `tests/test_meh3315_party_size_attendance.py:128` | — | 6 |
| 301 | GET | `/registrations/{token}` | `registrations.get_registration` | anonymous (token in request) | `tests/test_meh2763_registrations.py:378` | n/a | — | 4 |
| 302 | POST | `/registrations/{token}/cancel` | `registrations.cancel_registration` | anonymous (token in request) | `tests/test_meh2763_registrations.py:382` | n/a | — | 11 |
| 303 | POST | `/producers/me/recipes` | `producer_recipes.create_my_recipe` | business/organizer · verified email | `tests/test_meh1000_recipe_admin_notification.py:142` | `tests/test_meh997_e2e_journeys.py:653` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 304 | GET | `/producers/me/recipes` | `producer_recipes.list_my_recipes` | business/organizer | `tests/test_meh997_e2e_journeys.py:182` | `tests/test_meh997_e2e_journeys.py:655` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 305 | GET | `/producers/me/recipes/{recipe_id}` | `producer_recipes.get_my_recipe` | business/organizer | weak `tests/test_meh997_e2e_journeys.py:727` (only error-path calls) | `tests/test_refusals_reached.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 306 | PATCH | `/producers/me/recipes/{recipe_id}` | `producer_recipes.update_my_recipe` | business/organizer | `tests/test_indexnow.py:739` | `tests/test_refusals_reached.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 307 | DELETE | `/producers/me/recipes/{recipe_id}` | `producer_recipes.delete_my_recipe` | business/organizer | `tests/test_indexnow.py:772` | `tests/test_refusals_reached.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 308 | GET | `/recipes/in-season` | `producer_recipes.list_in_season_recipes` | anonymous | `tests/test_meh4406_in_season_unified.py:106` | n/a | — | 1 |
| 309 | GET | `/producers/{slug}/recipes` | `producer_recipes.list_public_recipes` | anonymous | `tests/test_meh2952_is_test_exclusion.py:502` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 310 | GET | `/producers/{slug}/recipes/{recipe_id}` | `producer_recipes.get_public_recipe` | anonymous | `tests/test_meh3342_recipe_old_slug.py:49` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 311 | GET | `/producers/me/posts` | `producer_posts.list_my_posts` | business/organizer | `tests/test_meh4569_producer_posts.py:318` | `tests/test_refusals_reached.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 312 | POST | `/producers/me/posts` | `producer_posts.create_my_post` | business/organizer · verified email | `tests/test_meh4569_producer_posts.py:92` | `tests/test_meh4569_producer_posts.py:170` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 313 | DELETE | `/producers/me/posts/{post_id}` | `producer_posts.delete_my_post` | business/organizer | `tests/test_meh4569_producer_posts.py:326` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 10 |
| 314 | GET | `/admin/producers/{producer_id}/posts` | `producer_posts.admin_list_posts` | admin | `tests/test_meh4569_producer_posts.py:369` | GAP | — | 5 |
| 315 | DELETE | `/admin/producers/{producer_id}/posts/{post_id}` | `producer_posts.admin_delete_post` | admin | `tests/test_meh4569_producer_posts.py:373` | `tests/test_meh4569_producer_posts.py:386` | — | 6 |
| 316 | POST | `/producers/me/faqs` | `producer_faqs.create_my_faq` | business/organizer · verified email | `tests/test_meh3506_producer_faqs.py:68` | `tests/test_meh3506_producer_faqs.py:116` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 317 | PUT | `/producers/me/faqs/{faq_id}` | `producer_faqs.update_my_faq` | business/organizer · verified email | `tests/test_meh3506_producer_faqs.py:200` | `tests/test_meh3506_producer_faqs.py:257` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 318 | POST | `/producers/me/faqs/{faq_id}/confirm` | `producer_faqs.confirm_my_faq` | business/organizer · verified email | `tests/test_meh3506_stale_faqs.py:68` | `tests/test_meh3506_stale_faqs.py:91` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 319 | POST | `/producers/me/faqs/check` | `producer_faqs.check_my_faqs` | business/organizer · verified email | `tests/test_meh3506_faq_page_check.py:70` | `tests/test_meh3506_faq_page_check.py:156` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 320 | POST | `/producers/me/faqs/from-site` | `producer_faqs.faqs_from_my_site` | business/organizer · verified email | `tests/test_meh3506_faq_from_site.py:283` | `tests/test_meh3506_faq_from_site.py:298` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 321 | DELETE | `/producers/me/faqs/{faq_id}` | `producer_faqs.delete_my_faq` | business/organizer | `tests/test_meh3506_producer_faqs.py:289` | `tests/test_meh3506_producer_faqs.py:258` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 322 | GET | `/admin/producers/{producer_id}/faqs` | `producer_faqs.admin_list_faqs` | admin | `tests/test_meh3506_producer_faqs.py:339` | `tests/test_meh3506_producer_faqs.py:335` | — | 3 |
| 323 | DELETE | `/admin/producers/{producer_id}/faqs/{faq_id}` | `producer_faqs.admin_delete_faq` | admin | `tests/test_meh3506_producer_faqs.py:347` | `tests/test_meh3506_producer_faqs.py:337` | — | 6 |
| 324 | GET | `/admin/recipes` | `admin_recipes.admin_list_recipes` | admin | `tests/test_admin_decision_from_old_list.py:197` | `tests/test_meh997_e2e_journeys.py:649` | e2e-mock `frontend/e2e/flows/manual/admin-recipes-kebab.spec.ts:197` | 3 |
| 325 | GET | `/admin/recipes/pending` | `admin_recipes.admin_list_pending_recipes` | admin | `tests/test_meh997_e2e_journeys.py:186` | `tests/test_meh997_e2e_journeys.py:650` | — | 3 |
| 326 | POST | `/admin/recipes/{recipe_id}/approve` | `admin_recipes.approve_recipe` | admin | `tests/_test_meh2952_send_layer__p01.py:247` | `tests/test_expansion_admin_authz.py:38` (table row) | — | 7 |
| 327 | POST | `/admin/recipes/{recipe_id}/request-changes` | `admin_recipes.request_recipe_changes` | admin | `tests/test_indexnow.py:547` | GAP | — | 11 |
| 328 | POST | `/admin/recipes/{recipe_id}/reject` | `admin_recipes.reject_recipe` | admin | `tests/test_indexnow.py:547` | `tests/test_expansion_admin_authz.py:39` (table row) | — | 9 |
| 329 | GET | `/admin/producers/{producer_id}/locations` | `admin_producer_locations.admin_list_locations` | admin | `tests/test_admin_locations.py:142` | `tests/test_admin_locations.py:65` | — | 3 |
| 330 | POST | `/admin/producers/{producer_id}/locations` | `admin_producer_locations.admin_create_location` | admin | `tests/test_admin_locations.py:94` | `tests/test_admin_locations.py:66` | — | 5 |
| 331 | PUT | `/admin/producers/{producer_id}/locations/{location_id}` | `admin_producer_locations.admin_update_location` | admin | `tests/test_admin_locations.py:146` | `tests/test_admin_locations.py:103` | — | 5 |
| 332 | DELETE | `/admin/producers/{producer_id}/locations/{location_id}` | `admin_producer_locations.admin_delete_location` | admin | `tests/test_admin_locations.py:155` | `tests/test_admin_locations.py:106` | — | 6 |
| 333 | GET | `/admin/producers/{producer_id}/events` | `admin_business_content.admin_list_business_events` | admin | `tests/test_meh3873_admin_business_content.py:276` | `tests/test_meh3873_admin_business_content.py:310` | — | 3 |
| 334 | POST | `/admin/producers/{producer_id}/events` | `admin_business_content.admin_create_business_event` | admin | `tests/test_meh3873_admin_business_content.py:74` | `tests/test_meh3873_admin_business_content.py:177` | — | 5 |
| 335 | PUT | `/admin/events/{event_id}` | `admin_business_content.admin_update_business_event` | admin | `tests/test_meh3873_admin_business_content.py:218` | `tests/test_meh3873_admin_business_content.py:259` | — | 5 |
| 336 | GET | `/admin/producers/{producer_id}/experiences` | `admin_business_content.admin_list_business_experiences` | admin | `tests/test_meh3876_admin_business_experiences.py:53` | `tests/test_meh3876_admin_business_experiences.py:149` | — | 3 |
| 337 | POST | `/admin/producers/{producer_id}/experiences` | `admin_business_content.admin_create_business_experience` | admin | `tests/test_meh3873_admin_business_content.py:322` | GAP | — | 7 |
| 338 | PUT | `/admin/experiences/{experience_id}` | `admin_business_content.admin_update_business_experience` | admin | `tests/test_meh3441_session_signups.py:205` | GAP | — | 7 |
| 339 | POST | `/admin/producers/{producer_id}/product-import` | `admin_product_import.admin_import_products` | admin | `tests/test_admin_product_import.py:57` | `tests/test_admin_product_import.py:74` (table row) | — | 5 |
| 340 | GET | `/admin/producers/{producer_id}/catalog-platform` | `admin_product_import.admin_catalog_platform` | admin | `tests/test_meh4415_catalog_platform.py:155` | `tests/test_meh4415_catalog_platform.py:174` | — | 3 |
| 341 | GET | `/admin/producers/{producer_id}/product-drafts` | `admin_product_import.admin_list_product_drafts` | admin | `tests/test_admin_product_import.py:202` | `tests/test_admin_product_import.py:75` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-producer-form-licence.spec.ts:247` | 3 |
| 342 | POST | `/admin/producers/{producer_id}/product-drafts/approve` | `admin_product_import.admin_approve_product_drafts` | admin | `tests/test_admin_product_import.py:204` | `tests/test_admin_product_import.py:76` (table row) | — | 7 |
| 343 | DELETE | `/admin/producers/{producer_id}/product-drafts/{product_id}` | `admin_product_import.admin_delete_product_draft` | admin | `tests/test_admin_product_import.py:273` | `tests/test_admin_product_import.py:88` | — | 6 |
| 344 | GET | `/producers/{producer_id}/reviews` | `reviews.list_reviews_nested` | anonymous (optional auth) | `tests/_test_api__p04.py:100` | n/a | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:108` | 1 |
| 345 | GET | `/reviews` | `reviews.list_reviews` | anonymous (optional auth) | `tests/test_meh3258_review_conflicts.py:91` | n/a | — | 1 |
| 346 | POST | `/producers/{producer_id}/reviews` | `reviews.create_review_nested` | registered user | `tests/_test_api__p04.py:125` | `tests/_test_api__p04.py:117` | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:108` | 8 |
| 347 | DELETE | `/reviews/{review_id}` | `reviews.delete_review` | registered user | `tests/test_bugs_other_shops_had.py:286` | GAP | — | 9 |
| 348 | PUT | `/reviews/{review_id}/reply` | `reviews.set_review_reply` | registered user | `tests/_test_meh2952_send_layer__p01.py:271` | GAP | — | 10 |
| 349 | PUT | `/admin/reviews/{review_id}/hide` | `reviews.hide_review` | admin | `tests/test_meh2381_review_edited_after_hidden.py:96` | `tests/test_reviews.py:544` | — | 7 |
| 350 | PUT | `/admin/reviews/{review_id}/unhide` | `reviews.unhide_review` | admin | `tests/test_meh2348_review_hide_sticky.py:92` | `tests/test_meh2348_review_hide_sticky.py:103` | — | 7 |
| 351 | PUT | `/admin/reviews/{review_id}/clear-reply` | `reviews.clear_review_reply` | admin | `tests/test_meh3259_owner_reply_moderation.py:142` | `tests/test_meh3259_owner_reply_moderation.py:162` | — | 5 |
| 352 | GET | `/admin/reviews` | `reviews.admin_list_reviews` | admin | `tests/test_admin_decision_from_old_list.py:130` | GAP | e2e-mock `frontend/e2e/flows/manual/admin-users-reviews-categories.spec.ts:257` | 5 |
| 353 | PUT | `/admin/review-photos/{photo_id}/hide` | `reviews.hide_review_photo` | admin | `tests/test_meh3034_review_photos.py:243` | `tests/test_meh3034_review_photos.py:274` | — | 7 |
| 354 | PUT | `/admin/review-photos/{photo_id}/unhide` | `reviews.unhide_review_photo` | admin | `tests/test_meh3034_review_photos.py:261` | GAP | — | 9 |
| 355 | GET | `/producers/{producer_id}/google-rating` | `google_rating.get_google_rating` | anonymous | `tests/test_google_rating.py:45` | n/a | e2e-mock `frontend/e2e/flows/68-minimap-reserves-its-box.spec.ts:70` | 1 |
| 356 | GET | `/admin/producers/{producer_id}/google-place-candidates` | `google_rating.get_google_place_candidates` | admin | `tests/test_google_rating.py:191` | `tests/test_google_rating.py:241` | — | 3 |
| 357 | PUT | `/admin/producers/{producer_id}/google-place-id` | `google_rating.put_google_place_id` | admin | `tests/test_meh2582_google_place_partial_put.py:19` | GAP | — | 7 |
| 358 | GET | `/search` | `search.smart_search` | anonymous | `tests/test_admin_product_import.py:195` | n/a | e2e-mock `frontend/e2e/visual/badge-overflow-collision.spec.ts:88` | 1 |
| 359 | GET | `/search/card-products` | `search.list_card_products` | anonymous | `tests/test_card_products.py:23` | n/a | e2e-mock `frontend/e2e/flows/101-list-view-switch.spec.ts:73` | 1 |
| 360 | GET | `/search/products` | `search.search_products` | anonymous | `tests/test_product_search_cards.py:60` | n/a | — | 1 |
| 361 | POST | `/mcp` | `mcp.mcp_post` | anonymous | `tests/test_meh2109_agent_usage.py:35` | n/a | — | 4 |
| 362 | GET | `/mcp` | `mcp.mcp_get` | anonymous | weak `tests/test_bulkhead_mcp_cap.py:49` (no success asserted) | n/a | — | 3 |
| 363 | GET | `/openapi-public.json` | `public_openapi.public_openapi` | anonymous | `tests/test_meh2109_cursor_paging.py:144` | n/a | — | 1 |
| 364 | GET | `/.well-known/oauth-protected-resource/api/mcp/owner` | `oauth.protected_resource` | anonymous | `tests/test_owner_mcp_oauth.py:117` | n/a | — | 4 |
| 365 | GET | `/.well-known/oauth-protected-resource` | `oauth.protected_resource` | anonymous | GAP | n/a | — | 8 |
| 366 | GET | `/.well-known/oauth-protected-resource/api/mcp/customer` | `oauth.protected_resource_customer` | anonymous | `tests/test_meh2109_customer_server.py:134` | n/a | — | 4 |
| 367 | GET | `/.well-known/oauth-protected-resource/api/mcp/admin` | `oauth.protected_resource_admin` | anonymous | `tests/test_admin_mcp.py:351` | n/a | — | 4 |
| 368 | GET | `/.well-known/oauth-authorization-server` | `oauth.authorization_server` | anonymous | `tests/test_admin_mcp.py:328` | n/a | — | 4 |
| 369 | POST | `/oauth/register` | `oauth.oauth_register` | anonymous | `tests/test_meh2109_more_assistants.py:28` | n/a | — | 7 |
| 370 | POST | `/oauth/authorize/check` | `oauth.authorize_check` | anonymous | `tests/test_admin_mcp.py:325` | n/a | — | 7 |
| 371 | POST | `/oauth/authorize/approve` | `oauth.authorize_approve` | registered user | `tests/test_meh2109_customer_connection_ends.py:45` | `tests/test_owner_mcp_oauth.py:315` | — | 11 |
| 372 | POST | `/oauth/authorize/passkey-options` | `oauth.authorize_passkey_options` | registered user | `tests/test_admin_mcp.py:106` | GAP | — | 9 |
| 373 | POST | `/oauth/authorize/deny` | `oauth.authorize_deny` | anonymous | weak `tests/test_owner_mcp_oauth.py:329` (no success asserted) | n/a | — | 9 |
| 374 | POST | `/oauth/token` | `oauth.oauth_token` | anonymous | `tests/test_admin_mcp.py:148` | n/a | — | 7 |
| 375 | POST | `/oauth/revoke` | `oauth.oauth_revoke` | anonymous | `tests/test_owner_mcp_oauth.py:618` | n/a | — | 9 |
| 376 | GET | `/oauth/connections` | `oauth.list_connections` | registered user | `tests/test_meh2109_connected_apps.py:24` | `tests/test_meh2109_connected_apps.py:81` | — | 5 |
| 377 | PATCH | `/oauth/connections/{grant_id}` | `oauth.update_connection` | registered user | `tests/test_meh2109_customer_details_switch.py:58` | `tests/test_meh2109_customer_details_switch.py:239` | — | 9 |
| 378 | DELETE | `/oauth/connections/{grant_id}` | `oauth.disconnect` | registered user | `tests/test_meh2109_connected_apps.py:58` | `tests/test_meh2109_connected_apps.py:60` | — | 10 |
| 379 | POST | `/mcp/owner` | `mcp_owner.mcp_owner_post` | anonymous | `tests/test_meh2109_customer_grant_schema.py:83` | n/a | — | 4 |
| 380 | GET | `/mcp/owner` | `mcp_owner.mcp_owner_get` | anonymous | GAP | n/a | — | 5 |
| 381 | POST | `/mcp/customer` | `mcp_customer.mcp_customer_post` | anonymous | `tests/test_meh2109_mcp_core.py:202` | n/a | — | 4 |
| 382 | GET | `/mcp/customer` | `mcp_customer.mcp_customer_get` | anonymous | GAP | n/a | — | 5 |
| 383 | POST | `/mcp/admin` | `mcp_admin.mcp_admin_post` | anonymous | weak `tests/test_admin_mcp.py:319` (only error-path calls) | n/a | — | 6 |
| 384 | GET | `/mcp/admin` | `mcp_admin.mcp_admin_get` | anonymous | GAP | n/a | — | 5 |
| 385 | PATCH | `/users/me` | `users_me.update_profile` | registered user | `tests/_test_api__p04.py:218` | GAP | — | 8 |
| 386 | PATCH | `/users/me/password` | `users_me.change_password` | registered user | `tests/test_auth.py:221` | `tests/test_auth.py:176` | — | 9 |
| 387 | POST | `/users/me/verify-phone` | `users_me.send_user_phone_otp` | registered user | `tests/test_meh3302_user_phone_verify.py:63` | GAP | — | 9 |
| 388 | POST | `/users/me/verify-phone/confirm` | `users_me.confirm_user_phone_otp` | registered user | `tests/test_meh3302_user_phone_verify.py:68` | GAP | — | 9 |
| 389 | PUT | `/users/me/locale` | `users_me.keep_site_language` | registered user | `tests/test_english_notices.py:179` | `tests/test_english_notices.py:184` | — | 4 |
| 390 | GET | `/users/me/email-status` | `users_me.get_email_status` | registered user | `tests/test_meh4259_owner_email_banner.py:128` | `tests/test_meh4259_owner_email_banner.py:152` | — | 4 |
| 391 | GET | `/admin/outreach` | `admin_outreach.list_leads` | admin | `tests/test_business_suggestions.py:510` | `tests/test_outreach_prefill_edge_cases.py:553` | — | 3 |
| 392 | POST | `/admin/outreach` | `admin_outreach.create_lead` | admin | `tests/test_outreach_prefill_edge_cases.py:111` | `tests/test_outreach_prefill_edge_cases.py:556` | — | 5 |
| 393 | PATCH | `/admin/outreach/{lead_id}` | `admin_outreach.update_lead` | admin | `tests/test_meh2638_suggester_email_retention.py:120` | `tests/test_outreach_prefill_edge_cases.py:562` | — | 5 |
| 394 | DELETE | `/admin/outreach/{lead_id}` | `admin_outreach.delete_lead` | admin | `tests/test_outreach_prefill_edge_cases.py:535` | `tests/test_expansion_admin_authz.py:40` (table row) | — | 6 |
| 395 | POST | `/admin/outreach/{lead_id}/prefill-token` | `admin_outreach.mint_prefill_token` | admin | `tests/test_outreach_prefill_edge_cases.py:141` | `tests/test_outreach_prefill_edge_cases.py:566` | — | 8 |
| 396 | POST | `/admin/outreach/{lead_id}/thank-suggester` | `admin_outreach.thank_suggester` | admin | `tests/test_admin_mcp_outward.py:454` | `tests/test_business_suggestions.py:801` | — | 7 |
| 397 | GET | `/admin/outreach/metrics/summary` | `admin_outreach.metrics_summary` | admin | `tests/test_business_suggestions.py:623` | `tests/test_outreach_prefill_edge_cases.py:554` | — | 3 |
| 398 | GET | `/register/producer/prefill/{token}` | `admin_outreach.get_prefill` | anonymous (token in request) | `tests/test_meh1724_prefill_rate_limit.py:64` | n/a | — | 4 |
| 399 | GET | `/admin/whatsapp/failed` | `admin_whatsapp.list_failed_outbound` | admin | `tests/test_meh3402_blocked_capture.py:137` | `tests/test_meh_771_chunk_c_admin_whatsapp.py:71` | — | 5 |
| 400 | GET | `/admin/whatsapp/blocked` | `admin_whatsapp.list_blocked_outbound` | admin | `tests/test_meh3402_blocked_capture.py:70` | `tests/test_meh3402_blocked_capture.py:145` | — | 5 |
| 401 | GET | `/admin/emails` | `admin_emails.list_sent_emails` | admin | `tests/test_meh3404_email_log.py:79` | `tests/test_meh3404_email_log.py:237` | — | 5 |
| 402 | POST | `/admin/emails/{log_id}/resend` | `admin_emails.resend_email` | admin | `tests/test_meh3404_email_log.py:248` | `tests/test_meh3404_email_log.py:239` | — | 7 |
| 403 | POST | `/chat` | `chat.chat` | anonymous | `tests/test_meh4467_chat_search_tools.py:191` | n/a | — | 4 |
| 404 | POST | `/business-suggestions` | `business_suggestions.submit_business_suggestion` | anonymous (optional auth) | `tests/test_business_suggestions.py:64` | n/a | — | 6 |
| 405 | POST | `/category-requests` | `category_requests.submit_category_request` | anonymous (optional auth) | `tests/_test_api__p05.py:236` | n/a | — | 6 |
| 406 | GET | `/admin/category-requests` | `category_requests.list_category_requests` | admin | `tests/_test_api__p05.py:256` | `tests/_test_api__p05.py:289` | — | 3 |
| 407 | PATCH | `/admin/category-requests/{request_id}` | `category_requests.review_category_request` | admin | `tests/_test_api__p05.py:276` | `tests/_test_api__p05.py:304` | — | 5 |
| 408 | POST | `/producers/me/name-change-requests` | `producer_name_requests.request_name_change` | registered user | `tests/test_meh3271_prelaunch_security.py:262` | `tests/test_producer_name_change_requests.py:163` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 4 |
| 409 | GET | `/producers/me/name-change-requests` | `producer_name_requests.list_own_name_change_requests` | registered user | `tests/test_meh3271_prelaunch_security.py:270` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 4 |
| 410 | GET | `/admin/name-change-requests` | `producer_name_requests.list_name_change_requests` | admin | weak `tests/test_producer_name_change_requests.py:197` (only refused calls) | `tests/test_producer_name_change_requests.py:200` | — | 5 |
| 411 | PATCH | `/admin/name-change-requests/{request_id}` | `producer_name_requests.review_name_change_request` | admin | `tests/test_producer_name_change_requests.py:64` | `tests/test_meh3271_prelaunch_security.py:276` | — | 7 |
| 412 | GET | `/producers/me/social-consent` | `producer_social.get_my_social_consent` | business/organizer | `tests/test_meh3326_social_consent.py:154` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:134` | 5 |
| 413 | PUT | `/producers/me/social-consent` | `producer_social.set_my_social_consent` | business/organizer | `tests/test_meh3326_social_consent.py:150` | `tests/test_meh3326_social_consent.py:209` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:134` | 5 |
| 414 | PUT | `/admin/producers/{producer_id}/social-consent` | `producer_social.admin_set_social_consent` | admin | `tests/test_meh3326_social_consent.py:223` | `tests/test_meh3326_social_consent.py:240` | — | 5 |
| 415 | GET | `/admin/social-posts` | `admin_social_posts.list_social_posts` | admin | `tests/test_meh3327_social_post_queue.py:426` | `tests/test_meh3327_social_post_queue.py:438` | — | 3 |
| 416 | POST | `/admin/social-posts/{post_id}/outcome` | `admin_social_posts.record_social_post_outcome` | admin | `tests/test_meh3327_social_post_queue.py:455` | `tests/test_meh3327_social_post_queue.py:447` | — | 7 |
| 417 | POST | `/admin/social-posts/{post_id}/approve` | `admin_social_posts.approve_social_post` | admin | `tests/test_meh3327_social_publisher.py:148` | `tests/test_meh3327_social_publisher.py:161` | — | 7 |
| 418 | GET | `/producers/me/video` | `producer_video.get_my_video` | business/organizer | weak `tests/test_meh339_producer_video.py:114` (path literal) | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:133` | 7 |
| 419 | PUT | `/producers/me/video` | `producer_video.set_my_video` | business/organizer | `tests/test_meh339_producer_video.py:114` | `tests/test_meh339_producer_video.py:248` | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:133` | 7 |
| 420 | DELETE | `/producers/me/video` | `producer_video.remove_my_video` | business/organizer | `tests/test_meh339_producer_video.py:201` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:133` | 8 |
| 421 | GET | `/admin/videos/pending` | `producer_video.list_pending_videos` | admin | `tests/test_meh339_producer_video.py:138` | GAP | — | 5 |
| 422 | POST | `/admin/producers/{producer_id}/video/approve` | `producer_video.approve_video` | admin | `tests/test_meh339_producer_video.py:140` | `tests/test_meh339_producer_video.py:240` | — | 9 |
| 423 | POST | `/admin/producers/{producer_id}/video/reject` | `producer_video.reject_video` | admin | `tests/test_meh339_producer_video.py:167` | GAP | — | 11 |
| 424 | DELETE | `/admin/producers/{producer_id}/video` | `producer_video.admin_remove_video` | admin | `tests/test_meh339_producer_video.py:310` | `tests/test_meh339_producer_video.py:242` | — | 6 |
| 425 | GET | `/group-buys` | `group_buys.list_group_buys` | anonymous | `tests/_test_group_buys_api__p01.py:37` | n/a | e2e-mock `frontend/e2e/flows/37-outreach-prefill.spec.ts:270` | 1 |
| 426 | GET | `/group-buys/counts` | `group_buys.count_group_buys_by_status` | anonymous | `tests/test_meh3128_group_buy_counts.py:32` | n/a | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 1 |
| 427 | GET | `/group-buys/{group_buy_id}` | `group_buys.get_group_buy` | anonymous (optional auth) | `tests/_test_group_buys_api__p01.py:84` | n/a | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 1 |
| 428 | GET | `/group-buys/{group_buy_id}/seller` | `group_buys.group_buy_seller` | anonymous | `tests/test_meh4467_seller_details.py:117` | n/a | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 1 |
| 429 | POST | `/group-buys/{group_buy_id}/commit` | `group_buys.commit_to_group_buy` | registered user · verified email | `tests/_test_group_buys_api__p01.py:191` | `tests/_test_group_buys_api__p01.py:578` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 11 |
| 430 | DELETE | `/group-buys/{group_buy_id}/commit` | `group_buys.cancel_commit` | registered user | `tests/_test_group_buys_api__p01.py:197` | `tests/test_meh2943_group_buy_commit_scoping.py:225` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 10 |
| 431 | POST | `/group-buys` | `group_buys.create_group_buy` | business/organizer · verified email | `tests/_test_group_buys_api__p01.py:294` | `tests/_test_group_buys_api__p01.py:305` | e2e-mock `frontend/e2e/flows/37-outreach-prefill.spec.ts:270` | 5 |
| 432 | PATCH | `/group-buys/{group_buy_id}/status` | `group_buys.update_group_buy_status` | registered user | `tests/_test_group_buys_api__p02.py:569` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 8 |
| 433 | GET | `/admin/group-buys` | `group_buys.admin_list_group_buys` | admin | GAP | GAP | — | 9 |
| 434 | PATCH | `/admin/group-buys/{group_buy_id}/status` | `group_buys.admin_update_status` | admin | `tests/_test_group_buys_api__p02.py:711` | GAP | — | 7 |
| 435 | GET | `/producers/me/group-buys` | `group_buys.list_my_group_buys` | registered user | `tests/_test_group_buys_api__p01.py:218` | `tests/_test_group_buys_api__p01.py:251` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:136` | 2 |
| 436 | GET | `/users/me/favorites/{producer_id}/alerts` | `alerts.get_alert_prefs` | registered user | `tests/test_alerts.py:66` | GAP | e2e-mock `frontend/e2e/flows/28-register-success-state.spec.ts:77` | 4 |
| 437 | PUT | `/users/me/favorites/{producer_id}/alerts` | `alerts.upsert_alert_prefs` | registered user | `tests/test_alerts.py:108` | GAP | e2e-mock `frontend/e2e/flows/28-register-success-state.spec.ts:77` | 6 |
| 438 | GET | `/admin/kashrut` | `admin_kashrut.list_kashrut_requests` | admin | `tests/test_meh4159_cert_badges.py:301` | `tests/test_trust_ladder.py:274` | — | 3 |
| 439 | POST | `/admin/kashrut/read-cert` | `admin_kashrut.read_kashrut_cert` | admin | `tests/test_meh4238_kashrut_cert_reader.py:69` | GAP | — | 7 |
| 440 | POST | `/admin/kashrut/{request_id}/approve` | `admin_kashrut.approve_kashrut_request` | admin | `tests/test_meh2518_kashrut_real_expiry.py:50` | `tests/test_expansion_admin_authz.py:33` (table row) | — | 9 |
| 441 | POST | `/admin/producers/{producer_id}/kashrut` | `admin_kashrut.grant_kashrut_badge` | admin | `tests/test_meh3081_admin_kashrut_grant.py:37` | GAP | — | 7 |
| 442 | POST | `/admin/kashrut/{request_id}/reject` | `admin_kashrut.reject_kashrut_request` | admin | `tests/test_meh2518_kashrut_real_expiry.py:302` | `tests/test_expansion_admin_authz.py:34` (table row) | — | 9 |
| 443 | POST | `/admin/kashrut/{request_id}/revoke` | `admin_kashrut.revoke_kashrut_badge` | admin | `tests/test_meh2518_kashrut_real_expiry.py:202` | `tests/test_expansion_admin_authz.py:35` (table row) | — | 7 |
| 444 | POST | `/admin/kashrut/expiry-reminders` | `admin_kashrut.kashrut_expiry_reminders` | admin | `tests/_test_meh2952_send_layer__p01.py:419` | `tests/test_meh1673_kashrut_expiry_reminders.py:208` | — | 7 |
| 445 | GET | `/admin/holiday-campaigns` | `admin_holiday_campaigns.list_campaigns` | admin | weak `tests/test_meh4210_holiday_campaigns.py:228` (path literal) | GAP | — | 7 |
| 446 | GET | `/admin/holiday-campaigns/audience` | `admin_holiday_campaigns.audience` | admin | `tests/test_meh4210_holiday_campaigns.py:285` | GAP | — | 5 |
| 447 | POST | `/admin/holiday-campaigns` | `admin_holiday_campaigns.create_campaign` | admin | `tests/test_meh4210_holiday_campaigns.py:235` | `tests/test_meh4210_holiday_campaigns.py:230` | — | 5 |
| 448 | PUT | `/admin/holiday-campaigns/{campaign_id}` | `admin_holiday_campaigns.update_campaign` | admin | weak `tests/test_meh4210_holiday_campaigns.py:242` (only error-path calls) | GAP | — | 9 |
| 449 | POST | `/admin/holiday-campaigns/{campaign_id}/approve` | `admin_holiday_campaigns.approve_campaign` | admin | `tests/test_meh4210_holiday_campaigns.py:239` | GAP | — | 9 |
| 450 | POST | `/admin/holiday-campaigns/{campaign_id}/cancel` | `admin_holiday_campaigns.cancel_campaign` | admin | `tests/test_meh4210_holiday_campaigns.py:245` | GAP | — | 7 |
| 451 | POST | `/newsletter/unsubscribe/one-click` | `newsletter_one_click.newsletter_one_click_unsubscribe` | anonymous (token in request) | `tests/test_meh4210_holiday_campaigns.py:327` | n/a | — | 4 |
| 452 | GET | `/newsletter/unsubscribe/one-click` | `newsletter_one_click.newsletter_one_click_landing` | anonymous (token in request) | `tests/test_meh4210_holiday_campaigns.py:342` | n/a | — | 3 |
| 453 | GET | `/admin/checklist-items` | `admin_checklist.list_checklist_items` | admin | `tests/test_admin_checklist.py:215` | `tests/test_admin_checklist.py:629` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:219` | 3 |
| 454 | PUT | `/admin/checklist-items` | `admin_checklist.save_checklist_items` | admin | `tests/test_admin_checklist.py:61` | `tests/test_admin_checklist.py:614` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:219` | 5 |
| 455 | GET | `/admin/producers/{producer_id}/review-checks` | `admin_checklist.get_review_checks` | admin | `tests/test_admin_checklist.py:265` | `tests/test_admin_checklist.py:615` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:221` | 3 |
| 456 | PUT | `/admin/producers/{producer_id}/review-checks` | `admin_checklist.save_review_checks` | admin | `tests/test_admin_checklist.py:251` | `tests/test_admin_checklist.py:616` (table row) | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:221` | 5 |
| 457 | POST | `/admin/ai-visibility/runs` | `admin_ai_visibility.start_runs` | admin | `tests/test_ai_visibility.py:360` | `tests/test_ai_visibility.py:334` | — | 5 |
| 458 | GET | `/admin/ai-visibility/runs` | `admin_ai_visibility.list_runs` | admin | GAP | GAP | — | 9 |
| 460 | GET | `/health/ai` | `health.ai_health` | anonymous | `tests/test_ai_health_probe.py:190` | n/a | — | 1 |
| 461 | GET | `/health/whatsapp` | `health.whatsapp_health` | anonymous | `tests/test_meh4132_credential_probes.py:54` | n/a | — | 1 |
| 462 | GET | `/health/email` | `health.email_health` | anonymous | `tests/test_meh4132_credential_probes.py:182` | n/a | — | 1 |
| 470 | GET | `/push-vapid-key` | `system.get_vapid_public_key` | anonymous | weak `tests/test_meh1979_public_rate_limits.py:66` (path literal) | n/a | — | 3 |
| 471 | GET | `/holiday-mode` | `holiday_mode.get_holiday_mode` | anonymous | `tests/test_holiday_mode.py:17` | n/a | — | 1 |
| 474 | POST | `/webhook/resend` | `resend_webhook.resend_events` | anonymous | `tests/test_meh3839_resend_events.py:70` | n/a | — | 6 |
| 475 | GET | `/internal/leads-sync` | `leads_sync.leads_sync` | anonymous | `tests/test_meh4310_leads_sync.py:23` | n/a | — | 1 |
| 476 | POST | `/rescue/offers` | `rescue.create_offer` | business/organizer · flag: rescue, verified email | `tests/test_meh2679_rescue_utc_times.py:66` | `tests/test_refusals_reached.py:124` | e2e-mock `frontend/e2e/flows/37-outreach-prefill.spec.ts:271` | 7 |
| 477 | GET | `/rescue/offers` | `rescue.list_offers` | anonymous · flag: rescue | `tests/test_meh2679_rescue_utc_times.py:61` | n/a | e2e-mock `frontend/e2e/flows/37-outreach-prefill.spec.ts:271` | 1 |
| 478 | GET | `/rescue/offers/{offer_id}` | `rescue.get_offer` | anonymous · flag: rescue | `tests/test_meh3180_stopped_customer_pages.py:74` | n/a | — | 1 |
| 479 | GET | `/rescue/offers/{offer_id}/seller` | `rescue.rescue_offer_seller` | anonymous · flag: rescue | `tests/test_meh4467_seller_details.py:145` | n/a | — | 1 |
| 480 | POST | `/rescue/offers/{offer_id}/cancel` | `rescue.cancel_offer` | registered user · flag: rescue | `tests/test_english_rescue_bags.py:113` | `tests/test_meh2943_rescue_idor.py:511` | — | 8 |
| 481 | GET | `/rescue/orders/mine` | `rescue.list_my_reservations` | registered user · flag: rescue | `tests/test_meh2680_rescue_my_orders.py:49` | `tests/test_meh2680_rescue_my_orders.py:35` | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:136` | 2 |
| 482 | GET | `/rescue/orders/history` | `rescue.list_my_reservation_history` | registered user · flag: rescue | `tests/test_meh3698_rescue_history.py:44` | `tests/test_meh3698_rescue_history.py:36` | — | 2 |
| 483 | POST | `/rescue/orders` | `rescue.create_order` | registered user · flag: rescue, verified email | `tests/test_english_rescue_bags.py:84` | GAP | — | 11 |
| 484 | POST | `/rescue/orders/{order_id}/handed` | `rescue.mark_handed` | registered user · flag: rescue | `tests/test_meh2680_rescue_my_orders.py:65` | `tests/test_meh4461_staff_hand_over.py:108` | — | 9 |
| 485 | POST | `/rescue/orders/{order_id}/paid` | `rescue.mark_paid` | registered user · flag: rescue | `tests/test_meh3897_mark_paid.py:40` | `tests/test_meh3897_mark_paid.py:109` | — | 9 |
| 486 | POST | `/rescue/orders/{order_id}/no_show` | `rescue.mark_no_show` | registered user · flag: rescue | `tests/test_rescue.py:450` | `tests/test_rescue.py:448` | — | 9 |
| 487 | POST | `/rescue/orders/{order_id}/no-show` | `rescue.mark_no_show` | registered user · flag: rescue | `tests/test_english_rescue_bags.py:143` | `tests/test_meh2943_rescue_idor.py:314` | — | 9 |
| 488 | POST | `/rescue/orders/{order_id}/cancel` | `rescue.cancel_order` | registered user · flag: rescue | `tests/test_english_rescue_bags.py:104` | `tests/test_meh2943_rescue_idor.py:221` | — | 11 |
| 489 | POST | `/rescue/orders/{order_id}/review` | `rescue.create_review` | registered user · flag: rescue | `tests/test_meh2680_rescue_my_orders.py:71` | `tests/test_meh2943_rescue_idor.py:449` | — | 9 |
| 490 | POST | `/admin/rescue/users/{user_id}/clear-block` | `rescue.clear_no_show_block` | admin · flag: rescue | `tests/test_meh3225_no_show_tombstones.py:149` | `tests/test_rescue.py:824` | — | 5 |
| 491 | GET | `/admin/rescue/metrics` | `rescue.pilot_metrics` | admin · flag: rescue | `tests/test_meh2703_rescue_donated.py:167` | `tests/test_rescue_pilot.py:320` | e2e-mock `frontend/e2e/flows/manual/admin-dashboard-analytics.spec.ts:202` | 3 |
| 492 | GET | `/producers/me/rescue/orders` | `rescue.list_my_orders` | registered user · flag: rescue | `tests/test_meh2679_rescue_utc_times.py:84` | `tests/test_meh4461_staff_hand_over.py:121` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 2 |
| 493 | GET | `/producers/me/rescue/offers` | `rescue.list_my_offers` | business/organizer · flag: rescue | `tests/test_meh2703_rescue_donated.py:43` | `tests/test_refusals_reached.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 494 | GET | `/producers/me/rescue/history` | `rescue.list_my_offer_history` | business/organizer · flag: rescue | `tests/test_meh4461_rescue_owner_history.py:127` | `tests/test_meh4461_rescue_owner_history.py:133` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 495 | PUT | `/producers/me/rescue/offers/{offer_id}/donated` | `rescue.set_donated` | business/organizer · flag: rescue | `tests/test_meh2703_rescue_donated.py:106` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 496 | GET | `/producers/me/rescue/typical-items` | `rescue.get_typical_items` | business/organizer · flag: rescue | `tests/test_meh2752_rescue_allergens.py:78` | `tests/test_refusals_reached.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 497 | PUT | `/producers/me/rescue/typical-items` | `rescue.set_typical_items` | business/organizer · flag: rescue | `tests/test_meh2752_rescue_allergens.py:68` | `tests/test_refusals_reached.py:103` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 498 | GET | `/producers/me/rescue/schedules` | `rescue.list_my_schedules` | business/organizer · flag: rescue | `tests/test_meh3703_rescue_schedule.py:313` | `tests/test_meh3703_rescue_schedule.py:367` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 499 | PUT | `/producers/me/rescue/locations/{location_id}/schedule` | `rescue.save_my_schedule` | business/organizer · flag: rescue, verified email | `tests/test_meh3703_rescue_schedule.py:308` | `tests/test_meh3703_rescue_schedule.py:371` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 500 | DELETE | `/producers/me/rescue/locations/{location_id}/schedule` | `rescue.delete_my_schedule` | business/organizer · flag: rescue | `tests/test_meh3703_rescue_schedule.py:550` | `tests/test_meh3703_rescue_schedule.py:373` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 501 | PUT | `/producers/me/rescue/schedules/skip-range` | `rescue.skip_my_range` | business/organizer · flag: rescue | `tests/test_rescue_holiday_range.py:61` | `tests/test_rescue_holiday_range.py:226` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 502 | PUT | `/producers/me/rescue/locations/{location_id}/schedule/skips/{day}` | `rescue.skip_my_day` | business/organizer · flag: rescue | `tests/test_meh3703_rescue_schedule.py:435` | `tests/test_meh3703_rescue_schedule.py:375` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 503 | DELETE | `/producers/me/rescue/locations/{location_id}/schedule/skips/{day}` | `rescue.unskip_my_day` | business/organizer · flag: rescue, verified email | `tests/test_meh3703_rescue_schedule.py:532` | `tests/test_meh3703_rescue_schedule.py:377` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 504 | GET | `/producers/me/rescue/pilot-locations` | `rescue_pilot.my_pilot_locations` | business/organizer · flag: rescue | `tests/test_meh2921_rescue_pilot_locations.py:59` | `tests/test_meh2921_rescue_pilot_locations.py:82` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 505 | GET | `/producers/me/order-settings` | `product_orders.get_my_order_settings` | business/organizer | `tests/test_meh3216_business_id.py:67` | `tests/test_meh3218_product_orders.py:439` | e2e-mock `frontend/e2e/flows/34-draft-submit-review.spec.ts:9` | 3 |
| 506 | PUT | `/producers/me/order-settings` | `product_orders.put_my_order_settings` | business/organizer | `tests/test_delivery_one_place.py:214` | `tests/test_meh3218_product_orders.py:437` | e2e-mock `frontend/e2e/flows/34-draft-submit-review.spec.ts:9` | 5 |
| 507 | GET | `/admin/producers/{producer_id}/order-settings` | `product_orders.get_order_settings_as_admin` | admin | `tests/test_meh3218_product_orders.py:577` | `tests/test_meh3218_product_orders.py:605` | e2e-mock `frontend/e2e/flows/manual/admin-producer-form-licence.spec.ts:243` | 3 |
| 508 | PUT | `/admin/producers/{producer_id}/order-settings/alcohol` | `product_orders.set_alcohol_licensed` | admin | `tests/test_meh3218_product_orders.py:471` | `tests/test_meh3218_product_orders.py:462` | — | 5 |
| 509 | GET | `/admin/producers/{producer_id}/orders-on-behalf` | `admin_order_on_behalf.get_orders_on_behalf` | admin | `tests/test_meh4022_admin_orders_on_behalf.py:245` | `tests/test_meh4022_admin_orders_on_behalf.py:204` | — | 3 |
| 510 | PUT | `/admin/producers/{producer_id}/orders-on-behalf` | `admin_order_on_behalf.put_orders_on_behalf` | admin | `tests/test_delivery_one_place.py:229` | GAP | — | 7 |
| 511 | GET | `/producers/me/order-windows` | `product_order_offer.get_my_order_windows` | business/organizer | `tests/test_meh3262_order_windows.py:323` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 512 | PUT | `/producers/me/order-windows` | `product_order_offer.put_my_order_windows` | business/organizer | `tests/test_delivery_one_place.py:71` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 513 | GET | `/producers/me/products/ordering` | `product_order_offer.get_my_products_ordering` | business/organizer | `tests/test_daily_stock.py:265` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 5 |
| 514 | PATCH | `/producers/me/products/ordering` | `product_order_offer.patch_products_ordering` | business/organizer | `tests/test_meh4293_shipping.py:354` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 7 |
| 515 | PUT | `/producers/me/products/{product_id}/ordering` | `product_order_offer.put_product_ordering` | business/organizer | `tests/test_daily_stock.py:247` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 9 |
| 516 | GET | `/producers/me/order-menu/preview` | `product_order_offer.get_my_order_menu_preview` | business/organizer | `tests/test_meh3746_order_menu_preview.py:65` | `tests/test_meh3746_order_menu_preview.py:119` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 517 | GET | `/producers/me/orders/prep` | `product_order_offer.get_my_prep_list` | registered user | `tests/test_daily_stock.py:329` | `tests/test_daily_stock.py:556` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 2 |
| 518 | GET | `/producers/{producer_id}/order-menu` | `product_order_offer.get_order_menu` | anonymous (optional auth) | `tests/test_auto_confirm_told_before_send.py:39` | n/a | e2e-mock `frontend/e2e/flows/94-cart-back-to-order.spec.ts:68` | 1 |
| 519 | GET | `/producers/{producer_id}/seller` | `product_order_offer.get_order_seller` | anonymous (optional auth) | `tests/test_meh3216_business_id.py:129` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 1 |
| 520 | GET | `/producers/me/option-groups` | `product_options.list_option_groups` | business/organizer | `tests/test_meh4572_dish_options.py:98` | `tests/test_meh4572_dish_options.py:490` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 521 | POST | `/producers/me/option-groups` | `product_options.create_option_group` | business/organizer | `tests/test_meh3625_edit_conflict_orders.py:187` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 522 | PUT | `/producers/me/option-groups/{group_id}` | `product_options.update_option_group` | business/organizer | `tests/test_meh4572_dish_options.py:96` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 523 | DELETE | `/producers/me/option-groups/{group_id}` | `product_options.delete_option_group` | business/organizer | `tests/test_meh4572_dish_options.py:222` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 10 |
| 524 | PUT | `/producers/me/option-groups/{group_id}/options/{option_id}/stock` | `product_options.put_option_stock` | business/organizer | `tests/test_meh4572_dish_options.py:158` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 525 | PUT | `/producers/me/option-groups/{group_id}/products` | `product_options.set_option_group_products` | business/organizer | `tests/test_meh4572_dish_options.py:106` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 526 | PUT | `/products/{product_id}/option-groups` | `product_options.set_product_option_groups` | registered user | `tests/test_meh4572_dish_options.py:49` | GAP | — | 8 |
| 527 | PUT | `/products/{product_id}/variants` | `product_variants.put_product_variants` | registered user | `tests/test_meh3617_product_variants.py:305` | GAP | — | 8 |
| 528 | PUT | `/producers/me/products/{product_id}/sale` | `product_sale.put_product_sale` | business/organizer | `tests/test_product_sale_price.py:39` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 9 |
| 529 | DELETE | `/producers/me/products/{product_id}/sale` | `product_sale.delete_product_sale` | business/organizer | `tests/test_product_sale_price.py:156` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 10 |
| 530 | PUT | `/producers/me/products/{product_id}/multi-buy` | `product_sale.put_product_multi_buy` | business/organizer | `tests/test_product_multi_buy.py:77` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 9 |
| 531 | DELETE | `/producers/me/products/{product_id}/multi-buy` | `product_sale.delete_product_multi_buy` | business/organizer | `tests/test_product_multi_buy.py:170` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 10 |
| 532 | PUT | `/producers/me/products/{product_id}/quantity-discounts` | `product_sale.put_product_quantity_discounts` | business/organizer | `tests/test_product_multi_buy.py:201` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 9 |
| 533 | DELETE | `/producers/me/products/{product_id}/quantity-discounts` | `product_sale.delete_product_quantity_discounts` | business/organizer | `tests/test_product_multi_buy.py:272` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-delivery.spec.ts:136` | 10 |
| 534 | GET | `/producers/{producer_id}/restock-requests/mine` | `product_restock.get_my_restock_requests` | registered user | `tests/test_meh4000_restock_requests.py:104` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:136` | 4 |
| 535 | PUT | `/products/{product_id}/restock-request` | `product_restock.put_restock_request` | registered user · verified email | `tests/test_english_notices.py:73` | `tests/test_meh4000_restock_requests.py:141` | — | 6 |
| 536 | DELETE | `/products/{product_id}/restock-request` | `product_restock.delete_restock_request` | registered user | `tests/test_meh4000_restock_requests.py:353` | GAP | — | 9 |
| 537 | PUT | `/users/me/saved-carts/{producer_id}` | `saved_carts.put_saved_cart` | registered user | `tests/test_meh4069_cart_reminder.py:421` | `tests/test_meh4069_cart_reminder.py:503` | — | 6 |
| 538 | DELETE | `/users/me/saved-carts/{producer_id}` | `saved_carts.delete_saved_cart` | registered user | `tests/test_meh4069_cart_reminder.py:424` | GAP | — | 9 |
| 539 | GET | `/users/me/cart-reminder` | `saved_carts.get_cart_reminder` | registered user | `tests/test_meh4069_cart_reminder.py:508` | GAP | — | 4 |
| 540 | PUT | `/users/me/cart-reminder` | `saved_carts.put_cart_reminder` | registered user · verified email | `tests/test_meh4069_cart_reminder.py:509` | `tests/test_meh4069_cart_reminder.py:545` | — | 4 |
| 541 | DELETE | `/users/me/cart-reminder` | `saved_carts.delete_cart_reminder` | registered user | `tests/test_meh4069_cart_reminder.py:511` | GAP | — | 7 |
| 542 | POST | `/cart-reminders/unsubscribe` | `saved_carts.unsubscribe_cart_reminders` | anonymous (token in request) | `tests/test_meh4069_cart_reminder.py:552` | n/a | — | 4 |
| 543 | POST | `/cart-reminders/unsubscribe/one-click` | `saved_carts.one_click_unsubscribe_cart_reminders` | anonymous (token in request) | `tests/test_meh4069_cart_reminder.py:560` | n/a | — | 4 |
| 544 | GET | `/cart-reminders/unsubscribe/one-click` | `saved_carts.one_click_landing_cart_reminders` | anonymous (token in request) | `tests/test_meh4069_cart_reminder.py:568` | n/a | — | 3 |
| 545 | GET | `/producers/{producer_id}/slot-alerts/mine` | `product_order_slot_alerts.get_my_slot_alerts` | registered user | `tests/test_slot_alerts.py:104` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:136` | 4 |
| 546 | PUT | `/producers/{producer_id}/slot-alert` | `product_order_slot_alerts.put_slot_alert` | registered user · verified email | `tests/test_slot_alerts.py:72` | `tests/test_slot_alerts.py:142` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 6 |
| 547 | DELETE | `/producers/{producer_id}/slot-alert` | `product_order_slot_alerts.delete_slot_alert` | registered user | `tests/test_slot_alerts.py:173` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 548 | POST | `/product-orders/phone-code` | `product_order_buyer.send_order_phone_code` | anonymous (optional auth) | `tests/_test_meh3263_order_route__common.py:140` | n/a | e2e-mock `frontend/e2e/flows/69-send-once-and-offline.spec.ts:78` | 6 |
| 549 | POST | `/product-orders/phone-known` | `product_order_buyer.phone_known` | anonymous (optional auth) | `tests/test_meh3684_guest_device.py:72` | n/a | — | 4 |
| 550 | POST | `/product-orders` | `product_order_buyer.send_order` | anonymous (optional auth) | `tests/_test_meh3263_order_route__p01.py:390` | n/a | e2e-mock `frontend/e2e/flows/69-send-once-and-offline.spec.ts:275` | 4 |
| 551 | POST | `/product-orders/custom` | `product_order_buyer.send_custom_request` | anonymous (optional auth) | `tests/test_meh3684_guest_device.py:143` | n/a | — | 4 |
| 552 | POST | `/product-orders/quote` | `product_order_buyer.quote_order_route` | anonymous (optional auth) | `tests/test_bugs_other_shops_had.py:120` | n/a | — | 4 |
| 553 | POST | `/product-orders/status` | `product_order_buyer.read_order_status` | anonymous (optional auth) | `tests/_test_meh3263_order_route__p01.py:811` | n/a | — | 4 |
| 554 | POST | `/product-orders/status/cancel` | `product_order_buyer.cancel_own_order` | anonymous (optional auth) | `tests/_test_meh3263_order_route__p01.py:980` | n/a | — | 4 |
| 555 | POST | `/product-orders/status/accept-change` | `product_order_buyer.accept_proposed_change` | anonymous (optional auth) | `tests/_test_meh3263_order_route__p02.py:70` | n/a | — | 4 |
| 556 | POST | `/product-orders/status/report` | `product_order_buyer.report_own_order` | anonymous (optional auth) | `tests/test_meh3180_buyer_answer.py:85` | n/a | — | 4 |
| 557 | POST | `/product-orders/status/thank` | `product_order_buyer.thank_for_own_order` | anonymous (optional auth) | `tests/test_meh4867_order_thanks.py:28` | n/a | — | 4 |
| 558 | GET | `/users/me/product-orders` | `product_order_buyer.list_own_orders` | registered user | `tests/_test_meh3263_order_route__p01.py:433` | `tests/_test_meh3263_order_route__p01.py:438` | e2e-mock `frontend/e2e/flows/30-login-journey-c.spec.ts:243` | 2 |
| 559 | POST | `/product-orders/status/repeat/stop` | `product_order_buyer.stop_own_repeat` | anonymous (optional auth) | `tests/test_meh3933_order_repeats.py:411` | n/a | — | 4 |
| 560 | GET | `/producers/me/punch-card` | `product_order_punch.get_my_punch_card` | business/organizer | `tests/test_punch_card.py:93` | `tests/test_punch_card.py:220` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 3 |
| 561 | PUT | `/producers/me/punch-card` | `product_order_punch.put_my_punch_card` | business/organizer | `tests/test_punch_card.py:50` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 562 | POST | `/producers/me/product-orders/{order_id}/punch-gift` | `product_order_punch.mark_punch_gift` | registered user | `tests/test_punch_card.py:81` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 563 | GET | `/producers/me/product-orders` | `product_order_business.list_business_orders` | registered user | `tests/_test_meh3263_order_route__p01.py:1065` | `tests/_test_meh3263_order_route__p01.py:1075` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 2 |
| 564 | GET | `/producers/me/product-orders/board` | `product_order_business.order_board` | registered user | weak `tests/_test_meh3263_order_route__p01.py:102` (no success asserted) | `tests/test_meh4518_order_board.py:118` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 4 |
| 565 | GET | `/producers/me/product-orders/customers` | `product_order_business.list_business_customers` | business/organizer | `tests/test_customer_no_shows.py:86` | `tests/test_meh3561_order_customers.py:126` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 3 |
| 566 | GET | `/producers/me/product-orders/{order_id}/history` | `product_order_business.get_order_history` | registered user | `tests/test_order_history.py:47` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 4 |
| 567 | GET | `/producers/me/product-orders/customer-messages` | `product_order_business.list_customer_messages` | business/organizer | `tests/test_order_customer_messages.py:31` | `tests/test_order_customer_messages.py:127` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 3 |
| 568 | POST | `/producers/me/product-orders/bulk` | `product_order_business.bulk_action` | registered user | `tests/test_meh4296_bulk_orders.py:28` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 569 | POST | `/producers/me/product-orders/seen` | `product_order_business.mark_seen` | registered user | `tests/test_meh4858_order_seen.py:27` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 570 | POST | `/producers/me/product-orders/{order_id}/confirm` | `product_order_business.confirm_order` | registered user | `tests/_test_meh3263_order_route__p01.py:1110` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 571 | POST | `/producers/me/product-orders/{order_id}/propose-change` | `product_order_business.propose_order_change` | registered user | `tests/_test_meh3263_order_route__p01.py:748` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 572 | POST | `/producers/me/product-orders/{order_id}/handed` | `product_order_business.hand_order_over` | registered user | `tests/_test_meh3263_order_route__p02.py:141` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 573 | POST | `/producers/me/product-orders/{order_id}/no-show` | `product_order_business.report_no_show` | registered user | `tests/_test_meh3263_order_route__p02.py:162` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 574 | POST | `/producers/me/product-orders/{order_id}/undo-no-show` | `product_order_business.undo_no_show` | registered user | `tests/test_meh3180_buyer_answer.py:262` | `tests/test_undo_no_show.py:191` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 575 | POST | `/producers/me/product-orders/{order_id}/decline` | `product_order_business.decline_order` | registered user | `tests/test_meh3296_order_notifications.py:230` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 576 | POST | `/producers/me/product-orders/{order_id}/ready` | `product_order_business.ready_order` | registered user | `tests/_test_meh3263_order_route__p02.py:132` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 577 | POST | `/producers/me/product-orders/{order_id}/cancel` | `product_order_business.cancel_order` | registered user | `tests/_test_meh3263_order_route__p02.py:176` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 578 | POST | `/producers/me/product-orders/{order_id}/repeat/stop` | `product_order_business.stop_order_repeat` | registered user | `tests/test_meh3933_order_repeats.py:427` | `tests/test_meh3933_order_repeats.py:453` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 579 | POST | `/producers/me/product-orders/{order_id}/paid` | `product_order_business.mark_order_paid` | registered user | `tests/test_meh3962_order_paid.py:56` | `tests/test_meh3962_order_paid.py:126` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 580 | POST | `/producers/me/product-orders/sold-out` | `product_order_business.sold_out_day` | registered user | `tests/test_meh4296_sold_out_day.py:67` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 581 | POST | `/producers/me/product-orders/manual` | `product_order_owner_add.add_owner_order` | registered user | `tests/test_bugs_other_shops_had.py:257` | `tests/test_meh4200_owner_order.py:185` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 4 |
| 582 | POST | `/producers/me/product-orders/manual/quote` | `product_order_owner_add.quote_owner_order` | registered user | `tests/test_meh4200_owner_order.py:107` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 583 | PUT | `/producers/me/product-orders/{order_id}/lines` | `product_order_edit.edit_order_lines` | registered user | `tests/test_order_edit_lines.py:91` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 584 | POST | `/producers/me/product-orders/{order_id}/late` | `product_order_edit.mark_order_late` | registered user | `tests/test_order_late.py:52` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 585 | POST | `/producers/me/product-orders/practice` | `product_order_practice.practice_order` | business/organizer | `tests/test_meh4882_practice_order.py:47` | `tests/test_meh4882_practice_order.py:165` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 5 |
| 586 | POST | `/producers/me/product-orders/practice/quote` | `product_order_practice.quote_practice_order` | business/organizer | weak `tests/test_meh4882_practice_order.py:217` (no success asserted) | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 9 |
| 587 | PUT | `/producers/me/product-orders/customers/note` | `product_order_notes.put_customer_note` | business/organizer | `tests/test_meh4038_owner_notes.py:52` | `tests/test_meh4038_owner_notes.py:200` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 5 |
| 588 | PUT | `/producers/me/product-orders/{order_id}/owner-note` | `product_order_notes.put_order_owner_note` | registered user | `tests/test_meh4038_owner_notes.py:44` | `tests/test_meh4038_owner_notes.py:110` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 6 |
| 589 | POST | `/producers/me/push-subscription` | `business_push.save_push_subscription` | registered user | `tests/test_meh4650_order_push.py:102` | `tests/test_meh4650_order_push.py:234` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 4 |
| 590 | GET | `/producers/me/push-subscription` | `business_push.read_push_subscription` | registered user | `tests/test_meh4650_order_push.py:116` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 6 |
| 591 | DELETE | `/producers/me/push-subscription` | `business_push.remove_push_subscription` | registered user | `tests/test_meh4650_order_push.py:119` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 592 | POST | `/producers/me/push-subscription/test` | `business_push.send_test_push` | registered user | `tests/test_meh4650_order_push.py:724` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 593 | POST | `/producers/me/push-subscription/sign-out` | `business_push.end_push_on_sign_out` | anonymous | `tests/test_meh4650_order_push.py:258` | n/a | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 4 |
| 594 | POST | `/producers/me/product-orders/{order_id}/payments` | `product_order_payments.add_order_payment` | registered user | `tests/test_order_margin.py:302` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 8 |
| 595 | DELETE | `/producers/me/product-orders/{order_id}/payments/{payment_id}` | `product_order_payments.delete_order_payment` | registered user | `tests/test_order_payments.py:108` | GAP | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 9 |
| 596 | GET | `/producers/me/product-orders/month` | `product_order_month_report.get_orders_month` | business/organizer | `tests/test_order_export.py:302` | `tests/test_order_month_report.py:172` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 3 |
| 597 | GET | `/producers/me/product-orders/export` | `product_order_month_report.get_orders_export` | business/organizer | `tests/test_order_export.py:29` | `tests/test_order_export.py:120` | e2e-mock `frontend/e2e/flows/60-dashboard-reload-no-shift.spec.ts:44` | 3 |
| 598 | GET | `/producers/me/orders-calendar` | `product_order_feed.get_feed_state` | business/organizer | `tests/test_order_feed.py:75` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 599 | POST | `/producers/me/orders-calendar` | `product_order_feed.create_feed` | business/organizer | `tests/test_meh3962_weighed_lines.py:68` | `tests/test_order_feed.py:128` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 600 | DELETE | `/producers/me/orders-calendar` | `product_order_feed.delete_feed` | business/organizer | `tests/test_order_feed.py:91` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 601 | GET,HEAD | `/calendar/orders/{token}.ics` | `product_order_feed.get_feed` | anonymous (token in request) | `tests/test_order_feed.py:85` | n/a | — | 4 |
| 602 | GET | `/producers/me/orders/handover-link` | `order_handover.get_handover_link_state` | business/organizer | `tests/test_meh4232_handover_link.py:207` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 603 | POST | `/producers/me/orders/handover-link` | `order_handover.create_handover_link` | business/organizer | `tests/test_meh4232_handover_link.py:62` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 604 | DELETE | `/producers/me/orders/handover-link` | `order_handover.delete_handover_link` | business/organizer | `tests/test_meh4232_handover_link.py:314` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 605 | POST | `/product-orders/handover-list` | `order_handover.read_handover_list` | anonymous | `tests/test_meh4232_handover_link.py:68` | n/a | — | 4 |
| 606 | GET | `/producers/me/staff` | `producer_staff.list_staff` | business/organizer | `tests/test_meh4138_staff_to_owner.py:73` | GAP | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 5 |
| 607 | POST | `/producers/me/staff` | `producer_staff.invite_staff` | business/organizer · verified email | `tests/test_meh4137_staff_invite_preview.py:42` | `tests/test_producer_staff.py:378` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 7 |
| 608 | PATCH | `/producers/me/staff/{staff_id}` | `producer_staff.change_staff_orders` | business/organizer | weak `tests/test_meh4467_order_scope.py:459` (only error-path calls) | `tests/test_meh4467_order_scope.py:482` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 9 |
| 609 | DELETE | `/producers/me/staff/{staff_id}` | `producer_staff.remove_staff` | business/organizer | `tests/test_meh4137_staff_invite_preview.py:107` | `tests/test_producer_staff.py:380` | e2e-mock `frontend/e2e/flows/manual/home-02.spec.ts:511` | 8 |
| 610 | POST | `/staff-invites/preview` | `producer_staff.preview_staff_invite` | anonymous | `tests/test_meh4137_staff_invite_preview.py:50` | n/a | — | 4 |
| 611 | POST | `/staff-invites/accept` | `producer_staff.accept_staff_invite` | registered user · verified email | `tests/test_meh4137_staff_invite_preview.py:70` | `tests/test_meh4137_staff_invite_preview.py:128` | — | 4 |
| 612 | DELETE | `/users/me/staff-membership` | `producer_staff.leave_staff` | registered user | `tests/test_meh3258_review_conflicts.py:396` | GAP | — | 7 |
| 613 | PATCH | `/group-buys/{group_buy_id}/commit` | `group_buy_capacity.update_commit` | registered user | `tests/test_meh3592_group_buy_capacity.py:142` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 11 |
| 614 | POST | `/group-buys/{group_buy_id}/waitlist` | `group_buy_capacity.join_waitlist` | registered user · verified email | `tests/test_meh3592_group_buy_capacity.py:193` | `tests/test_meh3691_no_self_buying.py:109` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 6 |
| 615 | DELETE | `/group-buys/{group_buy_id}/waitlist` | `group_buy_capacity.leave_waitlist` | registered user | `tests/test_meh3592_group_buy_capacity.py:235` | GAP | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 9 |
| 616 | PATCH | `/group-buys/{group_buy_id}/settings` | `group_buy_capacity.update_group_buy_settings` | registered user | `tests/test_bugs_other_shops_had.py:327` | `tests/test_meh3592_group_buy_capacity.py:129` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 8 |
| 617 | GET | `/users/me/group-buys` | `group_buy_mine.list_own_group_buys` | registered user | `tests/test_meh3128_group_buy_counts.py:75` | `tests/test_meh3609_my_group_buys.py:18` | — | 2 |
| 618 | GET | `/producers/me/group-buys/{group_buy_id}/pickups` | `group_buy_pickup.list_pickups` | registered user | `tests/test_meh3735_group_buy_no_show.py:95` | `tests/test_meh3735_group_buy_no_show.py:112` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:136` | 2 |
| 619 | POST | `/group-buys/{group_buy_id}/commits/{commit_id}/handed` | `group_buy_pickup.mark_group_buy_handed` | registered user | `tests/test_meh3735_group_buy_no_show.py:135` | `tests/test_meh4467_order_scope.py:387` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 6 |
| 620 | POST | `/group-buys/{group_buy_id}/commits/{commit_id}/no-show` | `group_buy_pickup.mark_group_buy_no_show` | registered user | `tests/test_english_group_buys.py:210` | `tests/test_meh4461_staff_hand_over.py:202` | e2e-mock `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:386` | 6 |
| 621 | POST | `/admin/group-buys/users/{user_id}/clear-block` | `group_buy_pickup.clear_group_buy_block` | admin | `tests/test_meh3735_group_buy_no_show.py:237` | `tests/test_meh3735_group_buy_no_show.py:236` | — | 5 |
| 622 | GET | `/users/me/orders/any` | `my_orders_any.has_any_orders` | registered user | `tests/test_meh3698_orders_any.py:35` | `tests/test_meh3698_orders_any.py:60` | e2e-mock `frontend/e2e/flows/02-search-producer.spec.ts:99` | 2 |

### Internal routes (allowlisted — not actor actions)

| # | Method | Path | Handler | Reason | Test |
|---|---|---|---|---|---|
| 459 | GET | `/health/places` | `health.places_health` | Google Places key probe for a cron / uptime monitor (MEH-2482) | `tests/test_meh2482_health_places.py:44` |
| 463 | HEAD | `/health/liveness` | `health.liveness` | Railway liveness probe — no actor action | `tests/test_health.py:16` |
| 464 | GET | `/health/liveness` | `health.liveness` | Railway liveness probe — no actor action | `tests/test_health.py:10` |
| 465 | HEAD | `/health/readiness` | `health.readiness` | Railway readiness probe — no actor action | weak `tests/test_health.py:25` (path literal) |
| 466 | GET | `/health/readiness` | `health.readiness` | Railway readiness probe — no actor action | `tests/test_health.py:25` |
| 467 | HEAD | `/health` | `health.health_alias` | uptime / Railway probe alias — no actor action | weak `tests/_test_producer_owner_invite__p03.py:345` (path literal) |
| 468 | GET | `/health` | `health.health_alias` | uptime / Railway probe alias — no actor action | `tests/test_health.py:74` |
| 469 | GET | `/` | `system.root` | service banner (system.root) — no actor action | GAP |
| 472 | GET | `/webhook/whatsapp` | `whatsapp_webhook.webhook_challenge` | Meta webhook — the caller is Meta, HMAC-verified in the handler, not a user | `tests/test_meh_509_pr2c_webhook.py:170` |
| 473 | POST | `/webhook/whatsapp` | `whatsapp_webhook.webhook_receive` | Meta webhook — the caller is Meta, HMAC-verified in the handler, not a user | `tests/test_meh4432_order_destination_verify.py:72` |
| — | GET | `/docs` | — | FastAPI-generated Swagger UI | n/a |
| — | GET | `/docs/oauth2-redirect` | — | FastAPI-generated Swagger OAuth redirect | n/a |
| — | GET | `/openapi.json` | — | FastAPI-generated schema | n/a |
| — | GET | `/redoc` | — | FastAPI-generated ReDoc | n/a |

## Business tools (`frontend/lib/business-features.js`)

| Tool | Group | Status | Dashboard | Backend | Unit (import) | E2E page | Verdict |
|---|---|---|---|---|---|---|---|
| `gallery_story` | page | live | — | n/a | `frontend/__tests__/OwnerCard.test.jsx:14` | n/a | covered |
| `video` | page | live | — | weak `tests/test_meh339_producer_video.py:114` (6/7 routes in file) | `frontend/__tests__/VideoChipMeh339.test.jsx:12` | n/a | weak (capped by its router) |
| `page_fill` | page | live | — | n/a | `frontend/__tests__/ButtonSaysWhatIsMissing.test.jsx:18` | n/a | covered |
| `owner_assistant` | page | live | — | n/a | `frontend/__tests__/OwnerAssistant.test.jsx:35` | n/a | covered |
| `product_details` | page | live | — | n/a | `frontend/__tests__/CostCalculator.test.jsx:11` | n/a | covered |
| `menu_photo_import` | page | live | — | `tests/test_meh3430_menu_import.py:62` (2/2 routes in file) | `frontend/__tests__/LongWaitNote.test.jsx:15` | n/a | covered |
| `top_product` | page | live | — | n/a | `frontend/__tests__/OrderCartRows.test.jsx:87` | n/a | covered |
| `hours` | page | live | — | n/a | `frontend/__tests__/LocationHoursField.test.jsx:16` | n/a | covered |
| `vacation_mode` | page | live | — | n/a | `frontend/__tests__/ProducerHeaderAlertsReentry.test.jsx:85` | n/a | covered |
| `map_precision` | page | live | — | n/a | `frontend/__tests__/producerPoints.test.js:2` | n/a | covered |
| `multi_locations` | page | live | — | n/a | `frontend/__tests__/LocationFormDisclosure.test.jsx:25` | n/a | covered |
| `draft_claim` | page | live | — | `tests/test_admin_mcp_outward.py:261` (8/8 routes in file) | `frontend/__tests__/AdminClaimLink.test.jsx:19` | n/a | covered |
| `ai_writer` | page | live | — | `tests/_test_api__p03.py:340` (imports module) | weak `frontend/__tests__/ListingHints.test.jsx:44` (names the file) | n/a | covered |
| `guides` | page | live | — | n/a | `frontend/__tests__/TitlesGuidesCopy.test.jsx:47` | GAP | covered |
| `social_signup` | page | live | — | `tests/_test_api__p06.py:79` (16/16 routes in file) | `frontend/__tests__/AccountStateScreens.test.jsx:15` | n/a | covered |
| `wa_approval` | page | live | — | `tests/_test_meh2952_send_layer__common.py:31` (imports module) | n/a | n/a | covered |
| `onboarding_emails` | page | live | — | `tests/test_meh1965_email_copy_contract.py:82` (imports module) | n/a | n/a | covered |
| `vanity_link` | found | live | — | n/a | `frontend/__tests__/CopyLabel.test.jsx:22` | n/a | covered |
| `discovery` | found | live | — | n/a | `frontend/__tests__/DietLandingPage.test.jsx:100` | GAP | covered |
| `similar_businesses` | found | live | — | n/a | `frontend/__tests__/OrderCartRows.test.jsx:87` | n/a | covered |
| `share_cards` | found | live | — | n/a | `frontend/__tests__/CloudinaryStrictAllowlist.test.js:11` | n/a | covered |
| `qr_code` | found | live | `/producer/dashboard/share` | n/a | `frontend/__tests__/BusinessQr.test.js:9` | `frontend/e2e/flows/manual/dashboard-vanity-share.spec.ts:101` | covered |
| `google_profile` | found | live | `/producer/dashboard/google-profile` | `tests/test_meh3641_owner_google_profile.py:91` (4/4 routes in file) | `frontend/__tests__/GoogleProfileTool.test.jsx:11` | GAP | covered |
| `structured_data` | found | live | — | n/a | `frontend/__tests__/BusinessQr.test.js:8` | n/a | covered |
| `primary_cta` | contact | live | — | n/a | `frontend/__tests__/BusinessCardPhone.test.jsx:26` | n/a | covered |
| `wa_prefill` | contact | live | — | n/a | `frontend/__tests__/BusinessCardPhone.test.jsx:26` | n/a | covered |
| `product_wa` | contact | live | — | n/a | `frontend/__tests__/ProducerSectionsOrder.test.jsx:91` | n/a | covered |
| `faq_answers` | contact | live | — | `tests/test_meh3506_producer_faqs.py:68` (8/8 routes in file) | `frontend/__tests__/BadgeRequestLine.test.jsx:7` | `frontend/e2e/flows/73-owner-dashboard-sweep.spec.ts:90` | covered |
| `delivery_areas` | contact | live | — | n/a | `frontend/__tests__/LocationFormDisclosure.test.jsx:25` | n/a | covered |
| `delivery_checker` | contact | live | — | n/a | `frontend/__tests__/CityPickedOnce.test.jsx:20` | n/a | covered |
| `product_orders` | contact | live | — | `tests/_test_meh3263_order_route__common.py:140` (12/12 routes in file) | `frontend/__tests__/ManualFreeLines.test.jsx:18` | n/a | covered |
| `dish_options` | contact | live | — | n/a | `frontend/__tests__/EditConflictOrders.test.jsx:15` | n/a | covered |
| `manual_orders` | contact | live | — | n/a | `frontend/__tests__/ManualOrderCompact.test.jsx:22` | n/a | covered |
| `order_calendar` | contact | live | — | n/a | `frontend/__tests__/OrderCalendarFeedCard.test.jsx:24` | n/a | covered |
| `orders_from_ai` | contact | live | — | `tests/test_meh2109_owner_agent_tasks.py:381` (imports module) | GAP | `frontend/e2e/flows/manual/mcp-docs.spec.ts:40` | covered |
| `prepay_deposit` | contact | live | — | n/a | `frontend/__tests__/PaymentInfoEditor.test.jsx:13` | n/a | covered |
| `staff_accounts` | contact | live | — | n/a | `frontend/__tests__/StaffCard.test.jsx:10` | n/a | covered |
| `partner_stores` | contact | live | — | n/a | `frontend/__tests__/PartnerStoresKnownMeh4272.test.jsx:13` | n/a | covered |
| `wa_group` | contact | live | — | n/a | `frontend/__tests__/BusinessCardPhone.test.jsx:26` | n/a | covered |
| `nav_buttons` | contact | live | — | n/a | GAP | n/a | GAP |
| `save_share` | contact | live | — | n/a | `frontend/__tests__/EntityRegistryGuard.test.js:85` | n/a | covered |
| `offer` | return | live | `/producer/dashboard/offer` | n/a | `frontend/__tests__/OfferBadge.test.jsx:14` | `frontend/e2e/flows/manual/dashboard-offer-groupbuy.spec.ts:128` | covered |
| `product_discounts` | return | live | — | `tests/test_product_multi_buy.py:22` (imports module) | `frontend/__tests__/DiscountShare.test.jsx:8` | n/a | covered |
| `order_customers` | return | live | — | `tests/test_meh3561_order_customers.py:78` (imports module) | `frontend/__tests__/OrderBidi.test.jsx:17` | n/a | covered |
| `posts` | return | live | `/producer/dashboard/offer` | `tests/test_meh4569_producer_posts.py:318` (5/5 routes in file) | `frontend/__tests__/DashboardPostsCard.test.jsx:21` | `frontend/e2e/flows/manual/dashboard-offer-groupbuy.spec.ts:128` | covered |
| `punch_card` | return | live | `/producer/dashboard/punch-card` | `tests/test_punch_card.py:21` (imports module) | `frontend/__tests__/PunchCard.test.jsx:19` | GAP | covered |
| `group_buys` | return | live | `/producer/dashboard/group-buys` | n/a | `frontend/__tests__/GroupBuyCardFulfillment.test.jsx:10` | `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:387` | covered |
| `events` | return | live | `/producer/dashboard/events` | n/a | `frontend/__tests__/EventsCategoryChipContrast.test.jsx:3` | `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:374` | covered |
| `experiences` | return | live | `/producer/dashboard/experiences` | n/a | `frontend/__tests__/HubMetadataNoindex.test.js:31` | `frontend/e2e/flows/58-back-keeps-the-list.spec.ts:899` | covered |
| `recipes` | return | live | `/producer/dashboard/recipes` | weak `tests/test_meh1000_recipe_admin_notification.py:142` (7/8 routes in file) | `frontend/__tests__/RecipeResolverErrorSeparation.test.jsx:42` | GAP | weak (capped by its router) |
| `follower_updates` | return | live | `/producer/dashboard/insights` | n/a | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | covered |
| `standing_orders` | return | live | — | n/a | `frontend/__tests__/OrderRepeat.test.jsx:20` | n/a | covered |
| `restock_alerts` | return | live | — | n/a | `frontend/__tests__/RestockControl.test.jsx:17` | n/a | covered |
| `waitlist` | return | live | — | `tests/test_delivery_waitlist.py:23` (imports module) | `frontend/__tests__/DeliveryWaitlistForm.test.jsx:74` | n/a | covered |
| `rescue_bags` | return | live | `/producer/dashboard/rescue` | n/a | `frontend/__tests__/OfferCardOneOwnerGuard.test.jsx:41` | GAP | covered |
| `rescue_schedule` | return | live | — | `tests/test_meh3703_rescue_schedule.py:39` (imports module) | `frontend/__tests__/RescueDayHours.test.jsx:34` | n/a | covered |
| `verified_badge` | trust | live | — | n/a | `frontend/__tests__/AdminProducersTableTags.test.jsx:22` | n/a | covered |
| `kashrut_verified` | trust | live | — | n/a | `frontend/__tests__/AdminKashrutCertReading.test.jsx:7` | GAP | covered |
| `certificate_badges` | trust | live | — | `tests/test_meh4159_cert_badges.py:15` (imports module) | `frontend/__tests__/AdminProducersTableTags.test.jsx:22` | n/a | covered |
| `kashrut_supervisor` | trust | live | — | GAP | `frontend/__tests__/KashrutSupervision.test.jsx:20` | n/a | covered |
| `editor_pick` | trust | live | — | n/a | `frontend/__tests__/featuredProducer.test.js:2` | n/a | covered |
| `reservist_diet_tags` | trust | live | — | n/a | `frontend/__tests__/ProducerHeaderAlertsReentry.test.jsx:85` | n/a | covered |
| `reviews_contacted` | trust | live | `/producer/dashboard/reviews` | `tests/_test_api__p04.py:100` (11/11 routes in file) | `frontend/__tests__/ReviewOrderedHere.test.jsx:10` | GAP | covered |
| `review_request` | trust | live | — | n/a | `frontend/__tests__/RequestReviewCard.test.jsx:18` | n/a | covered |
| `testimonial_screenshots` | trust | live | — | `tests/test_meh4271_testimonials.py:87` (5/5 routes in file) | `frontend/__tests__/TestimonialsCard.test.jsx:16` | n/a | covered |
| `views` | insights | live | — | `tests/_test_api__p05.py:466` (12/12 routes in file) | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | covered |
| `month_summary` | insights | live | — | `tests/test_meh2109_owner_mcp_reports.py:126` (imports module) | `frontend/__tests__/OrderChannel.test.jsx:23` | n/a | covered |
| `search_impressions` | insights | live | — | `tests/_test_api__p05.py:466` (12/12 routes in file) | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | covered |
| `contact_clicks` | insights | live | — | `tests/_test_api__p05.py:466` (12/12 routes in file) | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | covered |
| `favorites_rating` | insights | live | — | `tests/_test_api__p05.py:466` (12/12 routes in file) | n/a | n/a | covered |
| `top_cities` | insights | live | — | `tests/_test_api__p05.py:466` (12/12 routes in file) | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | covered |
| `demand_cities` | insights | live | — | n/a | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | covered |
| `drop_point_hosts` | insights | live | — | `tests/test_delivery_waitlist.py:23` (imports module) | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | covered |
| `weekly_summary` | insights | live | — | `tests/test_email_link_one_copy.py:16` (imports module) | n/a | n/a | covered |
| `email_alerts` | insights | live | — | `tests/_sequences_common.py:17` (imports module) | n/a | n/a | covered |
| `completeness` | insights | live | — | n/a | `frontend/__tests__/CompletenessFieldsMessages.test.jsx:12` | n/a | covered |

## Pages (`frontend/app/[locale]/**/page.*`)

### Public

| Route | E2E (`goto`) | Unit (import) | Verdict |
|---|---|---|---|
| `/events` | `frontend/e2e/flows/08-calendar-view.spec.ts:57` | `frontend/__tests__/HubMetadataNoindex.test.js:30` | covered |
| `/experiences` | `frontend/e2e/flows/58-back-keeps-the-list.spec.ts:899` | `frontend/__tests__/HubMetadataNoindex.test.js:31` | covered |
| `/[slug]` | `frontend/e2e/flows/00-load-guard-selftest.spec.ts:54` | `frontend/__tests__/BusinessPageUntranslatedMeta.test.js:37` | covered |
| `/[slug]/recipes/[recipe_id]` | GAP | `frontend/__tests__/RecipeResolverErrorSeparation.test.jsx:42` | covered |
| `/about/badges` | GAP | `frontend/__tests__/title-pattern.test.js:141` | covered |
| `/about/for-businesses/guides/asking-for-reviews` | GAP | `frontend/__tests__/title-pattern.test.js:196` | covered |
| `/about/for-businesses/guides/business-story` | GAP | `frontend/__tests__/title-pattern.test.js:193` | covered |
| `/about/for-businesses/guides/customer-messages` | `frontend/e2e/flows/manual/hebrew-typography.spec.ts:99` | `frontend/__tests__/title-pattern.test.js:194` | covered |
| `/about/for-businesses/guides/delivery-days` | GAP | `frontend/__tests__/title-pattern.test.js:200` | covered |
| `/about/for-businesses/guides/events-workshops` | GAP | `frontend/__tests__/title-pattern.test.js:202` | covered |
| `/about/for-businesses/guides/getting-found` | GAP | `frontend/__tests__/title-pattern.test.js:198` | covered |
| `/about/for-businesses/guides/getting-paid` | GAP | `frontend/__tests__/title-pattern.test.js:203` | covered |
| `/about/for-businesses/guides` | GAP | `frontend/__tests__/TitlesGuidesCopy.test.jsx:47` | covered |
| `/about/for-businesses/guides/product-photography` | GAP | `frontend/__tests__/title-pattern.test.js:195` | covered |
| `/about/for-businesses/guides/product-pricing` | GAP | `frontend/__tests__/OwnerGuidesRound2Pages.test.jsx:65` | covered |
| `/about/for-businesses/guides/seasonal-calendar` | GAP | `frontend/__tests__/title-pattern.test.js:199` | covered |
| `/about/for-businesses/guides/self-check` | GAP | `frontend/__tests__/OwnerGuidesRound2Pages.test.jsx:79` | covered |
| `/about/for-businesses/guides/whatsapp-replies` | GAP | `frontend/__tests__/title-pattern.test.js:201` | covered |
| `/about/for-businesses` | `frontend/e2e/flows/manual/join.spec.ts:247` | `frontend/__tests__/BusinessFaqClosedOnLoad.test.jsx:36` | covered |
| `/about` | `frontend/e2e/flows/00-seen-selftest.spec.ts:160` | `frontend/__tests__/AboutDuoBusinessPhotos.test.jsx:83` | covered |
| `/about/process` | `frontend/e2e/flows/manual/hebrew-typography.spec.ts:69` | `frontend/__tests__/title-pattern.test.js:138` | covered |
| `/about/why-local` | `frontend/e2e/flows/67-reading-progress.spec.ts:30` | `frontend/__tests__/EditorialPagePhotos.test.jsx:48` | covered |
| `/accessibility` | GAP | `frontend/__tests__/title-pattern.test.js:164` | covered |
| `/account-deleted` | GAP | GAP | GAP |
| `/business-gone` | GAP | `frontend/__tests__/ProducerGonePage.test.jsx:202` | covered |
| `/c/[token]` | GAP | GAP | GAP |
| `/cart` | `frontend/e2e/flows/94-cart-back-to-order.spec.ts:64` | `frontend/__tests__/CartEmptyServerList.test.jsx:22` | covered |
| `/categories` | GAP | `frontend/__tests__/CategoriesPageTiles.test.jsx:26` | covered |
| `/claim/[token]` | GAP | GAP | GAP |
| `/claim` | GAP | `frontend/__tests__/title-pattern.test.js:183` | covered |
| `/contact` | `frontend/e2e/flows/69-send-once-and-offline.spec.ts:100` | `frontend/__tests__/NoindexPageMetadata.test.js:47` | covered |
| `/delivery-waitlist/host-confirm` | GAP | `frontend/__tests__/title-pattern.test.js:190` | covered |
| `/delivery-waitlist/unsubscribe` | GAP | `frontend/__tests__/title-pattern.test.js:186` | covered |
| `/dev/components` | GAP | GAP | GAP |
| `/dev/viewport` | GAP | GAP | GAP |
| `/dev/viewport-home` | GAP | GAP | GAP |
| `/draft-preview/[token]` | GAP | `frontend/__tests__/DraftPreviewLinkMetadata.test.js:30` | covered |
| `/events/[id]` | `frontend/e2e/flows/69-send-once-and-offline.spec.ts:123` | `frontend/__tests__/EntityResolverErrorSeparation.test.jsx:68` | covered |
| `/experiences/[id]` | weak `frontend/e2e/flows/manual/auth.spec.ts:565` (only a guest-redirect check) | `frontend/__tests__/EntityResolverErrorSeparation.test.jsx:69` | covered |
| `/favorites` | `frontend/e2e/flows/31-favorites-journey-d.spec.ts:328` | `frontend/__tests__/NoindexPageMetadata.test.js:41` | covered |
| `/favorites/shared/[token]` | GAP | `frontend/__tests__/ServerListsNoneOneMany.test.jsx:81` | covered |
| `/forgot-password` | `frontend/e2e/flows/30-login-journey-c.spec.ts:593` | `frontend/__tests__/NoindexPageMetadata.test.js:42` | covered |
| `/freshness/confirm` | GAP | `frontend/__tests__/FreshnessConfirmPage.test.js:13` | covered |
| `/group-buys/[id]` | GAP | `frontend/__tests__/EntityResolverErrorSeparation.test.jsx:70` | covered |
| `/group-buys` | `frontend/e2e/flows/46-hub-tab-switch.spec.ts:198` | `frontend/__tests__/HubMetadataNoindex.test.js:32` | covered |
| `/help/cancel` | GAP | `frontend/__tests__/HelpCancelPage.test.jsx:26` | covered |
| `/help` | GAP | `frontend/__tests__/HelpPage.test.jsx:25` | covered |
| `/holiday-hours/confirm` | GAP | GAP | GAP |
| `/join/check` | `frontend/e2e/flows/67-presence-check.spec.ts:50` | `frontend/__tests__/title-pattern.test.js:180` | covered |
| `/join/check/s/[score]` | `frontend/e2e/flows/67-presence-check.spec.ts:150` | `frontend/__tests__/LinkPreviewWhole.test.js:69` | covered |
| `/join/compare` | GAP | `frontend/__tests__/JoinComparePage.test.jsx:26` | covered |
| `/join/for/[type]` | GAP | `frontend/__tests__/EntityShareMetadata.test.js:48` | covered |
| `/join/group-buys` | GAP | `frontend/__tests__/ToolGuidePages.test.jsx:45` | covered |
| `/join/orders` | `frontend/e2e/flows/87-section-tabs-height.spec.ts:15` | `frontend/__tests__/ChargingTexts.test.jsx:70` | covered |
| `/join` | `frontend/e2e/flows/79-register-import-back.spec.ts:48` | `frontend/__tests__/BusinessFaqNewSite.test.jsx:46` | covered |
| `/join/pricing` | GAP | `frontend/__tests__/ChargingTexts.test.jsx:68` | covered |
| `/join/rescue` | GAP | `frontend/__tests__/ToolGuidePages.test.jsx:44` | covered |
| `/join/tools` | `frontend/e2e/flows/manual/join.spec.ts:145` | `frontend/__tests__/JoinTools.test.jsx:33` | covered |
| `/login` | `frontend/e2e/flows/09-login-console-clean.spec.ts:27` | `frontend/__tests__/NoindexPageMetadata.test.js:43` | covered |
| `/map` | `frontend/e2e/flows/05-map-navigation.spec.ts:24` | `frontend/__tests__/SiteNamePerLocale.test.js:58` | covered |
| `/mcp` | `frontend/e2e/flows/manual/mcp-docs.spec.ts:40` | GAP | covered |
| `/messages` | GAP | `frontend/__tests__/MessagesRedirect.test.jsx:13` | covered |
| `/my-group-buys` | GAP | GAP | GAP |
| `/my-orders` | `frontend/e2e/flows/57-order-journey.spec.ts:94` | GAP | covered |
| `/newsletter/confirm` | GAP | GAP | GAP |
| `/newsletter/unsubscribe` | GAP | `frontend/__tests__/title-pattern.test.js:185` | covered |
| `/oauth/authorize` | GAP | GAP | GAP |
| `/order/[id]` | `frontend/e2e/flows/62-delivery-days-host-driver.spec.ts:140` | `frontend/__tests__/OrderStatusPage.test.jsx:23` | covered |
| `/order/handover` | GAP | GAP | GAP |
| `/order-destinations/verify` | GAP | `frontend/__tests__/title-pattern.test.js:189` | covered |
| `/organizers/[slug]` | GAP | `frontend/__tests__/EntityShareMetadata.test.js:30` | covered |
| `/owner-invite/[token]` | `frontend/e2e/flows/46-owner-invite.spec.ts:387` | GAP | covered |
| `/owner-invite` | GAP | GAP | GAP |
| `/p/[slug]` | GAP | `frontend/__tests__/VanityRedirectKeepsQuery.test.js:16` | covered |
| `/` | `frontend/e2e/flows/00-load-guard-selftest.spec.ts:366` | `frontend/__tests__/HomeFeedBudget.test.jsx:21` | covered |
| `/privacy` | GAP | `frontend/__tests__/ChargingTexts.test.jsx:69` | covered |
| `/producer/[id]` | `frontend/e2e/flows/12-axe-a11y.spec.ts:128` | `frontend/__tests__/EntityResolverErrorSeparation.test.jsx:71` | covered |
| `/producers/[category]/[region]` | GAP | `frontend/__tests__/RegionLandingPage.test.jsx:70` | covered |
| `/producers/[category]` | GAP | `frontend/__tests__/CategoryLandingPage.test.jsx:46` | covered |
| `/producers/diet/[dietSlug]` | GAP | `frontend/__tests__/DietLandingPage.test.jsx:100` | covered |
| `/producers/holiday/[holidaySlug]` | GAP | `frontend/__tests__/HolidayLandingPage.test.jsx:65` | covered |
| `/producers` | `frontend/e2e/flows/03-view-producer-detail.spec.ts:46` | `frontend/__tests__/EntityShareMetadata.test.js:59` | covered |
| `/producers/region/[region]` | GAP | `frontend/__tests__/CategoryLandingPage.test.jsx:49` | covered |
| `/producers/season` | GAP | `frontend/__tests__/SeasonHubPage.test.jsx:42` | covered |
| `/recommend` | `frontend/e2e/flows/88-focus-not-covered.spec.ts:210` | `frontend/__tests__/OwnBusinessRequest.test.jsx:9` | covered |
| `/register/organizer` | GAP | `frontend/__tests__/RegisterOrganizerMeta.test.js:18` | covered |
| `/register` | `frontend/e2e/flows/09-login-console-clean.spec.ts:147` | `frontend/__tests__/NoindexPageMetadata.test.js:44` | covered |
| `/register/producer` | `frontend/e2e/flows/10-producer-oauth-409.spec.ts:39` | `frontend/__tests__/RegisterProducerShareMeta.test.js:18` | covered |
| `/registration/[token]` | GAP | `frontend/__tests__/title-pattern.test.js:191` | covered |
| `/rescue/[offerId]` | GAP | `frontend/__tests__/RescueOfferCanonical.test.js:22` | covered |
| `/rescue` | `frontend/e2e/flows/93-bag-row-time.spec.ts:59` | `frontend/__tests__/HubMetadataNoindex.test.js:33` | covered |
| `/reset-password` | `frontend/e2e/flows/11-password-policy.spec.ts:151` | `frontend/__tests__/NoindexPageMetadata.test.js:45` | covered |
| `/settings` | `frontend/e2e/flows/11-password-policy.spec.ts:214` | `frontend/__tests__/AccountStateScreens.test.jsx:17` | covered |
| `/staff-invite/[token]` | GAP | GAP | GAP |
| `/staff-invite` | GAP | GAP | GAP |
| `/stories/[slug]` | GAP | `frontend/__tests__/EntityShareMetadata.test.js:47` | covered |
| `/terms/business` | GAP | `frontend/__tests__/BusinessTermsSplit.test.jsx:24` | covered |
| `/terms` | `frontend/e2e/flows/98-glide-gives-way.spec.ts:21` | `frontend/__tests__/BusinessTermsSplit.test.jsx:23` | covered |
| `/unsubscribe/cart-reminders` | GAP | GAP | GAP |
| `/unsubscribe/order-copies` | GAP | `frontend/__tests__/title-pattern.test.js:187` | covered |
| `/unsubscribe/owner` | GAP | GAP | GAP |
| `/unsubscribe/weekly` | GAP | `frontend/__tests__/title-pattern.test.js:188` | covered |
| `/v/[token]` | GAP | `frontend/__tests__/DraftPreviewLinkMetadata.test.js:33` | covered |
| `/verify-email` | GAP | `frontend/__tests__/NoindexPageMetadata.test.js:46` | covered |

### Dashboard

| Route | E2E (`goto`) | Unit (import) | Verdict |
|---|---|---|---|
| `/producer/dashboard/billing` | GAP | `frontend/__tests__/BillingReceiptDetails.test.jsx:31` | covered |
| `/producer/dashboard/edit` | `frontend/e2e/flows/73-owner-dashboard-sweep.spec.ts:90` | `frontend/__tests__/BadgeRequestLine.test.jsx:7` | covered |
| `/producer/dashboard/events/[id]/edit` | `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:374` | `frontend/__tests__/OwnerEditScreensLoad.test.jsx:10` | covered |
| `/producer/dashboard/events/new` | GAP | `frontend/__tests__/EventExperienceAddress.test.jsx:78` | covered |
| `/producer/dashboard/events` | `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:244` | `frontend/__tests__/FailedListIsNotEmpty.test.jsx:11` | covered |
| `/producer/dashboard/experiences/[id]/edit` | `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:381` | `frontend/__tests__/OwnerEditScreensLoad.test.jsx:11` | covered |
| `/producer/dashboard/experiences/new` | GAP | `frontend/__tests__/EventExperienceAddress.test.jsx:123` | covered |
| `/producer/dashboard/experiences` | `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts:330` | `frontend/__tests__/ExperienceSpotsLeft.test.jsx:34` | covered |
| `/producer/dashboard/followers` | GAP | `frontend/__tests__/DashboardInsightsFollowersShare.test.jsx:104` | covered |
| `/producer/dashboard/google-profile` | GAP | `frontend/__tests__/GoogleProfilePageBackLink.test.jsx:14` | covered |
| `/producer/dashboard/group-buys` | `frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts:387` | `frontend/__tests__/DashboardEmptyStateFormExclusive.test.jsx:65` | covered |
| `/producer/dashboard/insights` | `frontend/e2e/flows/manual/dashboard-shell.spec.ts:647` | `frontend/__tests__/DashboardInsightsFollowersCopy.test.jsx:24` | covered |
| `/producer/dashboard/offer` | `frontend/e2e/flows/manual/dashboard-offer-groupbuy.spec.ts:128` | `frontend/__tests__/DashboardOfferPage.test.jsx:12` | covered |
| `/producer/dashboard/orders/day` | `frontend/e2e/flows/102-printed-pages.spec.ts:187` | GAP | covered |
| `/producer/dashboard/orders/new` | `frontend/e2e/flows/61-delivery-days-owner.spec.ts:101` | GAP | covered |
| `/producer/dashboard/orders` | `frontend/e2e/flows/57-order-journey.spec.ts:61` | `frontend/__tests__/OrderRing.test.js:27` | covered |
| `/producer/dashboard/orders/practice` | GAP | GAP | GAP |
| `/producer/dashboard/orders/preview` | GAP | GAP | GAP |
| `/producer/dashboard` | `frontend/e2e/flows/19-publish-approve-visible.spec.ts:89` | `frontend/__tests__/Dashboard1025Banner.test.jsx:14` | covered |
| `/producer/dashboard/preview` | GAP | GAP | GAP |
| `/producer/dashboard/punch-card` | GAP | `frontend/__tests__/PunchCard.test.jsx:19` | covered |
| `/producer/dashboard/qr-card` | GAP | `frontend/__tests__/PrintKit.test.jsx:49` | covered |
| `/producer/dashboard/recipes/[id]/edit` | GAP | `frontend/__tests__/OwnerEditScreensLoad.test.jsx:12` | covered |
| `/producer/dashboard/recipes` | GAP | `frontend/__tests__/DashboardEmptyStateFormExclusive.test.jsx:66` | covered |
| `/producer/dashboard/rescue/counter-card` | GAP | `frontend/__tests__/RescueCounterCardBusinessName.test.jsx:20` | covered |
| `/producer/dashboard/rescue` | GAP | `frontend/__tests__/RescueDashboardBackLink.test.jsx:19` | covered |
| `/producer/dashboard/rescue/schedule` | GAP | `frontend/__tests__/RescuePagesStaticLocale.test.jsx:25` | covered |
| `/producer/dashboard/reviews` | GAP | `frontend/__tests__/DashboardReviewsPage.test.jsx:10` | covered |
| `/producer/dashboard/share` | `frontend/e2e/flows/manual/dashboard-vanity-share.spec.ts:101` | `frontend/__tests__/DashboardSharePlacement.test.jsx:16` | covered |
| `/producer/dashboard/tools` | `frontend/e2e/flows/98-owner-dashboard-in-english.spec.ts:64` | `frontend/__tests__/DashboardOfferPage.test.jsx:11` | covered |
| `/producer/dashboard/whats-new` | GAP | `frontend/__tests__/WhatsNew.test.jsx:53` | covered |

### Admin

| Route | E2E (`goto`) | Unit (import) | Verdict |
|---|---|---|---|
| `/admin/ai-visibility` | GAP | `frontend/__tests__/AdminAiVisibilityPage.test.jsx:12` | covered |
| `/admin/analytics` | GAP | `frontend/__tests__/AdminLiquidity.test.jsx:9` | covered |
| `/admin/audit-log` | GAP | `frontend/__tests__/AdminAuditLogPage.test.jsx:16` | covered |
| `/admin/billing` | GAP | `frontend/__tests__/AdminBillingPage.test.jsx:48` | covered |
| `/admin/category-requests` | GAP | `frontend/__tests__/AdminCategoryRequestsCount.test.jsx:8` | covered |
| `/admin/content` | `frontend/e2e/flows/manual/admin-users-reviews-categories.spec.ts:874` | `frontend/__tests__/AdminContentCategoryDelete.test.jsx:3` | covered |
| `/admin/copy` | GAP | GAP | GAP |
| `/admin/emails` | GAP | `frontend/__tests__/AdminEmailsPage.test.jsx:13` | covered |
| `/admin/experiences` | GAP | `frontend/__tests__/AdminDecisionOldList.test.jsx:7` | covered |
| `/admin/group-buys` | GAP | `frontend/__tests__/AdminGroupBuysTransitions.test.jsx:14` | covered |
| `/admin/help` | GAP | `frontend/__tests__/AdminHelp.test.jsx:7` | covered |
| `/admin/kashrut` | GAP | `frontend/__tests__/AdminKashrutCertReading.test.jsx:7` | covered |
| `/admin/name-change-requests` | GAP | `frontend/__tests__/AdminFailedLoads.test.jsx:13` | covered |
| `/admin/outreach` | `frontend/e2e/flows/37-outreach-prefill.spec.ts:335` | `frontend/__tests__/AdminOutreach.test.jsx:3` | covered |
| `/admin` | `frontend/e2e/flows/25-role-reachability.spec.ts:130` | `frontend/__tests__/AdminDashboardStats.test.jsx:3` | covered |
| `/admin/producers/[id]/edit` | `frontend/e2e/flows/46-owner-invite.spec.ts:323` | `frontend/__tests__/AdminClaimLink.test.jsx:20` | covered |
| `/admin/producers/new` | `frontend/e2e/flows/manual/admin-producer-form-licence.spec.ts:299` | `frontend/__tests__/FailedListIsNotEmpty.test.jsx:15` | covered |
| `/admin/producers` | `frontend/e2e/flows/33-admin-producers-tab.spec.ts:98` | `frontend/__tests__/AdminApproveSlugConfirm.test.jsx:6` | covered |
| `/admin/recipes` | `frontend/e2e/flows/20-admin-recipes-queue.spec.ts:45` | `frontend/__tests__/AdminDecisionOldList.test.jsx:8` | covered |
| `/admin/reports` | `frontend/e2e/flows/manual/admin-settings-licence-actions.spec.ts:589` | `frontend/__tests__/AdminDecisionOldList.test.jsx:9` | covered |
| `/admin/reviews` | `frontend/e2e/flows/manual/admin-users-reviews-categories.spec.ts:787` | `frontend/__tests__/AdminListsPaging.test.jsx:20` | covered |
| `/admin/settings` | `frontend/e2e/flows/30-admin-panel-tabs.spec.ts:143` | `frontend/__tests__/AdminLoadRetry.test.jsx:39` | covered |
| `/admin/social-posts` | GAP | `frontend/__tests__/AdminFailedLoads.test.jsx:15` | covered |
| `/admin/testimonials` | GAP | `frontend/__tests__/AdminListsPaging.test.jsx:15` | covered |
| `/admin/users` | `frontend/e2e/flows/manual/admin-settings-licence-actions.spec.ts:623` | `frontend/__tests__/AdminSaysWhatHappened.test.jsx:5` | covered |
| `/admin/videos` | GAP | `frontend/__tests__/AdminListsPaging.test.jsx:14` | covered |
| `/admin/whatsapp-failures` | GAP | `frontend/__tests__/AdminFailedLoads.test.jsx:11` | covered |

## State machines (`docs/audits/2026-11-implicit-state-machines.md`)

A site `file:line` is mapped to the route whose handler contains it (or reaches it within six helper hops in the same module); the row takes the WORST verdict of the routes it reaches. The audit's line numbers are as of 09/11 — where a file moved since, the row says so (see `ModuleMap.routes_for`).

| § | Transition / write | Site | Routes reached | Verdict | Note |
|---|---|---|---|---|---|
| 1 | ∅ → `draft` | auth.py:571, auth.py:781, producer_queries.py:662, admin.py:391 | `POST /auth/google`, `POST /auth/apple`, `DELETE /admin/producers/{producer_id}` | `tests/test_email_verified_creation_paths.py:112` | a DELETE handler for a non-delete transition — audit line may be off; nearest write handler — audit line may have drifted |
| 1 | `draft` → `pending` | producer_me_review.py:596 | `POST /producers/me/request-review`, `POST /producers/me/submit-for-review` | `tests/_test_api__p03.py:433` | — |
| 1 | `rejected` → `pending` | producer_me_review.py:506 | `POST /producers/me/request-review` | `tests/_test_api__p03.py:433` | — |
| 1 | `pending`/`rejected` → `approved` | admin_decisions.py:146, producer_approval.py:122 | `POST /admin/producers/{producer_id}/approve` | `tests/_test_api__p03.py:120` | — |
| 1 | `pending`/`approved` → `rejected` | admin_decisions.py:300 | `POST /admin/producers/{producer_id}/reject` | `tests/_test_producer_owner_invite__p03.py:116` | — |
| 1 | `approved` ⇄ `inactive` | admin.py:810 | — | GAP | — |
| 1 | `pending` → `pending` + feedback | — | `POST /admin/producers/{producer_id}/request-changes` | `tests/test_changes_requested_whatsapp.py:59` | — |
| 1 | any → any via admin PUT | admin.py:655 | — | GAP | — |
| 2 | ∅ → `open` | group_buys.py:396 | `DELETE /group-buys/{group_buy_id}/commit` | `tests/_test_group_buys_api__p01.py:197` | a DELETE handler for a non-delete transition — audit line may be off |
| 2 | `open` → `funded` | group_buys.py:295 | `POST /group-buys/{group_buy_id}/commit` | `tests/_test_group_buys_api__p01.py:191` | — |
| 2 | `funded` → `open` | group_buys.py:340 | `DELETE /group-buys/{group_buy_id}/commit` | `tests/_test_group_buys_api__p01.py:197` | nearest function — audit line may have drifted |
| 2 | `funded` → `open` | group_buy_delist.py:102 | — | weak `tests/test_english_group_buys.py:36` (names cancel_live_group_buys) | — |
| 2 | `open`/`funded` → `cancelled`, `funded` → `fulfilled` | group_buys.py:516 | `PATCH /admin/group-buys/{group_buy_id}/status` | `tests/_test_group_buys_api__p02.py:711` | — |
| 2 | `open`/`funded` → `cancelled` | group_buy_delist.py:61 | — | GAP | — |
| 2 | **any → any** | group_buys.py:563 | — | GAP | — |
| 3 | ∅ → `active` (offer) | rescue.py:422 | `POST /rescue/offers/{offer_id}/cancel` | `tests/test_english_rescue_bags.py:113` | — |
| 3 | `active` → `cancelled` (offer) | rescue.py:573 | `POST /rescue/orders/{order_id}/handed` | `tests/test_meh2680_rescue_my_orders.py:65` | — |
| 3 | ∅ → `reserved` (order) | rescue.py:285 | `POST /rescue/offers` | `tests/test_meh2679_rescue_utc_times.py:66` | — |
| 3 | `reserved` → `handed` | rescue.py:901 | `PUT /producers/me/rescue/typical-items` | `tests/test_meh2752_rescue_allergens.py:68` | — |
| 3 | `reserved` → `no_show` | rescue.py:939 | `PUT /producers/me/rescue/typical-items` | `tests/test_meh2752_rescue_allergens.py:68` | nearest function — audit line may have drifted |
| 3 | `reserved` → `cancelled` (buyer) | rescue.py:989 | `PUT /producers/me/rescue/locations/{location_id}/schedule` | `tests/test_meh3703_rescue_schedule.py:308` | — |
| 3 | `reserved` → `cancelled` (bulk, offer pulled) | rescue.py:581 | `POST /rescue/orders/{order_id}/handed` | `tests/test_meh2680_rescue_my_orders.py:65` | — |
| 4 | ∅ → `(pending, verdict, true)` | experiences.py:459 | — | GAP | — |
| 4 | content edit on `approved`/`rejected`/`changes_requested` → `(pending, fresh verdict, is_active unchanged)` | experiences.py:588, experiences.py:622 | — | GAP | — |
| 4 | `is_active` flip only | experiences.py:560, experiences.py:567 | — | GAP | — |
| 4 | → `approved` | admin_experiences.py:88 | `POST /admin/experiences/{experience_id}/approve` | `tests/_test_experiences__p01.py:797` | — |
| 4 | → `changes_requested` | admin_experiences.py:128 | `POST /admin/experiences/{experience_id}/request-changes` | `tests/_test_experiences__p01.py:853` | — |
| 4 | → `rejected` | admin_experiences.py:164 | `POST /admin/experiences/{experience_id}/reject` | `tests/_test_experiences__p01.py:826` | — |
| 5 | `(pending, published=False)` | producer_recipes.py:157 | `POST /producers/me/recipes` | `tests/test_meh1000_recipe_admin_notification.py:142` | — |
| 5 | `(pending, published=False)` — content edit unpublishes | producer_recipes.py:295 | `GET /producers/me/recipes/{recipe_id}` | weak `tests/test_meh997_e2e_journeys.py:727` (only error-path calls) | — |
| 5 | `(approved, published=True)` | admin_recipes.py:138 | `POST /admin/recipes/{recipe_id}/approve` | `tests/_test_meh2952_send_layer__p01.py:247` | — |
| 5 | `(needs_revision, published=False)` | admin_recipes.py:219 | `POST /admin/recipes/{recipe_id}/reject` | `tests/test_indexnow.py:547` | — |
| 5 | `(rejected, published=False)` | admin_recipes.py:254 | `POST /admin/recipes/{recipe_id}/reject` | `tests/test_indexnow.py:547` | nearest function — audit line may have drifted |
| 6 | create / upsert-edit | reviews.py:538 | `POST /producers/{producer_id}/reviews` | `tests/_test_api__p04.py:125` | — |
| 6 | edit via race branch | reviews.py:577 | `POST /producers/{producer_id}/reviews` | `tests/_test_api__p04.py:125` | — |
| 6 | hide | reviews.py:708 | `GET /producers/{producer_id}/reviews`, `POST /producers/{producer_id}/reviews` | `tests/_test_api__p04.py:100` | — |
| 6 | unhide | reviews.py:731 | `GET /producers/{producer_id}/reviews` | `tests/_test_api__p04.py:100` | — |
| 6 | delete (owner/admin) | reviews.py:581 | `POST /producers/{producer_id}/reviews` | `tests/_test_api__p04.py:125` | a delete transition reached no DELETE handler — audit line may be off; nearest function — audit line may have drifted |
| 6 | user account deletion (DB cascade) | user_deletion.py:112 | — | weak `tests/test_meh3180_unmarked_bags_groups.py:293` (names release_reserved_bags) | — |
| 7 | §7 — whole section | whatsapp_webhook.py:588 | `POST /webhook/whatsapp` | `tests/test_meh4432_order_destination_verify.py:72` | — |
| 8 | §8 — whole section | home_products.py:177, router_registry.py:100, router_registry.py:66, home_products.py:228 … | `GET /producers/me/recipes/{recipe_id}`, `PUT /admin/categories/{category_id}`, `PUT /admin/users/{user_id}/role` | weak `tests/test_meh997_e2e_journeys.py:727` (only error-path calls) | a delete transition reached no DELETE handler — audit line may be off; nearest function — audit line may have drifted |
| 9 | `registrations.status` | registrations.py:375, registrations.py:377, registrations.py:383, registrations.py:226 … | `POST /events/{event_id}/registrations`, `POST /experiences/{experience_id}/registrations`, `POST /registrations/{token}/cancel` | `tests/test_meh2109_customer_signups.py:209` | nearest function — audit line may have drifted |
| 9 | `events` | — | — | GAP | — |
| 9 | `users` | admin_extra.py:185, auth.py:627, auth.py:830, producer_claim.py:249 | `POST /admin/users/{user_id}/block`, `POST /auth/login`, `POST /auth/check-password`, `POST /admin/producers/{producer_id}/claim-link` | `tests/_test_api__p03.py:168` | nearest function — audit line may have drifted; nearest write handler — audit line may have drifted |
| 9 | not covered by the audit (time box) | admin_kashrut.py:210 | `POST /admin/kashrut/{request_id}/approve` | `tests/test_meh2518_kashrut_real_expiry.py:50` | — |

## Mandatory extra rows (§B.3)

A row is covered when one test function calls the listed route(s) and matches the row's condition (status in the call window, a word in the test). `weak` = only a grep hit, no route call.

| Kind | Row | Evidence | Note | Score |
|---|---|---|---|---|
| negative | wrong phone OTP code is refused | `tests/test_meh1176_otp_confirm_rate_limit.py:35` | — | 10 |
| negative | expired phone OTP code is refused | `tests/test_one_time_secrets.py:162` | — | 10 |
| negative | expired password-reset token is refused | `tests/_test_api__p05.py:726` | — | 11 |
| negative | expired email-verify token is refused | `tests/test_verify_email.py:57` | — | 9 |
| negative | double submit-for-review | `tests/test_meh2899_double_submit.py:184` | — | 9 |
| negative | double join (commit) on a group buy | `tests/_test_group_buys_api__p01.py:624` | — | 13 |
| negative | double reserve of a rescue bag | `tests/test_rescue.py:350` | — | 11 |
| negative | cancel a rescue reservation midway | `tests/test_english_rescue_bags.py:99` (via helper _reserve) | — | 11 |
| negative | cancel an event/experience registration midway | `tests/test_meh2763_registrations.py:375` | — | 10 |
| negative | a rejected business acting (business mutation → 403/409) | GAP | — | 11 |
| negative | rate limit 429 on login | `tests/test_meh2109_ratelimit_headers.py:74` | — | 9 |
| negative | rate limit 429 on phone OTP | `tests/test_meh1176_otp_confirm_rate_limit.py:35` | — | 10 |
| time | rescue: handover / no-show before the pickup window closed | `tests/test_rescue.py:419` | clock frozen | 11 |
| time | rescue: reserve inside the window, up to the cutoff | `tests/test_rescue.py:241` | clock frozen | 11 |
| time | rescue: reserve / list after the window or cutoff | `tests/test_rescue.py:625` | clock frozen | 3 |
| time | group buy: commit after the deadline passed | `tests/_test_group_buys_api__p01.py:607` | real clock | 13 |
| time | ended event / experience: registration refused | `tests/test_meh3288_signup_closes_at_start.py:117` | clock frozen | 10 |
| time | Friday / holiday mode | `tests/test_holiday_mode.py:17` | real clock | 5 |
| time | special hours on a date (clock frozen) | `tests/test_meh2264_special_hours_b.py:91` | clock frozen | 3 |
| time | the 24 h WhatsApp customer-service window | weak `tests/test_meh2122_otp_failure_visibility.py:66` (grep, no route call) | real clock | 10 |
| time | SLA ageing in the admin queue | `tests/test_admin_queue_sla_aging.py:332` | clock frozen | 5 |
| race | owner and admin move the same group buy (#4250) | `tests/_test_group_buys_api__p02.py:369` (via helper _patch) | sequential interleave only | 9 |
| race | «נמסר» vs cancel on one rescue order (#4249) | `tests/test_meh2738_rescue_business_cancel.py:116` | sequential interleave only | 12 |
| race | two customers take the last rescue bag | `tests/test_rescue.py:276` | sequential interleave only | 12 |
| race | the owner edits while the admin approves | `tests/test_meh2907_approve_vs_owner_edit.py:219` | concurrent threads | 8 |

## Risk score

Add up, for a route: its method and actor terms, then every other term that applies — the «Why» column of «Top gaps» names those (method and actor are in the row: «Route» and «Actor»).

| Term | Weight |
|---|---|
| method: POST / PUT / PATCH / DELETE | 3 |
| method: GET / HEAD | 1 |
| actor: admin or business | +2 |
| actor: registered user | +1 |
| anonymous mutation (public write) | +1 |
| DELETE | +1 |
| auth: path has auth / login / register / password / verify / otp / claim / token / reset | +3 |
| money-like mutation: `/group-buys/{id}/commit`, `/rescue/orders…` | +3 |
| sends email/WhatsApp: the handler (or a same-module helper) calls a name imported from a notification service module | +2 |
| object id in path: a non-admin mutation with an `{…}` segment (`/me/…/{id}` included; not `/users/me/favorites/…` or `/users/me/saved/…`) | +2 |
| site-wide settings: a mutation under `/admin/settings` | +3 |
| public visibility: approve / reject / publish / toggle-status / hide / unhide / verified / ambassador / story-card / request-changes / revoke, on a mutation | +2 |
| **privilege change**: a mutation on `/role`, `/block` or `/admin/users/…` — the highest single weight | +8 |
| no test calls the route and asserts its result (GAP) | +4 |
| only `weak` evidence (named, or no success asserted) | +2 |
| a gated route with no 401/403 test | +2 |

A §B.3 extra row: its primary route's terms above (the coverage terms excluded), plus race 3 / time 2 / negative 2, plus 4 if GAP or 2 if weak. The «business mutations» row uses 3 + 2.
