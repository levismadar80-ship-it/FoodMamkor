# Who may call each API path (generated)

> **Generated from the mounted app — do not edit the table by hand.**
> Regenerate: `UPDATE_ROUTE_ACCESS=1 pytest tests/test_meh4454_route_access_map.py`
> (MEH-4454). The test fails when this file and the app differ, so a route
> whose access changes shows up in the PR diff of this file.
>
> **Who may call** is read from every dependency of the route, at any depth:
> admin · verified business owner · business owner · role check · signed in ·
> anyone (sign-in optional) · anyone. A route anyone may call that writes
> (anything but GET) needs a reason in
> [`route-access-public.tsv`](./route-access-public.tsv); webhooks, MCP and
> e-mailed links carry their own check (a signature, a token) inside the
> handler, which this map cannot see.
>
> GETs are treated as reads. Known open GETs that do more, by hand:
> `GET /auth/verify-email` (marks the address verified; the e-mailed token is
> the credential) and `GET /internal/leads-sync` (a header secret checked in
> the handler; shown as "anyone" here).
>
> Not shown: whether a signed-in route also checks the row is the caller's
> (IDOR, `.claude/rules/security.md`). Rate limits come from slowapi's
> registry, the same source as `scripts/audit_public_endpoints.py`.

<!-- BEGIN GENERATED: tests/test_meh4454_route_access_map.py -->

| method | path | who may call | rate limit |
|---|---|---|---|
| GET | `/` | anyone | — |
| GET | `/.well-known/oauth-authorization-server` | anyone | 120 per 1 minute |
| GET | `/.well-known/oauth-protected-resource` | anyone | 120 per 1 minute |
| GET | `/.well-known/oauth-protected-resource/api/mcp/admin` | anyone | 120 per 1 minute |
| GET | `/.well-known/oauth-protected-resource/api/mcp/customer` | anyone | 120 per 1 minute |
| GET | `/.well-known/oauth-protected-resource/api/mcp/owner` | anyone | 120 per 1 minute |
| GET | `/admin/ai-visibility/runs` | admin | — |
| POST | `/admin/ai-visibility/runs` | admin | — |
| GET | `/admin/analytics` | admin | — |
| GET | `/admin/analytics/liquidity` | admin | — |
| GET | `/admin/approvals` | admin | 60 per 1 minute |
| GET | `/admin/audit-log` | admin | — |
| GET | `/admin/billing/accounts` | admin | 60 per 1 minute |
| POST | `/admin/billing/accounts/{producer_ref}/payments` | admin | 60 per 1 minute |
| GET | `/admin/billing/notices` | admin | 60 per 1 minute |
| GET | `/admin/billing/overview` | admin | 60 per 1 minute |
| POST | `/admin/billing/payments/{payment_id}/reverse` | admin | 60 per 1 minute |
| POST | `/admin/billing/reports/{report_id}/answer` | admin | 60 per 1 minute |
| GET | `/admin/billing/signals` | admin | 60 per 1 minute |
| GET | `/admin/billing/statements` | admin | 60 per 1 minute |
| POST | `/admin/billing/statements/{statement_id}/lower` | admin | 60 per 1 minute |
| GET | `/admin/categories` | admin | — |
| POST | `/admin/categories` | admin | — |
| DELETE | `/admin/categories/{category_id}` | admin | — |
| PUT | `/admin/categories/{category_id}` | admin | — |
| GET | `/admin/category-requests` | admin | 120 per 1 minute |
| PATCH | `/admin/category-requests/{request_id}` | admin | 60 per 1 minute |
| GET | `/admin/checklist-items` | admin | 60 per 1 minute |
| PUT | `/admin/checklist-items` | admin | 30 per 1 minute |
| GET | `/admin/dashboard` | admin | — |
| GET | `/admin/emails` | admin | — |
| POST | `/admin/emails/{log_id}/resend` | admin | 30 per 1 hour |
| PUT | `/admin/events/{event_id}` | admin | 120 per 1 hour |
| GET | `/admin/experiences` | admin | — |
| PUT | `/admin/experiences/{experience_id}` | admin | 120 per 1 hour |
| POST | `/admin/experiences/{experience_id}/approve` | admin | — |
| POST | `/admin/experiences/{experience_id}/reject` | admin | — |
| POST | `/admin/experiences/{experience_id}/request-changes` | admin | — |
| GET | `/admin/group-buys` | admin | — |
| POST | `/admin/group-buys/users/{user_id}/clear-block` | admin | 30 per 1 minute |
| PATCH | `/admin/group-buys/{group_buy_id}/status` | admin | — |
| GET | `/admin/holiday-campaigns` | admin | 60 per 1 minute |
| PUT | `/admin/holiday-campaigns/{holiday_key}` | admin | 30 per 1 minute |
| POST | `/admin/holiday-campaigns/{holiday_key}/cancel` | admin | 30 per 1 minute |
| POST | `/admin/holiday-campaigns/{holiday_key}/restore` | admin | 30 per 1 minute |
| GET | `/admin/kashrut` | admin | 60 per 1 minute |
| POST | `/admin/kashrut/expiry-reminders` | admin | 10 per 1 hour |
| POST | `/admin/kashrut/read-cert` | admin | 20 per 1 minute |
| POST | `/admin/kashrut/{request_id}/approve` | admin | 60 per 1 minute |
| POST | `/admin/kashrut/{request_id}/reject` | admin | — |
| POST | `/admin/kashrut/{request_id}/revoke` | admin | 60 per 1 minute |
| GET | `/admin/license-expiry-reminders` | admin | 60 per 1 minute |
| GET | `/admin/name-change-requests` | admin | 60 per 1 minute |
| PATCH | `/admin/name-change-requests/{request_id}` | admin | 60 per 1 minute |
| GET | `/admin/outreach` | admin | — |
| POST | `/admin/outreach` | admin | — |
| GET | `/admin/outreach/metrics/summary` | admin | — |
| DELETE | `/admin/outreach/{lead_id}` | admin | — |
| PATCH | `/admin/outreach/{lead_id}` | admin | — |
| POST | `/admin/outreach/{lead_id}/prefill-token` | admin | — |
| POST | `/admin/outreach/{lead_id}/thank-suggester` | admin | — |
| GET | `/admin/producers` | admin | — |
| POST | `/admin/producers` | admin | — |
| GET | `/admin/producers/pending` | admin | — |
| GET | `/admin/producers/rejection-presets` | admin | — |
| POST | `/admin/producers/{draft_id}/merge-owner` | admin | 30 per 1 hour |
| POST | `/admin/producers/{keep_id}/merge-owned` | admin | 30 per 1 hour |
| DELETE | `/admin/producers/{producer_id}` | admin | — |
| GET | `/admin/producers/{producer_id}` | admin | 60 per 1 minute |
| PUT | `/admin/producers/{producer_id}` | admin | — |
| POST | `/admin/producers/{producer_id}/ai-fill-image` | admin | 30 per 1 hour; 100 per 1 day |
| POST | `/admin/producers/{producer_id}/ai-fill/{form}` | admin | 60 per 1 hour |
| POST | `/admin/producers/{producer_id}/approve` | admin | — |
| POST | `/admin/producers/{producer_id}/billing/notice` | admin | 60 per 1 hour |
| GET | `/admin/producers/{producer_id}/catalog-platform` | admin | — |
| POST | `/admin/producers/{producer_id}/claim-link` | admin | 30 per 1 hour |
| POST | `/admin/producers/{producer_id}/detach-owner` | admin | 10 per 1 hour |
| GET | `/admin/producers/{producer_id}/events` | admin | — |
| POST | `/admin/producers/{producer_id}/events` | admin | 120 per 1 hour |
| GET | `/admin/producers/{producer_id}/experiences` | admin | — |
| POST | `/admin/producers/{producer_id}/experiences` | admin | 60 per 1 hour |
| GET | `/admin/producers/{producer_id}/faqs` | admin | — |
| DELETE | `/admin/producers/{producer_id}/faqs/{faq_id}` | admin | — |
| GET | `/admin/producers/{producer_id}/google-place-candidates` | admin | 30 per 1 minute |
| PUT | `/admin/producers/{producer_id}/google-place-id` | admin | 30 per 1 minute |
| POST | `/admin/producers/{producer_id}/grant-verified` | admin | — |
| GET | `/admin/producers/{producer_id}/identity-matches` | admin | 120 per 1 minute |
| POST | `/admin/producers/{producer_id}/kashrut` | admin | 60 per 1 minute |
| GET | `/admin/producers/{producer_id}/locations` | admin | — |
| POST | `/admin/producers/{producer_id}/locations` | admin | 120 per 1 hour |
| DELETE | `/admin/producers/{producer_id}/locations/{location_id}` | admin | 120 per 1 hour |
| PUT | `/admin/producers/{producer_id}/locations/{location_id}` | admin | 120 per 1 hour |
| GET | `/admin/producers/{producer_id}/order-settings` | admin | 60 per 1 minute |
| PUT | `/admin/producers/{producer_id}/order-settings/alcohol` | admin | 60 per 1 minute |
| GET | `/admin/producers/{producer_id}/orders-on-behalf` | admin | 60 per 1 minute |
| PUT | `/admin/producers/{producer_id}/orders-on-behalf` | admin | 60 per 1 hour |
| DELETE | `/admin/producers/{producer_id}/owner-invite` | admin | 30 per 1 hour |
| POST | `/admin/producers/{producer_id}/owner-invite` | admin | 10 per 1 hour |
| POST | `/admin/producers/{producer_id}/owner-invite/resend` | admin | 10 per 1 hour |
| POST | `/admin/producers/{producer_id}/page-fill/read` | admin | 60 per 1 hour |
| GET | `/admin/producers/{producer_id}/posts` | admin | — |
| DELETE | `/admin/producers/{producer_id}/posts/{post_id}` | admin | — |
| POST | `/admin/producers/{producer_id}/preview-link` | admin | 30 per 1 hour |
| POST | `/admin/producers/{producer_id}/product-description/suggest` | admin | 60 per 1 hour |
| GET | `/admin/producers/{producer_id}/product-drafts` | admin | — |
| POST | `/admin/producers/{producer_id}/product-drafts/approve` | admin | 60 per 1 hour |
| DELETE | `/admin/producers/{producer_id}/product-drafts/{product_id}` | admin | 250 per 1 hour |
| GET | `/admin/producers/{producer_id}/product-groups` | admin | — |
| PUT | `/admin/producers/{producer_id}/product-groups` | admin | 60 per 1 hour |
| PUT | `/admin/producers/{producer_id}/product-groups/assign` | admin | 120 per 1 hour |
| POST | `/admin/producers/{producer_id}/product-groups/suggest` | admin | 30 per 1 hour |
| POST | `/admin/producers/{producer_id}/product-import` | admin | 30 per 1 hour |
| PUT | `/admin/producers/{producer_id}/product-order` | admin | 120 per 1 hour |
| GET | `/admin/producers/{producer_id}/product-source-suggestions` | admin | — |
| POST | `/admin/producers/{producer_id}/products` | admin | 60 per 1 hour |
| DELETE | `/admin/producers/{producer_id}/products/{product_id}` | admin | 60 per 1 hour |
| PATCH | `/admin/producers/{producer_id}/products/{product_id}` | admin | 60 per 1 hour |
| PUT | `/admin/producers/{producer_id}/products/{product_id}/group` | admin | 120 per 1 hour |
| PUT | `/admin/producers/{producer_id}/products/{product_id}/hidden` | admin | 120 per 1 hour |
| PUT | `/admin/producers/{producer_id}/products/{product_id}/price` | admin | 120 per 1 hour |
| PUT | `/admin/producers/{producer_id}/products/{product_id}/source` | admin | 120 per 1 hour |
| POST | `/admin/producers/{producer_id}/publish-with-consent` | admin | 30 per 1 hour |
| POST | `/admin/producers/{producer_id}/reject` | admin | — |
| POST | `/admin/producers/{producer_id}/request-changes` | admin | — |
| GET | `/admin/producers/{producer_id}/review-checks` | admin | 60 per 1 minute |
| PUT | `/admin/producers/{producer_id}/review-checks` | admin | 60 per 1 minute |
| POST | `/admin/producers/{producer_id}/review-link` | admin | 30 per 1 hour |
| POST | `/admin/producers/{producer_id}/revoke-verified` | admin | — |
| PUT | `/admin/producers/{producer_id}/social-consent` | admin | 60 per 1 minute |
| POST | `/admin/producers/{producer_id}/story-card` | admin | — |
| PUT | `/admin/producers/{producer_id}/testimonials/{testimonial_id}` | admin | — |
| POST | `/admin/producers/{producer_id}/toggle-status` | admin | — |
| DELETE | `/admin/producers/{producer_id}/video` | admin | 60 per 1 minute |
| POST | `/admin/producers/{producer_id}/video/approve` | admin | 60 per 1 minute |
| POST | `/admin/producers/{producer_id}/video/reject` | admin | 60 per 1 minute |
| GET | `/admin/product-stamps` | admin | 60 per 1 minute |
| POST | `/admin/product-stamps/{product_id}/approve` | admin | 120 per 1 hour |
| POST | `/admin/product-stamps/{product_id}/reject` | admin | 120 per 1 hour |
| GET | `/admin/recipes` | admin | — |
| GET | `/admin/recipes/pending` | admin | — |
| POST | `/admin/recipes/{recipe_id}/approve` | admin | — |
| POST | `/admin/recipes/{recipe_id}/reject` | admin | — |
| POST | `/admin/recipes/{recipe_id}/request-changes` | admin | — |
| GET | `/admin/reports` | admin | — |
| POST | `/admin/reports/{report_id}/dismiss` | admin | — |
| POST | `/admin/reports/{report_id}/resolve` | admin | — |
| GET | `/admin/requests` | admin | 60 per 1 minute |
| POST | `/admin/requests/answered` | admin | 120 per 1 minute |
| GET | `/admin/rescue/metrics` | admin | 30 per 1 minute |
| POST | `/admin/rescue/users/{user_id}/clear-block` | admin | 30 per 1 minute |
| PUT | `/admin/review-photos/{photo_id}/hide` | admin | — |
| PUT | `/admin/review-photos/{photo_id}/unhide` | admin | — |
| GET | `/admin/reviews` | admin | — |
| PUT | `/admin/reviews/{review_id}/clear-reply` | admin | — |
| PUT | `/admin/reviews/{review_id}/hide` | admin | — |
| PUT | `/admin/reviews/{review_id}/unhide` | admin | — |
| POST | `/admin/seed-cities` | admin | — |
| GET | `/admin/settings` | admin | — |
| PUT | `/admin/settings` | admin | — |
| POST | `/admin/settings/test/{service}` | admin | — |
| GET | `/admin/settings/vacation` | admin | — |
| POST | `/admin/settings/vacation` | admin | — |
| GET | `/admin/social-posts` | admin | 60 per 1 minute |
| POST | `/admin/social-posts/{post_id}/approve` | admin | 60 per 1 minute |
| POST | `/admin/social-posts/{post_id}/outcome` | admin | 60 per 1 minute |
| GET | `/admin/stats` | admin | — |
| GET | `/admin/test-businesses` | admin | — |
| PUT | `/admin/test-businesses/{producer_id}` | admin | — |
| GET | `/admin/testimonials` | admin | — |
| GET | `/admin/users` | admin | — |
| DELETE | `/admin/users/{user_id}` | admin | — |
| POST | `/admin/users/{user_id}/block` | admin | — |
| GET | `/admin/users/{user_id}/block-impact` | admin | — |
| GET | `/admin/users/{user_id}/favorites` | admin | — |
| PUT | `/admin/users/{user_id}/role` | admin | — |
| GET | `/admin/videos/pending` | admin | 60 per 1 minute |
| GET | `/admin/whatsapp/blocked` | admin | — |
| GET | `/admin/whatsapp/failed` | admin | — |
| POST | `/auth/apple` | anyone | 10 per 1 minute |
| POST | `/auth/check-password` | anyone | 30 per 1 minute |
| POST | `/auth/forgot-password` | anyone | 5 per 15 minute; 10 per 15 minute |
| POST | `/auth/google` | anyone | 10 per 1 minute |
| POST | `/auth/google/code` | anyone | 10 per 1 minute |
| POST | `/auth/login` | anyone | 5 per 1 minute |
| POST | `/auth/logout` | anyone | 30 per 1 minute |
| POST | `/auth/logout-all-devices` | signed in | 5 per 1 hour |
| GET | `/auth/me` | signed in | 120 per 1 minute |
| POST | `/auth/me/delete` | signed in | 5 per 1 hour |
| POST | `/auth/owner-invite/accept` | anyone | 10 per 15 minute |
| POST | `/auth/owner-invite/accept-existing` | signed in | 10 per 15 minute |
| POST | `/auth/owner-invite/email-code` | anyone | 5 per 1 hour |
| POST | `/auth/owner-invite/email-code-existing` | signed in | 5 per 1 hour |
| POST | `/auth/owner-invite/open` | anyone | 30 per 1 minute |
| GET | `/auth/owner-invite/{token}` | anyone | 30 per 1 hour |
| GET | `/auth/owner-passkey` | business owner | — |
| POST | `/auth/owner-passkey/login/options` | anyone | 30 per 1 minute |
| POST | `/auth/owner-passkey/login/verify` | anyone | 10 per 1 minute |
| POST | `/auth/owner-passkey/register/options` | verified business owner | 10 per 1 minute |
| POST | `/auth/owner-passkey/register/verify` | verified business owner | 10 per 1 minute |
| POST | `/auth/owner-passkey/{passkey_id}/delete` | business owner | 10 per 1 minute |
| GET | `/auth/passkey` | admin | — |
| POST | `/auth/passkey/login/recovery` | anyone | 5 per 1 minute |
| POST | `/auth/passkey/login/verify` | anyone | 10 per 1 minute |
| POST | `/auth/passkey/recovery-codes` | admin | 5 per 1 minute |
| POST | `/auth/passkey/register/options` | admin | 10 per 1 minute |
| POST | `/auth/passkey/register/verify` | admin | 10 per 1 minute |
| POST | `/auth/passkey/step-up/options` | admin | 10 per 1 minute |
| POST | `/auth/passkey/{passkey_id}/delete` | admin | 10 per 1 minute |
| POST | `/auth/refresh` | anyone | 30 per 1 minute |
| POST | `/auth/register` | anyone | 5 per 15 minute; 10 per 1 hour |
| POST | `/auth/register/producer` | anyone (sign-in optional) | 5 per 15 minute; 10 per 1 hour |
| POST | `/auth/register/producer/oauth` | anyone | 10 per 1 minute |
| POST | `/auth/resend-verify` | signed in | 3 per 1 hour |
| POST | `/auth/reset-password` | anyone | 10 per 15 minute |
| POST | `/auth/reset-password/check` | anyone | 20 per 15 minute |
| GET | `/auth/verify-email` | anyone | 10 per 1 minute |
| POST | `/auth/verify-email` | anyone | 10 per 1 minute |
| POST | `/business-suggestions` | anyone (sign-in optional) | 5 per 1 hour |
| GET | `/calendar/orders/{token}.ics` | anyone | 60 per 1 minute |
| POST | `/cart-reminders/unsubscribe` | anyone | 20 per 1 hour |
| GET | `/cart-reminders/unsubscribe/one-click` | anyone | 60 per 1 hour |
| POST | `/cart-reminders/unsubscribe/one-click` | anyone | 300 per 1 hour |
| GET | `/categories` | anyone | 60 per 1 minute |
| POST | `/category-requests` | anyone (sign-in optional) | 5 per 1 hour |
| POST | `/chat` | anyone | 30 per 1 hour; 10 per 1 minute |
| POST | `/chat/owner` | business owner | 150 per 1 day; 120 per 1 hour; 20 per 1 minute |
| POST | `/chat/owner/confirm` | business owner | 120 per 1 hour; 20 per 1 minute |
| POST | `/chat/owner/product-photo` | business owner | 40 per 1 hour |
| GET | `/cities` | anyone | 60 per 1 minute |
| GET | `/cities/center` | anyone | 60 per 1 minute |
| POST | `/cities/match` | anyone | 30 per 1 minute |
| POST | `/contact` | anyone | 5 per 1 hour |
| POST | `/delivery-waitlist/host-confirm` | anyone | 10 per 1 minute |
| POST | `/delivery-waitlist/unsubscribe` | anyone | 10 per 1 minute |
| GET | `/events` | anyone (sign-in optional) | 120 per 1 minute |
| POST | `/events` | verified business owner | 30 per 1 hour |
| GET | `/events/calendar.ics` | anyone | 120 per 1 minute |
| GET | `/events/mine` | business owner | — |
| GET | `/events/upcoming` | anyone | 120 per 1 minute |
| DELETE | `/events/{event_id}` | signed in | 60 per 1 hour |
| GET | `/events/{event_id}` | anyone (sign-in optional) | 120 per 1 minute |
| PUT | `/events/{event_id}` | business owner | 60 per 1 hour |
| GET | `/events/{event_id}/registrations` | signed in | 30 per 1 minute |
| POST | `/events/{event_id}/registrations` | anyone | 3 per 1 hour; 10 per 1 day; 10 per 1 hour |
| GET | `/events/{event_id}/seller` | anyone | 20 per 1 minute |
| GET | `/experiences` | anyone | 120 per 1 minute |
| POST | `/experiences` | verified business owner | 10 per 1 hour |
| GET | `/experiences/count` | anyone | 120 per 1 minute |
| GET | `/experiences/mine` | signed in | — |
| POST | `/experiences/validate` | signed in | 30 per 1 hour |
| DELETE | `/experiences/{experience_id}` | signed in | 60 per 1 hour |
| GET | `/experiences/{experience_id}` | anyone (sign-in optional) | 120 per 1 minute |
| PUT | `/experiences/{experience_id}` | signed in | 60 per 1 hour |
| GET | `/experiences/{experience_id}/registrations` | signed in | 30 per 1 minute |
| POST | `/experiences/{experience_id}/registrations` | anyone | 3 per 1 hour; 10 per 1 day; 10 per 1 hour |
| GET | `/experiences/{experience_id}/seller` | anyone | 20 per 1 minute |
| GET | `/friday-mode` | anyone | 60 per 1 minute |
| GET | `/group-buys` | anyone | 120 per 1 minute |
| POST | `/group-buys` | verified business owner | 10 per 1 hour |
| GET | `/group-buys/counts` | anyone | 60 per 1 minute |
| GET | `/group-buys/{group_buy_id}` | anyone (sign-in optional) | 120 per 1 minute |
| DELETE | `/group-buys/{group_buy_id}/commit` | signed in | 20 per 1 minute |
| PATCH | `/group-buys/{group_buy_id}/commit` | signed in | 20 per 1 minute |
| POST | `/group-buys/{group_buy_id}/commit` | signed in | 20 per 1 minute |
| POST | `/group-buys/{group_buy_id}/commits/{commit_id}/handed` | signed in | 60 per 1 minute |
| POST | `/group-buys/{group_buy_id}/commits/{commit_id}/no-show` | signed in | 60 per 1 minute |
| GET | `/group-buys/{group_buy_id}/seller` | anyone | 20 per 1 minute |
| PATCH | `/group-buys/{group_buy_id}/settings` | signed in | 30 per 1 minute |
| PATCH | `/group-buys/{group_buy_id}/status` | signed in | 30 per 1 minute |
| DELETE | `/group-buys/{group_buy_id}/waitlist` | signed in | 20 per 1 minute |
| POST | `/group-buys/{group_buy_id}/waitlist` | signed in | 20 per 1 minute |
| GET | `/health` | anyone | — |
| GET | `/health/ai` | anyone | 10 per 1 minute |
| GET | `/health/email` | anyone | 10 per 1 minute |
| GET | `/health/liveness` | anyone | — |
| GET | `/health/places` | anyone | 10 per 1 minute |
| GET | `/health/readiness` | anyone | — |
| GET | `/health/whatsapp` | anyone | 10 per 1 minute |
| POST | `/holiday-hours/confirm` | anyone | 20 per 1 hour |
| GET | `/holiday-mode` | anyone | 60 per 1 minute |
| GET | `/internal/leads-sync` | anyone | 10 per 1 minute |
| GET | `/mcp` | anyone | 60 per 1 minute |
| POST | `/mcp` | anyone | 60 per 1 minute |
| GET | `/mcp/admin` | anyone | 60 per 1 minute |
| POST | `/mcp/admin` | anyone | 120 per 1 minute |
| GET | `/mcp/customer` | anyone | 60 per 1 minute |
| POST | `/mcp/customer` | anyone | 120 per 1 minute |
| GET | `/mcp/owner` | anyone | 60 per 1 minute |
| POST | `/mcp/owner` | anyone | 120 per 1 minute |
| POST | `/newsletter` | anyone | 5 per 1 day; 3 per 1 hour; 5 per 1 hour |
| POST | `/newsletter/confirm` | anyone | 20 per 1 hour |
| POST | `/newsletter/unsubscribe` | anyone | 20 per 1 hour |
| GET | `/newsletter/unsubscribe/one-click` | anyone | 60 per 1 hour |
| POST | `/newsletter/unsubscribe/one-click` | anyone | 300 per 1 hour |
| POST | `/oauth/authorize/approve` | signed in | 20 per 1 hour |
| POST | `/oauth/authorize/check` | anyone | 60 per 1 minute |
| POST | `/oauth/authorize/deny` | anyone | 60 per 1 hour |
| POST | `/oauth/authorize/passkey-options` | signed in | 10 per 1 minute |
| GET | `/oauth/connections` | signed in | 60 per 1 minute |
| DELETE | `/oauth/connections/{grant_id}` | signed in | 30 per 1 minute |
| PATCH | `/oauth/connections/{grant_id}` | signed in | 30 per 1 minute |
| POST | `/oauth/register` | anyone | 300 per 1 hour |
| POST | `/oauth/revoke` | anyone | 30 per 1 minute |
| POST | `/oauth/token` | anyone | 600 per 1 minute |
| GET | `/openapi-public.json` | anyone | 60 per 1 minute |
| GET | `/opportunities-tab` | anyone | 60 per 1 minute |
| POST | `/order-destinations/unsubscribe` | anyone | 20 per 1 hour |
| GET | `/order-destinations/unsubscribe/one-click` | anyone | 60 per 1 hour |
| POST | `/order-destinations/unsubscribe/one-click` | anyone | 300 per 1 hour |
| POST | `/order-destinations/verify` | anyone | 20 per 1 hour |
| GET | `/organizers` | anyone | 120 per 1 minute |
| GET | `/organizers/{slug}` | anyone | 120 per 1 minute |
| POST | `/owner-emails/unsubscribe` | anyone | 20 per 1 hour |
| GET | `/owner-emails/unsubscribe/one-click` | anyone | 60 per 1 hour |
| POST | `/owner-emails/unsubscribe/one-click` | anyone | 300 per 1 hour |
| POST | `/page-freshness/confirm` | anyone | 20 per 1 hour |
| GET | `/partner-stores` | anyone | 60 per 1 minute |
| POST | `/pricing/ai-fill` | anyone | 20 per 1 hour; 60 per 1 day; 300 per 1 day |
| POST | `/pricing/ai-fill-image` | anyone | 3 per 1 hour; 6 per 1 day; 40 per 1 day |
| POST | `/producer-access-request` | anyone (sign-in optional) | 10 per 1 day; 3 per 1 hour |
| POST | `/producer-claim` | signed in | 10 per 1 hour |
| POST | `/producer-claim/new-link-request` | anyone | 5 per 1 hour |
| POST | `/producer-claim/phone-code` | signed in | 3 per 10 minute |
| POST | `/producer-claim/preview` | anyone (sign-in optional) | 30 per 1 minute |
| POST | `/producer-identity-check` | anyone (sign-in optional) | 60 per 1 hour; 10 per 1 minute |
| GET | `/producer-name-check` | anyone | 30 per 1 minute |
| GET | `/producer-preview/{token}` | anyone | 60 per 1 minute |
| GET | `/producer-preview/{token}/events` | anyone | 60 per 1 minute |
| GET | `/producers` | anyone | 120 per 1 minute |
| GET | `/producers/by-slug/{slug}` | anyone | 120 per 1 minute |
| GET | `/producers/count` | anyone | 60 per 1 minute |
| GET | `/producers/holiday-order-by` | anyone | 120 per 1 minute |
| GET | `/producers/me` | business owner | — |
| PUT | `/producers/me` | business owner | 30 per 1 hour |
| POST | `/producers/me/ai-fill-image` | business owner | 20 per 1 day; 10 per 1 hour |
| POST | `/producers/me/ai-fill/{form}` | business owner | 10 per 1 hour; 20 per 1 day |
| GET | `/producers/me/alert-reach` | business owner | 120 per 1 minute |
| GET | `/producers/me/analytics` | business owner | — |
| POST | `/producers/me/answer` | business owner | 5 per 1 hour |
| POST | `/producers/me/availability-confirm` | business owner | 20 per 1 hour |
| POST | `/producers/me/availability-state` | business owner | 20 per 1 hour |
| GET | `/producers/me/billing/account` | business owner | 60 per 1 minute |
| POST | `/producers/me/billing/receipt-details` | verified business owner | 20 per 1 hour |
| GET | `/producers/me/billing/receipts` | business owner | 60 per 1 minute |
| GET | `/producers/me/billing/statements` | business owner | 60 per 1 minute |
| GET | `/producers/me/billing/statements/{statement_id}` | business owner | 60 per 1 minute |
| POST | `/producers/me/billing/statements/{statement_id}/reports` | verified business owner | 60 per 1 hour |
| GET | `/producers/me/billing/summary` | business owner | 60 per 1 minute |
| POST | `/producers/me/billing/track` | verified business owner | 20 per 1 hour |
| POST | `/producers/me/bio/generate` | business owner | 20 per 1 day; 5 per 1 hour |
| GET | `/producers/me/catalog-connections` | business owner | — |
| POST | `/producers/me/catalog-connections/csv` | business owner | 20 per 1 hour |
| POST | `/producers/me/catalog-connections/sheet` | business owner | 20 per 1 hour |
| DELETE | `/producers/me/catalog-connections/{connection_id}` | business owner | 30 per 1 hour |
| POST | `/producers/me/catalog-connections/{connection_id}/run` | business owner | 30 per 1 hour |
| GET | `/producers/me/dashboard` | business owner | — |
| PUT | `/producers/me/dismissed-hints` | business owner | 60 per 1 hour |
| POST | `/producers/me/faqs` | verified business owner | 30 per 1 hour |
| POST | `/producers/me/faqs/check` | verified business owner | 30 per 1 day; 20 per 1 hour |
| POST | `/producers/me/faqs/from-site` | verified business owner | 6 per 1 hour; 20 per 1 day |
| DELETE | `/producers/me/faqs/{faq_id}` | business owner | 60 per 1 hour |
| PUT | `/producers/me/faqs/{faq_id}` | verified business owner | 60 per 1 hour |
| POST | `/producers/me/faqs/{faq_id}/confirm` | verified business owner | 60 per 1 hour |
| GET | `/producers/me/google-profile` | business owner | — |
| PUT | `/producers/me/google-profile` | business owner | 10 per 1 hour |
| GET | `/producers/me/google-profile/candidates` | business owner | 10 per 1 hour |
| GET | `/producers/me/google-profile/check` | business owner | 10 per 1 hour |
| GET | `/producers/me/group-buys` | signed in | 120 per 1 minute |
| GET | `/producers/me/group-buys/{group_buy_id}/pickups` | signed in | 60 per 1 minute |
| GET | `/producers/me/holiday-hours` | business owner | — |
| POST | `/producers/me/holiday-hours` | business owner | 20 per 1 hour |
| PUT | `/producers/me/kashrut-none` | business owner | 30 per 1 hour |
| POST | `/producers/me/kashrut-request` | business owner | 10 per 1 hour |
| GET | `/producers/me/kashrut-requests` | business owner | 30 per 1 minute |
| GET | `/producers/me/locations` | business owner | — |
| POST | `/producers/me/locations` | business owner | 60 per 1 hour |
| DELETE | `/producers/me/locations/{location_id}` | business owner | 60 per 1 hour |
| PUT | `/producers/me/locations/{location_id}` | business owner | 60 per 1 hour |
| POST | `/producers/me/menu-import/publish` | business owner | 10 per 1 hour |
| POST | `/producers/me/menu-import/read` | business owner | 10 per 1 hour; 30 per 1 day |
| GET | `/producers/me/name-change-requests` | signed in | 60 per 1 minute |
| POST | `/producers/me/name-change-requests` | signed in | 5 per 1 hour |
| GET | `/producers/me/option-groups` | business owner | — |
| POST | `/producers/me/option-groups` | business owner | 60 per 1 hour |
| DELETE | `/producers/me/option-groups/{group_id}` | business owner | 60 per 1 hour |
| PUT | `/producers/me/option-groups/{group_id}` | business owner | 120 per 1 hour |
| PUT | `/producers/me/option-groups/{group_id}/options/{option_id}/stock` | business owner | 300 per 1 hour |
| PUT | `/producers/me/option-groups/{group_id}/products` | business owner | 120 per 1 hour |
| GET | `/producers/me/order-destinations` | business owner | 120 per 1 minute |
| POST | `/producers/me/order-destinations` | verified business owner | 10 per 1 day; 20 per 1 day |
| DELETE | `/producers/me/order-destinations/{destination_id}` | business owner | 60 per 1 hour |
| PATCH | `/producers/me/order-destinations/{destination_id}` | business owner | 60 per 1 hour |
| POST | `/producers/me/order-destinations/{destination_id}/sample` | verified business owner | 1 per 10 minute; 10 per 1 day |
| POST | `/producers/me/order-destinations/{destination_id}/send-code` | verified business owner | 10 per 1 day; 10 per 1 hour |
| GET | `/producers/me/order-menu/preview` | business owner | 60 per 1 minute |
| GET | `/producers/me/order-settings` | business owner | 120 per 1 minute |
| PUT | `/producers/me/order-settings` | business owner | 30 per 1 hour |
| GET | `/producers/me/order-windows` | business owner | 120 per 1 minute |
| PUT | `/producers/me/order-windows` | business owner | 30 per 1 hour |
| DELETE | `/producers/me/orders-calendar` | business owner | 10 per 1 hour |
| GET | `/producers/me/orders-calendar` | business owner | 60 per 1 minute |
| POST | `/producers/me/orders-calendar` | business owner | 10 per 1 hour |
| DELETE | `/producers/me/orders/handover-link` | business owner | 120 per 1 hour |
| GET | `/producers/me/orders/handover-link` | business owner | 60 per 1 minute |
| POST | `/producers/me/orders/handover-link` | business owner | 120 per 1 hour |
| GET | `/producers/me/orders/prep` | signed in | 120 per 1 minute |
| PUT | `/producers/me/orders/prep/done` | signed in | 240 per 1 minute |
| POST | `/producers/me/page-fill/read` | business owner | 20 per 1 day; 10 per 1 hour |
| GET | `/producers/me/posts` | business owner | 120 per 1 minute |
| POST | `/producers/me/posts` | verified business owner | 20 per 1 hour |
| DELETE | `/producers/me/posts/{post_id}` | business owner | 60 per 1 hour |
| POST | `/producers/me/product-description/suggest` | business owner | 30 per 1 day; 10 per 1 hour |
| GET | `/producers/me/product-groups` | business owner | — |
| PUT | `/producers/me/product-groups` | business owner | 60 per 1 hour |
| PUT | `/producers/me/product-groups/assign` | business owner | 120 per 1 hour |
| POST | `/producers/me/product-groups/suggest` | business owner | 10 per 1 day; 10 per 1 hour |
| PUT | `/producers/me/product-order` | business owner | 120 per 1 hour |
| GET | `/producers/me/product-orders` | signed in | 120 per 1 minute |
| GET | `/producers/me/product-orders/board` | signed in | 60 per 1 minute |
| POST | `/producers/me/product-orders/bulk` | signed in | 240 per 1 hour |
| GET | `/producers/me/product-orders/customer-messages` | business owner | 30 per 1 minute |
| GET | `/producers/me/product-orders/customers` | business owner | 30 per 1 minute |
| PUT | `/producers/me/product-orders/customers/note` | business owner | 240 per 1 hour |
| GET | `/producers/me/product-orders/export` | business owner | 10 per 1 minute |
| POST | `/producers/me/product-orders/manual` | signed in | 60 per 1 hour |
| POST | `/producers/me/product-orders/manual/quote` | signed in | 120 per 1 minute |
| GET | `/producers/me/product-orders/month` | business owner | 30 per 1 minute |
| POST | `/producers/me/product-orders/practice` | business owner | 120 per 1 hour |
| POST | `/producers/me/product-orders/practice/quote` | business owner | 120 per 1 minute |
| POST | `/producers/me/product-orders/seen` | signed in | 60 per 1 minute |
| POST | `/producers/me/product-orders/sold-out` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/cancel` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/change-request/answer` | signed in | 120 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/confirm` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/decline` | signed in | 240 per 1 hour |
| GET | `/producers/me/product-orders/{order_id}/free-delivery` | signed in | 120 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/handed` | signed in | 240 per 1 hour |
| GET | `/producers/me/product-orders/{order_id}/history` | signed in | 120 per 1 minute |
| POST | `/producers/me/product-orders/{order_id}/late` | signed in | 120 per 1 hour |
| PUT | `/producers/me/product-orders/{order_id}/lines` | signed in | 120 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/no-show` | signed in | 240 per 1 hour |
| PUT | `/producers/me/product-orders/{order_id}/owner-note` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/paid` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/payments` | signed in | 240 per 1 hour |
| DELETE | `/producers/me/product-orders/{order_id}/payments/{payment_id}` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/propose-change` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/punch-gift` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/ready` | signed in | 240 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/repeat/stop` | signed in | 240 per 1 hour |
| PUT | `/producers/me/product-orders/{order_id}/tracking` | signed in | 120 per 1 hour |
| POST | `/producers/me/product-orders/{order_id}/undo-no-show` | signed in | 240 per 1 hour |
| PUT | `/producers/me/product-prices` | business owner | 60 per 1 hour |
| POST | `/producers/me/product-prices/preview` | business owner | 120 per 1 hour |
| GET | `/producers/me/products` | business owner | — |
| POST | `/producers/me/products` | business owner | 60 per 1 hour |
| GET | `/producers/me/products/ordering` | business owner | 120 per 1 minute |
| PATCH | `/producers/me/products/ordering` | business owner | 60 per 1 hour |
| DELETE | `/producers/me/products/{product_id}` | business owner | 60 per 1 hour |
| PUT | `/producers/me/products/{product_id}` | business owner | 60 per 1 hour |
| PUT | `/producers/me/products/{product_id}/group` | business owner | 120 per 1 hour |
| DELETE | `/producers/me/products/{product_id}/multi-buy` | business owner | 60 per 1 hour |
| PUT | `/producers/me/products/{product_id}/multi-buy` | business owner | 60 per 1 hour |
| PUT | `/producers/me/products/{product_id}/ordering` | business owner | 120 per 1 hour |
| DELETE | `/producers/me/products/{product_id}/quantity-discounts` | business owner | 60 per 1 hour |
| PUT | `/producers/me/products/{product_id}/quantity-discounts` | business owner | 60 per 1 hour |
| DELETE | `/producers/me/products/{product_id}/sale` | business owner | 60 per 1 hour |
| PUT | `/producers/me/products/{product_id}/sale` | business owner | 60 per 1 hour |
| GET | `/producers/me/punch-card` | business owner | 120 per 1 minute |
| PUT | `/producers/me/punch-card` | business owner | 30 per 1 hour |
| DELETE | `/producers/me/push-subscription` | signed in | 30 per 1 hour |
| GET | `/producers/me/push-subscription` | signed in | — |
| POST | `/producers/me/push-subscription` | signed in | 30 per 1 hour |
| POST | `/producers/me/push-subscription/sign-out` | anyone | 30 per 1 hour |
| POST | `/producers/me/push-subscription/test` | signed in | 5 per 1 hour |
| GET | `/producers/me/recipes` | business owner | — |
| POST | `/producers/me/recipes` | verified business owner | 10 per 1 hour |
| DELETE | `/producers/me/recipes/{recipe_id}` | business owner | 60 per 1 hour |
| GET | `/producers/me/recipes/{recipe_id}` | business owner | — |
| PATCH | `/producers/me/recipes/{recipe_id}` | business owner | 10 per 1 hour |
| POST | `/producers/me/request-review` | business owner | 3 per 1 hour |
| GET | `/producers/me/rescue/history` | business owner | 60 per 1 minute |
| DELETE | `/producers/me/rescue/locations/{location_id}/schedule` | business owner | 30 per 1 minute |
| PUT | `/producers/me/rescue/locations/{location_id}/schedule` | verified business owner | 30 per 1 minute |
| DELETE | `/producers/me/rescue/locations/{location_id}/schedule/skips/{day}` | verified business owner | 30 per 1 minute |
| PUT | `/producers/me/rescue/locations/{location_id}/schedule/skips/{day}` | business owner | 30 per 1 minute |
| GET | `/producers/me/rescue/offers` | business owner | 120 per 1 minute |
| PUT | `/producers/me/rescue/offers/{offer_id}/donated` | business owner | 60 per 1 minute |
| GET | `/producers/me/rescue/orders` | signed in | 120 per 1 minute |
| GET | `/producers/me/rescue/pilot-locations` | business owner | 60 per 1 minute |
| GET | `/producers/me/rescue/ratings` | business owner | 60 per 1 minute |
| GET | `/producers/me/rescue/schedules` | business owner | 60 per 1 minute |
| PUT | `/producers/me/rescue/schedules/skip-range` | business owner | 30 per 1 minute |
| GET | `/producers/me/rescue/typical-items` | business owner | 60 per 1 minute |
| PUT | `/producers/me/rescue/typical-items` | business owner | 30 per 1 minute |
| GET | `/producers/me/review-link` | business owner | 30 per 1 minute |
| GET | `/producers/me/social-consent` | business owner | 60 per 1 minute |
| PUT | `/producers/me/social-consent` | business owner | 10 per 1 minute |
| GET | `/producers/me/staff` | business owner | 60 per 1 minute |
| POST | `/producers/me/staff` | verified business owner | 10 per 1 hour |
| DELETE | `/producers/me/staff/{staff_id}` | business owner | 30 per 1 hour |
| PATCH | `/producers/me/staff/{staff_id}` | business owner | 60 per 1 hour |
| POST | `/producers/me/submit-for-review` | business owner | 5 per 1 hour |
| GET | `/producers/me/testimonials` | business owner | — |
| POST | `/producers/me/testimonials` | business owner | 30 per 1 hour |
| DELETE | `/producers/me/testimonials/{testimonial_id}` | business owner | 60 per 1 hour |
| POST | `/producers/me/verify-phone` | business owner | 3 per 10 minute |
| POST | `/producers/me/verify-phone/confirm` | business owner | 3 per 1 minute |
| DELETE | `/producers/me/video` | business owner | 10 per 1 minute |
| GET | `/producers/me/video` | business owner | 60 per 1 minute |
| PUT | `/producers/me/video` | business owner | 10 per 1 minute |
| GET | `/producers/me/weekly-summary` | business owner | 120 per 1 minute |
| PATCH | `/producers/me/weekly-summary` | business owner | 30 per 1 hour |
| POST | `/producers/me/writing-help` | business owner | 30 per 1 day; 20 per 1 hour |
| GET | `/producers/random` | anyone | 60 per 1 minute |
| POST | `/producers/search-impressions` | anyone | 30 per 1 minute |
| GET | `/producers/{producer_id}` | anyone (sign-in optional) | 120 per 1 minute |
| POST | `/producers/{producer_id}/contact-click` | anyone | 10 per 1 minute |
| POST | `/producers/{producer_id}/delivery-waitlist` | anyone (sign-in optional) | 10 per 1 minute; 30 per 1 hour |
| GET | `/producers/{producer_id}/google-rating` | anyone | 60 per 1 minute |
| POST | `/producers/{producer_id}/item-click` | anyone (sign-in optional) | 20 per 1 minute |
| GET | `/producers/{producer_id}/kashrut-cert/{badge_code}` | anyone | 30 per 1 minute |
| GET | `/producers/{producer_id}/order-menu` | anyone (sign-in optional) | 60 per 1 minute |
| POST | `/producers/{producer_id}/ownership-request` | anyone (sign-in optional) | 10 per 1 day; 3 per 1 hour |
| POST | `/producers/{producer_id}/ownership-request/code` | anyone (sign-in optional) | 10 per 15 minute |
| POST | `/producers/{producer_id}/report` | anyone (sign-in optional) | 5 per 1 hour; 10 per 1 day |
| GET | `/producers/{producer_id}/restock-requests/mine` | signed in | 120 per 1 minute |
| GET | `/producers/{producer_id}/reviews` | anyone (sign-in optional) | 60 per 1 minute |
| POST | `/producers/{producer_id}/reviews` | signed in | 20 per 1 day |
| GET | `/producers/{producer_id}/seller` | anyone (sign-in optional) | 20 per 1 minute |
| DELETE | `/producers/{producer_id}/slot-alert` | signed in | 30 per 1 hour |
| PUT | `/producers/{producer_id}/slot-alert` | signed in | 30 per 1 hour |
| GET | `/producers/{producer_id}/slot-alerts/mine` | signed in | 120 per 1 minute |
| POST | `/producers/{producer_id}/view` | anyone | 60 per 1 minute |
| POST | `/producers/{producer_id}/whatsapp-click` | anyone | 10 per 1 minute |
| GET | `/producers/{slug}/recipes` | anyone | 120 per 1 minute |
| GET | `/producers/{slug}/recipes/{recipe_id}` | anyone | 120 per 1 minute |
| POST | `/product-orders` | anyone (sign-in optional) | 20 per 1 hour |
| POST | `/product-orders/custom` | anyone (sign-in optional) | 20 per 1 hour |
| POST | `/product-orders/handover-list` | anyone | 60 per 1 minute |
| POST | `/product-orders/phone-code` | anyone (sign-in optional) | 5 per 1 hour |
| POST | `/product-orders/phone-known` | anyone (sign-in optional) | 60 per 1 minute |
| POST | `/product-orders/quote` | anyone (sign-in optional) | 60 per 1 minute |
| POST | `/product-orders/status` | anyone (sign-in optional) | 60 per 1 minute |
| POST | `/product-orders/status/accept-change` | anyone (sign-in optional) | 30 per 1 hour |
| POST | `/product-orders/status/ask-change` | anyone (sign-in optional) | 30 per 1 hour |
| POST | `/product-orders/status/cancel` | anyone (sign-in optional) | 30 per 1 hour |
| POST | `/product-orders/status/change-options` | anyone (sign-in optional) | 60 per 1 hour |
| POST | `/product-orders/status/repeat/stop` | anyone (sign-in optional) | 30 per 1 hour |
| POST | `/product-orders/status/report` | anyone (sign-in optional) | 30 per 1 hour |
| POST | `/product-orders/status/thank` | anyone (sign-in optional) | 30 per 1 hour |
| PUT | `/products/{product_id}/option-groups` | signed in | 120 per 1 hour |
| DELETE | `/products/{product_id}/restock-request` | signed in | 30 per 1 hour |
| PUT | `/products/{product_id}/restock-request` | signed in | 30 per 1 hour |
| PUT | `/products/{product_id}/variants` | signed in | 60 per 1 hour |
| GET | `/push-vapid-key` | anyone | — |
| GET | `/recipes/in-season` | anyone | 120 per 1 minute |
| GET | `/recipes/public` | anyone | 120 per 1 minute |
| POST | `/register/producer/import/read` | anyone | 8 per 1 hour; 12 per 1 day |
| POST | `/register/producer/import/scan` | anyone | 6 per 1 hour; 20 per 1 day |
| GET | `/register/producer/prefill/{token}` | anyone | 30 per 1 hour |
| PATCH | `/registrations/{registration_id}/attendance` | signed in | 60 per 1 minute |
| GET | `/registrations/{token}` | anyone | 30 per 1 minute |
| POST | `/registrations/{token}/cancel` | anyone | 10 per 1 minute |
| POST | `/reports/producer-info` | anyone | 5 per 1 day |
| POST | `/reports/review` | anyone (sign-in optional) | 5 per 1 day |
| POST | `/reports/{kind}/{item_id}` | signed in | 5 per 1 hour |
| GET | `/rescue/offers` | anyone | 120 per 1 minute |
| POST | `/rescue/offers` | verified business owner | 20 per 1 minute |
| GET | `/rescue/offers/{offer_id}` | anyone | 120 per 1 minute |
| POST | `/rescue/offers/{offer_id}/cancel` | signed in | 20 per 1 minute |
| GET | `/rescue/offers/{offer_id}/seller` | anyone | 20 per 1 minute |
| POST | `/rescue/orders` | signed in | 20 per 1 minute |
| GET | `/rescue/orders/history` | signed in | 120 per 1 minute |
| GET | `/rescue/orders/mine` | signed in | 120 per 1 minute |
| POST | `/rescue/orders/{order_id}/cancel` | signed in | 20 per 1 minute |
| POST | `/rescue/orders/{order_id}/handed` | signed in | 60 per 1 minute |
| POST | `/rescue/orders/{order_id}/no-show` | signed in | 60 per 1 minute |
| POST | `/rescue/orders/{order_id}/paid` | signed in | 60 per 1 minute |
| POST | `/rescue/orders/{order_id}/review` | signed in | 20 per 1 day |
| GET | `/reviews` | anyone (sign-in optional) | 60 per 1 minute |
| DELETE | `/reviews/{review_id}` | signed in | 30 per 1 hour |
| PUT | `/reviews/{review_id}/reply` | signed in | 30 per 1 hour |
| POST | `/reviews/{review_id}/reply/suggest` | signed in | 10 per 1 hour; 30 per 1 day |
| GET | `/search` | anyone | 60 per 1 minute |
| GET | `/search/card-products` | anyone | 60 per 1 minute |
| POST | `/search/miss` | anyone | 20 per 1 minute |
| GET | `/search/products` | anyone | 60 per 1 minute |
| GET | `/shared-favorites/{token}` | anyone | 300 per 1 minute |
| POST | `/staff-invites/accept` | signed in | 10 per 1 hour |
| POST | `/staff-invites/preview` | anyone | 30 per 1 hour |
| GET | `/stats` | anyone | 60 per 1 minute |
| POST | `/upload/avatar` | signed in | 10 per 1 hour |
| POST | `/upload/image` | signed in | 200 per 1 hour; 40 per 1 hour |
| POST | `/upload/kashrut-cert` | signed in | 10 per 1 hour |
| POST | `/upload/owner-photo` | signed in | 10 per 1 hour |
| POST | `/upload/owner-photo/{producer_id}` | admin | 30 per 1 hour |
| POST | `/upload/person-photo/consent` | admin | 30 per 1 hour |
| POST | `/upload/person-photo/orders` | signed in | 30 per 1 hour |
| POST | `/upload/product-image/{product_id}` | admin | 60 per 1 hour |
| POST | `/upload/request-photo` | anyone | 10 per 1 hour |
| POST | `/upload/review-photo` | signed in | 15 per 1 hour |
| PATCH | `/users/me` | signed in | 10 per 1 hour |
| DELETE | `/users/me/cart-reminder` | signed in | 30 per 1 hour |
| GET | `/users/me/cart-reminder` | signed in | 120 per 1 minute |
| PUT | `/users/me/cart-reminder` | signed in | 30 per 1 hour |
| GET | `/users/me/email-status` | signed in | 60 per 1 minute |
| GET | `/users/me/favorites` | signed in | — |
| DELETE | `/users/me/favorites-share` | signed in | 20 per 1 hour |
| GET | `/users/me/favorites-share` | signed in | 60 per 1 minute |
| POST | `/users/me/favorites-share` | signed in | 20 per 1 hour |
| DELETE | `/users/me/favorites/{producer_id}` | signed in | 60 per 1 minute |
| POST | `/users/me/favorites/{producer_id}` | signed in | 60 per 1 minute |
| GET | `/users/me/favorites/{producer_id}/alerts` | signed in | — |
| PUT | `/users/me/favorites/{producer_id}/alerts` | signed in | 60 per 1 minute |
| GET | `/users/me/group-buys` | signed in | 60 per 1 minute |
| PUT | `/users/me/locale` | signed in | 30 per 1 hour |
| GET | `/users/me/orders/any` | signed in | 60 per 1 minute |
| PATCH | `/users/me/password` | signed in | 5 per 1 hour |
| GET | `/users/me/product-orders` | signed in | 60 per 1 minute |
| GET | `/users/me/saved` | signed in | — |
| DELETE | `/users/me/saved-carts/{producer_id}` | signed in | 240 per 1 hour |
| PUT | `/users/me/saved-carts/{producer_id}` | signed in | 240 per 1 hour |
| GET | `/users/me/saved/ids` | signed in | — |
| DELETE | `/users/me/saved/{item_type}/{item_id}` | signed in | 60 per 1 minute |
| POST | `/users/me/saved/{item_type}/{item_id}` | signed in | 60 per 1 minute |
| DELETE | `/users/me/staff-membership` | signed in | 10 per 1 hour |
| POST | `/users/me/verify-phone` | signed in | 3 per 10 minute |
| POST | `/users/me/verify-phone/confirm` | signed in | 5 per 1 minute |
| POST | `/webhook/resend` | anyone | 300 per 1 minute |
| GET | `/webhook/whatsapp` | anyone | 60 per 1 minute |
| POST | `/webhook/whatsapp` | anyone | 300 per 1 minute |
| POST | `/weekly-summary/unsubscribe` | anyone | 20 per 1 hour |
| GET | `/weekly-summary/unsubscribe/one-click` | anyone | 60 per 1 hour |
| POST | `/weekly-summary/unsubscribe/one-click` | anyone | 300 per 1 hour |

<!-- END GENERATED -->
