"""
Module:   joining_message_register (data, no tests)
Purpose:  One list of everything that can happen to a business on its way to
          the site, who hears of it, and what happens when nobody answers.
          test_joining_message_register.py plays it against the app.
Why:      Sapir 29/12/2026: what was found on orders is to be checked on the
          rest of the site. This is the joining part; the orders part is
          order_message_register.py.
How to add: a new route or job step fails the test until it has a row here.
          Something missing is a Gap: the test fails again once it is closed,
          so the list cannot go stale.
What is played: EVENTS, SILENCE, WORDS. What is only
          compared with the app's own list (a new row is missed by nobody, but
          a closed gap is taken off by hand): ROUTES, JOB_STEPS. LINKS was
          read by hand.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class No:
    """Nobody needs to hear, and why."""

    why: str


@dataclass(frozen=True)
class Gap:
    """Somebody should hear and does not."""

    who: str
    why: str


# --- every state x every event ------------------------------------------------
# «changes» is a pending business that was asked to complete something.
STATES = ("draft", "pending", "changes", "approved", "rejected", "inactive")


@dataclass(frozen=True)
class Move:
    """What an event does in one state: the state after it, and who hears."""

    to: str
    owner: tuple[str, ...] = ()
    admin: tuple[str, ...] = ()
    gap: Gap | None = None


REFUSED = None  # 409, nothing moves and nobody hears

APPROVED = Move("approved", owner=("producer_approved", "producer_approved_v2"))
REJECTED = Move("rejected", owner=("producer_rejected",))
ASKED = Move(
    "changes", owner=("producer_changes_requested", "producer_changes_requested_v2")
)
HIDDEN = ("page_hidden",)
NEW = ("admin_business_pending_v1", "admin_new_business")
AGAIN = ("admin_business_pending_v1", "admin_business_resubmitted")
GONE_UNTOLD = Move(
    "gone",
    gap=Gap("owner", "her account and her page are deleted and no email says so"),
)

EVENTS: dict[str, dict[str, Move | None]] = {
    "the owner sends it for review": {
        **dict.fromkeys(STATES, REFUSED),
        "draft": Move("pending", owner=("submission_received",), admin=NEW),
    },
    "the owner says the changes are done": {
        **dict.fromkeys(STATES, REFUSED),
        "pending": Move("pending", admin=AGAIN),
        "changes": Move("changes", admin=AGAIN),
        "rejected": Move("pending", owner=("submission_received",), admin=AGAIN),
    },
    "the admin approves": {
        **dict.fromkeys(STATES, APPROVED),
        "draft": REFUSED,
        "approved": Move("approved"),
    },
    "the admin rejects": {**dict.fromkeys(STATES, REJECTED), "draft": REFUSED},
    "the admin asks for changes": {
        **dict.fromkeys(STATES, REFUSED),
        "pending": ASKED,
        "changes": ASKED,
    },
    "the admin switches the page off or on": {
        **dict.fromkeys(STATES, REFUSED),
        "approved": Move("inactive", owner=HIDDEN),
        "inactive": Move("approved", owner=("page_back",)),
    },
    "the admin deletes the business": dict.fromkeys(STATES, Move("gone", owner=HIDDEN)),
    "the admin detaches the owner": {
        state: Move(state, owner=("owner_detach",)) for state in STATES
    },
    "the admin blocks the owner": {
        **{state: Move(state) for state in STATES},
        "approved": Move("inactive", owner=HIDDEN),
    },
    "the admin deletes the owner's account": dict.fromkeys(STATES, GONE_UNTOLD),
}

# --- nobody answers -----------------------------------------------------------


@dataclass(frozen=True)
class Silence:
    """What a business that stays in a state gets by itself, day by day."""

    owner: dict[int, str]  # {day: the email}
    admin_asked: bool  # the morning digest still names it at the end
    gap: Gap | None = None


SILENCE = {
    "draft": Silence({day: "submit_nudge" for day in (1, 3, 7, 30)}, admin_asked=False),
    "pending": Silence({1: "pending_nudge"}, admin_asked=True),
    "changes": Silence(
        {1: "pending_nudge", 3: "changes_reminder", 10: "changes_reminder"},
        admin_asked=True,
    ),
    "rejected": Silence({}, admin_asked=False),
    "inactive": Silence({}, admin_asked=False),
    "approved": Silence(
        {2: "onboarding_2", 5: "onboarding_3", 10: "onboarding_4", 30: "onboarding_5"},
        admin_asked=False,
    ),
}

# Somebody holds a link or an invite and does not use it.
LINKS = {
    "a link to claim a page, 14 days": Gap(
        "admin",
        "a claim link dies and nobody hears; the holder can ask for a new one "
        "for 90 days, and that reaches the admin",
    ),
    "an invite to own a page, 7 days": Gap(
        "admin", "an owner invite dies unanswered and nobody hears"
    ),
    "an invite to the staff, 7 days": Gap(
        "owner", "a staff invite dies unanswered and the owner hears nothing"
    ),
}

# --- the rest of the routes ---------------------------------------------------


@dataclass(frozen=True)
class Says:
    """The emails and WhatsApp messages a route sends, whoever reads them."""

    kinds: tuple[str, ...]
    gap: Gap | None = None


@dataclass(frozen=True)
class Played:
    """The route behind one of EVENTS: its messages are read from the app."""

    event: str


LINK_BY_HAND = No("the admin gets the link on the screen and sends it herself")
OWN_EDIT = No("the one who acts sees the result on her own screen")
PRODUCTS = No("an admin edit of the products of a page she is building")
_ACCEPTED = Says(
    ("admin_digest", "producer_approved"),
    gap=Gap(
        "owner",
        "a page held for a missing photo sends her nothing, and nothing when the "
        "admin switches it on later",
    ),
)

ROUTES: dict[str, Says | Played | No | Gap] = {
    # the owner
    "POST /auth/register/producer": Says(
        ("welcome", "verify_email", "duplicate_signup", "producer_welcome_v3")
    ),
    "POST /auth/register/producer/oauth": Says(("welcome", "producer_welcome_v3")),
    "POST /producers/me/submit-for-review": Played("the owner sends it for review"),
    "POST /producers/me/request-review": Played("the owner says the changes are done"),
    "POST /producers/me/verify-phone": Says(("producer_otp_v1",)),
    "POST /producers/me/verify-phone/confirm": OWN_EDIT,
    # The digest's line «עוד מחכים לתשובה» (JOB_STEPS: waiting_lines).
    "POST /producers/me/kashrut-request": Says(("admin_digest",)),
    "POST /producers/me/answer": Says(("admin_digest",)),
    "PUT /producers/me/kashrut-none": OWN_EDIT,
    # claiming a page that was prepared
    "POST /admin/producers/{producer_id}/claim-link": LINK_BY_HAND,
    "POST /admin/producers/{producer_id}/preview-link": LINK_BY_HAND,
    "POST /admin/producers/{producer_id}/publish-with-consent": No(
        "the business said yes in the chat, and the admin answers there"
    ),
    "POST /producer-claim/preview": No("reads only"),
    "POST /producer-claim/phone-code": Says(("producer_otp_v1",)),
    "POST /producer-claim": Says(
        ("welcome", "producer_welcome_v3", "producer_approved")
    ),
    "POST /producer-claim/new-link-request": Says(("admin_claim_link_request",)),
    "POST /admin/producers/{producer_id}/products": PRODUCTS,
    "PATCH /admin/producers/{producer_id}/products/{product_id}": PRODUCTS,
    "DELETE /admin/producers/{producer_id}/products/{product_id}": PRODUCTS,
    # an invite to own a page
    "POST /admin/producers/{producer_id}/owner-invite": Says(("owner_invite",)),
    "POST /admin/producers/{producer_id}/owner-invite/resend": Says(("owner_invite",)),
    "DELETE /admin/producers/{producer_id}/owner-invite": No(
        "the link stops working, and its page says so"
    ),
    "POST /auth/owner-invite/email-code": Says(("owner_invite_code",)),
    "POST /auth/owner-invite/email-code-existing": Says(("owner_invite_code",)),
    "POST /auth/owner-invite/accept": _ACCEPTED,
    "POST /auth/owner-invite/accept-existing": _ACCEPTED,
    "POST /producer-access-request": Says(("access_request",)),
    # MEH-4590: a code to the shop's saved phone, a link to its saved email, or
    # (outside the test shop) a mail to the admin.
    "POST /producers/{producer_id}/ownership-request": Says(
        ("producer_otp_v1", "owner_invite", "admin_shop_request")
    ),
    "POST /producers/{producer_id}/ownership-request/code": No(
        "the page that opens her account opens at once"
    ),
    # the admin
    "POST /admin/producers": No("no owner yet, so there is nobody to tell"),
    "PUT /admin/producers/{producer_id}": No("an edit; a status is refused here"),
    "POST /admin/producers/{producer_id}/approve": Played("the admin approves"),
    "POST /admin/producers/{producer_id}/reject": Played("the admin rejects"),
    "POST /admin/producers/{producer_id}/request-changes": Played(
        "the admin asks for changes"
    ),
    "POST /admin/producers/{producer_id}/toggle-status": Played(
        "the admin switches the page off or on"
    ),
    "DELETE /admin/producers/{producer_id}": Played("the admin deletes the business"),
    "POST /admin/producers/{producer_id}/detach-owner": Played(
        "the admin detaches the owner"
    ),
    "POST /admin/producers/{draft_id}/merge-owner": Says(("page_merged",)),
    "POST /admin/producers/{keep_id}/merge-owned": Says(("page_merged",)),
    "POST /admin/producers/{producer_id}/grant-verified": Says(("verified_given",)),
    "POST /admin/producers/{producer_id}/revoke-verified": Says(("verified_removed",)),
    "POST /admin/producers/{producer_id}/story-card": No("a picture for a post"),
    # staff
    "POST /producers/me/staff": Says(("staff_invite",)),
    "PATCH /producers/me/staff/{staff_id}": Says(("staff_access",)),
    "DELETE /producers/me/staff/{staff_id}": Says(("staff_access",)),
    "POST /staff-invites/preview": No("reads only"),
    "POST /staff-invites/accept": Says(("staff_news",)),
    "DELETE /users/me/staff-membership": Says(("staff_news",)),
}

# A business in EVENTS whose route lives with the accounts, not the businesses.
ACCOUNT_ROUTES = {
    "POST /admin/users/{user_id}/block": Played("the admin blocks the owner"),
    "DELETE /admin/users/{user_id}": Played("the admin deletes the owner's account"),
}

# What the second reader found and the lists above did not hold (Sonnet, from the
# code alone, 29/12/2026: 72 events, 16 of them not here). A key that is a route
# is checked to exist; any other has its line of code in IN_THE_CODE.
ELSEWHERE: dict[str, Says | No | Gap] = {
    "GET /auth/verify-email": No("the one who pressed the link sees the answer"),
    "POST /auth/resend-verify": Says(("verify_email",)),
    "PUT /producers/me": Says(("admin_business_ready", "admin_business_pending_v1")),
    "POST /auth/me/delete": Says(("account_deleted",)),
    "POST /mcp/admin": No("the admin's own work on a draft, before an owner"),
    "POST /admin/outreach/{lead_id}/prefill-token": LINK_BY_HAND,
    "the nightly search for duplicate businesses": Says(("admin_digest",)),
    "the welcome post went up": Says(("brand_post_live",)),
    "the welcome post failed": Says(("brand_post_failed",)),
    "the welcome post waits and slides to a later day": No(
        "its line is in the digest of its own day"
    ),
    "a preview link dies, 14 days": Gap(
        "business", "the page she was sent stops opening; the admin hears on day 30"
    ),
    "a code to a phone dies, 10 minutes": No("the form says so and sends another"),
    "a code of an owner invite dies, 10 minutes": No("the form says so"),
    "a code to claim a page dies, 10 minutes": No("the form says so"),
    "a link that verifies an address dies, 24 hours": No("its page sends another"),
    "a link that fills the sign-up form dies, 30 days": No(
        "the form still opens, empty"
    ),
}

# The line of code behind each ELSEWHERE key that is not a route (MEH-4821). The
# test fails once the line is gone or says another time: read the code again,
# then correct the key and its answer, or delete both.
IN_THE_CODE: dict[str, tuple[str, str]] = {
    "the nightly search for duplicate businesses": (
        "startup.py",
        "emailed = run_nightly_scan(db)",
    ),
    "the welcome post went up": (
        "services/social_publisher.py",
        "notify_owner_brand_post(",
    ),
    "the welcome post failed": (
        "services/social_publisher.py",
        "notify_admin_brand_post_failed(",
    ),
    "the welcome post waits and slides to a later day": (
        "services/social_post_queue.py",
        "def slide_overdue(",
    ),
    "a preview link dies, 14 days": (
        "services/draft_preview.py",
        "DRAFT_PREVIEW_TTL_DAYS = 14",
    ),
    "a code to a phone dies, 10 minutes": (
        "services/one_time_secret.py",
        "PHONE_CODE_TTL = timedelta(minutes=10)",
    ),
    "a code of an owner invite dies, 10 minutes": (
        "routers/producer_owner_invite.py",
        "OWNER_INVITE_CODE_TTL_MINUTES = 10",
    ),
    "a code to claim a page dies, 10 minutes": (
        "services/claim_phone_code.py",
        "CODE_TTL = one_time_secret.PHONE_CODE_TTL",
    ),
    "a link that verifies an address dies, 24 hours": (
        "routers/auth_register_producer.py",
        "verify_expires = utc_now() + timedelta(hours=24)",
    ),
    "a link that fills the sign-up form dies, 30 days": (
        "routers/admin_outreach.py",
        "PREFILL_TTL_DAYS = 30",
    ),
}

# --- what the daily jobs ask --------------------------------------------------

JOB_STEPS: dict[str, str | No | Gap] = {
    # the 12:00 job (startup._run_followup_job)
    "send_due_followups": "the four emails after an approval (SILENCE: approved)",
    "run_changes_reminders": "a business that owes us changes (SILENCE: changes)",
    "send_pending_nudges": "the reminders of a draft (SILENCE: draft)",
    "send_holiday_hours_emails": No("a page that is live"),
    "send_freshness_emails": No("a page that is live and was not touched"),
    "send_stale_digest": No("the same pages, to the admin"),
    "send_mark_reminders": No("an order that nobody marked"),
    "check_signup_fill": No("sign-ups to events"),
    # the lines of the morning digest (admin_digest.send_morning_digest)
    "waiting_lines": "every queue of admin_waiting.py that has something in it",
    "overdue_lines": "a business that waits over two business days",
    "reminder_lines": Gap(
        "admin",
        "an unclaimed page is named on day 30 alone: a morning when the digest "
        "fails loses it",
    ),
    "lapsed_lines": Gap(
        "owner",
        "a licence or kashrut gets a reminder 30 and 7 days ahead; an organic or "
        "olive-oil certificate gets none",
    ),
    "claim_lines": No("a text that says kosher with no certificate"),
    "todays_post_lines": No("the welcome post, the admin's own"),
    "israel_date_of": No("a date helper"),
}

# --- what a message has to say ------------------------------------------------
# {message: the words that answer «what happened», «what now» and «where»}
WORDS = {
    "submission_received": ("נשלחה לבדיקה", "ימי עסקים", "/producer/dashboard"),
    "producer_changes_requested": ("נשאר להשלים", "לאחר ההשלמה", "/producer/dashboard"),
    "producer_rejected": ("לא אישרנו", "אפשר לתקן", "/producer/dashboard"),
    "producer_approved": ("אושר", "לעדכון החנות", "/producer/dashboard"),
    "page_hidden": ("הוסתרה", "אפשר לכתוב לנו", "/contact"),
    "page_back": ("שוב באתר", "לקוחות יכולים להיכנס", "לצפייה: "),
    "owner_detach": ("כבר לא מחובר", "אפשר להשיב", "למייל הזה"),
}
