"""
Module:   google_rating
Purpose:  Serve the quiet public "Google rating" trust line for a producer —
          live star rating + review count fetched per-request from Google, only
          for producers an admin mapped (place_id) whose Google profile has
          ≥10 reviews. Returns 204 (renders nothing) in every other case.
Touches:  Google Maps Platform — Places API (New), Enterprise SKU
          (rating, userRatingCount, googleMapsUri). Server-side key only.
Does NOT: store, cache, or persist any Google value. The rating/count are
          returned straight to the caller and dropped — Google Maps Platform
          ToS §3.2.3(b) (No Caching) forbids persisting them. The only stored
          datum (producers.google_place_id) is written elsewhere: admin PUT via
          routers/admin.py (ProducerUpdate). This router is read-only proxy.
Related:  routers/reviews.py:46 (fail-quiet external-call idiom this mirrors),
          schemas.schemas.GoogleRatingOut, models.Producer.google_place_id.
History:  MEH-1490 (creation) — external trust signal, live-fetch only.
          MEH-1506 — admin-only Places Text Search to map a place_id
          semi-automatically (search here, a human picks in ProducerForm).
          MEH-2582 — admin-only one-field write of google_place_id for the
          approval row. Not the full admin PUT: that one re-checks every
          effective-state gate (licence, delivery), so a pending business that
          still fails one could not be mapped at all.
          MEH-2886 chunk 3 — both GET routes close the session before calling
          Google, so a slow Places API does not hold a DB pool connection.
          MEH-4061 — daily cap on the billed Place Details call
          (GOOGLE_DAILY_CALL_CAP = 25 per Israel day), so the page stays inside
          Google's 1,000 free Enterprise calls a month (Sapir 30/11: no spend).
"""

from datetime import date
from typing import Any
import logging
import threading
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.config import settings
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.schemas.schemas import GooglePlaceIdIn, GooglePlaceIdOut, GoogleRatingOut
from app.services.google_profile import text_search_request
from app.utils.clock import israel_today

router = APIRouter(tags=["google-rating"])
log = logging.getLogger(__name__)

# MEH-1490: the line renders only for a strong Google profile. Rohde, Kupfer &
# Zimmermann 2022 (Electronic Markets, 10.1007/s12525-022-00595-3): a large
# external counter suppresses native review-writing, so we gate on volume.
# 20 until 29/11/2026, when Sapir lowered it to 10.
MIN_REVIEWS = 10

# Places API (New) single-place endpoint. FieldMask is MANDATORY — the request
# errors without it — and is scoped to exactly the three fields we render, so we
# never pull (and never risk persisting) anything else. REUSES the header shape
# from frontend/lib/places.js:187 (X-Goog-Api-Key + X-Goog-FieldMask).
_PLACES_URL = "https://places.googleapis.com/v1/places/{place_id}"
_FIELD_MASK = "rating,userRatingCount,googleMapsUri"
_TIMEOUT_SECONDS = 4.0

# MEH-1506: Places Text Search (New) — admin place_id lookup. The FieldMask
# lands on the ENTERPRISE SKU exactly as the ticket assumes: id + displayName +
# formattedAddress = Pro, and userRatingCount (load-bearing — it drives the
# "N ביקורות" line + the "< 10" transparency note in ProducerForm) tips it to
# Enterprise. No field dropped. userRatingCount is DISPLAYED to the admin and
# never stored (only the chosen place_id is persisted — ToS §3.2.3(b)).
# MEH-4149: the URL + body come from google_profile.text_search_request().
_SEARCH_FIELD_MASK = (
    "places.id,places.displayName,places.formattedAddress,places.userRatingCount"
)
MAX_CANDIDATES = 3

# MEH-4061: Place Details (Enterprise) is free for 1,000 calls a month, then
# billed, and the rating may not be cached (ToS above) — every page view is a
# call. Past the cap the route answers 204 until the next Israel day, so the
# line simply does not render. 25 × 31 = 775 < 1,000. A constant, not an env
# var. The counter lives in process memory: production runs one replica with
# one uvicorn process (docs/SYSTEM_MAP.md), and any restart (deploy, crash)
# resets it to 0; the 225-call margin absorbs about 9 restarts on busy days
# in a month. Anyone can spend the day's calls by reloading a business page
# (60/min per IP); the rating then disappears until midnight. Accepted: the
# cap protects the budget, and the failure is the same quiet 204.
# Sibling: services/ai_budget.py counts per Israel day in the limiter's store,
# but fails open on a store error, which a no-spend budget must not do.
# Admin Text Search is a separate SKU, rare, and is not counted here.
GOOGLE_DAILY_CALL_CAP = 25
_cap_lock = threading.Lock()
_cap_day: date | None = None
_cap_used = 0
_cap_logged = False


def _reset_daily_cap() -> None:
    """Test hook: forget today's count."""
    global _cap_day, _cap_used, _cap_logged
    with _cap_lock:
        _cap_day, _cap_used, _cap_logged = None, 0, False


def _take_daily_slot() -> bool:
    """Spend one of today's Google calls. False when the cap is reached."""
    global _cap_day, _cap_used, _cap_logged
    today = israel_today()
    with _cap_lock:
        if _cap_day != today:
            _cap_day, _cap_used, _cap_logged = today, 0, False
        if _cap_used >= GOOGLE_DAILY_CALL_CAP:
            if not _cap_logged:
                _cap_logged = True
                log.warning(
                    "[google_rating] daily cap of %d Google calls reached for %s"
                    " — 204 until tomorrow",
                    GOOGLE_DAILY_CALL_CAP,
                    today,
                )
            return False
        _cap_used += 1
        return True


def _fetch_place_details(place_id: str) -> dict[str, Any] | None:
    """Live GET the three Google fields for a place_id. Fail-quiet: returns None
    on missing key, any HTTP/parse error, or an incomplete payload. NEVER caches.
    """
    api_key = settings.google_places_api_key
    if not api_key:
        # Dormant until an operator sets GOOGLE_PLACES_API_KEY (see config.py).
        return None
    try:
        resp = httpx.get(
            _PLACES_URL.format(place_id=place_id),
            headers={
                "X-Goog-Api-Key": api_key,
                "X-Goog-FieldMask": _FIELD_MASK,
            },
            timeout=_TIMEOUT_SECONDS,
        )
        if resp.status_code != 200:
            log.info(
                "[google_rating] Places API %s for place_id=%s — fail-quiet",
                resp.status_code,
                place_id,
            )
            return None
        data = resp.json()
    except Exception as exc:  # noqa: BLE001 — fail-quiet on ANY error (network/JSON)
        log.warning("[google_rating] Places API call failed: %s — fail-quiet", exc)
        return None

    rating = data.get("rating")
    count = data.get("userRatingCount")
    uri = data.get("googleMapsUri")
    # A profile with no rating yet (or a stripped payload) → nothing to show.
    if rating is None or count is None or not uri:
        return None
    return {"rating": rating, "user_rating_count": count, "google_maps_uri": uri}


@router.get("/producers/{producer_id}/google-rating", response_model=GoogleRatingOut)
@limiter.limit("60/minute")
def get_google_rating(
    producer_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
) -> GoogleRatingOut | Response:
    """Live Google rating for a producer, or 204 when the line must not render.

    204 (empty, no layout hole client-side) when: no mapped place_id, the live
    profile has < MIN_REVIEWS reviews, no server key, any Google API error, or
    today's GOOGLE_DAILY_CALL_CAP is spent (MEH-4061).
    404 when the producer id does not exist or is an organizer (MEH-2465).
    """
    # MEH-2465: an organizer is not a business — no Google trust line (ADR-036).
    row = (
        db.query(Producer.google_place_id)
        .filter(Producer.id == producer_id, Producer.kind == "producer")
        .first()
    )
    if row is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("business_not_found", "בית עסק לא נמצא"),
        )

    place_id = row[0]
    # MEH-2886 chunk 3: the DB is done — give the connection back BEFORE the
    # Google call (timeout 4 s per phase — connect, read — so it can run
    # longer). Holding it across the call let a slow Places API tie up one of
    # the 15 pool connections per page view of a business page.
    # get_db's own close afterwards is a no-op on a closed session.
    db.close()
    if not place_id:
        return Response(status_code=204)
    # MEH-4061: count only a call that would really reach Google (a key is set).
    if settings.google_places_api_key and not _take_daily_slot():
        return Response(status_code=204)

    details = _fetch_place_details(place_id)
    if details is None:
        return Response(status_code=204)
    if details["user_rating_count"] < MIN_REVIEWS:
        return Response(status_code=204)

    return GoogleRatingOut(**details)


def _search_place_candidates(
    name: str | None, city: str | None
) -> list[dict[str, Any]] | None:
    """Live Places Text Search for `<name> <city>`, up to MAX_CANDIDATES.
    Fail-quiet: returns None on missing key, empty query, any HTTP/parse error,
    or no results. NEVER caches — userRatingCount is passed to the caller for
    display only (the admin still picks; only the chosen place_id is stored).
    """
    api_key = settings.google_places_api_key
    if not api_key:
        return None
    query = " ".join(part for part in (name, city) if part and part.strip()).strip()
    if not query:
        return None
    try:
        url, body = text_search_request(query)
        resp = httpx.post(
            url,
            headers={
                "X-Goog-Api-Key": api_key,
                "X-Goog-FieldMask": _SEARCH_FIELD_MASK,
                "Content-Type": "application/json",
            },
            json=body,
            timeout=_TIMEOUT_SECONDS,
        )
        if resp.status_code != 200:
            log.info(
                "[google_rating] Text Search %s for query=%r — fail-quiet",
                resp.status_code,
                query,
            )
            return None
        data = resp.json()
    except Exception as exc:  # noqa: BLE001 — fail-quiet on ANY error (network/JSON)
        log.warning("[google_rating] Text Search call failed: %s — fail-quiet", exc)
        return None

    candidates: list[dict[str, Any]] = []
    for place in (data.get("places") or [])[:MAX_CANDIDATES]:
        place_id = place.get("id")
        if not place_id:
            continue
        candidates.append(
            {
                "place_id": place_id,
                "display_name": (place.get("displayName") or {}).get("text"),
                "formatted_address": place.get("formattedAddress"),
                # Absent for a place with no reviews yet → 0 (below MIN_REVIEWS).
                "user_rating_count": place.get("userRatingCount") or 0,
            }
        )
    return candidates or None


@router.get(
    "/admin/producers/{producer_id}/google-place-candidates", response_model=None
)
@limiter.limit("30/minute")
def get_google_place_candidates(
    producer_id: UUID,
    request: Request,
    # MEH-2602: the admin's own wording, when name + city found nothing (the
    # business is listed on Google under another name). Replaces the query.
    q: str | None = Query(None, max_length=120),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any] | Response:
    """Admin-only: up to 3 Google Place candidates for a producer, or 204.

    Builds the query from the producer's own name + city — or from `q` when the
    admin typed one — and runs Places Text Search. 204 (fail-quiet) when: no server key, no results, or any Google API
    error. 403 for non-admins (require_admin). 404 for an unknown producer.
    NO auto-select — the admin picks one in ProducerForm; the response is
    display-only and nothing here is stored (ToS §3.2.3(b)).
    """
    row = (
        db.query(Producer.name, Producer.city)
        .filter(Producer.id == producer_id)
        .first()
    )
    if row is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("business_not_found", "בית עסק לא נמצא"),
        )
    name, city = row
    # MEH-2886 chunk 3: release the connection before the Google call (same
    # reason as get_google_rating above).
    db.close()

    typed = (q or "").strip()
    candidates = (
        _search_place_candidates(typed, None)
        if typed
        else _search_place_candidates(name, city)
    )
    if not candidates:
        return Response(status_code=204)
    return {"candidates": candidates}


@router.put(
    "/admin/producers/{producer_id}/google-place-id",
    response_model=GooglePlaceIdOut,
)
@limiter.limit("30/minute")
def put_google_place_id(
    producer_id: UUID,
    body: GooglePlaceIdIn,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> GooglePlaceIdOut:
    """Admin-only: set (or clear, with null/blank) one producer's place_id.

    Writes ONLY producers.google_place_id — the one Google datum the ToS lets us
    store. 403 for non-admins (require_admin), 404 for an unknown id or an
    organizer (no Google line for organizers, MEH-2465), 422 for a value that
    is not a bare place_id (normalize_google_place_id).
    """
    producer = (
        db.query(Producer)
        .filter(Producer.id == producer_id, Producer.kind == "producer")
        .first()
    )
    if producer is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("business_not_found", "בית עסק לא נמצא"),
        )
    producer.google_place_id = body.google_place_id  # type: ignore[assignment]
    db.commit()
    return GooglePlaceIdOut(google_place_id=producer.google_place_id)
