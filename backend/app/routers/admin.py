import logging
from typing import Any, cast
from uuid import UUID

import httpx
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
)
from sqlalchemy import CursorResult, text
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.utils.clock import israel_today
from app.cloudinary_utils import CLOUDINARY_TIMEOUT_S, configure_cloudinary  # MEH-4443
from app.config import settings
from app.services.admin_digest import forget_shop_answers
from app.services.image_mirror import schedule_mirror  # MEH-4190
from app.services.booking_cancellations import (  # MEH-2498, MEH-3227
    delist_business,
    hide_business,  # MEH-2871
)
from app.services.product_order_guards import refuse_delete_with_open_orders  # MEH-3262
from app.services import (  # MEH-3180
    billing_closing,
    billing_receipt_details,
    billing_report,
)
from app.services import change_notices  # MEH-4467
from app.services import retired_slugs  # MEH-2528
from app.services import admin_passkey
from app.services import indexnow  # MEH-2852
from app.services.social_post_queue import queue_social_post_after_commit  # MEH-3327

# MEH-1242: SITE_DOMAIN is the single canonical domain constant. Import it —
# never re-declare the literal.
from app.database import get_db
from app.rate_limit import limiter
from app.models import (
    Producer,
    User,
)
from app.schemas.schemas import (
    LicenseExpiryReminderOut,
    ProducerAdminCreate,
    ProducerAdminOut,
    ProducerAdminUpdate,
    StoryCardUploadRequest,
)
from app.services.review_conflicts import (  # MEH-3258
    recompute_after_owner_unlinked,
    reviewed_by_owners_of,
)

# MEH-2020 — `_slugify` used to be a full copy of `slug_utils.slugify` here,
# and a third copy lived in `producer_import.py`. Three generators of a public
# URL is three chances to drift, and MEH-2021 already caught one docstring
# describing all three wrongly. The name stays so every call site and the
# MEH-2021 corpus keep working; only the body is gone.
from app.slug_utils import slugify as _slugify  # noqa: F401 — MEH-3843: the create/edit moved out; tests import the name from here
from app.services.admin_producer_reads import (  # MEH-3562
    admin_producer_list,
    admin_producer_or_404,
    admin_stats,
    license_expiry_reminders_for,
)
from app.services.admin_producer_writes import (  # MEH-3843
    admin_create_producer_row,
    admin_update_producer_row,
)
from app.services.producer_approval import (
    ApprovalOverrides,
    _assert_approvable,
    _ensure_unique_slug,  # noqa: F401 — MEH-3843: tests import it from here
)
from app.api_errors import api_error_detail, refuse_if_decided_since
from app.services.producer_queries import get_producer_or_404

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/producers", response_model=list[ProducerAdminOut])
def list_producers(  # noqa: PLR0913 — FastAPI query params + Depends, one per filter
    status: str | None = Query(
        None,
        pattern="^(draft|pending|approved|rejected|inactive|all)$",
    ),
    search: str | None = None,
    # MEH-1494 chunk B: the annual-review view. Default False so every existing
    # caller — the admin toolbar included — sees exactly the list it saw before.
    recommended_review_due: bool = Query(False),
    # Page freshness: live pages the owner has not confirmed for 60 days.
    freshness_stale: bool = Query(False),
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ProducerAdminOut] | list[Producer]:
    # MEH-3562: the filters, the queue order and the per-row enrichment live
    # in services/admin_producer_reads.py.
    return admin_producer_list(
        db,
        status=status,
        search=search,
        recommended_review_due=recommended_review_due,
        freshness_stale=freshness_stale,
    )


@router.post("/producers", response_model=ProducerAdminOut, status_code=201)
def admin_create_producer(
    data: ProducerAdminCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerAdminOut | Producer:
    """Admin-created producers are auto-approved — unless `as_draft`, which
    prepares an ownerless draft for the owner-claim link (MEH-2322)."""
    # MEH-3843: the create lives in services/admin_producer_writes.py.
    return admin_create_producer_row(db, data, background_tasks)


# MEH-3562: LICENSE_EXPIRY_REMINDER_WINDOW_DAYS and the selection live in
# services/admin_producer_reads.py.


@router.get("/license-expiry-reminders", response_model=LicenseExpiryReminderOut)
@limiter.limit("60/minute")
def license_expiry_reminders(
    request: Request,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> LicenseExpiryReminderOut:
    """MEH-2072: approved businesses whose licence expires within 30 days.

    Read-only. Nothing is sent, nothing is hidden, nothing is un-verified — v1
    policy is capture + remind, and the admin pulls this list herself. That is
    why this is a GET with no `dry_run` flag, unlike its kashrut sibling
    (admin_kashrut.py:154) which POSTs because it dispatches WhatsApp. Push is a
    future ticket.

    Selection, and every clause is load-bearing:

    * `license_expires_at IS NOT NULL` — NULL means "not captured yet", never
      "no expiry". Without this clause every producer predating MEH-2072 would
      appear in the reminder list forever, which is the failure that would get
      the whole feature switched off.
    * `>= israel_today()` — an already-lapsed licence is deliberately EXCLUDED.
      This mirrors the kashrut endpoint's reasoning: the list exists to catch a
      licence before it lapses. A lapsed one is a different problem needing a
      different action (that is the future enforcement decision), and letting it
      sit here would grow an unactionable backlog that buries the live rows.
    * `<= horizon` — the 30-day window.
    * `status == "approved"` — a pending business is already in the review
      queue, where the admin sees the licence anyway.

    Israel's calendar day, not UTC's: `license_expires_at` is a DATE column, and
    `israel_today()` is what makes the comparison calendar-day against
    calendar-day with no zone arithmetic (see the migration docstring).

    `60/minute`, matching the read-only `list_kashrut_requests`
    (admin_kashrut.py:36) rather than the `10/hour` its expiry-reminder sibling
    carries — that one is throttled hard because it DISPATCHES WhatsApp, and a
    read has no outbound side effect to ration.

    Note this is the first `@limiter.limit` in this module: `admin.py` currently
    has none at all. That is a pre-existing gap, not a local convention to copy
    — `backend/app/routers/CLAUDE.md` states the per-route limiter stack is
    mandatory here, so the new route follows the documented rule rather than the
    surrounding silence. Retro-fitting the rest of the module is out of scope.
    """
    return license_expiry_reminders_for(db, israel_today())  # MEH-3562


@router.put("/producers/{producer_id}", response_model=ProducerAdminOut)
def admin_update_producer(
    producer_id: UUID,
    # MEH-1287 chunk B: the ADMIN shape — ProducerUpdate plus the editor-only
    # fields. The owner PUT (producer_me.py) keeps ProducerUpdate, which is what
    # keeps `in_season_until` off the owner's schema entirely rather than merely
    # filtered out of it.
    data: ProducerAdminUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerAdminOut | Producer:
    # MEH-3843: the edit lives in services/admin_producer_writes.py.
    return admin_update_producer_row(db, producer_id, data, background_tasks)


# MEH-769 (HOT-002): the toggle is purely the visibility switch for an
# already-decided business — approved ⇄ inactive only. Any other source
# status (draft / pending / rejected) must go through the real
# approve_producer flow, which fires the MEH-509 side-effects (approval
# email, producer_approved_v2 WhatsApp, admin WhatsApp). Before this guard
# the bare `else` branch silently force-approved a REJECTED producer onto
# the public map, skipping every validation and notification.
_TOGGLEABLE_STATUSES = {"approved", "inactive"}


@router.post("/producers/{producer_id}/toggle-status", response_model=None)
def toggle_producer_status(
    producer_id: UUID,
    background_tasks: BackgroundTasks,
    # MEH-4467: a toggle flips whatever it finds, so a second «השהה» from an
    # old list put the page back live (app/api_errors.py).
    expected_status: str | None = Query(default=None, max_length=20),
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Toggle approved <-> inactive (hides from public listings).

    Refuses any other source status with 409 — use the approve/reject flow.
    """
    producer = get_producer_or_404(db, producer_id)
    # A second press waits for the first, and sees what it decided. Not the row
    # lock: the owner's own save must not wait (refuse_if_decided_since).
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
        {"k": f"toggle:{producer_id}"},
    )
    db.refresh(producer)
    refuse_if_decided_since(producer.status, expected_status, business=True)
    # MEH-769: block the rejected/pending → approved force-flip. Final user-
    # facing Hebrew lives in the frontend message key
    # (admin.producers.toggle.invalid_transition); this detail is the API
    # contract / fallback.
    if producer.status not in _TOGGLEABLE_STATUSES:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "admin_business_status_change_blocked",
                "לא ניתן לשנות סטטוס במצב הנוכחי. יש לאשר או לדחות את העסק דרך מסלול האישור.",
            ),
        )
    was_approved = producer.status == "approved"
    if not was_approved:
        # MEH-2945 (Sapir 11/11: block): un-pausing puts the page back on the
        # site, so it passes the same content gates as approval — photo,
        # licence, verified WhatsApp. Without this, a business edited (or whose
        # licence lapsed) while paused came back live with content no gate saw.
        # Only this direction: hiding a page is never gated. No overrides here
        # on purpose — an admin who means to publish past a gate uses the
        # approve flow, which takes the explicit overrides and logs them.
        # MEH-769's "no side-effects" rule is untouched: this adds a check, not
        # the approval email/WhatsApp.
        _assert_approvable(db, producer, ApprovalOverrides(), user.id)  # type: ignore[arg-type]
    if was_approved:
        # MEH-2974: suspending a live page REVOKES any outstanding owner
        # invite on it.
        #
        # Without this, `inactive` means two different things that the row
        # cannot tell apart — "hidden while the admin finishes building it"
        # and "taken down for cause" — and owner-invite acceptance publishes
        # the first. So an owner sitting on a week-old link could accept after
        # a suspension and put the page back on the site herself: an
        # unauthenticated endpoint reversing a moderation decision, with the
        # group buys this same function just cancelled left cancelled. Found
        # by the fresh reviewer on PR #4356.
        #
        # Killing the token rather than teaching the accept to distinguish the
        # two, because the row carries no bit to distinguish them with, and
        # because this is the direction that ADDS a constraint (workflow rule
        # 32): the admin's own panel already tells her to hide the page BEFORE
        # creating the link («שימי לב, הדף כבר באוויר…»), so the sanctioned
        # order is unaffected and only the out-of-order case loses its link —
        # one click to re-mint.
        #
        # An ACCEPTED invite is left alone: `owner_invite_accepted_at` is the
        # record that it happened, and the business has a real owner now.
        # MEH-2498: suspending takes the business off the site, so its live
        # group buys go with it — cancelled in the same commit, participants
        # mailed. Folded into the block above rather than left as a second
        # `if was_approved:` immediately after it: two consecutive identical
        # conditions read as though one of them guards something else.
        # The status flip, the invite revoke and delist_business are one
        # path, shared with blocking the owner (MEH-2871).
        hide_business(db, producer, background_tasks)
    else:
        producer.status = "approved"  # type: ignore[assignment]
        change_notices.page_back(db, producer)
    db.commit()
    # MEH-2852: hidden or back on the site — either way the page changed.
    indexnow.schedule(background_tasks, indexnow.producer_urls(producer))
    new_status = producer.status
    if not was_approved:
        # MEH-3327: back on the site — a post the pause cancelled is queued again.
        queue_social_post_after_commit(db, producer_id)
    return {"detail": "Status toggled", "status": new_status}


@router.delete("/producers/{producer_id}", response_model=None)
def admin_delete_producer(
    producer_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = get_producer_or_404(db, producer_id)
    refuse_delete_with_open_orders(db, producer.id)  # MEH-3262

    # MEH-1335: the owner photo is read before the delete and destroyed after
    # the commit (personal data). Every other image stays — MEH-4224 below.
    old_owner_photo_url = producer.owner_photo_url
    # MEH-3034: customers' review photos are their personal data, not the
    # business's content (MEH-4224 keeps only the latter): freed below.
    from app.models import ProducerReview, ReviewPhoto

    review_photo_urls = [
        str(url)
        for (url,) in db.query(ReviewPhoto.url)
        .join(ProducerReview, ReviewPhoto.review_id == ProducerReview.id)
        .filter(ProducerReview.producer_id == producer.id)
        .all()
    ]
    # MEH-2852: the page goes with the row — its URL is read before the delete.
    removed_urls = (
        indexnow.producer_urls(producer) if indexnow.is_public_owner(producer) else []
    )

    billing_closing.hold_for_delete(db, producer.id)  # MEH-3180
    # MEH-2503: a live group buy's participants are told before the cascade
    # removes it — same delisted email as a suspension (MEH-2498). Runs before
    # the unlink below: it reads User.producer_id to skip the owner herself.
    delist_business(db, producer, background_tasks, "deleted")  # MEH-3227
    # MEH-3180: while an owner is linked.
    billing_closing.close_account(db, producer)

    # MEH-747: unlink any user pointing at this producer BEFORE db.delete.
    # User.producer_id has no ondelete (models.py), so deleting the producer
    # while a self-registered owner still references it violates
    # fk_users_producer_id_producers → 500. Mirrors the auth.py::delete_account fix.
    # is_producer is also cleared: the producer is permanently gone, so the
    # "durable flag" no longer reflects reality, and leaving it True would
    # lock the owner out of re-registering (409 at auth.py — MEH-669 family).
    # role is reset to "consumer" for the same consistency reason:
    # require_producer (auth.py:268-273) gates on role ALONE, so a leftover
    # role="producer" with producer_id=NULL is an orphan that passes the dep
    # then 404s on every /producers/me* handler (producer_me.py:75-76).
    # Resetting role keeps the (role, producer_id) pair consistent — mirrors
    # the atomic set in the register flow (auth.py:511-514).
    # Admin-created producers have no linked user → update is a no-op.
    # MEH-3258: her reviews on other businesses stop being in conflict once
    # she is unlinked — read which ones now, recompute them after the commit.
    owner_reviewed = reviewed_by_owners_of(db, producer.id)
    linked = db.query(User).filter(User.producer_id == producer.id)
    demoted = linked.filter(User.role != "admin").all()
    # Refs MEH-4467: an admin linked to the page (a legacy row) stays an admin.
    # Deleting a business is not a way to take admin rights from someone.
    linked.filter(User.role != "admin").update(
        {"role": "consumer"}, synchronize_session=False
    )
    linked.update(
        {"producer_id": None, "is_producer": False}, synchronize_session=False
    )
    # After the users rows, the order every other writer locks them in.
    for owner in demoted:
        admin_passkey.forget_all(db, owner)
    db.flush()

    # MEH-2528: the deleted business's URL stays reserved — hard delete frees
    # the UNIQUE slot, and without the tombstone the next business with this
    # name would inherit every link to this one.
    retired_slugs.retire_slug(db, producer, "deleted")
    billing_report.forget_words(db, cast(UUID, producer.id))
    forget_shop_answers(db, str(producer.name))  # MEH-4467
    billing_receipt_details.forget_unused(db, cast(UUID, producer.id))

    # MEH-816: phone_otp_tokens cascade via the DB FK (ondelete=CASCADE) plus
    # passive_deletes=True on the Producer.otp_tokens backref (MEH-773 Chunk B),
    # so no explicit pre-delete is needed. DO NOT re-add one — passive_deletes
    # already pre-empts the NotNullViolation the old MEH-755 bulk-delete guarded.
    db.delete(producer)
    db.commit()
    recompute_after_owner_unlinked(db, owner_reviewed)  # MEH-3258
    indexnow.schedule(background_tasks, removed_urls)  # MEH-2852

    # MEH-4224: the business's own images (gallery, products, story card,
    # logo) are KEPT here: at Cloudinary for good, new ones in our own bucket
    # until the nightly clean-up (30 unused days, then 30 more under deleted/,
    # MEH-4225), longer than the backups live. The rows come back from the daily R2
    # backup; the images have no backup, so destroying them made a mistaken
    # delete unrecoverable. The cost is a few orphans per (rare) delete.
    # The owner photo is personal data, not business content, and still goes.
    from app.cloudinary_utils import destroy_image

    destroy_image(
        old_owner_photo_url,  # type: ignore[arg-type]
        context="admin.admin_delete_producer owner_photo",
        db=db,  # MEH-3247
    )
    for url in review_photo_urls:
        destroy_image(url, context="admin.admin_delete_producer review_photo", db=db)

    return {"detail": "Producer deleted"}


@router.get("/producers/{producer_id}", response_model=ProducerAdminOut)
@limiter.limit("60/minute")
def admin_get_producer(
    request: Request,
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerAdminOut | Producer:
    """MEH-2072: the single-producer admin read. There was none before, and the
    admin EDIT PAGE was loading the PUBLIC serializer instead.

    ## The bug this closes, measured rather than reasoned

    `app/[locale]/admin/producers/[id]/edit/page.js` fetched `GET /producers/{id}`
    -> `ProducerDetailOut`. That shape carries no admin-only field, by design.
    So `ProducerForm` hydrated every one of them as `""` (its `initial.X ?? ""`
    idiom), and because the form POSTs its whole state back, saving ANY edit
    wrote those blanks over the stored values:

        producer_license_number  '1234567'  ->  ''
        address                  'הרצל 1'   ->  None

    Silent, on every admin save, including a save that only changed the name.
    `producer_license_number` is the regulatory field the whole "licensed
    businesses only" promise rests on, so this was live data loss on the one
    column the promise depends on.

    Two things made it invisible. The form's own comment asserted that the page
    called `GET /admin/producers/{id}` "which exposes the raw
    producer_license_number" — describing this route, which did not exist and
    returned **405**. And the failure has no error surface: the PUT succeeds,
    the page redirects, and the value is simply gone.

    ## Why a new route rather than widening the public one

    Widening `ProducerDetailOut` would publish licence numbers and street
    addresses to every visitor — the exact inversion of the MEH-530 privacy
    precedent. The admin needs a different SHAPE, not more public data.

    ## Route ordering is load-bearing

    Declared AFTER `/producers/pending` (:977) and `/producers/rejection-presets`
    (:1132). FastAPI matches in declaration order, so registering this above
    either of them would swallow both literals into `{producer_id}` and answer
    them with a UUID-parse 422. Do not move it up.

    Mirrors the list endpoint's post-query enrichment exactly — `attach_badge_fields`
    then `_attach_aging` — because a single-row read that skipped them would
    serialise a silent `0` for `business_days_waiting` and default badges, which
    is the "looks measured and is not" failure `_attach_aging`'s own docstring
    warns about.
    """
    return admin_producer_or_404(db, producer_id)  # MEH-3562


# MEH-1406: admin home-products moderation endpoints removed from the live
# surface (was: GET /home-products/hidden, POST .../restore, DELETE .../{id},
# GET /home-products/flagged, POST .../approve, POST .../remove). The
# consumer home-cook feature was retired per brand LOCK (licensed
# businesses only), so its admin moderation queue is unmounted too. The
# HomeProduct model/schemas/tables are retained (no Alembic) — the /admin/stats
# counts below still read them; only the writable/queue endpoints are gone.


# MEH-587: admin Recipe endpoints removed (chunk 0/4) — see
# backend/alembic/versions/20260515_1430_d7e3c9a82f5b_meh_587_remove_zombie_recipes.py.


# --- MEH-53: Instagram story card ---


@router.post("/producers/{producer_id}/story-card", response_model=None)
def upload_story_card(
    producer_id: UUID,
    body: StoryCardUploadRequest,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Accept base64 JPEG canvas export, upload to Cloudinary, persist URL."""
    producer = get_producer_or_404(db, producer_id)

    # Strip the data-URI prefix to get raw base64
    data_uri = body.image_data
    if "," in data_uri:
        data_uri = data_uri.split(",", 1)[1]

    import base64

    try:
        raw = base64.b64decode(data_uri)
    except Exception:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "admin_image_data_invalid", "נתוני תמונה לא תקינים"
            ),
        )

    if not settings.cloudinary_cloud_name:
        # Dev fallback
        return {"url": f"/placeholder-image.png?id={producer_id}", "saved": False}

    try:
        import cloudinary
        import cloudinary.uploader

        configure_cloudinary()
        result = cloudinary.uploader.upload(
            raw,
            timeout=CLOUDINARY_TIMEOUT_S,  # MEH-4443
            folder=f"mehamakor/producers/{producer_id}",
            public_id="story-card",
            resource_type="image",
            overwrite=True,
            format="jpg",
        )
        url = result["secure_url"]
        producer.story_card_url = url
        db.commit()
        schedule_mirror(url)  # MEH-4190
        return {"url": url, "saved": True}
    except Exception:
        # MEH-2375: Cloudinary's error text stays in the log, never in the response.
        logger.exception("story-card upload failed for producer %s", producer_id)
        raise HTTPException(
            status_code=500,
            detail=api_error_detail("admin_image_upload_failed", "העלאת התמונה נכשלה"),
        )


# --- Stats ---
@router.get("/stats", response_model=None)
def get_stats(
    user: User = Depends(require_admin), db: Session = Depends(get_db)
) -> dict[str, Any]:
    return admin_stats(db)  # MEH-3562


_DATA_GOV_URL = (
    "https://data.gov.il/api/3/action/datastore_search"
    "?resource_id=d4901968-dad3-4845-a9b0-a57d027f11ab&limit=1500"
)


# MEH-2241: this handler used to carry an inline copy of the parser in
# `scripts/seed_cities.py` — same guessed column names, same silent outcome.
# On Railway staging that script reported `Received 1272 records`, inserted
# nothing and exited 0, because the resource publishes `שם_ישוב` (one yod)
# while both parsers read `שם_יישוב` (two yods). PR #3288 fixed the script by
# discovering the column from the response; this route now calls the same
# function rather than holding a second copy of the bug. Two owners for one
# parse is the drift `.claude/rules/workflow.md` Smell #1 names, and here it
# was not hypothetical — fixing one would have left the other broken.
#
# The rationale lives in a comment, not the docstring: FastAPI publishes a
# route's docstring as the endpoint `description` in `backend/openapi.json`,
# which is a committed artifact that `frontend/lib/generated/` is derived
# from. Internal history does not belong in the API contract, and putting it
# there drags two generated files into every such diff.
@router.post("/seed-cities", status_code=200, response_model=None)
def seed_cities(
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Idempotent: fetch Israeli localities from data.gov.il and upsert into cities table."""
    # Imported here, not at module scope: `scripts.seed_cities` calls
    # `logging.basicConfig` when imported (it is written to be run as a
    # script), and the API process must not inherit that at boot merely
    # because this route exists.
    from scripts.seed_cities import LocalityParseError, parse_localities

    try:
        resp = httpx.get(_DATA_GOV_URL, timeout=30)
        resp.raise_for_status()
    except httpx.HTTPError:
        # MEH-2375: the transport error stays in the log, never in the response.
        logger.exception("seed-cities: data.gov.il fetch failed")
        raise HTTPException(
            # guard-ok: admin-only seed screen; data.gov.il is the source's name.
            status_code=502,
            detail=api_error_detail(
                "admin_cities_fetch_failed",
                "לא הצלחנו להביא את רשימת היישובים מ-data.gov.il",
            ),
        )

    try:
        cities = parse_localities(resp.json())
    except LocalityParseError as exc:
        # The message names the keys the records DID carry — the one piece of
        # evidence nobody could get from the sandbox. Surfacing it beats a 200
        # that says "seeded 0" and explains nothing. Excluded from MEH-2375 on
        # purpose: the text is ours (scripts/seed_cities.py), not a library's.
        raise HTTPException(
            status_code=502,
            # guard-ok: admin-only; {exc} is our own seed_cities message naming the keys found.
            detail=api_error_detail(
                "admin_cities_no_name_column",
                "הרשומות התקבלו אך לא נמצאה בהן עמודת שם יישוב: {found_keys}",
                found_keys=str(exc),
            ),
        )

    inserted = 0
    for city in cities:
        result = db.execute(
            text(
                "INSERT INTO cities (name_he, lat, lng) VALUES (:name_he, :lat, :lng)"
                " ON CONFLICT (name_he) DO NOTHING"
            ),
            city,
        )
        inserted += cast(CursorResult[Any], result).rowcount
    db.commit()
    return {"seeded": inserted}
