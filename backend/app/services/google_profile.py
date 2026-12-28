"""
Module:   google_profile
Purpose:  The owner's «הפרופיל שלכם בגוגל» tool: search Google for her own
          profile, decide whether a picked profile is hers (name or phone
          matches the business), and compare the live Google details with
          what the business page says.
Touches:  Google Maps Platform — Places API (New): Text Search (Pro fields)
          and Place Details (displayName, phone, website, opening hours).
          Server-side key only (GOOGLE_PLACES_API_KEY, existing).
Does NOT: store any Google value. Google Maps Platform ToS §3.2.3(b) allows
          the place_id only; every other field is returned to the caller and
          dropped. The write of producers.google_place_id and the admin ping
          live in routers/producer_google_profile.py. The public rating line
          is routers/google_rating.py.
Related:  routers/google_rating.py:150 (the admin search this mirrors),
          utils/phone.py (mobile-only canonical form, too narrow here: a
          business's Google number is often a landline).
History:  MEH-3641 (creation); MEH-4149 (one Text Search request for every
          caller, with service-area businesses included).
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import httpx

from app.market import MARKET  # MEH-4444
from app.config import settings
from app.utils.phone import local_digits

log = logging.getLogger(__name__)

_TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"
# id + displayName + formattedAddress = the Pro SKU. No rating count here:
# the owner picks her own profile, she does not need the number to choose.
_SEARCH_FIELD_MASK = "places.id,places.displayName,places.formattedAddress"
_DETAILS_URL = "https://places.googleapis.com/v1/places/{place_id}"
# Google's answer for a place ID it does not know: 404 NOT_FOUND for an
# obsolete ID (the place closed or moved), 400 INVALID_ARGUMENT for a
# malformed one (developers.google.com/maps/documentation/places/web-service/place-id).
# A bad or expired API key is ALSO a 400 INVALID_ARGUMENT (reason
# API_KEY_INVALID, measured 21/12), so a 400 counts only when its message
# names the place ID and no ErrorInfo reason blames the key.


def _place_is_gone(resp: Any) -> bool:
    if resp.status_code == 404:
        return True
    if resp.status_code != 400:
        return False
    try:
        err = (resp.json() or {}).get("error") or {}
    except Exception:  # noqa: BLE001 — an unreadable 400 is not proof the place is gone
        return False
    reasons = [
        str(d.get("reason") or "")
        for d in err.get("details") or []
        if isinstance(d, dict)
    ]
    if any(r.startswith("API_KEY") for r in reasons):
        return False
    if err.get("status") != "INVALID_ARGUMENT":
        return False
    message = str(err.get("message") or "").strip().lower()
    return message.startswith(
        ("not a valid place id", "invalid place id", "the provided place id is invalid")
    )


_DETAILS_FIELD_MASK = (
    "id,displayName,nationalPhoneNumber,internationalPhoneNumber,"
    "websiteUri,regularOpeningHours.weekdayDescriptions"
)
_TIMEOUT_SECONDS = 4.0
MAX_CANDIDATES = 3
_MIN_NAME_OVERLAP = 3

# The staging seed keeps this ID to exercise the mapped-data shape. It is not
# a Google record and must never leave the app or count as a live link.
DEMO_GOOGLE_PLACE_ID = "ChIJDemoRuachHasadeh0000000000"

SAME = "same"
DIFFERENT = "different"
MISSING = "missing"


@dataclass(frozen=True)
class PlaceDetails:
    place_id: str
    name: str | None
    phone: str | None
    website: str | None
    hours: list[str]


def available() -> bool:
    """True when the server has a Places key. Without one the tool says
    «לא זמין» and makes no call."""
    return bool(settings.google_places_api_key)


def live_place_id(place_id: str | None) -> str | None:
    """Keep actual Places identifiers; the known demo fixture is not a link."""
    if not place_id or place_id == DEMO_GOOGLE_PLACE_ID:
        return None
    return place_id


def _headers(mask: str) -> dict[str, str]:
    return {
        "X-Goog-Api-Key": settings.google_places_api_key or "",
        "X-Goog-FieldMask": mask,
        "Content-Type": "application/json",
    }


def text_search_request(query: str) -> tuple[str, dict[str, Any]]:
    """URL + JSON body for a Places Text Search (New) call. The one place any
    caller in backend/app builds it (tests/test_meh4149_* holds that).

    # MEH-4149: includePureServiceAreaBusinesses — without it Google leaves out
    # every business with no storefront address (a home kitchen, a farm that
    # delivers), which is most of ours. Default is false.
    # DO NOT drop it — מגבנא returned nothing for every query (02/12/2026).
    """
    return _TEXT_SEARCH_URL, {
        "textQuery": query,
        "languageCode": "he",
        "regionCode": MARKET.code,  # MEH-4444
        "includePureServiceAreaBusinesses": True,
    }


def search_candidates(query: str) -> list[dict[str, Any]] | None:
    """Up to three profiles for `query`. [] = Google found none;
    None = no key or Google failed (the caller says «לא זמין»)."""
    query = query.strip()
    if not available() or not query:
        return None
    try:
        url, body = text_search_request(query)
        resp = httpx.post(
            url,
            headers=_headers(_SEARCH_FIELD_MASK),
            json=body,
            timeout=_TIMEOUT_SECONDS,
        )
        if resp.status_code != 200:
            log.info("[google_profile] Text Search %s — fail-quiet", resp.status_code)
            return None
        data = resp.json()
    except Exception as exc:  # noqa: BLE001 — fail-quiet on any network/JSON error
        log.warning("[google_profile] Text Search failed: %s", exc)
        return None
    out: list[dict[str, Any]] = []
    for place in (data.get("places") or [])[:MAX_CANDIDATES]:
        if not place.get("id"):
            continue
        out.append(
            {
                "place_id": place["id"],
                "display_name": (place.get("displayName") or {}).get("text"),
                "formatted_address": place.get("formattedAddress"),
            }
        )
    return out


def fetch_details(place_id: str) -> PlaceDetails | None:
    """Live details for one place. None = no key, unknown place or a Google
    error. NEVER cached."""
    details, _gone = fetch_details_or_gone(place_id)
    return details


def fetch_details_or_gone(place_id: str) -> tuple[PlaceDetails | None, bool]:
    """Like fetch_details, and also says whether Google no longer knows the
    place: (None, True) when Google answers 400 or 404 for the ID (the place
    closed or moved and got a new ID, or the ID was never valid), so a linked
    profile that is gone is not reported as «Google is down». (None, False)
    is no key or a Google outage. NEVER cached."""
    if not available() or live_place_id(place_id) is None:
        return None, False
    try:
        resp = httpx.get(
            _DETAILS_URL.format(place_id=place_id),
            headers=_headers(_DETAILS_FIELD_MASK),
            timeout=_TIMEOUT_SECONDS,
        )
        if resp.status_code != 200:
            log.info("[google_profile] Details %s — fail-quiet", resp.status_code)
            return None, _place_is_gone(resp)
        data = resp.json()
    except Exception as exc:  # noqa: BLE001 — fail-quiet on any network/JSON error
        log.warning("[google_profile] Details failed: %s", exc)
        return None, False
    hours = (data.get("regularOpeningHours") or {}).get("weekdayDescriptions") or []
    return (
        PlaceDetails(
            place_id=place_id,
            name=(data.get("displayName") or {}).get("text"),
            phone=data.get("nationalPhoneNumber")
            or data.get("internationalPhoneNumber"),
            website=data.get("websiteUri"),
            hours=[str(h) for h in hours],
        ),
        False,
    )


# ── comparison ──────────────────────────────────────────────────────────────

_NOT_WORD = re.compile(r"[^\w]+", re.UNICODE)
_NON_DIGIT = re.compile(r"\D")


def normalize_name(name: str | None) -> str:
    """Lower case, punctuation (quotes, geresh, dashes) to spaces, one space."""
    return " ".join(_NOT_WORD.sub(" ", (name or "").lower()).split())


def names_match(ours: str | None, theirs: str | None) -> bool:
    """Equal after normalising; or the shorter name's WHOLE WORDS, two or
    more of them, appear in order inside the longer one («המאפייה של רותי»
    in «המאפייה של רותי - רחובות»). One word alone («קפה», «מאפיה») never
    matches a longer name, so a generic name cannot claim a stranger's
    profile (fresh review of MEH-3641); the phone can still match it."""
    a, b = normalize_name(ours).split(), normalize_name(theirs).split()
    if not a or not b:
        return False
    if a == b:
        return len("".join(a)) >= _MIN_NAME_OVERLAP
    short, long_ = sorted((a, b), key=len)
    if len(short) < 2:
        return False
    n = len(short)
    return any(long_[i : i + n] == short for i in range(len(long_) - n + 1))


_EXTENSION = re.compile(r"(ext\.?|x|שלוחה|,|;).*$", re.IGNORECASE)


def national_digits(phone: str | None) -> str | None:
    """An Israeli number, mobile or landline, as its national digits with the
    leading 0 («+972 3-123-4567», «00972 3 1234567» → «031234567»); an
    extension is dropped. None when it is not one."""
    # MEH-4449: libphonenumber reads the notation (app/utils/phone.py); the
    # 9–10 digit home form is the Israeli length rule, kept as it was.
    digits = local_digits(_EXTENSION.sub("", phone or ""))
    return (
        digits if digits and digits.startswith("0") and 9 <= len(digits) <= 10 else None
    )


def phones_match(ours: list[str | None], theirs: str | None) -> bool:
    google = national_digits(theirs)
    return google is not None and google in {national_digits(p) for p in ours}


def is_her_profile(
    details: PlaceDetails, name: str | None, phones: list[str | None]
) -> bool:
    """The server's one test before an owner may link a profile: the Google
    name or the Google phone matches the business."""
    return names_match(name, details.name) or phones_match(phones, details.phone)


def _split(url: str | None) -> tuple[str, str] | None:
    """(host without www., path without the trailing /), or None."""
    if not url or not url.strip():
        return None
    raw = url.strip()
    parsed = urlparse(raw if "//" in raw else f"https://{raw}")
    host = (parsed.hostname or "").lower().removeprefix("www.")
    return (host, parsed.path.rstrip("/")) if host else None


def website_verdict(
    ours: str | None,
    site_hosts: list[str],
    page_paths: list[str],
    theirs: str | None,
) -> str:
    """same = Google links to her own site (any page on its host) or to HER
    page here (one of `page_paths` on one of `site_hosts`, with or without a
    locale prefix). Another business's page here is «different»."""
    google = _split(theirs)
    if google is None:
        return MISSING
    host, path = google
    own = _split(ours)
    if own is not None and host == own[0]:
        return SAME
    if host in site_hosts:
        bare = path.removeprefix("/en") if path.startswith("/en/") else path
        bare = bare.removeprefix("/he") if bare.startswith("/he/") else bare
        if any(bare == p for p in page_paths):
            return SAME
    return DIFFERENT


def compare(
    details: PlaceDetails,
    *,
    name: str | None,
    phones: list[str | None],
    website: str | None,
    page: tuple[list[str], list[str]],
) -> dict[str, str]:
    """A verdict per row: name, phone, website. `page` = (this site's hosts,
    her page's paths)."""
    return {
        "name": MISSING
        if not details.name
        else (SAME if names_match(name, details.name) else DIFFERENT),
        "phone": MISSING
        if not details.phone
        else (SAME if phones_match(phones, details.phone) else DIFFERENT),
        "website": website_verdict(website, page[0], page[1], details.website),
    }
