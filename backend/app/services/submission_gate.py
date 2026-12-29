"""
Module:   submission_gate
Purpose:  The single answer to "may this business be sent to the admin review
          queue, and if not, what is it missing?". One list of requirement
          codes, produced in one place, consumed by the submit endpoint (which
          422s on a non-empty list) and by the day-1 nudge email (which names
          the same items to the owner).
Touches:  reads a Producer and its images / products / categories / locations /
          delivery_areas relations. No writes, no commit, no I/O, no email —
          callers own all of that.
Does NOT: decide APPROVABILITY. That is a different question with a different
          owner: producer_me.py:_is_approvable and admin.py:_assert_approvable
          (the MEH-799 photo gate; the MEH-971 license gate was removed in
          MEH-3026), which stay as defense-in-depth at approve time. In
          particular a LICENSE is deliberately NOT checked here — MEH-971's
          license_pending path lets a business reach the queue with a NULL
          license on purpose, and gating submission on it would close a route
          the product wants open. Opening hours alone are not a requirement
          either (Sapir 16/08), but a page must say HOW customers receive the
          goods (Sapir 26/12/2026, MISSING_RECEIVING), and for a shop with
          fixed hours and nothing else, the hours are that answer.
Related:  backend/app/routers/producer_me_review.py (POST /producers/me/submit-for-review),
          backend/app/services/pending_nudge.py (maps these codes to email copy),
          frontend/lib/producer-completeness.js:48 (the frontend mirror this
          deliberately parallels — see "Why this is not that" below).
History:  MEH-2100 (creation) — extracted so the submit gate and the MEH-1818
          nudge cannot drift into two different definitions of "ready";
          MEH-4467 (26/12/2026: MISSING_RECEIVING, after four live businesses
          were found that never said how customers get what they sell).

Why this is NOT producer-completeness.js, even though they overlap
------------------------------------------------------------------
`producerCompleteness()` answers "how polished is this profile?" and feeds a
progress ring; it counts a short description and opening hours, neither of
which blocks anything. This module answers "is it legal to enter the review
queue?" — a smaller, harder set. Merging them would either block submission on
a tagline or let the ring hit 100% on a business that cannot submit. They share
the LOCATION rule and nothing else, and that rule is mirrored below rather than
imported because this is Python and that is JavaScript.
"""

from __future__ import annotations

import math
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import object_session

from app.models.models import Event, Experience, Producer, User
from app.utils.clock import israel_today

# Machine-readable requirement codes. These cross the API boundary — the
# submit endpoint returns them in `detail.params.missing` — so they are part
# of the contract: rename one and the dashboard checklist stops matching.
MISSING_IMAGE = "image"
MISSING_PRODUCT = "product"
MISSING_CATEGORY = "category"
MISSING_LOCATION = "location"
# MEH-4467 (Sapir 26/12/2026, «כן, חובה לפני פרסום»): how customers receive the
# goods. `declares_receiving` below is the rule; every path that puts a page on
# the site asks it (producer_approval, invite_gate, admin_producer_writes).
MISSING_RECEIVING = "receiving"
MISSING_PHONE_VERIFIED = "phone_verified"
# MEH-3660: the owner's email address is confirmed. Businesses only — the
# «אושרת» email and password reset both go to it, and once approved the
# email-gated tools (events, group buys, recipes) open without a second wall.
MISSING_EMAIL_VERIFIED = "email_verified"

# Canonical order. Callers render in list order, so this is the order the
# owner reads her missing items in — image first (the thing customers see
# first), phone verification last (the one step that needs a code to arrive).
SUBMISSION_REQUIREMENTS: tuple[str, ...] = (
    MISSING_IMAGE,
    MISSING_PRODUCT,
    MISSING_CATEGORY,
    MISSING_LOCATION,
    MISSING_RECEIVING,
    MISSING_PHONE_VERIFIED,
    MISSING_EMAIL_VERIFIED,
)

# MEH-2460: an organizer (kind='organizer', ADR-036) sells nothing, so the
# product / category / location requirements do not apply. Its page is a
# description and its events, so those two are what must exist before review.
# The frontend reads both tuples from frontend/lib/server-constants.json
# (scripts/shared_constants.py); SubmissionGateParity.test.js checks its named
# codes against them.
ORGANIZER_MISSING_DESCRIPTION = "description"
ORGANIZER_MISSING_EVENT = "upcoming_event"

# Review #3711 F4: the registration STORY step's «אכתוב אחר כך» writes this
# placeholder (he.json / en.json auth.register.producer.default_description);
# it is not a description. frontend/lib/producer-completeness.js reads this set
# from the generated frontend/lib/server-constants.json (03/12/2026).
DEFAULT_PRODUCER_DESCRIPTIONS: frozenset[str] = frozenset(
    {
        "בית עסק מקומי. עוד פרטים בקרוב.",
        "Local business. More details coming soon.",
    }
)

ORGANIZER_SUBMISSION_REQUIREMENTS: tuple[str, ...] = (
    MISSING_IMAGE,
    ORGANIZER_MISSING_DESCRIPTION,
    ORGANIZER_MISSING_EVENT,
    MISSING_PHONE_VERIFIED,
)


def _is_usable_coord(value: object) -> bool:
    """A coordinate is usable only when it is a real, finite number.

    Mirrors producer-points.js:20's `isUsableCoord`. `bool` is excluded
    explicitly because in Python `isinstance(True, int)` is True, so a stray
    boolean would otherwise read as the latitude 1.
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return math.isfinite(value)


def _sold_through_others(producer: Producer) -> bool:
    """No place of its own and no delivery: another store or a market stand."""
    # MEH-3977: sold only through other stores (no place, no delivery) — the
    # store names are its location signal; it has no coordinates to give.
    # MEH-4423 (T9): or at a market stand — a market_stand row with a town.
    if any((name or "").strip() for name in (producer.partner_stores or [])):  # type: ignore[union-attr]
        return True
    return any(
        loc.kind == "market_stand" and (loc.city or "").strip()
        for loc in producer.locations or []
    )


def _delivers_somewhere(producer: Producer) -> bool:
    """Nationwide, or at least one named city."""
    if producer.delivery_nationwide:
        return True
    return any((area.city or "").strip() for area in (producer.delivery_areas or []))


def _has_location(producer: Producer) -> bool:
    """True when the business has told us where it is — by whichever of the
    two shapes applies to it.

    Mirrors producer-completeness.js:50-72 + producer-points.js, which is what
    the dashboard checklist shows the owner. The two must agree: a checklist
    row that reads done while the server 422s on the same field is the worst
    possible version of this feature.

    MEH-213: a delivery-only business intentionally has NO lat/lng, so
    demanding coordinates from it would make submission unreachable. For that
    shape the location signal is the delivery declaration instead — nationwide,
    or at least one named city.

    MEH-904 / MEH-1838: the cities come from the `delivery_areas` ROWS. The
    flat `delivery_cities` column is gone (MEH-903) and was never written by any
    registration path, so reading it here would evaluate empty for every
    business and silently block every delivery-only submission.
    """
    if producer.has_physical_location is False:  # type: ignore[comparison-overlap]
        if not producer.offers_delivery:
            return _sold_through_others(producer)
        return _delivers_somewhere(producer)

    # Physical location: a `producer_locations` row with usable coordinates.
    #
    # MEH-1938 chunk 5a (Contract): the `Producer.lat/lng` fallback that used
    # to sit under this loop is GONE. It covered the Expand overlap — rows
    # predating `producer_locations` — and every write path now creates the
    # row (registration MEH-1939, admin MEH-2059, import MEH-2140, both seeds
    # MEH-2056), with revision 7c1e2a9f4b3d backfilling the rest. Measured on
    # staging 02/09 before this landed: zero producers with coordinates and no
    # location row, so nothing this gate governs changed hands.
    #
    # Still the fail-closed direction the docstring above demands: a producer
    # with no rows, or rows without usable coordinates, reads as MISSING, not
    # as satisfied. (A relationship that fails to LOAD raises, as it always
    # did — this guards the empty case, not the exception case.)
    return any(
        _is_usable_coord(loc.lat) and _is_usable_coord(loc.lng)
        for loc in producer.locations or []
    )


def _states_store_hours(producer: Producer) -> bool:
    """Hours of the primary location, else the business-level field. The same
    hours the card's «חנות» reads (producer_queries._attach_sells_on_site)."""
    hours = [loc.opening_hours for loc in producer.locations or [] if loc.is_primary]
    return any((h or "").strip() for h in [*hours, producer.opening_hours])


def declares_receiving(producer: Producer, *, experiences: int | None = None) -> bool:
    """MEH-4467: does the page say how customers get what the business sells?

    Delivery to a named city or nationwide, a pickup point or a market stand,
    other stores that sell it, or a place to come to: with opening hours or
    «בתיאום מראש». An address alone does not say it. Delivery with no city does
    not either: the card and the delivery filter show nothing for it.

    An organizer (ADR-036) and a host who only holds workshops hand over no
    goods, so nothing is asked of them.

    Reads columns and relations, never the transient `delivers` /
    `offers_pickup` / `sells_on_site`: the owner's routes do not attach those.
    The browser's copy is lib/submission-gate.js; both are held to
    tests/fixtures/receiving_cases.json.
    """
    if getattr(producer, "kind", "producer") == "organizer":
        return True
    if producer.offers_delivery and _delivers_somewhere(producer):
        return True
    if any(
        loc.kind in ("pickup", "market_stand")
        and ((loc.city or "").strip() or (loc.address or "").strip())
        for loc in producer.locations or []
    ) or any((name or "").strip() for name in (producer.partner_stores or [])):  # type: ignore[union-attr]
        return True
    if producer.has_physical_location is not False and (  # type: ignore[comparison-overlap]
        producer.by_arrangement or _states_store_hours(producer)
    ):
        return True
    if producer.products or []:
        return False
    if experiences is None:
        experiences = owner_experiences_count(producer)
    return experiences > 0


def _has_offering(producer: Producer, experiences: int | None) -> bool:
    """A product, or (MEH-4423) a workshop that is not rejected."""
    if producer.products or []:
        return True
    if experiences is None:
        experiences = owner_experiences_count(producer)
    return experiences > 0


def submission_missing_items(
    producer: Producer,
    *,
    upcoming_events: int | None = None,
    email_verified: bool | None = None,
    experiences: int | None = None,
) -> list[str]:
    """The requirement codes this producer has NOT satisfied, in canonical
    order. An empty list means "ready to submit".

    Every check is written as "prove it is present", never "prove it is
    absent", so a relation that fails to load reads as MISSING rather than as
    satisfied — the fail-closed direction. The cost of a false "missing" is
    one confused owner; the cost of a false "ready" is an unreviewable row in
    the admin queue, which is the bug this whole ticket exists to remove.

    `upcoming_events` / `email_verified` let a list caller pass facts it read
    for many rows in one query (admin_draft_missing); None → read here.
    """
    if getattr(producer, "kind", "producer") == "organizer":
        return _organizer_missing_items(producer, upcoming_events)

    missing: list[str] = []

    # MEH-799: `images` is ARRAY(Text) with default=[], so an untouched row can
    # be [] OR None depending on how it was inserted. `or []` normalises both.
    if not (producer.images or []):
        missing.append(MISSING_IMAGE)

    # Etsy precedent (Sapir 16/08): one product minimum. A business page with
    # an empty catalog gives a customer nothing to act on. Matches the
    # dashboard checklist's CHECKLIST_PRODUCTS_MIN = 1 — deliberately NOT
    # badges.js PRODUCTS_MIN = 3, which is the auto-badge threshold and was
    # decoupled from onboarding in MEH-1238.
    #
    # MEH-4423 (business types, T8): a workshop host whose offering IS her
    # workshops has no product to list. A submitted workshop (not rejected)
    # satisfies the same requirement, the way an Airbnb Experience is itself
    # the listing. `experiences` lets a list caller pass the count.
    if not _has_offering(producer, experiences):
        missing.append(MISSING_PRODUCT)

    if not (producer.categories or []):
        missing.append(MISSING_CATEGORY)

    has_location = _has_location(producer)
    if not has_location:
        missing.append(MISSING_LOCATION)

    # With no place of its own, the location row already asks for the delivery
    # cities or the store: naming the same gap twice would be two rows for one
    # fix. A place to visit has both questions: where, and how or when.
    asked_already = producer.has_physical_location is False and not has_location  # type: ignore[comparison-overlap]
    if not asked_already and not declares_receiving(producer, experiences=experiences):
        missing.append(MISSING_RECEIVING)

    # MEH-745: the WhatsApp number is the channel every customer contact runs
    # through, so an unverified one makes an approved page useless.
    #
    # `phone_verified` is the signal, NOT a status value — pending_nudge read
    # `status == "pending_whatsapp"` before this module existed, and under the
    # draft state machine that status stopped being reachable for a new
    # registration (it was removed outright in MEH-2124), so keying on it would
    # have reported every draft as phone-verified and opened the gate for
    # nobody's benefit. The column is written by
    # producer_me_review.py:confirm_phone_otp independently of status, which is what
    # makes it correct for a draft.
    if not producer.phone_verified:
        missing.append(MISSING_PHONE_VERIFIED)

    if email_verified is None:
        email_verified = owner_email_verified(producer)
    if not email_verified:
        missing.append(MISSING_EMAIL_VERIFIED)

    return missing


def owner_email_verified(producer: Producer) -> bool:
    """True when a user owning this business has confirmed her email
    (`User.email_verified`; Google sign-in sets it at signup). Read through
    the row's own session, like `upcoming_events_count`. No session, or no
    owner row → False, i.e. MISSING: fail-closed, the same direction as every
    other check here."""
    session = object_session(producer)
    if session is None or producer.id is None:
        return False
    return (
        session.query(User.id)
        .filter(User.producer_id == producer.id, User.email_verified.is_(True))
        .first()
        is not None
    )


# MEH-4423: a workshop that still counts as the business's offering. A
# rejected one does not; one waiting for review or for changes does, because
# the business page itself is reviewed by hand before it goes live.
LIVE_EXPERIENCE_STATUSES = ("pending", "approved", "changes_requested")


def live_experience_filter() -> tuple[Any, ...]:
    """Not rejected, not cancelled by the host (is_active), and still ahead:
    a dated workshop on or after Israel's today, or one that repeats or is
    booked by arrangement (its event_date is only the first date)."""
    return (
        Experience.status.in_(LIVE_EXPERIENCE_STATUSES),
        Experience.is_active.is_(True),
        or_(
            Experience.event_date >= israel_today(),
            Experience.is_recurring.is_(True),
            Experience.by_arrangement.is_(True),
        ),
    )


def owner_experiences_count(producer: Producer) -> int:
    """Workshops (Experience rows) hosted by a user who owns this business,
    not rejected. Read through the row's own session. No session, or no owner
    → 0, i.e. MISSING: fail-closed, like every other check here."""
    session = object_session(producer)
    if session is None or producer.id is None:
        return 0
    return (
        session.query(Experience.id)
        .join(User, User.id == Experience.host_user_id)
        .filter(User.producer_id == producer.id, *live_experience_filter())
        .count()
    )


def is_host_page(producer: Producer) -> bool:
    """MEH-4467: a market organizer, or a workshop host who lists no product.
    In copy, what they have here is «העמוד», and every other business has
    «החנות»."""
    if getattr(producer, "kind", "producer") == "organizer":
        return True
    return not (producer.products or []) and owner_experiences_count(producer) > 0


def upcoming_events_count(producer: Producer) -> int:
    """Active events on or after Israel's today — the organizer's one content
    requirement. Read through the row's own session (Event.producer has no
    back-reference). No session attached → 0, i.e. MISSING: fail-closed, same
    direction as every other check here."""
    session = object_session(producer)
    if session is None or producer.id is None:
        return 0
    return (
        session.query(Event)
        .filter(
            Event.producer_id == producer.id,
            Event.is_active.is_(True),
            Event.event_date >= israel_today(),
        )
        .count()
    )


def attach_upcoming_events_count(producer: Producer) -> None:
    """Set the transient `upcoming_events_count` that ProducerOwnerOut serializes
    (the client gate mirror reads it). Organizers only — a business never
    reads it, so it keeps the schema default 0 without an extra query."""
    if getattr(producer, "kind", "producer") == "organizer":
        producer.upcoming_events_count = upcoming_events_count(producer)  # type: ignore[attr-defined]  # transient, read by ProducerOwnerOut


def attach_owner_email_verified(producer: Producer) -> None:
    """Set the transient `owner_email_verified` that ProducerOwnerOut
    serializes, so the client gate mirror (lib/submission-gate.js) reads the
    same fact the server gate reads (MEH-3660). Businesses only, like
    attach_upcoming_events_count for organizers: the organizer gate has no
    email row, so an organizer keeps the schema default without a query."""
    if getattr(producer, "kind", "producer") != "organizer":
        producer.owner_email_verified = owner_email_verified(producer)  # type: ignore[attr-defined]  # transient, read by ProducerOwnerOut
        # MEH-4423: the client gate counts a workshop as the offering too.
        producer.owner_experiences_count = owner_experiences_count(producer)  # type: ignore[attr-defined]  # transient, read by ProducerOwnerOut


def _organizer_missing_items(
    producer: Producer, upcoming_events: int | None = None
) -> list[str]:
    """MEH-2460: the organizer gate — photo, description, ≥1 upcoming event,
    verified WhatsApp. Same fail-closed shape as the business gate above; the
    phone requirement stays because the approval gate (admin.py, MEH-2121)
    requires it of every row and a gate that let her submit into a guaranteed
    approval failure would be the MEH-2100 bug in another form."""
    missing: list[str] = []
    if not (producer.images or []):
        missing.append(MISSING_IMAGE)
    description = (producer.description or "").strip()
    if not description or description in DEFAULT_PRODUCER_DESCRIPTIONS:
        missing.append(ORGANIZER_MISSING_DESCRIPTION)
    # MEH-3409: a list caller passes the count it batched for every row, so
    # the admin drafts list stays one query; everyone else reads it here.
    if upcoming_events is None:
        upcoming_events = upcoming_events_count(producer)
    if upcoming_events < 1:
        missing.append(ORGANIZER_MISSING_EVENT)
    if not producer.phone_verified:
        missing.append(MISSING_PHONE_VERIFIED)
    return missing
