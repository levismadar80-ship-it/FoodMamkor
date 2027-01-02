"""Typed WhatsApp template definitions (MEH-672 chunk 1/5).

Module:   whatsapp_templates
Purpose:  One Pydantic class per Meta-approved WhatsApp template, so a
          param mismatch (missing / extra / wrong-count) is caught at
          construction + type-check time instead of by a Meta 400 at
          runtime (the MEH-509 production failure class).
Touches:  Nothing yet — purely additive. No caller imports this in
          chunk 1; transport (`send_template`), the auth-notification
          callers, and the watchdog dispatch migrate in chunks 2-4.
Does NOT: send anything — `to_components()` only builds the components
          array. Network I/O stays in `app/services/whatsapp.py`.
Related:  app/services/whatsapp.py:71 (send_template — current
          string+list signature this will replace in chunk 2).
History:  MEH-672 (creation, chunk 1 — base + 4 subclasses + tests).

The subclasses mirror the live templates exactly (names, languages,
and field order verified against the call sites in Phase 0):

    producer_welcome_v1    he  1 param  (producer_name) — superseded at signup by v2
    producer_welcome_v3    he  1 param  (producer_name) — MEH-2320, sent at signup
    producer_approved_v2   he  1 param  (producer_name)
    producer_changes_requested_v2 he 2 params (producer_name, missing_details)
    after_hours_response_he_v2 he 0 params
    vacation_response_he_v3 he 1 param  (recipient: who got the message)
    producer_otp_v1        he  1 param  (code) — AUTHENTICATION category,
                                              copy-code button

`to_components()` reproduces `whatsapp.py:88-97` byte-for-byte: model
fields become ordered body text-parameters; a class with zero fields
emits NO `components` block (returns `[]`), matching the current
empty-params behavior. `OtpCodeV1` overrides `to_components()` because
Meta AUTHENTICATION templates need the code in BOTH the body parameter
AND the copy-code URL-button component — a body-only payload 400s.

History:  MEH-672 (creation, chunk 1); MEH-754 (OtpCodeV1 — OTP via
          authentication template, copy-code button); MEH-1051
          (ProducerChangesRequestedV2 — first 2-param template); MEH-4443
          (every field flattened and capped by the base class, body fit to
          1024: flatten_wa_param, _fit_body, UNCUT_FIELDS).
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any, ClassVar, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    PrivateAttr,
    ValidationInfo,
    field_validator,
    model_validator,
)

from app.market import MARKET
from app.services.whatsapp_template_bodies import (
    META_BODIES,
    META_BODIES_BY_LANGUAGE,
)

# MEH-4443: what Meta accepts in a template send. A body parameter with a
# newline, a tab or a run of 5+ spaces fails the whole send (132000), and the
# body as rendered, parameters included, is capped at 1024 characters
# (developers.facebook.com, WhatsApp «Template components»: body text up to
# 1024 characters). `send_template` answers False on either without raising,
# so an owner's long free text would end in a message that never left.
# DO NOT flatten or cap a parameter in a caller only: the template class
# does it for every field (`_flatten_fields`, `_fit_body`).
WA_PARAM_MAX_LEN = 550
WA_BODY_MAX_LEN = 1024
_BODY_PARAMETER = re.compile(r"\{\{([0-9]+)\}\}")
_ELLIPSIS = "…"
_JOINERS = {"\u200d", "\ufe0f", "\ufe0e"}
# Fields that hold a link, a button payload or a code: cut, they stop working,
# so they are flattened but never shortened. A button field sits after the
# body fields in every class, so it never fills a body {{n}}.
UNCUT_FIELDS = frozenset(
    {"link", "url_path", "payload", "cant_payload", "code", "page", "map_query"}
)


def _cut_whole(text: str, limit: int) -> str:
    """`text` cut to at most `limit` characters, «…» marking the cut. The cut
    steps back over a combining mark, a zero-width joiner or a variation
    selector, so a letter with its niqqud or an emoji stays whole."""
    if len(text) <= limit:
        return text
    end = max(limit - len(_ELLIPSIS), 0)
    while end > 0 and (
        unicodedata.combining(text[end])
        or text[end] in _JOINERS
        or text[end - 1] in _JOINERS
    ):
        end -= 1
    return text[:end].rstrip() + _ELLIPSIS


def flatten_wa_param(text: str, max_len: int = WA_PARAM_MAX_LEN) -> str:
    """One line, no tabs, no space runs, at most `max_len` characters: a value
    Meta accepts as a template parameter. The one owner (MEH-4443)."""
    flat = re.sub(r"\s+", " ", text).strip()
    return _cut_whole(flat, max_len)


class WhatsAppTemplate(BaseModel):
    """Base for a single Meta-approved WhatsApp template.

    Subclasses set the `name` ClassVar and declare one model field per
    `{{n}}` body placeholder, in placeholder order. `extra="forbid"`
    makes an unexpected kwarg raise `ValidationError` rather than be
    silently dropped.
    """

    model_config = ConfigDict(extra="forbid")

    # Meta template name + language code. ClassVars → not model fields,
    # so they are never treated as body parameters.
    name: ClassVar[str]
    language: ClassVar[str] = MARKET.whatsapp_language  # MEH-4443
    # MEH-4467: the language of this one message, when it is not the market's.
    # Set only by `in_language`; the transport reads `send_language`.
    _language: str | None = PrivateAttr(default=None)

    # MEH-3414: may this template be sent outside production? The body text
    # (and any URL button's base) is registered with Meta as-is, so a link in
    # it is `https://mehamakor.co.il/...` in EVERY environment — a staging send
    # points the reader at production. FAIL-CLOSED: False unless the template
    # is known to carry no link. Outside production a blocked template is
    # dropped (logged); the matching email still goes, with staging's own URL.
    # DO NOT set True on a template whose Meta text holds a link (MEH-3414).
    sends_outside_production: ClassVar[bool] = False

    # MEH-3596: the category WhatsApp Manager shows for this template —
    # UTILITY, MARKETING or AUTHENTICATION. Meta sets it from the content and
    # can change it after approval, so this is what Meta SHOWS, not what was
    # submitted. No default on purpose: every subclass states its own, and
    # tests/test_meh3596_channel_policy.py fails a class that does not.
    # Policy: .claude/rules/notifications.md.
    meta_category: ClassVar[str]

    # MEH-4443: the cap on one parameter. A class whose fields are always short
    # (a code, a count) keeps the default; the body cap below still holds.
    param_max_len: ClassVar[int] = WA_PARAM_MAX_LEN

    @field_validator("*", mode="before")
    @classmethod
    def _flatten_fields(cls, value: Any, info: ValidationInfo) -> Any:
        """Every text field is flattened, and capped unless it is in
        UNCUT_FIELDS, whoever built it."""
        if not isinstance(value, str):
            return value
        if info.field_name in UNCUT_FIELDS:
            return flatten_wa_param(value, len(value))
        return flatten_wa_param(value, cls.param_max_len)

    @model_validator(mode="after")
    def _fit_body(self) -> WhatsAppTemplate:
        """Shorten the longest cuttable field until the body as Meta renders it
        fits WA_BODY_MAX_LEN. A template with no registered body is left as is."""
        body = META_BODIES.get(type(self).name)
        if body is not None:
            self._fit(body)
        return self

    @property
    def send_language(self) -> str:
        """Meta's language code for this message."""
        return self._language or type(self).language

    def in_language(self, language: str) -> Self:
        """The same message in another language Meta holds this name in. The
        caller fills the fields in that language; KeyError when there is no
        body in it, so a send can never name a translation nobody wrote."""
        body = META_BODIES_BY_LANGUAGE[language][type(self).name]
        message = self.model_copy()
        message._language = language
        message._fit(body)
        return message

    def _fit(self, body: str) -> None:
        fields = list(type(self).model_fields)
        names = [
            n
            for n in fields
            if n not in UNCUT_FIELDS and isinstance(getattr(self, n), str)
        ]
        while names:
            rendered = _BODY_PARAMETER.sub(
                lambda match: (
                    str(getattr(self, fields[int(match[1]) - 1]))
                    if 1 <= int(match[1]) <= len(fields)
                    else match[0]
                ),
                body,
            )
            over = len(rendered) - WA_BODY_MAX_LEN
            if over <= 0:
                break
            longest = max(names, key=lambda n: len(getattr(self, n)))
            value = getattr(self, longest)
            if len(value) <= len(_ELLIPSIS):
                break
            setattr(
                self, longest, _cut_whole(value, max(len(value) - over, len(_ELLIPSIS)))
            )

    def to_components(self) -> list[dict[str, object]]:
        """Build the Meta `components` array from the model fields.

        Fields are emitted as body text-parameters in declaration order.
        Zero fields ⇒ `[]` (no `components` block) — preserves the
        `whatsapp.py:88-97` empty-params contract exactly.
        """
        values = [getattr(self, field_name) for field_name in type(self).model_fields]
        if not values:
            return []
        return [
            {
                "type": "body",
                "parameters": [{"type": "text", "text": value} for value in values],
            }
        ]


class ProducerWelcomeV1(WhatsAppTemplate):
    """Sent to a producer at signup. One param: business name."""

    name: ClassVar[str] = "producer_welcome_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    producer_name: str


class ProducerWelcomeV3(WhatsAppTemplate):
    """Sent to a producer at signup (MEH-2320). One param: business name.

    Replaces V1 at registration. V1's Meta copy says the profile is
    «נמצא כרגע בבדיקה» right after signup, which has been untrue since
    the submit-for-review gate (MEH-2097). Since V2 the text says the account
    is open and goes to review only after «שליחה לבדיקה»; V3 speaks to
    everyone (MEH-4407).
    """

    name: ClassVar[str] = "producer_welcome_v3"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 25/12/2026
    producer_name: str


class ProducerApprovedV2(WhatsAppTemplate):
    """Sent once an admin approves the producer. One param: business name."""

    name: ClassVar[str] = "producer_approved_v2"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 25/12/2026
    producer_name: str


class ProducerChangesRequestedV2(WhatsAppTemplate):
    """Sent when an admin requests completion details (MEH-1011 flow).

    Two params in {{n}} placeholder order: business name, what's missing.
    UTILITY category, no buttons — the first 2-param template; the base
    `to_components()` emits both body parameters in declaration order.
    """

    name: ClassVar[str] = "producer_changes_requested_v2"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 25/12/2026
    producer_name: str
    missing_details: str


class AfterHoursResponseHeV2(WhatsAppTemplate):
    """Auto-reply outside business hours. No params."""

    name: ClassVar[str] = "after_hours_response_he_v2"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 25/12/2026


class VacationResponseHeV3(WhatsAppTemplate):
    """Auto-reply while on vacation. One param: who got the message.

    The body reads «ההודעה שלכם ל{{1}} התקבלה», so {{1}} is a name.
    Until 9/12/2026 the code sent the ISO return date there, and customers
    read «הודעתך ל2026-12-20 התקבלה» (Sapir chose the name, 9/12).
    """

    name: ClassVar[str] = "vacation_response_he_v3"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 25/12/2026
    recipient: str


class OtpCodeV1(WhatsAppTemplate):
    """One-time-passcode delivery (MEH-754). One param: the OTP code.

    Meta AUTHENTICATION-category template with a copy-code button. Unlike
    the body-only templates above, the code must appear TWICE in the
    payload — once as the body text-parameter and once in the URL-button
    component (`sub_type="url"`, `index=0`). Sending body-only yields a
    Meta 400, so `to_components()` is overridden rather than using the
    base body-only builder.
    """

    name: ClassVar[str] = "producer_otp_v1"
    meta_category: ClassVar[str] = "AUTHENTICATION"  # WhatsApp Manager, read 21/11/2026
    # MEH-3414: the code and a copy-code button, no link to the site — and the
    # OTP_TEST_NUMBERS harness needs it on staging.
    sends_outside_production: ClassVar[bool] = True
    code: str

    def to_components(self) -> list[dict[str, object]]:
        return [
            {
                "type": "body",
                "parameters": [{"type": "text", "text": self.code}],
            },
            {
                "type": "button",
                "sub_type": "url",
                "index": 0,
                "parameters": [{"type": "text", "text": self.code}],
            },
        ]


class FavoriteAlertHeV1(WhatsAppTemplate):
    """Favorite-alert notification (MEH-1329). UTILITY category, dynamic-URL button.

    Delivered business-initiated (outside the 24h service window), so free-form
    `send_text` — which 131047/window_expires for a customer who never messaged
    us — is replaced by this approved template. Two body params in {{n}} order
    plus a URL-button param that is NOT a body parameter:

        {{1}} producer_name — the saved business's name
        {{2}} update_line   — the sanitized headline (emoji-stripped, single-line)
        url_path            — the "/…" path for the dynamic button URL
                              (https://mehamakor.co.il{{1}}; the domain lives on
                              the Meta side, so we pass only the leading-"/" path)

    Like `OtpCodeV1`, `to_components()` is overridden — the base builder would
    (wrongly) emit `url_path` as a third body parameter. Here the body carries
    only producer_name + update_line, and url_path goes solely to the button
    (`sub_type="url"`, `index=0`), mirroring the OtpCodeV1 precedent.
    """

    name: ClassVar[str] = "favorite_alert_he_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    producer_name: str
    update_line: str
    url_path: str

    def to_components(self) -> list[dict[str, object]]:
        return [
            {
                "type": "body",
                "parameters": [
                    {"type": "text", "text": self.producer_name},
                    {"type": "text", "text": self.update_line},
                ],
            },
            {
                "type": "button",
                "sub_type": "url",
                "index": 0,
                "parameters": [{"type": "text", "text": self.url_path}],
            },
        ]


class FavoriteAlertHeV2(FavoriteAlertHeV1):
    """v1 with a quick-reply button that stops the updates of this one business
    (MEH-4467). Before it, the only way out from WhatsApp was «הסר», which
    stops order messages too. The tap comes back to the webhook as a `button`
    message carrying `payload`, and routers/alerts.py stop_from_tap handles it.
    Sent only once routers/alerts.py FAVORITE_STOP_LIVE is on.
    """

    name: ClassVar[str] = "favorite_alert_he_v2"
    meta_category: ClassVar[str] = "MARKETING"  # sent for approval 30/12/2026
    # Not a body parameter: the quick-reply button's payload, the alert row id.
    payload: str

    def to_components(self) -> list[dict[str, object]]:
        return [
            *super().to_components(),
            {
                "type": "button",
                "sub_type": "quick_reply",
                "index": 1,
                "parameters": [{"type": "payload", "payload": self.payload}],
            },
        ]


class KashrutExpiryReminderV2(WhatsAppTemplate):
    """MEH-1673: reminds a business owner ~30 days before her kashrut
    certificate expires, so the badge (and the MEH-1672 certificate display)
    stays continuous.

    UTILITY category, no buttons — two body params in {{n}} order: the
    contact's name (or the business name when there is none) and the expiry
    date. The base `to_components()` emits both in declaration order.

    # DO NOT rename — `kashrut_expiry_reminder_v2` is the name registered with
    # Meta; a mismatch returns error 132001 (template does not exist).
    """

    name: ClassVar[str] = "kashrut_expiry_reminder_v2"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 25/12/2026
    owner_name: str
    expires_at: str


class RescueCodesDigestV1(WhatsAppTemplate):
    """MEH-2756: at pickup_start, the day's pickup codes for one rescue offer,
    sent to the BUSINESS so the counter has the list without opening the
    dashboard.

    UTILITY category, no buttons — three body params in {{n}} order:

        {{1}} producer_name — the business's name
        {{2}} window        — the pickup window, "HH:MM-HH:MM" on the Israel clock
        {{3}} codes         — the code list, "NNNN (qty)" per order, joined
                              with ", " — e.g. "0431 (2), 0887 (1)"

    # DO NOT put a newline, a tab, or 5+ consecutive spaces in any parameter.
    # Meta rejects the whole send (132000 / "param content has newline") and
    # `send_template` returns False without raising, so the digest would fail
    # silently. That is why {{3}} is comma-joined rather than one code per
    # line, which is what it wants to be visually. `build_codes_param()` in
    # services/rescue_digest.py is the only writer and strips them.
    #
    # Length: an offer caps at RESCUE_MAX_QTY_PER_OFFER = 20 bags
    # (models.py:2781), so {{3}} is at most ~20 × 11 ≈ 220 chars — well inside
    # the 1024-char body budget even with {{1}} and {{2}}.

    Business-initiated and therefore outside the 24h customer-service window,
    so `send_text` is not an option (it answers 131047 for a number that never
    messaged us) — this has to be an approved template. The base
    `to_components()` emits all three in declaration order; no override needed,
    unlike OtpCodeV1/FavoriteAlertHeV1, because every param here is a body
    param.

    # DO NOT rename once registered with Meta — a mismatch returns error
    # 132001 (template does not exist), and the failure is silent to the user
    # because `send_template` returns False rather than raising.
    """

    name: ClassVar[str] = "rescue_codes_digest_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    producer_name: str
    window: str
    codes: str


class AdminBusinessPendingV1(WhatsAppTemplate):
    """MEH-3147: tells the ADMIN that a business is waiting for approval.

    Replaces the free-text `send_text` ping in the three admin notifiers
    (new submission, review-ready, resubmit — services/auth_notifications.py).
    A free-text message reaches the admin's phone only inside Meta's 24h
    customer-service window (131047 otherwise), so in practice it almost
    never arrived; a business-initiated message has to be an approved
    template.

    Submitted as UTILITY; WhatsApp Manager shows it as MARKETING (read
    21/11/2026, MEH-3596). Meta reads a message to the admin as not about the
    recipient's own order or account. No buttons — two body params in {{n}} order:

        {{1}} producer_name — the business's name
        {{2}} city          — its city, «לא צוין» when empty

    Body registered with Meta (copy approved by Sapir 14/11/2026):
    whatsapp_template_bodies.META_BODIES[name].

    # DO NOT put a newline or a tab in a parameter — Meta rejects the send
    # (132000). The base class flattens every field (MEH-4443).
    # DO NOT rename — a name Meta does not know returns 132001 and
    # `send_template` returns False without raising (the email still goes).
    """

    name: ClassVar[str] = "admin_business_pending_v1"
    meta_category: ClassVar[str] = "MARKETING"  # WhatsApp Manager, read 21/11/2026
    producer_name: str
    city: str


# --- MEH-3296: on-site product orders ---------------------------------------
#
# Submitted as UTILITY, no buttons. WhatsApp Manager shows five of the six as
# UTILITY and product_order_change_v1 as MARKETING (read 21/11/2026, MEH-3596;
# replaced by product_order_change_v2, UTILITY, from 08/12/2026, MEH-4157);
# each class's meta_category says which. Bodies are the approved copy table of 14/11
# (/mnt/project-files/product-ordering/copy-table-he.md), one {{n}} per field
# in field order. The exact bodies submitted to Meta (18/11) live in
# whatsapp_template_bodies.py and are linted by tests/test_whatsapp_template_lint.py.
# Until Meta approves one, a send answers 132001 and the outbox marks the row failed.
# DO NOT put a newline or a tab in a parameter — Meta rejects the send
# (132000). The base class flattens every field (MEH-4443).


class ProductOrderNewV1(WhatsAppTemplate):
    """To the business.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_new_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    customer_name: str
    count: str
    total: str
    fulfilment: str
    day: str
    starts: str
    ends: str
    link: str


class ProductOrderAutoV1(ProductOrderNewV1):
    """To the business: an order the site approved in its name (Sapir
    24/12/2026). The fields of ProductOrderNewV1, whose text asks for approval.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_auto_v1"
    # Submitted 24/12/2026, approved as UTILITY 25/12. Its switch is
    # order_destination_outbox.AUTO_APPROVED_LIVE.
    meta_category: ClassVar[str] = "UTILITY"


class ProductOrderWaitingV1(WhatsAppTemplate):
    """To the business, after 4 active hours with no answer.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_waiting_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    hours: str
    deadline: str
    link: str


class ProductOrderReceivedV1(WhatsAppTemplate):
    """To a buyer with no email on file: her order went out (MEH-4467).

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_received_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 28/12/2026
    business_name: str
    link: str


class ProductOrderCustomReceivedV1(ProductOrderReceivedV1):
    """ProductOrderReceivedV1 for a custom request, which has no price yet.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_custom_received_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 28/12/2026


class ProductOrderShippedV1(WhatsAppTemplate):
    """To the buyer: the business sent her parcel (MEH-4467).

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_shipped_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 29/12/2026
    business_name: str
    link: str


class ProductOrderUpdatedV1(WhatsAppTemplate):
    """To the buyer: her confirmed order changed (MEH-4467). `update` is one
    sentence from product_order_update_message.py.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_updated_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 29/12/2026
    business_name: str
    update: str
    link: str


class ProductOrderChangeRequestV1(WhatsAppTemplate):
    """To the business: the buyer asks to move an order it confirmed
    (MEH-4467). Never the new address: it is in the email and on the card.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_change_request_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 29/12/2026
    customer_name: str
    order: str
    request: str
    link: str


class ProductOrderReviewV1(WhatsAppTemplate):
    """To a buyer with no email on file: how was the order (MEH-4467).

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_review_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 29/12/2026
    business_name: str
    day: str
    link: str


class ProductOrderConfirmedV1(WhatsAppTemplate):
    """To the buyer.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_confirmed_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    business_name: str
    fulfilment: str
    day: str
    starts: str
    ends: str
    total: str
    link: str


class ProductOrderNewParcelV1(WhatsAppTemplate):
    """To the business, for a nationwide parcel: the day it leaves, no hours.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_new_parcel_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 26/12/2026
    customer_name: str
    count: str
    total: str
    day: str
    link: str


class ProductOrderAutoParcelV1(ProductOrderNewParcelV1):
    """ProductOrderNewParcelV1 for an order the site approved by itself.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_auto_parcel_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 26/12/2026


class ProductOrderConfirmedParcelV1(WhatsAppTemplate):
    """To the buyer, for a nationwide parcel: the day it leaves, no hours.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_confirmed_parcel_v1"
    meta_category: ClassVar[str] = "UTILITY"  # asked for 26/12/2026
    business_name: str
    day: str
    total: str
    link: str


class ProductOrderChangeV1(WhatsAppTemplate):
    """To the buyer.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_change_v1"
    meta_category: ClassVar[str] = "MARKETING"  # WhatsApp Manager, read 21/11/2026
    business_name: str
    link: str


class ProductOrderChangeV2(WhatsAppTemplate):
    """To the buyer, as UTILITY (MEH-4157); v1 was categorised MARKETING.

    Approved by Meta as UTILITY 08/12/2026; the outbox sends it for
    change_proposed since then (v1 is no longer sent).
    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_change_v2"
    meta_category: ClassVar[str] = "UTILITY"
    business_name: str
    link: str


class ProductOrderDeclinedV1(WhatsAppTemplate):
    """To the buyer: the business declined, or did not answer in time.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_declined_v1"
    meta_category: ClassVar[str] = "UTILITY"  # as submitted 30/12/2026
    business_name: str
    link: str


class ProductOrderClosedV1(WhatsAppTemplate):
    """To the buyer: cancelled, or the change went unanswered. Also what
    follows ProductOrderDeclinedV1 when Meta refuses it.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_closed_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    business_name: str
    link: str


class ProductOrderReadyV1(WhatsAppTemplate):
    """To the buyer: the business marked the order ready (MEH-4113).

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_ready_v1"
    meta_category: ClassVar[str] = "UTILITY"  # approved, Sapir 01/12/2026
    business_name: str
    fulfilment: str
    day: str
    starts: str
    ends: str
    link: str


class ProductOrderTomorrowV2(WhatsAppTemplate):
    """To the buyer, the day before (MEH-4343): no cancel invitation, and the
    pickup address in `fulfilment`. Replaces ProductOrderTomorrowV1.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_tomorrow_v2"
    meta_category: ClassVar[str] = "UTILITY"
    business_name: str
    fulfilment: str
    starts: str
    ends: str
    link: str


class ProductOrderTomorrowV3(WhatsAppTemplate):
    """To the buyer of a PICKUP order, the day before: v2's text plus a line
    asking her to confirm, and a quick-reply button (META_BUTTONS) (Sapir
    15/12, after Ontopo's day-before arrival confirmation). A tap comes back
    to the webhook as a `button` message carrying `payload`, and
    services/product_order_arrival.py marks the order «אישרו בוואטסאפ שיגיעו לאסוף».

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name]; the
    button text is META_BUTTONS[name]. A delivery order keeps v2: the button
    says «לאסוף».
    """

    name: ClassVar[str] = "product_order_tomorrow_v3"
    meta_category: ClassVar[str] = "UTILITY"  # about her own order
    business_name: str
    fulfilment: str
    starts: str
    ends: str
    link: str
    # Not a body parameter: the quick-reply button's payload, the order id.
    payload: str

    def to_components(self) -> list[dict[str, object]]:
        # REUSES: FavoriteAlertHeV1.to_components — a button param that is not
        # a body param, so the base builder (all fields → body) is not used.
        body = [self.business_name, self.fulfilment, self.starts, self.ends, self.link]
        return [
            {
                "type": "body",
                "parameters": [{"type": "text", "text": value} for value in body],
            },
            {
                "type": "button",
                "sub_type": "quick_reply",
                "index": 0,
                "parameters": [{"type": "payload", "payload": self.payload}],
            },
        ]


def _arrival_components(
    template: "ProductOrderTomorrowV4 | ProductOrderTodayV1",
) -> list[dict[str, object]]:
    """The body and the two quick-reply buttons of v4 and its pickup-day twin."""
    # REUSES: ProductOrderTomorrowV3.to_components, one button more.
    body = [
        template.business_name,
        template.fulfilment,
        template.starts,
        template.ends,
        template.link,
    ]
    buttons: list[dict[str, object]] = [
        {
            "type": "button",
            "sub_type": "quick_reply",
            "index": index,
            "parameters": [{"type": "payload", "payload": payload}],
        }
        for index, payload in enumerate((template.payload, template.cant_payload))
    ]
    return [
        {
            "type": "body",
            "parameters": [{"type": "text", "text": value} for value in body],
        },
        *buttons,
    ]


class ProductOrderTomorrowV4(WhatsAppTemplate):
    """v3 with a second quick-reply button «לא מסתדר לי» (Sapir 16/12, after
    Tabit's «call me» and Square's confirm / reschedule). Button 0 carries
    `payload` (arrive:<id>), button 1 `cant_payload` (cant:<id>); both come
    back to services/product_order_arrival.py. A «לא מסתדר לי» does not
    cancel: the business is emailed and decides.

    Body: whatsapp_template_bodies.META_BODIES[name]; buttons META_BUTTONS.
    """

    name: ClassVar[str] = "product_order_tomorrow_v4"
    meta_category: ClassVar[str] = "UTILITY"  # about her own order
    business_name: str
    fulfilment: str
    starts: str
    ends: str
    link: str
    # Not body parameters: the two buttons' payloads.
    payload: str
    cant_payload: str

    def to_components(self) -> list[dict[str, object]]:
        return _arrival_components(self)


class ProductOrderTodayV1(WhatsAppTemplate):
    """v4's twin for pickup day (MEH-4772): the same fields and the same two
    buttons, sent only to a buyer who has not answered the day before (Resy's
    follow-up confirmation text). DO NOT subclass ProductOrderTomorrowV4: the
    sender falls back from a v4 to v3 and v2, and those say «מחר».

    Body: whatsapp_template_bodies.META_BODIES[name]; buttons META_BUTTONS.
    """

    name: ClassVar[str] = "product_order_today_v1"
    meta_category: ClassVar[str] = "UTILITY"  # about her own order
    business_name: str
    fulfilment: str
    starts: str
    ends: str
    link: str
    # Not body parameters: the two buttons' payloads.
    payload: str
    cant_payload: str

    def to_components(self) -> list[dict[str, object]]:
        return _arrival_components(self)


class ProductOrderCustomV1(WhatsAppTemplate):
    """To the business: a custom request («משהו שלא ברשימה?») waits for a price.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    Submitted and approved by Meta 8/12/2026 (owner cold read; before that a
    request reached the business by email only). Refs MEH-4423.
    """

    name: ClassVar[str] = "product_order_custom_v1"
    meta_category: ClassVar[str] = "UTILITY"  # submitted as UTILITY 8/12/2026
    customer_name: str
    guests: str
    fulfilment: str
    day: str
    link: str


class ProductOrderTomorrowV1(WhatsAppTemplate):
    """To the buyer, the day before.

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    """

    name: ClassVar[str] = "product_order_tomorrow_v1"
    meta_category: ClassVar[str] = "UTILITY"  # WhatsApp Manager, read 21/11/2026
    fulfilment: str
    business_name: str
    starts: str
    ends: str
    link: str


class OwnerEmailFailingV1(WhatsAppTemplate):
    """To the business owner, once per business per 24 h, when email to her
    account bounces, is marked as spam or is suppressed (Refs MEH-4259).

    Body as submitted to Meta: whatsapp_template_bodies.META_BODIES[name].
    UTILITY: it is about the recipient's own account (notifications.md).
    """

    name: ClassVar[str] = "owner_email_failing_v1"
    # Not yet submitted to Meta (09/12/2026): set to what WhatsApp Manager
    # shows once it is approved.
    meta_category: ClassVar[str] = "UTILITY"
    producer_name: str
