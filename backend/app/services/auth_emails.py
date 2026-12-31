"""
Email senders for the auth flows.

All four functions wrap app.services.email.send_email with a complete
RTL Hebrew text body + matching HTML body. No security logic, no DB
writes — pure body construction + send. Lifted verbatim from
backend/app/routers/auth.py during the MEH-440 refactor.

MEH-2952: each sender takes `test_cause` — True when the account the email is
about (`users.is_test`, or for a producer welcome its business's
`producers.is_test`) is a seeded test row — and passes it to send_email,
which then sends nothing.

MEH-4467: `locale` is the language of the page the request came from, for
whoever uses it: a business owner who changes her password on /en reads English
too. The texts are in auth_email_copy.py and its twin in each language. What only a
business or an admin reads stands here, in Hebrew.
"""

import logging
from html import escape as html_escape
from types import ModuleType

from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE
from app.services.buyer_language import account_words, language_site_url
from app.services.email_branding import BRAND, CARD_BORDER, MUTED, SMALL_PRINT, TEXT
from app.services.email import send_email, send_email_result
from app.services.email_layout import (
    hi_line,
    button,
    button_table,
    frame,
    greeting_html,
    heading_from_subject,
    note_row,
    text_to_html,
)
from app.services.sanitization import WEB_ADDRESS
from app.services.share_links import looks_like_share_code  # MEH-3975
from app.utils.pii import mask_email_for_log

logger = logging.getLogger(__name__)

# These mails go to an address someone typed, so the name in them is text from
# a person who may not own the mailbox.


def _without_addresses(name: str | None) -> str:
    return " ".join(w for w in (name or "").split() if not WEB_ADDRESS.search(w))


def _account_greeting(name: str | None, locale: str = DEFAULT_LANGUAGE) -> str:
    """«שלום דנה,», or «שלום,» when nothing in the name reads as a name."""
    words = account_words(locale)
    kept = _without_addresses(name)
    return str(words.GREETING.format(name=kept) if kept else words.GREETING_NO_NAME)


def _html_in(locale: str, subject: str, body: str) -> str | None:
    """The branded page of an email written as text. None in Hebrew: send_email
    draws it. A page that cannot be drawn must not cost the email."""
    if locale == DEFAULT_LANGUAGE:
        return None
    try:
        return text_to_html(subject, body, lang=locale)
    except Exception:
        logger.exception("[EMAIL] no branded page in %s", locale)
        return None


def _raw_link_html(words: ModuleType, link: str) -> str:
    """The small print under a button: the same link as text."""
    return f"""\
            <hr style="border:none;border-top:1px solid {CARD_BORDER};margin:0 0 16px;">
            <p style="color:{SMALL_PRINT};font-size:11px;word-break:break-all;margin:0;">
            {words.COPY_THE_LINK}<br>
            <a href="{link}" style="color:{BRAND};">{link}</a>
            </p>
            """


def send_reset_email(
    email: str,
    name: str,
    reset_link: str,
    test_cause: bool = False,
    locale: str = DEFAULT_LANGUAGE,
) -> None:
    words = account_words(locale)
    greeting = _account_greeting(name, locale)
    body = (
        f"{greeting}\n\n"
        f"{words.RESET_ASKED}\n\n"
        f"{words.RESET_LINK}\n"
        f"{reset_link}\n\n"
        f"{words.RESET_NOT_YOU}\n\n"
        f"{words.SIGN_OFF}"
    )
    html_body = frame(
        html_escape(heading_from_subject(words.RESET_SUBJECT)),
        greeting_html(greeting)
        + f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 24px;">{words.RESET_ASKED}<br>{words.RESET_PRESS}</p>
        """,
        button(reset_link, words.RESET_BUTTON)
        + note_row(
            f"""\
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 24px;">{words.RESET_NOT_YOU}</p>
{_raw_link_html(words, reset_link)}"""
        ),
        preheader=words.RESET_ASKED,
        lang=locale,
    )
    send_email(
        email,
        words.RESET_SUBJECT,
        body,
        html=html_body,
        test_cause=test_cause,
        kind="password_reset",
    )


def send_verify_email(  # noqa: PLR0913 — +locale (MEH-4467)
    email: str,
    name: str,
    token: str,
    test_cause: bool = False,
    claim_code: str | None = None,
    locale: str = DEFAULT_LANGUAGE,
    moving: bool = False,
) -> bool:
    """Send email-verification link via Resend. Returns True when attempted with valid config.

    MEH-3975: `claim_code` (the short /c/ code, shape-checked) rides on the
    link so /verify-email returns an owner who signed up from the claim page
    to the claim, whichever browser opens the mail. `moving`: the
    link moves an account to this address (services/email_change.py), and the
    text says so."""
    if not settings.resend_api_key:
        logger.error(
            "[EMAIL] verify email SKIPPED for %s — missing: RESEND_API_KEY",
            mask_email_for_log(email),
        )
        return False
    verify_url = f"{language_site_url(locale)}/verify-email?token={token}"
    if claim_code and looks_like_share_code(claim_code):
        verify_url += f"&claim={claim_code}"
    words = account_words(locale)
    text = {
        part: getattr(words, f"{'MOVE' if moving else 'VERIFY'}_{part}")
        for part in ("SUBJECT", "LINK", "PRESS", "BUTTON", "NOT_YOU")
    }
    greeting = _account_greeting(name, locale)
    body = (
        f"{greeting}\n\n"
        f"{text['LINK']}\n\n"
        f"{verify_url}\n\n"
        f"{words.VERIFY_VALID}\n\n"
        f"{text['NOT_YOU']}\n\n"
        f"{words.SIGN_OFF}"
    )
    html_body = frame(
        html_escape(heading_from_subject(text["SUBJECT"])),
        greeting_html(greeting)
        + f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 24px;">{text["PRESS"]}</p>
        """,
        button(verify_url, text["BUTTON"])
        + note_row(
            f"""\
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 8px;">{words.VERIFY_VALID}</p>
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 24px;">{text["NOT_YOU"]}</p>
{_raw_link_html(words, verify_url)}"""
        ),
        preheader=words.VERIFY_VALID,
        lang=locale,
    )
    send_email(
        email,
        text["SUBJECT"],
        body,
        html=html_body,
        test_cause=test_cause,
        kind="verify_email",
    )
    return True


def send_welcome_email(
    email: str,
    name: str,
    role: str = "consumer",
    test_cause: bool = False,
    locale: str = DEFAULT_LANGUAGE,
) -> bool:
    if not settings.resend_api_key:
        logger.error(
            "[EMAIL] welcome email SKIPPED for %s — missing: RESEND_API_KEY",
            mask_email_for_log(email),
        )
        return False
    if role == "producer":
        locale = DEFAULT_LANGUAGE  # a business reads Hebrew (buyer_language.py)
    words = account_words(locale)
    # MEH-1401: greet by FIRST NAME only (name is usually the full registered
    # name, often English); greeting_html escapes it for the HTML part.
    # Guarded for an empty/whitespace name.
    first_name = ((name or "").split() or [""])[0]
    greeting = _account_greeting(first_name, locale)
    subject = words.WELCOME_SUBJECT
    if role == "producer":
        body, html_body = _producer_welcome(subject, greeting)
    else:
        body, html_body = _customer_welcome(words, greeting, locale)
    send_email(
        email,
        subject,
        body,
        html=html_body,
        test_cause=test_cause,
        kind="welcome",
    )
    return True


def _customer_welcome(words: ModuleType, greeting: str, locale: str) -> tuple[str, str]:
    """(text, HTML)."""
    base = language_site_url(locale)
    body = (
        f"{greeting}\n\n"
        f"{words.WELCOME_SUBJECT}\n\n"
        f"{words.WELCOME_ABOUT}\n\n"
        f"{words.WELCOME_NEXT}\n"
        f"• {words.WELCOME_FIND}\n"
        f"• {words.WELCOME_MAP}: {base}/map\n"
        f"• {words.WELCOME_SAVE}\n\n"
        f"{words.WELCOME_QUESTION}\n\n"
        f"{words.SIGN_OFF}"
    )
    html_body = frame(
        words.WELCOME_SUBJECT,
        greeting_html(greeting)
        + f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 20px;">{words.WELCOME_ABOUT}</p>
            <p style="color:{TEXT};font-size:16px;font-weight:bold;margin:0 0 8px;">{words.WELCOME_NEXT}</p>
            <p style="color:{TEXT};font-size:16px;line-height:1.9;margin:0 0 24px;">
            • {words.WELCOME_FIND}<br>
            • <a href="{base}/map" style="color:{BRAND};">{words.WELCOME_MAP}</a><br>
            • {words.WELCOME_SAVE}
            </p>
        """,
        button(base, words.WELCOME_BUTTON)
        + note_row(
            f"""\
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0;">{words.WELCOME_QUESTION}</p>
            """
        ),
        preheader=words.WELCOME_ABOUT,
        lang=locale,
    )
    return body, html_body


def _producer_welcome(subject: str, greeting: str) -> tuple[str, str]:
    """(text, HTML). Sapir re-approved the copy in neutral form 04/11/2026."""
    body = (
        f"{greeting}\n\n"
        f"{subject}\n\n"
        f"העסק נרשם. עכשיו משלימים את החנות שלכם בלוח הבקרה,\n"
        f"וכשהיא מוכנה שולחים אותה לבדיקה.\n\n"
        f"צוות מהמקור עובר על כל בית עסק חדש, בדרך כלל תוך 3 ימי עסקים.\n"
        f"כשהחנות שלכם מאושרת, נשלח מייל עם הקישור אליה.\n\n"
        f"ללוח הבקרה: {settings.frontend_url}/producer/dashboard\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    dashboard_button = button_table(
        f"{settings.frontend_url}/producer/dashboard", "ללוח הבקרה"
    )
    html_body = frame(
        subject,
        greeting_html(greeting)
        + f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 16px;">העסק נרשם. עכשיו משלימים את החנות שלכם בלוח הבקרה, וכשהיא מוכנה שולחים אותה לבדיקה.</p>
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 24px;">צוות מהמקור עובר על כל בית עסק חדש, בדרך כלל תוך 3 ימי עסקים. כשהחנות שלכם מאושרת, נשלח מייל עם הקישור אליה.</p>
            <div style="text-align:center;margin:0 0 28px;">
            {dashboard_button}
            </div>
        """,
        preheader="העסק נרשם. עכשיו משלימים את החנות שלכם בלוח הבקרה, וכשהיא מוכנה שולחים אותה לבדיקה.",
    )
    return body, html_body


# MEH-1815: the frontend route the producer duplicate-attempt email points at.
# Named rather than inlined so a route rename has something to grep for — an
# email already in someone's inbox cannot be corrected after the fact.
_PRODUCER_REGISTER_PATH = "/register/producer"


def send_duplicate_attempt_email(  # noqa: PLR0913 — +locale (MEH-4467)
    email: str,
    name: str,
    provider: str,
    flow: str = "consumer",
    test_cause: bool = False,
    locale: str = DEFAULT_LANGUAGE,
) -> None:
    """MEH-328: notify an existing account that someone tried to register
    with their email. Triggered from the anti-enumeration branch in
    POST /auth/register where the response body is identical to the
    happy path; this email is the only out-of-band signal the legitimate
    owner receives. `provider` selects body copy:
      - "password" → "כבר יש חשבון אצלנו עם סיסמה"
      - "google"/"apple" → "כבר יש חשבון אצלנו דרך {Google|Apple}"

    MEH-1815: `flow` selects which registration surface was attempted.
    The producer collision branch discards the entire Producer payload
    (categories, delivery areas, the lot) with no DB write, so the
    consumer copy — which says only "you already have an account" — left
    the owner believing her business was registered. The producer variant
    states plainly that the details were NOT saved and points at the exact
    next step. This is the out-of-band channel MEH-328 explicitly reserves
    for it; the response bytes are untouched.
    Fail-open via send_email (no Resend key → silent skip).
    """
    if flow == "producer":
        login_url = f"{settings.frontend_url}/login"
        # Frontend route, embedded in an email body. Named so a rename has a
        # grep surface here — already-sent mail cannot be fixed retroactively.
        producer_register_path = _PRODUCER_REGISTER_PATH
        # The details never reached the account, but the wizard keeps its draft
        # in the browser until a business is really created (MEH-1815,
        # RegisterProducerClient), so both halves are true: say where they are.
        # "Most" and "a week": the draft drops the phone, the address and the
        # licence number, and expires (DRAFT_OMITTED_FIELDS, DRAFT_MAX_AGE_MS).
        draft_line = (
            "פרטי העסק שמילאתם עוד לא נשמרו בחשבון. "
            "רובם שמורים לשבוע בדפדפן שבו מילאתם את הטופס. "
            "היכנסו לחשבון מאותו דפדפן והמשיכו משם; "
            "את הטלפון, הכתובת ומספר הרישיון תמלאו שוב."
        )
        if provider == "password":
            identity = (
                f"כבר יש חשבון אצלנו עם סיסמה. אם זה הייתם אתם, חשוב לדעת: {draft_line}"
            )
            closing = "אם זה לא הייתם אתם, הסיסמה לא נחשפה ולא דרושה פעולה."
        else:
            provider_label = "Google" if provider == "google" else "Apple"
            identity = (
                f"כבר יש חשבון אצלנו דרך {provider_label}. אם זה הייתם אתם, חשוב לדעת: "
                f"{draft_line}"
            )
            closing = "אם זה לא הייתם אתם, החשבון לא נפגע ולא דרושה פעולה."
        body = (
            f"{_account_greeting(name)}\n\n"
            f"מישהו ניסה לרשום בית עסק במהמקור עם כתובת המייל הזאת.\n"
            f"{identity}\n\n"
            f"כניסה לחשבון: {login_url}?redirect={producer_register_path}\n\n"
            f"{closing}\n"
            f"בברכה,\n"
            f"צוות מהמקור"
        )
        send_email(
            email,
            "ניסיון רישום עסק במהמקור: כבר יש חשבון",
            body,
            test_cause=test_cause,
            kind="duplicate_signup",
        )
        return
    words = account_words(locale)
    template = (
        words.TRIED_SIGN_IN_BODY
        if provider == "password"
        else words.TRIED_PROVIDER_BODY
    )
    body = template.format(
        greeting=_account_greeting(name, locale),
        provider="Google" if provider == "google" else "Apple",
        login_url=f"{language_site_url(locale)}/login",
        sign_off=words.SIGN_OFF,
    )
    send_email(
        email,
        words.TRIED_SUBJECT,
        body,
        html=_html_in(locale, words.TRIED_SUBJECT, body),
        test_cause=test_cause,
        kind="duplicate_signup",
    )


def send_deletion_email(
    email: str, name: str, test_cause: bool = False, locale: str = DEFAULT_LANGUAGE
) -> None:
    words = account_words(locale)
    body = words.DELETED_BODY.format(
        greeting=_account_greeting(name, locale),
        contact_url=f"{language_site_url(locale)}/contact",
        sign_off=words.SIGN_OFF,
    )
    send_email(
        email,
        words.DELETED_SUBJECT,
        body,
        html=_html_in(locale, words.DELETED_SUBJECT, body),
        test_cause=test_cause,
        kind="account_deleted",
    )


def _hint(address: str) -> str:
    """`noa@example.com` -> `n***@e***.com`: enough to recognise, not to read.

    The domain is masked too: on a personal domain it would name the person
    the account moved to (reviewer, PR #4491).
    """
    local, _, domain = (address or "").partition("@")
    if not domain:
        return "***"
    host, dot, tld = domain.rpartition(".")
    masked_domain = f"{host[:1]}***{dot}{tld}" if host else f"{domain[:1]}***"
    return f"{local[:1]}***@{masked_domain}"


def send_email_changed_notice(
    old_email: str,
    new_email: str,
    test_cause: bool = False,
    locale: str = DEFAULT_LANGUAGE,
) -> None:
    """MEH-3104: tell the OLD address that the account moved away from it.

    Without it a takeover is silent: whoever changed the address also gets
    every later reset link. Same shape as Google / GitHub / OWASP's email-change
    control — the old address hears about it and is told where to turn.

    No name in the greeting on purpose: the name can change in the same
    request, so whoever moved the address could write the first line of the
    one mail meant to warn the owner (reviewer, PR #4491).
    """
    words = account_words(locale)
    body = words.EMAIL_CHANGED_BODY.format(
        greeting=words.GREETING_NO_NAME,
        new_email=_hint(new_email),
        contact_url=f"{language_site_url(locale)}/contact",
        sign_off=words.SIGN_OFF,
    )
    send_email(
        old_email,
        words.EMAIL_CHANGED_SUBJECT,
        body,
        html=_html_in(locale, words.EMAIL_CHANGED_SUBJECT, body),
        test_cause=test_cause,
        kind="email_changed",
    )


def send_password_changed_notice(
    email: str,
    test_cause: bool = False,
    *,
    passkeys: int = 0,
    locale: str = DEFAULT_LANGUAGE,
) -> None:
    """MEH-3591: tell the account's address that its password changed.

    Sent after a change from the profile and after a reset link was used.
    Google / GitHub / OWASP all send it: if the change was not hers, this is
    the only sign of it, and it says where to turn. No password, no token and
    no name in it (the same reasoning as send_email_changed_notice above).

    `passkeys`: how many passkeys still sign in without the password. A new
    password does not remove them, so the mail says so.
    """
    base = language_site_url(locale)
    words = account_words(locale)
    still_in = (
        words.PASSKEYS_STILL_IN.format(
            passkeys=passkeys, settings_url=f"{base}/settings"
        )
        if passkeys
        else ""
    )
    body = words.SIGN_IN_CHANGED_BODY.format(
        greeting=words.GREETING_NO_NAME,
        still_in=still_in,
        forgot_url=f"{base}/forgot-password",
        contact_url=f"{base}/contact",
        sign_off=words.SIGN_OFF,
    )
    send_email(
        email,
        words.SIGN_IN_CHANGED_SUBJECT,
        body,
        html=_html_in(locale, words.SIGN_IN_CHANGED_SUBJECT, body),
        test_cause=test_cause,
        kind="password_changed",
    )


def send_passkey_notice(email: str, *, added: bool, test_cause: bool = False) -> None:
    """Tell the account's address that a passkey was added or removed. If it was
    not the owner, this mail is the only sign, and it says where to undo it."""
    base = settings.frontend_url
    what = (
        "נוסף עכשיו מכשיר שאפשר להיכנס ממנו לחשבון במהמקור בלי סיסמה."
        if added
        else "הוסר עכשיו מכשיר שאפשר היה להיכנס ממנו לחשבון במהמקור בלי סיסמה, "
        "וכל שאר המכשירים נותקו, חוץ מזה שממנו בוצע השינוי."
    )
    body = (
        "שלום,\n\n"
        f"{what}\n\n"
        "אם אתם ביצעתם את השינוי, אין צורך לעשות דבר.\n"
        "אם לא, כדאי לבחור סיסמה חדשה, להסיר מכשירים לא מוכרים ולספר לנו.\n\n"
        f"לבחירת סיסמה חדשה: {base}/forgot-password\n"
        f"לרשימת המכשירים: {base}/settings\n"
        f"ליצירת קשר: {base}/contact\n\n"
        "בברכה,\nצוות מהמקור"
    )
    send_email(
        email,
        "מהמקור - "
        + ("נוסף לחשבון" if added else "הוסר מהחשבון")
        + " מכשיר לכניסה בלי סיסמה",
        body,
        test_cause=test_cause,
        kind="passkey_changed",
    )


# MEH-4873: the first four sentences, approved by Sapir 26/12/2026; the fifth
# under her «הנוסחים אתה תבדוק ותאשר», 27/12/2026.
ADMIN_ACCESS_CHANGES = {
    "added": "עכשיו נוסף מפתח גישה לחשבון הניהול של מהמקור.",
    "removed": "עכשיו הוסר מפתח גישה מחשבון הניהול של מהמקור.",
    "codes": "עכשיו נוצרו קודי שחזור חדשים לחשבון הניהול של מהמקור.",
    "recovery": "עכשיו נכנסו לחשבון הניהול של מהמקור עם קוד שחזור.",
    "code_used": "עכשיו השתמשו בקוד שחזור כדי להוסיף מפתח גישה לחשבון הניהול של מהמקור.",
}


def send_admin_access_notice(
    email: str, *, change: str, test_cause: bool = False
) -> None:
    """Tell the admin account's address that a way into it changed, or that a
    recovery code was used (ASVS 5.0 6.3.7). `change` is a key of
    ADMIN_ACCESS_CHANGES. If it was not her, this mail is the only sign."""
    base = settings.frontend_url
    body = (
        "שלום,\n\n"
        f"{ADMIN_ACCESS_CHANGES[change]}\n\n"
        "אם עשיתם את זה, אין צורך לעשות דבר.\n"
        f"אם לא, כדאי לבחור מיד סיסמה חדשה: {base}/forgot-password\n"
        f"אחר כך כדאי לבדוק את מפתחות הגישה: {base}/admin/settings\n\n"
        "בברכה,\nצוות מהמקור"
    )
    send_email(
        email,
        "מהמקור - שינוי בכניסה לחשבון הניהול",
        body,
        test_cause=test_cause,
        kind="passkey_changed",
    )


def send_admin_connection_notice(
    email: str, app_name: str, test_cause: bool = False
) -> None:
    """Admin MCP (10/12/2026): tell the admin account that an AI app was just
    connected to it. Same reasoning as the password notice above: if it was
    not her, this mail is the only sign, and it says how to cut it off.
    `app_name` comes from the allowlisted callback (oauth_clients.app_name_for),
    never from the client's own claim."""
    base = settings.frontend_url
    body = (
        "שלום,\n\n"
        f"{app_name} חובר עכשיו לחשבון המנהלת במהמקור, "
        "ויכול לקרוא את נתוני הניהול בשמך.\n\n"
        "אם את חיברת אותו, אין צורך לעשות דבר.\n"
        "אם לא, כדאי לנתק אותו מיד ולהחליף סיסמה.\n\n"
        f"לניתוק: {base}/settings\n\n"
        "בברכה,\nמהמקור"
    )
    result = send_email_result(
        email,
        "מהמקור - עוזרת AI חוברה לחשבון המנהלת",
        body,
        test_cause=test_cause,
        kind="admin_app_connected",
    )
    if result in ("failed", "unconfigured"):
        # Fable review 10/12, finding 8: this mail is her only sign of a
        # connection she did not make, so a lost one is an error, not noise.
        logger.error("[admin-mcp] connection notice not sent: %s", result)


# ---------------------------------------------------------------------------
# MEH-2974 — owner invite for a business an admin built end to end
# ---------------------------------------------------------------------------

# The one place the privacy-policy address is built for this email. Sapir's
# copy ends with «איך אנחנו שומרים על המידע: {privacy_url}», and MEH-2208
# (תיקון 13) is the open card for covering invitee PII in the policy itself —
# the link is this feature's half of that, so it must never silently drop.
_PRIVACY_PATH = "/privacy"


def send_owner_invite_email(
    email: str,
    first_name: str,
    business: str,
    link: str,
    test_cause: bool = False,
) -> None:
    """The invite Sapir sends after building a business's page herself.

    Copy is LOCKED (MEH-2974 <hebrew_copy> v3, approved 12/11 under the layer-3
    voice of docs/BRAND.md §לשון פנייה: fully neutral, addressed by name, no
    slash forms). It is reproduced verbatim in both parts — do not "improve" a
    word here without a new approval.

    `first_name` may legitimately be empty (an admin who recorded only a
    business contact), and the greeting degrades to «היי,» rather than
    rendering «היי ,» — the same fallback shape as
    `onboarding_followup._account_greeting`.

    Fail-open like every other sender: `send_email` returns None on every path
    and raises nothing, so a Resend outage cannot turn an invite into a 500
    after the token has already been stored. The admin still holds the link in
    the response and can send it by WhatsApp, which is the whole reason the
    response carries it.
    """
    greeting = hi_line(first_name)
    privacy_url = f"{settings.frontend_url}{_PRIVACY_PATH}"
    subject = f"החנות של {business} במהמקור מוכנה, נשאר רק לאשר"
    body = (
        f"{greeting}\n\n"
        f"כמו שסיכמנו, הכנתי את החנות של {business} במהמקור.\n\n"
        f"נשאר צעד אחד: לבדוק את החנות, לקבוע סיסמה ולאשר את תנאי השימוש ואת הצהרת "
        f"הרישוי. אחרי האישור החנות באוויר, ואפשר לנהל אותה ישירות.\n\n"
        f"[בדיקה ואישור החנות]\n"
        f"{link}\n\n"
        f"הקישור תקף ל-7 ימים ונועד לשימוש אישי.\n\n"
        f"המייל הגיע בטעות, או שהחנות כבר לא רלוונטית? אפשר להשיב למייל הזה, והיא לא תעלה לאוויר.\n\n"
        f"איך אנחנו שומרים על המידע: {privacy_url}\n\n"
        f"צוות מהמקור"
    )
    # MEH-440-followup: escape anything that reaches the HTML part. `business`
    # is an admin-entered business name and `first_name` an admin-entered
    # person name — both bleached at the API boundary, but this template
    # interpolates into raw markup, so the escape is the layer that belongs
    # here. The plain-text part keeps the raw values (text rendering
    # interprets no markup).
    business_html = html_escape(business)
    html_body = frame(
        html_escape(subject),
        greeting_html(greeting)
        + f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 12px;">כמו שסיכמנו, הכנתי את החנות של {business_html} במהמקור.</p>
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 24px;">נשאר צעד אחד: לבדוק את החנות, לקבוע סיסמה ולאשר את תנאי השימוש ואת הצהרת הרישוי. אחרי האישור החנות באוויר, ואפשר לנהל אותה ישירות.</p>
        """,
        button(link, "בדיקה ואישור החנות")
        + note_row(
            f"""\
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 12px;">הקישור תקף ל-7 ימים ונועד לשימוש אישי.</p>
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 24px;">המייל הגיע בטעות, או שהחנות כבר לא רלוונטית? אפשר להשיב למייל הזה, והיא לא תעלה לאוויר.</p>
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 24px;">איך אנחנו שומרים על המידע: <a href="{privacy_url}" style="color:{BRAND};">{privacy_url}</a></p>
            <hr style="border:none;border-top:1px solid {CARD_BORDER};margin:0 0 16px;">
            <p style="color:{SMALL_PRINT};font-size:11px;word-break:break-all;margin:0 0 16px;">
            אם הכפתור לא עובד, אפשר להעתיק את הקישור לדפדפן:<br>
            <a href="{link}" style="color:{BRAND};">{link}</a>
            </p>
            """
        ),
        preheader=f"כמו שסיכמנו, הכנתי את החנות של {business} במהמקור.",
    )
    send_email(
        email, subject, body, html=html_body, test_cause=test_cause, kind="owner_invite"
    )


def send_ownership_link_email(
    email: str, business: str, link: str, test_cause: bool = False
) -> str:
    """MEH-4590: somebody pressed «לניהול החנות» on the shop's page, and this
    goes to the email saved on it. Not send_owner_invite_email: that one says
    «כמו שסיכמנו», and here nobody agreed anything. Answers what happened
    (send_email_result), so a link that did not leave is not kept."""
    subject = f"מהמקור - בקשה לנהל את החנות של {business}"
    asked = f"ביקשו לנהל את החנות של {business} במהמקור."
    mine = "הבקשה שלכם? כאן פותחים חשבון ומקבלים את החנות:"
    not_mine = "לא ביקשתם? אין צורך לעשות כלום, והחנות לא תעבור לאף אחד. לא מעבירים את הקישור הלאה: מי שמחזיק בו יכול לקבל את החנות."
    body = f"{hi_line('')}\n\n{asked}\n\n{mine}\n{link}\n\n{not_mine}\n\nצוות מהמקור"
    line = f'<p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 12px;">'
    html_body = frame(
        html_escape(subject),
        greeting_html(hi_line(""))
        + f"{line}{html_escape(asked)}</p>{line}{html_escape(mine)}</p>",
        button(link, "לקבלת החנות") + note_row(f"{line}{html_escape(not_mine)}</p>"),
        preheader=asked,
    )
    return send_email_result(
        email, subject, body, html=html_body, test_cause=test_cause, kind="owner_invite"
    )


def send_owner_invite_code_email(
    email: str,
    business: str,
    code: str,
    test_cause: bool = False,
) -> None:
    """The 6-digit code that proves the address typed on the acceptance page.

    v3 of the card made the invite link work with NO email on it — most
    businesses reach us on Instagram or WhatsApp — so the owner types her
    address on the page, and this is what turns a typed string into a proven
    one before any account exists.

    Deliberately short and unsigned: no name, no link, no privacy paragraph,
    no signature. It can be sent to an address nobody has verified
    yet, including one entered by mistake, so it says as little as possible
    about who is inviting whom. Copy is LOCKED (<hebrew_copy> v3).

    The code is passed in, never generated here — `producer_owner_invite.py`
    mints it, keeps only its sha256, and this function is the one place the
    raw value is allowed to exist besides that response path.
    """
    business_html = html_escape(business)
    code_html = html_escape(code)
    subject = f"קוד האימות לחנות של {business} במהמקור"
    body = (
        f"קוד האימות: {code}\n\n"
        f"הקוד תקף ל-10 דקות ומשמש לאישור החנות של {business} במהמקור.\n\n"
        f"המייל הגיע בטעות? אפשר להתעלם ממנו.\n\n"
        f"מהמקור"
    )
    html_body = frame(
        html_escape(subject),
        f"""\
            <p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 12px;">קוד האימות:</p>
            <p style="font-size:30px;font-weight:bold;letter-spacing:6px;color:{TEXT};margin:0 0 24px;" dir="ltr">{code_html}</p>
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 12px;">הקוד תקף ל-10 דקות ומשמש לאישור החנות של {business_html} במהמקור.</p>
            <p style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 14px;">המייל הגיע בטעות? אפשר להתעלם ממנו.</p>
        """,
    )
    send_email(
        email,
        subject,
        body,
        html=html_body,
        test_cause=test_cause,
        kind="owner_invite_code",
    )
