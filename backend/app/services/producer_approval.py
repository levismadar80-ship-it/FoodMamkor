"""
Module:    producer_approval
Purpose:   What approving a business page does to its row: slug guard and
           minting, the approvable-state check, applying the approved state
           and persisting it with slug-collision retry.
Does NOT:  Expose HTTP routes (routers/admin_decisions.py) or send the
           owner any message (services/admin_producer_emails.py builds them).
Split out of routers/admin.py (MEH-3267); the code is moved verbatim.
"""

import logging
import re
from collections.abc import Callable
from typing import Any, NamedTuple
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError, InvalidRequestError
from sqlalchemy.orm import Session

from app.services.producer_queries import business_not_found
from app.api_errors import api_error_detail
from app.models import Producer
from app.models.product_orders import ProducerOrderSettings
from app.services import retired_slugs  # MEH-2528
from app.services.license_validation import categories_require_license
from app.services.product_order_menu import home_pickup_clause
from app.services.submission_gate import declares_receiving
from app.slug_utils import (
    LATIN_SLUG_MAX,
    cap_slug,
    is_latin_slug,
    handle_from_instagram,
    is_reserved,
    latin_city_suffix,
    latin_slug,
    rejected_characters,
    slugify,
)

logger = logging.getLogger(__name__)


# Both refusals of a typed address say it; without it the form said «try again».
SLUG_LETTERS = "כתובת החנות יכולה להכיל רק אותיות באנגלית, ספרות ומקפים, עד 40 תווים"


def _guard_supplied_slug(raw: str) -> None:
    """Validate a slug an admin typed, before it is normalised into one.

    MEH-2020. Two rejections, and the order between them is the ruling's, not a
    detail: **reserved is asked first, of the raw value under NFKC + casefold.**
    Ask it of `_slugify(raw)` instead and the fullwidth "ａbout" reports as a
    charset error, because the stripping already removed the character that made
    it reserved — the same word, refused for the wrong reason and with an error
    message that sends the admin to fix the wrong thing.

    The charset rejection is a 422 carrying a code, the offending characters and
    the sentence the form shows (a code alone read as «try again», MEH-4467).
    The reserved rejection keeps its
    existing 400 and its existing Hebrew string: changing a live contract that
    nothing in this ticket asked about is scope this change does not own.
    """
    if is_reserved(raw):
        raise HTTPException(
            status_code=400, detail="שם זה שמור לשימוש האתר. בחרי שם אחר."
        )
    bad = rejected_characters(raw)
    if bad:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "slug_charset_not_allowed",
                "message": SLUG_LETTERS,
                "characters": bad,
            },
        )
    # MEH-3336: a typed slug must be Latin. Asked of the normalised form the
    # write path stores (lower-case, spaces → hyphens), so "Sandra Perot" is
    # accepted as "sandra-perot" and "סנדרה" is refused with its characters.
    normalised = re.sub(r"\s+", "-", raw.strip().lower())
    if not is_latin_slug(normalised):
        non_latin = sorted({c for c in normalised if not re.match(r"[a-z0-9-]", c)})
        raise HTTPException(
            status_code=422,
            detail={
                "code": "slug_not_latin",
                "message": SLUG_LETTERS,
                "characters": non_latin,
            },
        )


def _slug_is_free(db: Session, candidate: str, exclude_id: UUID | None = None) -> bool:
    """Not reserved, not retired (MEH-2528) and held by no other business."""
    if is_reserved(candidate) or retired_slugs.is_retired(
        db, candidate, owner_id=exclude_id
    ):
        return False
    q = db.query(Producer).filter(Producer.slug == candidate)
    if exclude_id:
        q = q.filter(Producer.id != exclude_id)
    return q.first() is None


def _free_variant(db: Session, producer: Producer, base: str) -> str:
    """`base` when it is free, else the variant `_ensure_unique_slug` would mint.

    Asked first so the common case (a free address) never calls
    `_ensure_unique_slug`, whose call count the MEH-1817 / MEH-2017 race
    harnesses rely on.
    """
    if not base or _slug_is_free(db, base, producer.id):  # type: ignore[arg-type]
        return base
    return _ensure_unique_slug(db, base, exclude_id=producer.id, city=producer.city)  # type: ignore[arg-type]


def _ensure_unique_slug(
    db: Session,
    base_slug: str,
    exclude_id: UUID | None = None,
    city: str | None = None,
) -> str:
    """Return a slug that is unique, not reserved and not retired.

    MEH-3336: on a collision the business's town is appended
    ("sandra-perot-prds-chna-krkor") before any number. The `-2, -3` counter
    is the last resort only — when no town is known, or the town variant is
    taken too — because a loop that can run out of candidates must still end.

    MEH-2528: a retired slug (the URL of a deleted or renamed business, see
    services/retired_slugs.py) counts as taken, so an old link never resolves
    to a different business. `exclude_id` is also the owner the retired check
    exempts: a business may go back to a slug it retired itself.
    """
    if not base_slug:
        return base_slug

    def _free(candidate: str) -> bool:
        return _slug_is_free(db, candidate, exclude_id)

    if _free(base_slug):
        return base_slug
    # MEH-3336 (review): the suffix is fitted INSIDE the 40-char cap — the
    # base is cut on a word boundary to make room, so a collision slug is
    # still a valid Latin slug the admin can type back.
    suffix = latin_city_suffix(city)
    stem = (
        f"{cap_slug(base_slug, LATIN_SLUG_MAX - 1 - len(suffix))}-{suffix}"
        if suffix
        else base_slug
    )
    if suffix and _free(stem):
        return stem
    counter = 2

    def _numbered(n: int) -> str:
        return f"{cap_slug(stem, LATIN_SLUG_MAX - 1 - len(str(n)))}-{n}"

    while not _free(_numbered(counter)):
        counter += 1
    return _numbered(counter)


_HAS_LATIN_LETTER = re.compile(r"[A-Za-z]")


def assert_slug_decided(
    db: Session, producer: Producer, typed_slug: str | None
) -> str | None:
    """MEH-3914: a business's public address is seen by a person before it goes live.

    Returns the normalised slug the admin typed (or None). When the admin typed
    none, the row has no slug, there is no Instagram handle and the name has
    no Latin letter, the address would be a machine transliteration nobody
    looked at — so this answers 422 `slug_required` with that transliteration
    as the suggestion, and the admin approves again with `?slug=`.

    The Instagram handle and a Latin name are a slug the business already
    wrote in Latin letters, so they pass as before (Shopify / Etsy derive the
    handle and let the admin edit it; here we only stop where no human wrote
    any Latin at all).

    Called by the two handlers that publish (approve, publish-with-consent),
    not by `_assert_approvable`: the un-pause path (toggle-status) reuses those
    gates and has no way to take a slug.
    """
    if typed_slug:
        _guard_supplied_slug(typed_slug)
        chosen = slugify(typed_slug) or None
        if chosen:
            # A typed address that is taken is not silently suffixed: the admin
            # chose it, so she sees the free variant and confirms that instead.
            free = _free_variant(db, producer, chosen)
            if free != chosen:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "slug_taken",
                        "message": "הכתובת הזאת כבר תפוסה. בדקי את ההצעה ואשרי אותה.",
                        "suggested": free,
                    },
                )
        return chosen
    if producer.slug or handle_from_instagram(producer.instagram):  # type: ignore[arg-type]
        return None
    if _HAS_LATIN_LETTER.search(producer.name or ""):  # type: ignore[arg-type]
        return None
    raise HTTPException(
        status_code=422,
        detail={
            "code": "slug_required",
            "message": "לבית העסק אין עדיין כתובת באנגלית. בדקי את ההצעה ואשרי אותה.",
            "suggested": _free_variant(db, producer, latin_slug(producer.name)),  # type: ignore[arg-type]
        },
    )


def _mint_slug_if_absent(
    db: Session, producer: Producer, typed_slug: str | None = None
) -> None:
    """MEH-1817 — publish-time canonicalization of the producer's URL.

    Self-registration (`auth.py`, both branches) builds `Producer(...)` with no
    slug, and `_slugify` ran only on the admin-create / admin-update / import
    paths — so a self-registered business stayed `slug=NULL` forever and its
    public page fell back to `/producer/{uuid}`, losing the Hebrew URL the
    catalog's SEO is built on.

    Approval rather than registration: the name can still change during review,
    and a slug minted from a name that then changes is worse than none — it is
    a wrong URL that has to be redirected.

    Guarded on `not producer.slug`, so re-approving a business never rewrites
    an existing (possibly admin-chosen) slug.

    `or None` is load-bearing: `_ensure_unique_slug` returns "" unchanged for an
    empty base, so a name that slugifies to nothing must leave the column NULL.
    An empty string is neither a slug nor NULL — it breaks the id-URL fallback's
    NULL check AND satisfies the `not producer.slug` guard forever after, so no
    later approval could repair it.
    """
    if not producer.slug:
        # MEH-3336: a Latin slug, from the Instagram handle or the name.
        minted = _ensure_unique_slug(
            db,
            # MEH-3914: the slug the admin confirmed wins over the suggestion.
            typed_slug or latin_slug(producer.name, instagram=producer.instagram),  # type: ignore[arg-type]
            city=producer.city,  # type: ignore[arg-type]
        )
        producer.slug = minted or None  # type: ignore[assignment]


def _apply_approval_state(producer: Producer) -> None:
    """The complete set of column writes that "approved" means.

    Single owner, because `_persist_approval`'s retry path must re-apply every
    one of them after `db.rollback()` discards the first attempt. Two copies of
    this list would drift the moment a fourth field joins approval: the handler
    would set it, the rollback would discard it, and the retry would commit a
    row missing it — silently, and only on the collision path, which is the one
    path no ordinary test exercises.

    The slug is deliberately NOT here. It is minted by `_mint_slug_if_absent`,
    which needs the session (it queries for collisions) and must run *after*
    the re-read on the retry path so it sees the winner's committed slug.
    """
    producer.status = "approved"  # type: ignore[assignment]
    # MEH-1011: clear the request-changes trail on approve — the completion
    # request (if any) is resolved once the business is approved.
    producer.requested_changes = None  # type: ignore[assignment]
    producer.changes_requested_at = None  # type: ignore[assignment]
    # MEH-2210: symmetric clearing of the rejection trail — an approved
    # business must not carry a stale "לא אושרה" reason into its dashboard
    # (the banner reads producer_rejection_reason off GET /auth/me).
    # `resubmission_count` is deliberately NOT reset: it is history, and the
    # cap is per business, not per rejection.
    producer.rejection_reason = None  # type: ignore[assignment]
    producer.rejection_reason_code = None  # type: ignore[assignment]


class ApprovalOverrides(NamedTuple):
    """The admin's explicit "yes, I have checked this out-of-band" flags.

    MEH-2121. Bundled rather than threaded as two more booleans because
    `_persist_approval` already takes five arguments and `max-args = 5` is
    enforced on this file (`backend/pyproject.toml:116`; this file carries no
    per-file-ignore, unlike producers.py / auth.py). A sixth positional would
    have to be paid for by widening that ignore list, which is the wrong
    direction — so the bundle keeps both signatures at their current width and
    a third override, if one ever arrives, costs nothing.

    Both default False: the guards are ON unless an admin explicitly asks for
    the door, which is the MEH-971 property this mirrors.
    """

    unverified_phone: bool = False
    # MEH-3914: the English address the admin confirmed (normalised by
    # assert_slug_decided). Only used when the row has no slug yet.
    slug: str | None = None


NO_RECEIVING = api_error_detail(
    "approve_no_receiving",
    "אי אפשר לפרסם חנות שלא כתוב בה איך מקבלים את הסחורה. "
    "צריך אחד מאלה: שעות פתיחה, «בתיאום מראש», נקודת איסוף, דוכן בשוק, "
    "אזורי משלוח או נקודת מכירה בעסק אחר.",
)


def _collected_at_home(db: Session, producer: Producer) -> bool:
    """MEH-4786's third way to collect: site orders picked up at the main
    address. Asked here and not in the submit gate: a draft takes no orders
    yet, a paused business coming back to the site may."""
    return (
        db.query(ProducerOrderSettings.producer_id)
        .filter(ProducerOrderSettings.producer_id == producer.id, home_pickup_clause())
        .first()
        is not None
    )


def says_how_received(db: Session, producer: Producer) -> bool:
    """MEH-4467: what a page needs on its way to the site, for approval and for
    an accepted owner invite (invite_gate.content_gaps)."""
    return declares_receiving(producer) or _collected_at_home(db, producer)


RECEIVING_REQUIRED = api_error_detail(
    "receiving_required",
    "השינוי לא נשמר. בחנות שכבר באתר צריכה להישאר לפחות דרך אחת לקבל מכם: "
    "שעות פתיחה, בתיאום מראש, נקודת איסוף, דוכן בשוק, חנויות שמוכרות או אזורי משלוח.",
)


def live_and_says_how(db: Session, producer: Producer) -> bool:
    """MEH-4467: asked BEFORE a save, for assert_still_says_how after it. False
    for a page that is not on the site, and for one that went live without the
    answer: both may go on saving anything."""
    return bool(producer.status == "approved") and says_how_received(db, producer)


def assert_still_says_how(db: Session, producer: Producer, before: bool) -> None:
    """A save on a live page may change the way customers receive the goods, not
    remove the last one. Called right before the commit; the raise drops the
    whole save. Every route that writes the page's hours, delivery, stores or
    places calls the pair (test_meh4467_receiving_kept)."""
    if not before:
        return
    db.flush()
    db.expire(producer, ["locations", "delivery_areas", "products"])
    if not says_how_received(db, producer):
        raise HTTPException(status_code=422, detail=RECEIVING_REQUIRED)


def commit_still_saying_how(db: Session, producer: Producer, before: bool) -> None:
    """assert_still_says_how, then the save: the end of a page edit by its owner
    or the admin (MEH-4467)."""
    assert_still_says_how(db, producer, before)
    db.commit()
    db.refresh(producer)


def approval_refusal(
    db: Session, producer: Producer, overrides: ApprovalOverrides
) -> str | dict[str, Any] | None:
    """Why this page cannot go live yet, as the refusal's `detail`; None
    when nothing stops it. Asked by the approval itself (`_assert_approvable`)
    and by the approval list, which says it before she presses (MEH-2359)."""
    # MEH-799: approval gate — a business never goes public without at least
    # one photo. Validation only (no schema change); registration/publish
    # flows untouched — the gate lives at the moment of approval.
    if not producer.images:
        return "לא ניתן לאשר בית עסק ללא תמונה. בקשי מבעלת העסק להעלות תמונה אחת לפחות."
    # MEH-4467 (Sapir 26/12/2026): no page goes live without saying how customers
    # get the goods. No override on purpose: the answer is one field away, and
    # «בתיאום מראש» is one of the answers. A page that is already live is never
    # taken down by this; it is asked here only on its way (back) to the site.
    if not says_how_received(db, producer):
        return NO_RECEIVING

    # MEH-2121: the WhatsApp number is the channel every customer contact runs
    # through, so approving an unverified one publishes a page whose only CTA
    # may go nowhere. submission_gate makes the same argument for the owner's
    # submit gate; this is the approve-time mirror, for the older/bypassing
    # routes that reach approval without having passed it.
    #
    # 422, matching the photo and licence gates directly above — this is an
    # approve-time CONTENT gate, and this file's split is 422 for those, 409 for
    # status transitions (the draft blocks in the two handlers, MEH-769's
    # toggle guard, request_producer_changes').
    #
    # RULED by Sapir 18/08, and recorded because the ticket said otherwise: the
    # MEH-2121 AC specified 409 here. That was a spec error, caught
    # independently by this PR's Phase 0 and by the CI reviewer, and corrected
    # before merge rather than after a client had branched on it. The card's
    # description now matches. Do not "restore" 409.
    if not producer.phone_verified and not overrides.unverified_phone:
        return "לא ניתן לאשר בית עסק ללא אימות מספר הוואטסאפ. בקשי מבעלת העסק לאמת את המספר, או אשרי עם דריסה מפורשת."
    return None


def _assert_approvable(
    db: Session, producer: Producer, overrides: ApprovalOverrides, admin_id: UUID
) -> None:
    """The approval gates, in one owner, run against the row being written.

    MEH-2017. These lived inline in `approve_producer` and therefore ran only
    against the object fetched at the top of that handler. `_persist_approval`'s
    retry path re-reads the row after a rollback, so a producer whose photos or
    license number were cleared inside that window could be approved by the
    retry although the main path would have rejected it — and `_persist_approval`
    was the only place in the codebase able to approve without passing a gate.

    One function called twice, deliberately not a validator layer or a
    decorator: there are two call sites and no third is expected.

    The override warning lives HERE rather than in the handler so the retry path
    is audited too. A silent override on the one path this function exists to
    protect would be the same defect wearing a smaller diff.
    """
    # MEH-2908: judge the row as it stands NOW, not as it stood when the
    # handler loaded it.
    #
    # Without this line the gates below read `producer` from the admin
    # session's identity map, populated by the load at the top of
    # `approve_producer`. An owner who changes the profile inside that window
    # — measured with the gallery, where it publishes a business with no
    # photo and sends her the «ברוכים הבאים למהמקור» mail in the same call —
    # has the gate pass on content that is already gone. MEH-2907's
    # `test_the_gate_judges_the_row_as_it_stands` is the measurement, and it
    # fails if this line is removed.
    #
    # A refresh and not a lock: `_lock_producer_updates`' advisory key is
    # deliberately scoped so it does NOT block admin approve (MEH-2007), and
    # this does not change that. It narrows the window to the gap between
    # this SELECT and the commit instead of closing it — the same shape
    # `_persist_approval` already relies on by re-running these gates after
    # its rollback (MEH-2017). A true close needs the locking decision
    # reopened, which is not what this fixes.
    #
    # Safe on both call sites: nothing has been assigned to `producer` by
    # either caller at this point — the handler has only read `status`, and
    # the retry path re-queries the row — so no pending change is discarded.
    # MEH-2941: a business deleted from another session inside that window is
    # gone, and answers like any missing business, not with a 500.
    try:
        db.refresh(producer)
    except InvalidRequestError:
        raise business_not_found() from None

    refusal = approval_refusal(db, producer, overrides)
    if refusal:
        raise HTTPException(status_code=422, detail=refusal)
    # MEH-3026 (Sapir 21/11): a missing licence no longer blocks approval. The
    # business goes live without the «מאומת» badge, which only the document
    # check (`verified_at`, trust_tier.py) grants. It replaces the MEH-971
    # chunk-4 422 and its `?allow_without_license` override.
    # DO NOT re-add a licence 422 here — the ruling is "not a blocker".
    category_ids = [c.id for c in producer.categories]
    license_missing = not (producer.producer_license_number or "").strip()
    if license_missing and categories_require_license(db, category_ids):
        # Audit trail, unchanged in shape from the override log it replaces.
        logger.warning(
            "approve_producer: approved without a licence number, producer %s by admin %s",
            producer.id,
            admin_id,
        )

    if not producer.phone_verified and overrides.unverified_phone:
        # Same audit shape as the license override directly above — a log line,
        # deliberately, because that is the mechanism this repo already uses.
        logger.warning(
            "approve_producer: unverified-phone override for producer %s by admin %s",
            producer.id,
            admin_id,
        )


# MEH-4443 C4: revision 5c1e9a7d3b20 renames the constraint to the naming
# rule's name. Both are accepted so a deploy where the code and the rename
# land seconds apart still retries a slug collision.
# LEGACY(2027-02-28, MEH-4443) — drop "producers_slug_key" once production runs 5c1e9a7d3b20.
SLUG_UNIQUE_CONSTRAINTS = frozenset({"uq_producers_slug", "producers_slug_key"})


def _is_slug_collision(exc: IntegrityError) -> bool:
    """True only for a `producers.slug` unique violation.

    `db.commit()` flushes the WHOLE session, so a bare `except IntegrityError`
    around it catches any constraint violation on any pending row — not just
    the one this function is recovering from. Retrying an unrelated violation
    is the dangerous branch: the rollback discards it, the retry re-applies
    only the approval columns, and the request commits a partially-applied
    transaction and returns 200. A wrong row, silently, on the path nothing
    exercises.

    So the default is to **re-raise**. `uq_producers_slug` is the only unique
    constraint on `producers` today (verified against `pg_constraint`), but
    that is a fact about today's schema, not an invariant — this check is what
    makes a future second unique index surface as a 500 with its real cause
    instead of being swallowed by a retry meant for slugs.

    Falls back to the message text when the driver exposes no `diag` (psycopg2
    populates it; SQLite and some wrappers do not), and re-raises when neither
    source names the constraint. Unknown means raise, never retry.
    """
    orig = getattr(exc, "orig", None)
    constraint: str | None = getattr(
        getattr(orig, "diag", None), "constraint_name", None
    )
    if constraint:
        return constraint in SLUG_UNIQUE_CONSTRAINTS
    message = str(orig or exc)
    return any(name in message for name in SLUG_UNIQUE_CONSTRAINTS)


def _persist_approval(  # noqa: PLR0913 — +before_commit (MEH-3535)
    db: Session,
    producer_id: UUID,
    producer: Producer,
    overrides: ApprovalOverrides,
    admin_id: UUID,
    before_commit: Callable[[Producer], None] | None = None,
) -> Producer:
    """Mint the slug and commit, retrying once on a unique-slug collision.

    MEH-3535: `before_commit` runs right before each commit, after the slug is
    minted, so whatever it adds (the approval email's outbox row) lands in the
    same commit — and is added again on the retry, since the rollback dropped
    it.

    `producers.slug` is UNIQUE (`models/models.py:112`) and `_ensure_unique_slug`
    is SELECT-then-return with no lock, so two admins approving two same-named
    businesses in one window both see the candidate free and both take it. The
    second commit then violates the constraint.

    That exposure is NEW and belongs to MEH-1817: before the mint, this handler
    never wrote `slug`, so it could not reach the constraint at all. Left
    uncaught it would be a raw 500 **and** roll back the entire transaction —
    the approval, the status flip, the requested-changes clear — so the losing
    admin's approval would fail silently with no notification sent.

    Recovery follows the house pattern (`reviews.py:288`, `reports.py:62`,
    `favorites.py:72`, `referrals.py:54`, `producer_me.py:228`): roll back and
    retry once. The retry re-reads the row, so `_ensure_unique_slug` now sees
    the winner's committed slug and suffixes past it.

    Not retried twice. A second collision would mean a third admin approving
    the same name in the same instant; letting that raise is more honest than
    looping, and a 500 whose cause is one frame up beats one nobody can explain.

    Only a `uq_producers_slug` violation is retried — see `_is_slug_collision`.
    """
    _mint_slug_if_absent(db, producer, overrides.slug)
    if before_commit:
        before_commit(producer)
    try:
        db.commit()
        return producer
    except IntegrityError as exc:
        db.rollback()
        if not _is_slug_collision(exc):
            raise
    producer = db.query(Producer).filter(Producer.id == producer_id).first()  # type: ignore[assignment]
    if not producer:
        raise business_not_found() from None
    # MEH-2017: the gates run on BOTH paths. This row is fresh from the database
    # and is the one about to be committed, so it is re-validated rather than
    # trusted from the pre-collision fetch — if another transaction stripped the
    # images or the license number inside the rollback window, this raises 422
    # exactly as the main path would have. One owner, called twice.
    _assert_approvable(db, producer, overrides, admin_id)
    _apply_approval_state(producer)
    _mint_slug_if_absent(db, producer, overrides.slug)
    if before_commit:
        before_commit(producer)
    db.commit()
    return producer
