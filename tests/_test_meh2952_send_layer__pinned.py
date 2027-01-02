"""Every place in the server that sends a message, and where its test flag comes from.

The table `tests/test_meh2952_send_layer.py` compares with the code. Taken out of
`_test_meh2952_send_layer__common.py`, which had passed 1,500 lines. Not
collected by pytest (no `test_` prefix).
"""

from __future__ import annotations

BUS, OWN, CON, AUTH, NONE = "business", "owner", "consumer", "auth", "none"

# (file, enclosing function, callee) → (count, group, where test_cause comes from)
PINNED: dict[tuple[str, str, str], tuple[int, str, str]] = {
    # --- admin.py: business moderation (owner mail + admin WhatsApp ping) ---
    # MEH-3535: queued inside _persist_approval's before_commit.
    (
        "routers/admin_decisions.py",
        "_queue_approved_email",
        "_send_notification_email",
    ): (
        1,
        OWN,
        "producer.is_test or owner.is_test (test_cause)",
    ),
    ("routers/admin_decisions.py", "reject_producer", "_send_notification_email"): (
        1,
        OWN,
        "p_test",
    ),
    (
        "routers/admin_decisions.py",
        "request_producer_changes",
        "_send_notification_email",
    ): (
        1,
        OWN,
        "p_test",
    ),
    ("routers/admin_decisions.py", "_send_notification_email", "enqueue_email"): (
        1,
        OWN,
        "wrapper param (MEH-3535: queued, sent by the outbox)",
    ),
    # MEH-3589: no admin WhatsApp echo of her own decisions (email only).
    # --- other routers ---
    # MEH-4259: the owner WhatsApp when her emails bounce. note_failure
    # returns None for a test business or a test owner, so tell_owner never
    # runs for one.
    ("services/email_failure_digest.py", "tell_owner", "send_template"): (
        1,
        OWN,
        "OwnerToTell.test_cause (note_failure; always False today, since note_failure returns None for a test business or owner first)",
    ),
    # MEH-3962: the owner's «tomorrow's orders» email, queued per business.
    ("services/owner_tomorrow_email.py", "send_tomorrow_emails", "enqueue_email"): (
        1,
        OWN,
        "owner.is_test (test_cause)",
    ),
    ("services/order_mark_reminder.py", "_remind", "enqueue_email"): (
        1,
        OWN,
        "owner.is_test or producer.is_test (both refused before the queue)",
    ),
    ("routers/admin_kashrut.py", "kashrut_expiry_reminders", "send_template"): (
        1,
        OWN,
        "producer.is_test",
    ),
    ("routers/admin_outreach.py", "thank_suggester", "send_email"): (
        1,
        NONE,
        "thanks a visitor who suggested a lead — no business row yet",
    ),
    ("services/alert_sends.py", "_send_whatsapp_alert", "send_template"): (
        1,
        CON,
        "wrapper param ← fire_alerts: alert.user.is_test or producer.is_test",
    ),
    ("services/alert_sends.py", "stop_from_tap", "send_text"): (
        1,
        CON,
        "alert.user.is_test or producer.is_test",
    ),
    ("services/alert_sends.py", "resume_from_tap", "send_text"): (
        1,
        CON,
        "alert.user.is_test or producer.is_test",
    ),
    ("services/alert_reply.py", "point_to_business", "send_text"): (
        1,
        CON,
        "producer.is_test",
    ),
    ("routers/marketing.py", "_send_newsletter_welcome", "send_email"): (
        1,
        NONE,
        "newsletter sign-up — no business or account",
    ),
    ("routers/marketing.py", "_send_newsletter_confirm", "send_email"): (
        1,
        NONE,
        "newsletter double opt-in confirm link (MEH-3300) — no business or account",
    ),
    ("services/holiday_campaigns.py", "_send_one", "send_email_result"): (
        1,
        NONE,
        "holiday campaign to newsletter subscribers (MEH-4210) — no business or account",
    ),
    ("services/cart_reminder.py", "_send", "send_email_result"): (
        1,
        CON,
        "user.is_test or producer.is_test (Refs MEH-4069, the cart reminder)",
    ),
    ("routers/marketing.py", "_send_contact_email", "send_email"): (
        1,
        NONE,
        "public contact form",
    ),
    # --- MEH-3535: the email outbox ---
    ("services/signup_writes.py", "sign_up_for_event", "_queue_mail"): (
        2,
        CON,
        "producer.is_test (visitor + owner emails)",
    ),
    ("services/signup_writes.py", "_queue_experience_visitor_mail", "_queue_mail"): (
        1,
        CON,
        "host_test_cause(host) (visitor email)",
    ),
    ("services/signup_writes.py", "_queue_host_mail", "_queue_mail"): (
        1,
        CON,
        "host_test_cause(host) (owner email)",
    ),
    ("services/signup_writes.py", "_queue_mail", "enqueue_email"): (
        1,
        CON,
        "wrapper param",
    ),
    ("services/registration_repeat.py", "send_personal_link", "enqueue_email"): (
        1,
        CON,
        "is_test_item(item)",
    ),
    ("services/registration_repeat.py", "tell_already_signed_up", "enqueue_email"): (
        1,
        CON,
        "is_test_item(item)",
    ),
    # --- MEH-4019: a workshop «בתיאום מראש» ---
    ("services/experience_interest.py", "sign_up", "enqueue_email"): (
        1,
        CON,
        "host_test_cause(host) (owner \"מתעניין חדש\")",
    ),
    ("services/experience_interest.py", "notify_date_opened", "enqueue_email"): (
        1,
        CON,
        "host_test_cause(host) (each interested visitor \"נפתח מועד\")",
    ),
    ("services/email_outbox.py", "_handle", "send_email_result"): (
        1,
        NONE,
        "a row caused by a test row is never queued (enqueue_email, MEH-2952)",
    ),
    ("services/email.py", "send_email", "enqueue_email"): (
        1,
        NONE,
        "emails_owed_in (MEH-4467): send_email has already returned on test_cause",
    ),
    ("services/email_quota_wait.py", "keep_for_later", "enqueue_email"): (
        1,
        NONE,
        "send_email drops a test row's email before the quota can refuse it",
    ),
    # --- MEH-3933: weekly repeat orders, a skipped or stopped week ---
    # Each mails the business; the buyer's go through _tell_buyer, in her
    # language (MEH-4467). All read producer.is_test.
    ("services/product_order_repeat.py", "_tell_buyer", "enqueue_email"): (
        1,
        BUS,
        "_is_test(db, producer)",
    ),
    ("services/product_order_repeat.py", "_mail_skipped", "enqueue_email"): (
        1,
        BUS,
        "_is_test(db, producer)",
    ),
    ("services/product_order_repeat.py", "_mail_stopped", "enqueue_email"): (
        2,
        BUS,
        "_is_test(db, producer)",
    ),
    # MEH-4467: the block of the buyer's account, in the business and the buyer.
    ("services/product_order_repeat.py", "_mail_stopped_by_block", "enqueue_email"): (
        1,
        BUS,
        "_is_test(db, producer)",
    ),
    ("services/blocked_customer_orders.py", "_mail_cancelled", "enqueue_email"): (
        2,
        BUS,
        "user.is_test (the customer) / producer.is_test or user.is_test (the business)",
    ),
    # --- MEH-4000 follow-up: «לעדכן אותי», one email per waiting buyer ---
    ("services/product_restock.py", "take_due", "enqueue_email"): (
        1,
        CON,
        "test_cause or buyer.is_test (producer.is_test, MEH-2952)",
    ),
    # --- MEH-3216 follow-up: «לעדכן אותי במייל אם יתפנה», one email per buyer ---
    ("services/product_order_slot_alerts.py", "notify_for_producer", "enqueue_email"): (
        1,
        CON,
        "test_cause = producer.is_test or buyer.is_test (MEH-2952)",
    ),
    # --- Refs MEH-4467 (23/12): a new order nobody at the business heard about ---
    ("services/product_order_unreached_alert.py", "_alert_one", "enqueue_email"): (
        1,
        BUS,
        "order_people(): producer.is_test or owner.is_test or buyer.is_test",
    ),
    # --- MEH-4821: two orders in a row that a business did not answer, to the admin ---
    ("services/product_order_silent_alert.py", "_alert_business", "enqueue_email"): (
        1,
        BUS,
        "order_people(): producer.is_test or owner.is_test or buyer.is_test",
    ),
    # --- MEH-3296: the on-site order outbox (business and buyer alike) ---
    ("services/product_order_outbox.py", "_wa.send", "send_template_result"): (
        1,
        BUS,
        "producer.is_test or owner.is_test or buyer.is_test (_compose)",
    ),
    ("services/product_order_outbox.py", "_mail.send", "send_email_result"): (
        1,
        OWN,
        "producer.is_test or owner.is_test or buyer.is_test (_compose)",
    ),
    # MEH-4467: the reply to a «אני מגיע/ה לאסוף» tap (inside the 24-hour window).
    ("services/product_order_arrival.py", "_reply", "send_text"): (
        1,
        CON,
        "producer.is_test or owner.is_test or buyer.is_test (order_people)",
    ),
    ("services/product_order_auto_answer.py", "answer", "send_text"): (
        1,
        CON,
        "producer.is_test or owner.is_test or buyer.is_test (order_people)",
    ),
    ("services/phone_code_send.py", "_send_whatsapp_otp", "send_template"): (
        1,
        OWN,
        "wrapper param ← producer.is_test or user.is_test",
    ),
    ("routers/report_info.py", "report_producer_info", "send_email"): (
        1,
        BUS,
        "producer.is_test — admin mail about a business page",
    ),
    ("routers/report_info.py", "report_review", "send_email"): (
        1,
        BUS,
        "producer.is_test — admin mail about a reported review (MEH-3260)",
    ),
    ("routers/whatsapp_webhook.py", "_maybe_process_optout", "send_text"): (
        1,
        NONE,
        "opt-out confirmation to whoever wrote STOP",
    ),
    # MEH-2974: the owner invite. The acceptance queues the EXISTING
    # business-approved mail (same two builders admin.approve_producer uses) to
    # the new owner, so its flag is the same `p_test` that path carries —
    # producer.is_test or user.is_test, captured before the session closes.
    (
        "routers/producer_owner_invite.py",
        # MEH-4715: the route's DB tail runs in a worker thread, in this helper.
        "_claim_and_create",
        "add_task(send_email)",
    ): (
        1,
        OWN,
        "p_test — producer.is_test or user.is_test, captured pre-commit",
    ),
    # MEH-3945: a /c/ claim of a page published with consent sends that same
    # approved mail (not the draft welcome), flag `p_test` as above.
    (
        "routers/producer_claim.py",
        "claim_producer",
        "add_task(send_email)",
    ): (
        1,
        OWN,
        "p_test — producer.is_test or user.is_test, captured pre-commit",
    ),
    # MEH-3256: the same acceptance for a signed-in existing account — same
    # mail, same flag (producer.is_test or the locked user's is_test).
    (
        "routers/producer_owner_invite_existing.py",
        "accept_owner_invite_existing",
        "add_task(send_email)",
    ): (
        1,
        OWN,
        "p_test — producer.is_test or user.is_test, captured pre-commit",
    ),
    # MEH-3256 (D9): «ניתוק בעלים» tells the former owner. Its one caller,
    # detach_owner, passes producer.is_test or the owner's is_test (the
    # wrapper-caller walk below holds it to passing test_cause).
    ("services/owner_detach.py", "send_owner_detached_email", "send_email"): (
        1,
        OWN,
        "wrapper param ← detach_owner's test_cause",
    ),
    # --- auth_emails: a user's own auth action ---
    ("services/auth_emails.py", "send_reset_email", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test",
    ),
    ("services/auth_emails.py", "send_verify_email", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test / p_test",
    ),
    ("services/auth_emails.py", "send_welcome_email", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test / p_test (producer variants)",
    ),
    ("services/auth_emails.py", "send_duplicate_attempt_email", "send_email"): (
        2,
        AUTH,
        "wrapper param ← existing_user.is_test",
    ),
    ("services/auth_emails.py", "send_deletion_email", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test captured before delete",
    ),
    # MEH-3104: the notice to the OLD address after an email change.
    ("services/auth_emails.py", "send_email_changed_notice", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test (users_me._queue_email_change_mails)",
    ),
    # MEH-3591: «הסיסמה בחשבון שונתה» after a change or a reset.
    ("services/auth_emails.py", "send_password_changed_notice", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test (users_me.change_password, auth.reset_password)",
    ),
    # MEH-4467: a passkey was added to or removed from a business account.
    ("services/auth_emails.py", "send_passkey_notice", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test (owner_passkey.owner_register_verify, delete_owner_passkey)",
    ),
    # MEH-4873: a way into the admin account changed, or a recovery code was used.
    ("services/auth_emails.py", "send_admin_access_notice", "send_email"): (
        1,
        AUTH,
        "wrapper param ← user.is_test (admin_passkey._tell_her)",
    ),
    # MEH-2109 admin MCP: «עוזרת AI חוברה לחשבון המנהלת» after an approval.
    ("services/auth_emails.py", "send_admin_connection_notice", "send_email_result"): (
        1,
        AUTH,
        "wrapper param ← user.is_test (oauth._approve_admin_connection)",
    ),
    # MEH-2974: the invite itself. There is no `users` row yet — the whole
    # point of the flow — so the only is_test signal available is the
    # BUSINESS's, which is what the caller passes.
    ("services/auth_emails.py", "send_owner_invite_email", "send_email"): (
        1,
        BUS,
        "wrapper param ← producer.is_test (no account exists until acceptance)",
    ),
    ("services/auth_emails.py", "send_ownership_link_email", "send_email_result"): (
        1,
        BUS,
        "wrapper param ← producer.is_test (access_request._send_link)",
    ),
    (
        "services/auth_notifications.py",
        "notify_admin_shop_connected",
        "send_email",
    ): (1, OWN, "wrapper param ← producer.is_test or user.is_test"),
    # MEH-3526: a business invites someone to handle its orders. The invited
    # address may have no account, so the signal is the BUSINESS's is_test.
    ("services/staff_emails.py", "send_staff_invite_email", "send_email"): (
        1,
        BUS,
        "wrapper param ← producer.is_test (routers/producer_staff.py invite)",
    ),
    # MEH-4432: an order destination the owner added confirms itself. The
    # address may have no account, so the signal is the BUSINESS's is_test.
    ("services/order_destination_verify.py", "start", "send_email_result"): (
        1,
        BUS,
        "producer.is_test (the confirm link to an added email)",
    ),
    ("services/order_destination_verify.py", "match_inbound", "send_text"): (
        1,
        BUS,
        "producer.is_test (the \"confirmed\" reply on the number that sent the code)",
    ),
    # MEH-2974 v3: the 6-digit code that proves the address typed on the
    # acceptance page. Same position as the invite itself — no account yet.
    ("services/auth_emails.py", "send_owner_invite_code_email", "send_email"): (
        1,
        BUS,
        "wrapper param ← producer.is_test (no account exists until acceptance)",
    ),
    # --- auth_notifications ---
    ("services/auth_notifications.py", "notify_producer_registered", "send_template"): (
        1,
        OWN,
        "wrapper param ← producer.is_test or user.is_test",
    ),
    ("services/auth_notifications.py", "notify_producer_approved", "send_template"): (
        1,
        OWN,
        "wrapper param ← p_test",
    ),
    (
        "services/auth_notifications.py",
        "notify_producer_changes_requested",
        "send_template",
    ): (1, OWN, "wrapper param ← p_test"),
    # MEH-3122: the owner of a draft asked for a new claim link.
    (
        "services/auth_notifications.py",
        "notify_admin_claim_link_requested",
        "send_email",
    ): (1, BUS, "same"),
    (
        "services/auth_notifications.py",
        "notify_admin_producer_resubmit",
        "send_template",
    ): (
        1,
        BUS,
        "wrapper param ← producer.is_test",
    ),
    (
        "services/auth_notifications.py",
        "notify_admin_producer_resubmit",
        "send_email",
    ): (1, BUS, "same"),
    (
        "services/auth_notifications.py",
        "notify_admin_producer_review_ready",
        "send_template",
    ): (1, BUS, "wrapper param ← producer.is_test"),
    (
        "services/auth_notifications.py",
        "notify_admin_producer_review_ready",
        "send_email",
    ): (1, BUS, "same"),
    (
        "services/auth_notifications.py",
        "notify_admin_producer_sensitive_edit",
        "send_email",
    ): (1, BUS, "same"),
    # MEH-3865: the owner's email after the admin moved the draft to her
    # account. (The admin notices are digest lines since MEH-4148.)
    ("services/draft_merge_emails.py", "send_owner_draft_merged", "send_email"): (
        1,
        BUS,
        "same",
    ),
    # MEH-3885: the two owners' emails after the admin merged two owned pages.
    ("services/draft_merge_emails.py", "send_other_owner_merged", "send_email"): (
        1,
        BUS,
        "same",
    ),
    ("services/draft_merge_emails.py", "send_keep_owner_merged", "send_email"): (
        1,
        BUS,
        "same",
    ),
    ("services/auth_notifications.py", "notify_admin_new_producer", "send_template"): (
        1,
        BUS,
        "wrapper param ← producer.is_test or user.is_test",
    ),
    ("services/auth_notifications.py", "notify_admin_new_producer", "send_email"): (
        1,
        BUS,
        "same",
    ),
    # MEH-3404: only an email that was really sent has a Resend id to send again,
    # and a test cause is never sent.
    ("services/email_log.py", "resend", "send_email_result"): (
        1,
        NONE,
        "an admin sends one logged email again; test-caused sends are never logged",
    ),
    # --- schedulers / unwired ---
    # MEH-4148: the admin's morning digest. Its lines were written only by
    # notifiers that skip a test cause before `defer`, and the overdue line
    # comes from find_overdue, which filters test businesses (MEH-3147).
    ("services/admin_digest.py", "send_morning_digest", "send_email_result"): (
        1,
        NONE,
        "aggregate admin digest; test-caused lines are never deferred",
    ),
    (
        "services/access_request.py",
        "request_access",
        "send_email_result",
    ): (
        1,
        OWN,
        "requester_is_test or the owner's is_test (MEH-4096, MEH-4590)",
    ),
    (
        "services/billing_start_signal.py",
        "send_billing_start_signal",
        "send_email",
    ): (
        1,
        NONE,
        "aggregate admin email; billing_summary excludes test businesses (MEH-3413)",
    ),
    # --- MEH-3180: the written billing notices (start, end of the reduced rate) ---
    ("services/billing_notice.py", "_send_letter", "send_email_result"): (
        1,
        OWN,
        "owner.is_test or producer.is_test (always False: a test owner is refused before it, NoOwnerEmail)",
    ),
    # The approval, the reminder and «paid orders stopped» all go through it.
    ("services/billing_notice.py", "_queue_letter", "enqueue_email"): (
        1,
        OWN,
        "owner.is_test or producer.is_test",
    ),
    ("services/billing_month.py", "send_statement", "send_email_result"): (
        1,
        OWN,
        "owner.is_test or producer.is_test",
    ),
    ("services/billing_bills.py", "_email_bill", "send_email_result"): (
        1,
        OWN,
        "owner.is_test or producer.is_test",
    ),
    ("services/billing_closing.py", "_close_months", "enqueue_email"): (
        1,
        OWN,
        "letter.test",
    ),
    ("services/billing_closing.py", "_send_last", "send_email_result"): (
        1,
        OWN,
        "letter.test",
    ),
    ("services/billing_report.py", "answer_report", "enqueue_email"): (
        1,
        OWN,
        "owner.is_test or producer.is_test",
    ),
    ("services/billing_unmarked_orders.py", "_follow_up", "enqueue_email"): (
        1,
        OWN,
        "owner.is_test or producer.is_test",
    ),
    # MEH-4190: ops alert to the admin when the R2 image bucket passes 8GB —
    # about storage, not about any business or user, so no test cause.
    ("services/image_mirror.py", "check_bucket_size", "send_email"): (
        1,
        NONE,
        "ops alert: R2 image bucket size",
    ),
    ("services/auto_reply_watchdog.py", "run_watchdog", "send_template"): (
        1,
        NONE,
        "auto-reply to an inbound WhatsApp sender",
    ),
    # MEH-3332: an ops alert to the admin about an overdue background job —
    # about the system, not about any business or user, so no test cause.
    ("services/job_staleness.py", "_alert", "send_email"): (
        1,
        NONE,
        "ops alert to the admin; no business or user row behind it",
    ),
    # MEH-4189: Cloudinary quota alert to the admin; about the system, no business or user row.
    ("services/cloudinary_usage_alert.py", "_send_alert", "send_email"): (
        1,
        NONE,
        "ops alert to the admin; no business or user row behind it",
    ),
    ("services/cloudinary_usage_alert.py", "_send_jump_alert", "send_email"): (
        1,
        NONE,
        "ops alert to the admin; no business or user row behind it",
    ),
    # MEH-4467: the number of people in the database, to the admin; no business or user row.
    ("services/people_count_alert.py", "_email_admin", "send_email"): (
        1,
        NONE,
        "ops alert to the admin; no business or user row behind it",
    ),
    ("services/onboarding_followup.py", "send_due_followups", "send_email"): (
        1,
        OWN,
        "p.is_test or user.is_test",
    ),
    ("services/page_freshness.py", "send_freshness_emails", "send_email"): (
        1,
        OWN,
        "cand.test_business or owner.is_test",
    ),
    (
        "services/page_freshness_digest.py",
        "send_stale_digest",
        "send_email",
    ): (
        1,
        NONE,
        "aggregate admin digest; test rows are filtered out by the query",
    ),
    # MEH-4406: the licence / kashrut expiry reminder, to the business's own owner.
    ("services/document_expiry_email.py", "_queue_for", "enqueue_email"): (
        1,
        OWN,
        "owner.is_test or producer.is_test",
    ),
    # MEH-4568: the pre-holiday hours reminder, to the business's own owner.
    ("services/holiday_hours.py", "send_holiday_hours_emails", "send_email"): (
        1,
        OWN,
        "producer.is_test or owner.is_test",
    ),
    ("services/changes_reminder.py", "send_changes_reminders", "send_email"): (
        1,
        OWN,
        "p.is_test or owner.is_test",
    ),
    ("services/pending_nudge.py", "send_pending_nudges", "send_email"): (
        1,
        OWN,
        "p.is_test or user.is_test",
    ),
    ("services/rescue_digest.py", "_digest_one", "send_template"): (
        1,
        OWN,
        "producer.is_test or owner.is_test",
    ),
    # MEH-3079: the weekly owner summary — mail to the business's owner about
    # her own page, flagged by either row (read up front, before the claim).
    ("services/weekly_owner_summary.py", "send_weekly_summaries", "send_email"): (
        1,
        OWN,
        "producer_is_test or owner_is_test",
    ),
    ("services/change_notices.py", "_queue_notice", "enqueue_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test or the reader's is_test (owner, staff member, review author)",
    ),
    ("services/staff_invite_expiry.py", "send_expired_invites", "enqueue_email"): (
        1,
        OWN,
        "owner.is_test or producer.is_test",
    ),
    # --- content_notifications ---
    ("services/content_notifications.py", "notify_recipe_approved", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    (
        "services/content_notifications.py",
        "notify_recipe_changes_requested",
        "send_email",
    ): (1, OWN, "wrapper param ← producer.is_test"),
    ("services/content_notifications.py", "notify_recipe_rejected", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/content_notifications.py", "notify_kashrut_approved", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/content_notifications.py", "notify_kashrut_rejected", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/content_notifications.py", "notify_video_approved", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/content_notifications.py", "notify_video_rejected", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/owner_notices.py", "mail_owner_after", "add_task(send_email)"): (
        1,
        OWN,
        "producer.is_test (test_cause)",
    ),
    ("services/owner_notices.py", "owe_owner", "enqueue_email"): (
        1,
        OWN,
        "producer.is_test or owner.is_test",
    ),
    ("services/content_notifications.py", "notify_name_approved", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/content_notifications.py", "notify_name_rejected", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/content_notifications.py", "notify_owner_new_review", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    ("services/content_notifications.py", "notify_reviewer_reply", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test (the business that replied)",
    ),
    ("services/content_notifications.py", "notify_owner_brand_post", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test or owner.is_test (MEH-3327)",
    ),
    (
        "services/content_notifications.py",
        "notify_admin_brand_post_failed",
        "send_email",
    ): (
        1,
        NONE,
        "admin notice; a test business is never queued, so never published (MEH-3327)",
    ),
    ("services/whatsapp_template_alerts.py", "on_change", "send_email"): (
        1,
        NONE,
        "admin notice about our template at Meta; no business in it (MEH-4467)",
    ),
    # --- delivery waitlist ---
    ("services/delivery_waitlist.py", "_notify_cities", "send_email"): (
        1,
        CON,
        "producer.is_test",
    ),
    ("services/delivery_waitlist.py", "send_host_confirmation", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test or current_user.is_test",
    ),
    # --- experiences ---
    ("services/experience_notifications.py", "_send_email", "send_email"): (
        1,
        OWN,
        "wrapper param",
    ),
    ("services/experience_notifications.py", "notify_host_approved", "_send_email"): (
        1,
        OWN,
        "wrapper param ← host_test_cause(host)",
    ),
    (
        "services/experience_notifications.py",
        "notify_host_changes_requested",
        "_send_email",
    ): (1, OWN, "wrapper param ← host_test_cause(host)"),
    ("services/experience_notifications.py", "notify_host_taken_down", "_send_email"): (
        1,
        OWN,
        "wrapper param ← host_test_cause(host)",
    ),
    ("services/experience_notifications.py", "notify_host_rejected", "_send_email"): (
        1,
        OWN,
        "wrapper param ← host_test_cause(host)",
    ),
    # --- group buys ---
    ("services/group_buy_notifications.py", "_send_email", "send_email"): (
        1,
        OWN,
        "wrapper param",
    ),
    ("services/group_buy_notifications.py", "_tell_participant", "_send_email"): (
        1,
        CON,
        "wrapper param",
    ),
    (
        "services/group_buy_notifications.py",
        "notify_producer_funded",
        "_send_email",
    ): (1, OWN, "wrapper param ← gb.producer.is_test"),
    (
        "services/group_buy_notifications.py",
        "send_business_news",
        "_send_email",
    ): (1, OWN, "wrapper param ← gb.producer.is_test (MEH-4467)"),
    (
        "services/group_buy_notifications.py",
        "notify_participant_funded",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test"),
    # MEH-3591: the join confirmation. A test business's group is 404 to the
    # public, so the joiner's own flag is the one that can be set here.
    (
        "services/group_buy_notifications.py",
        "notify_participant_joined",
        "_tell_participant",
    ): (1, CON, "wrapper param ← user.is_test (group_buys._confirm_join)"),
    (
        "services/group_buy_notifications.py",
        "notify_participant_cancelled",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test"),
    (
        "services/group_buy_notifications.py",
        "notify_participant_cancelled_delisted",
        "_tell_participant",
    ): (1, CON, "wrapper param ← producer.is_test"),
    (
        "services/group_buy_notifications.py",
        "notify_participant_expired",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-3287)"),
    (
        "services/group_buy_notifications.py",
        "notify_participant_final_price",
        "_tell_participant",
    ): (1, CON, "wrapper param ← producer.is_test (MEH-4426)"),
    (
        "services/group_buy_notifications.py",
        "notify_producer_late_joiner",
        "_send_email",
    ): (1, OWN, "wrapper param ← gb.producer.is_test (MEH-3592)"),
    (
        "services/group_buy_notifications.py",
        "notify_waitlist_place",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-3592)"),
    (
        "services/group_buy_notifications.py",
        "notify_pickup_changed",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-3597)"),
    (
        "services/group_buy_notifications.py",
        "notify_pickup_reminder",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-3610)"),
    (
        "services/group_buy_notifications.py",
        "notify_allergens_changed",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-3610)"),
    (
        "services/group_buy_notifications.py",
        "send_group_list_closed",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-4467)"),
    (
        "services/group_buy_notifications.py",
        "send_group_left",
        "_tell_participant",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-4467)"),
    (
        "services/rescue_business_emails.py",
        "send_business_release_email",
        "send_email",
    ): (1, OWN, "wrapper param ← producer.is_test (MEH-4467)"),
    (
        "services/rescue_business_emails.py",
        "send_business_reservation_email",
        "send_email",
    ): (1, OWN, "wrapper param ← producer.is_test (MEH-3313)"),
    (
        "services/rescue_business_emails.py",
        "send_business_refund_email",
        "send_email",
    ): (1, OWN, "wrapper param ← producer.is_test (MEH-3895)"),
    (
        "services/prepay_refunds.py",
        "send_mails",
        "send_email",
    ): (1, OWN, "Mail tuple ← producer.is_test (MEH-3897)"),
    (
        "services/group_buy_goal_flap.py",
        "send_below_goal_emails",
        "send_email",
    ): (1, CON, "wrapper param ← gb.producer.is_test (MEH-3311)"),
    (
        "services/registration_emails.py",
        "send_waitlist_confirmation",
        "send_email",
    ): (1, CON, "wrapper param ← producer.is_test / host_test_cause(host) (MEH-3314)"),
    (
        "services/registration_emails.py",
        "send_waitlist_offer",
        "send_email",
    ): (1, CON, "wrapper param ← producer.is_test (MEH-3314)"),
    # --- registrations / rescue / submission ---
    (
        "services/registration_emails.py",
        "send_visitor_confirmation",
        "send_email",
    ): (1, CON, "wrapper param ← producer.is_test / host_test_cause(host)"),
    (
        "services/registration_emails.py",
        "send_owner_new_registration",
        "send_email",
    ): (1, OWN, "wrapper param ← producer.is_test / host_test_cause(host)"),
    ("services/registration_emails.py", "send_owner_below_minimum", "send_email"): (
        1,
        OWN,
        "wrapper param ← is_test_item(workshop) (MEH-4467)",
    ),
    ("services/registration_emails.py", "send_owner_cancellation", "send_email"): (
        1,
        OWN,
        "wrapper param ← owner producer.is_test / host_test_cause(host)",
    ),
    # MEH-3223: one email to the admin per new report.
    ("services/report_notifications.py", "notify_admin_new_report", "send_email"): (
        1,
        BUS,
        "wrapper param ← producer.is_test",
    ),
    # MEH-3226 (D4): the buyer's mail on each no-show.
    ("services/rescue_no_show.py", "send_no_show_email", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test or user.is_test",
    ),
    # MEH-3735: the buyer's mail on each group-buy no-show.
    ("services/group_buy_no_show.py", "send_group_buy_no_show_email", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test or user.is_test",
    ),
    # MEH-3702: the morning-of reminder, queued to the email outbox.
    ("services/rescue_reminders.py", "_queue", "enqueue_email"): (
        1,
        CON,
        "location.producer.is_test or user.is_test",
    ),
    ("services/rescue_emails.py", "send_reservation_email", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test or user.is_test",
    ),
    ("services/rescue_emails.py", "send_cancel_email", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test or user.is_test",
    ),
    # MEH-3227 (D1): the two «הסל ב… בוטל» mails share one sender.
    ("services/rescue_emails.py", "_send_bag_cancelled", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test",
    ),
    ("services/registration_emails.py", "_send_lines", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test / host_test_cause(host)",
    ),
    # The «moved» and the reminder emails share this sender (MEH-4467); their own
    # callers are held to the flag by wrapper_violations.
    ("services/registration_emails.py", "_send_rows", "send_email"): (
        1,
        CON,
        "wrapper param ← producer.is_test / host_test_cause(host)",
    ),
    # MEH-3904: a course's later meetings changed — same caller as «moved».
    (
        "services/registration_emails.py",
        "send_registrant_course_changed",
        "send_email",
    ): (
        1,
        CON,
        "wrapper param ← is_test_item(item) via notify_item_moved",
    ),
    ("services/booking_cancellations.py", "send_owner_delisted", "send_email"): (
        1,
        OWN,
        "wrapper param ← producer.is_test",
    ),
    (
        "services/submission_confirmation.py",
        "send_submission_confirmation",
        "send_email",
    ): (1, OWN, "wrapper param ← producer.is_test or user.is_test"),
}
