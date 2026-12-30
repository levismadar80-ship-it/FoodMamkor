"""
Module:   request_register (data, no tests)
Purpose:  One list of everything a person sends to the site's team and then
          waits for: how we hear of it, what the sender is told on a yes and on
          a no, and what happens while we do not answer.
          test_request_register.py checks it against the code.
Why:      Sapir 29/12/2026, after two reports of «everything was checked» on
          order messages: check the same way every request that is sent to us.
How to add: a new status that waits, a new notice to the admin or a new
          sentence that promises an answer fails the test until it is here.
          Same shape as order_message_register.py: No(why) is not needed,
          Gap(why) is needed and missing.
What it cannot see: whether anyone really reads the mailbox and answers, and a
          request that never passes through the code: a letter to the
          contact address (privacy, accessibility, copyright), a call, Instagram.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class No:
    """Not needed, or decided against, and why."""

    why: str


@dataclass(frozen=True)
class Gap:
    """Needed and missing, and why it is still missing."""

    why: str


Answer = str | No | Gap


@dataclass(frozen=True)
class Request:
    route: str
    heard: Answer  # the first notice to us
    yes: Answer  # what tells the sender it was accepted or answered
    no: Answer  # what tells the sender it was refused
    # What reminds us: a queue of services/admin_waiting.py, by its `stat`.
    waits: Answer


NEXT_MORNING = "the count in the next morning's digest"
ANSWERED_BY_HAND = "a person writes back from the mailbox"
OTHER_THREAD = "approved by Sapir 29/12, built in «Find what's missing across the site»"
NOT_STORED = Gap(
    "an email and no row, so nothing can say it is still open; a table needs Sapir's OK"
)

REQUESTS: dict[str, Request] = {
    # --- from a business ------------------------------------------------------
    "kashrut certificate": Request(
        "POST /producers/me/kashrut-request", NEXT_MORNING, "email", "email", "pending_kashrut_requests"),
    "organic, olive-oil or supervisor certificate": Request(
        "POST /producers/me/kashrut-request", NEXT_MORNING, "email",
        No("the card says «התשובה תופיע כאן», and the refusal and its reason are there"),
        "pending_kashrut_requests"),
    "kashrut stamp on a package": Request(
        "PUT /producers/me/products/{product_id}", NEXT_MORNING,
        No("the product row in the dashboard says it"), No("the product row in the dashboard says it"),
        "pending_packaging_stamps"),
    "name change": Request(
        "POST /producers/me/name-change-requests", NEXT_MORNING, "email", "email", "pending_name_change_requests"),
    "praise screenshot": Request(
        "POST /producers/me/testimonials", NEXT_MORNING, Gap(OTHER_THREAD), Gap(OTHER_THREAD), "pending_testimonials"),
    "video": Request("PUT /producers/me/video", "digest", "email", "email", "pending_videos"),
    "recipe": Request("POST /producers/me/recipes", "digest", "email", "email", "recipes_awaiting_review"),
    "workshop": Request("POST /experiences", "digest", "email", "email", "experiences_awaiting_review"),
    "products from a connected store": Request(
        "POST /producers/me/catalog-connections/sheet", NEXT_MORNING,
        No("the products appear in the shop"), No("the draft is deleted; nothing was on the page"),
        "synced_products_awaiting"),
    "licence number": Request(
        "PUT /producers/me", "email", Gap("the «מאומת» badge appears and nothing is sent"),
        Gap("nothing says that the number was checked and refused"),
        No("the number has no «refused» state, so a reminder could never end")),
    "new category": Request(
        "POST /category-requests", "digest", Gap(OTHER_THREAD), Gap(OTHER_THREAD), "pending_category_requests"),
    "a new link to claim a page": Request(
        "POST /producer-claim/new-link-request", "email", ANSWERED_BY_HAND, ANSWERED_BY_HAND, NOT_STORED),
    "page approval": Request(
        "POST /producers/me/submit-for-review", "email", "email", "email",
        No("find_overdue lists them by name; the thread «Check every step of business joining» owns it")),
    "a booking on the bill that did not happen": Request(
        "POST /producers/me/billing/statements/{statement_id}/reports", "digest", "email", "email",
        No("the thread «Check every step of business billing» owns it")),
    # --- from anyone ----------------------------------------------------------
    "build a page for me": Request(
        "POST /business-suggestions", "digest", ANSWERED_BY_HAND, ANSWERED_BY_HAND, "own_page_requests"),
    "recommend a business": Request(
        "POST /business-suggestions", "digest", "email", No("nobody is told that a business said no"),
        "suggesters_to_thank"),
    "report a business or an item": Request(
        "POST /producers/{producer_id}/report", "email", Gap("the reporter hears nothing when it is closed"),
        Gap("the reporter hears nothing when it is dismissed"), "open_reports"),
    "wrong details on a page": Request(
        "POST /reports/producer-info", "email", ANSWERED_BY_HAND, ANSWERED_BY_HAND, NOT_STORED),
    "report a review": Request(
        "POST /reports/review", "email", ANSWERED_BY_HAND, ANSWERED_BY_HAND, NOT_STORED),
    "contact form": Request(
        "POST /contact", "email", ANSWERED_BY_HAND, ANSWERED_BY_HAND,
        Gap("the row has no «answered» field; a column needs Sapir's OK")),
    "a hidden review, rewritten": Request(
        "POST /producers/{producer_id}/reviews", NEXT_MORNING,
        No("the review is on the page again"), Gap(OTHER_THREAD), "hidden_reviews_edited"),
    "a WhatsApp message to the site's number": Request(
        "POST /webhook/whatsapp",
        Gap("stored, answered automatically with «ונחזור אליכם בהקדם», and no screen or email shows it"),
        Gap("nobody sees it"), Gap("nobody sees it"), Gap("human_replied is never written")),
}  # fmt: skip

# Every column of the database that can hold «waiting», which no queue of
# admin_waiting.py reads, and who it waits for.
WAITS_FOR_OTHERS: dict[str, str] = {
    "email_outbox.outcome": "the mail sender",
    "product_order_notifications.outcome": "the message sender",
    "product_order_destination_deliveries.outcome": "the message sender",
    "product_orders.status": "the business",
    "product_order_events.to_status": "a log",
    "producer_staff.status": "the invited person",
    "group_buys.status": "buyers: the group is open",
    "billing_adjustments.status": "us, on /admin/billing; the billing thread owns it",
    "producers.video_pending_provider": "part of the video queue",
    "producers.video_pending_at": "part of the video queue",
    "producers.email_pending_nudge_sent_at": "a stamp of a reminder to the owner",
}

# Every function that writes to the admin: the request it announces, or why
# nobody waits for an answer to it.
_REPORTS_ITSELF = No("the site reports about itself; no person asked")
NOTICES: dict[str, str | No] = {
    "auth_notifications.notify_admin_new_producer": "page approval",
    "auth_notifications.notify_admin_producer_resubmit": "page approval",
    "auth_notifications.notify_admin_producer_review_ready": "page approval",
    "auth_notifications.notify_admin_owner_invite_accepted": "page approval",
    "auth_notifications.notify_admin_new_category_request": "new category",
    "auth_notifications.notify_admin_new_business_suggestion": "recommend a business",
    "auth_notifications.notify_admin_claim_link_requested": "a new link to claim a page",
    "auth_notifications.notify_admin_new_recipe": "recipe",
    "auth_notifications.notify_admin_producer_sensitive_edit": "licence number",
    "experience_notifications.notify_admin_new_submission": "workshop",
    "experience_notifications.notify_admin_edit_waiting": "workshop",
    "producer_video.send_video": "video",
    "marketing.submit_contact": "contact form",
    "marketing._send_contact_email": "contact form",
    "report_info.report_producer_info": "wrong details on a page",
    "report_info.report_review": "report a review",
    "report_notifications.notify_admin_new_report": "report a business or an item",
    "billing_report.report_booking": "a booking on the bill that did not happen",
    "packaging_stamp_auto.auto_review_stamp": No(
        "tells that a stamp was approved without us"
    ),
    "content_publish._auto_digest_line": No("tells what was published without us"),
    "approved_edit_moderation.notify_admin_content_edit": No(
        "the edit is live already"
    ),
    "draft_merge_emails.notify_admin_draft_twin": No(
        "two pages look alike; nobody asked"
    ),
    "draft_merge_emails.notify_admin_identity_matches": No(
        "two pages look alike; nobody asked"
    ),
    "identity_nightly_scan._scan_and_send": No("two pages look alike; nobody asked"),
    "oauth_refusals.note_refused": No(
        "an app was refused; the person saw it on the screen"
    ),
    "admin_digest.defer": No("the function the others call"),
    "admin_digest.send_morning_digest": No("the digest itself"),
    "billing_start_signal.send_billing_start_signal": _REPORTS_ITSELF,
    "cloudinary_usage_alert._send_alert": _REPORTS_ITSELF,
    "cloudinary_usage_alert._send_jump_alert": _REPORTS_ITSELF,
    "content_notifications.notify_admin_brand_post_failed": _REPORTS_ITSELF,
    "email_failure_digest.note_failure": _REPORTS_ITSELF,
    "image_mirror.check_bucket_size": _REPORTS_ITSELF,
    "job_staleness._alert": _REPORTS_ITSELF,
    "page_freshness_digest.send_stale_digest": _REPORTS_ITSELF,
    "product_source_scan._scan": _REPORTS_ITSELF,
    "whatsapp_template_alerts.on_change": No(
        "Meta tells about a message template; no person asked"
    ),
}

# Every sentence of the site that promises an answer from us (he.json), and the
# request it is about.
PROMISES: dict[str, str | No] = {
    "auth.register.producer.submit_next_hint": "page approval",
    "dashboard.producer.welcome_card.next.pending": "page approval",
    "dashboard.producer.changes_requested.sent_body": "page approval",
    "dashboard.producer.draft.toast_submitted": "page approval",
    "recipes.dashboard.pending_eta": "recipe",
    "about.consumer.contact.success_toast": "contact form",
    "contact.success_message": "contact form",
    "help.empty_body": "contact form",
    "modals.report_info.toasts.success": "wrong details on a page",
    "reviews.report.dialog_intro": "report a review",
    "reviews.report.success_toast": "report a review",
    "report.success_message": "report a business or an item",
    "recommend.success": "recommend a business",
    "process.cta.intro": "recommend a business",
    "dashboard.producer.kashrut.success": "kashrut certificate",
    "auth.register.producer.fields.license_what_is_it": "licence number",
    "dashboard.producer.certificates.intro": "organic, olive-oil or supervisor certificate",
    "dashboard.producer.certificates.success": "organic, olive-oil or supervisor certificate",
    "dashboard.producer.video.pending_hint": "video",
    "dashboard.producer.billing.statements.report.open": "a booking on the bill that did not happen",
    "dashboard.producer.billing.statements.report_body": "a booking on the bill that did not happen",
    "group_buys.delivery.waitlist.done": No(
        "sent by the site itself when the area opens"
    ),
    "registration.cta.interest_note": No("sent by the site itself when a date opens"),
    "order_status.waiting": No("the business answers, see order_message_register.py"),
}
