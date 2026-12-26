"""MEH-51: real-time trust tier computation — never stored, always computed."""

from app.kashrut_supervisors import ALL_SUPERVISOR_CODES, SUPERVISOR_NAMES

# MEH-4352: "artisan-dairy" removed (06/12/2026, Sapir): not a kashrut level and
# no body certifies it; no business held it on prod.
# MEH-4159: "organic-kosher" removed the same way. Organic is a certificate of
# its own (organic-certified below), and kashrut is stated by its own level; no
# public business held it on prod (22/12/2026).
# MEH-4467: the certificate every other kashrut badge stands on
# (kashrut_grant.needs_rabbinate).
RABBINATE_CODE = "rabanut"

VALID_BADGE_CODES = frozenset(
    {
        "rabanut",  # RABBINATE_CODE; a literal, the site's test reads this list
        "badatz",
        "chalak",
        "mehadrin",
        "shmitta",
        "kilayim",
    }
)

# MEH-4367: «מהדרין ומעלה» — the verified badge codes that count as mehadrin
# or stricter (kashrut_filters.kashrut_detail_condition).
MEHADRIN_AND_ABOVE = frozenset({"mehadrin", "badatz"})

# MEH-4159: certificate badges. They ride the same request table and the same
# admin review, but each certificate keeps its own printed expiry
# (kashrut_badge_requests.expires_on) instead of the business's one kashrut
# expiry, and they never enter producers.kashrut_badges. See cert_badges.py.
CERT_BADGE_CODES = frozenset({"organic-certified", "olive-oil-lab", "olive-oil-board"})

# Every code an owner may request or an admin may grant.
# MEH-4467: the bodies of «מי משגיח» (app/kashrut_supervisors.py) ride the same
# table and review, and never enter producers.kashrut_badges either.
STANDALONE_CODES = CERT_BADGE_CODES | ALL_SUPERVISOR_CODES
REQUESTABLE_BADGE_CODES = VALID_BADGE_CODES | STANDALONE_CODES

# MEH-4354: who issues the document behind each code. A badge that reads as a
# certificate needs a body that certifies it; a code with no such body is not a
# certificate and belongs with the owner-declared badges in frontend/lib/badges.js
# (.claude/rules/labels.md «New badge check»). tests/test_meh4354_badge_registry.py
# fails on a code with no issuer and on an issuer for a code that is gone.
BADGE_ISSUERS: dict[str, str] = {
    "rabanut": "local rabbinate (הרבנות המקומית)",
    "badatz": "a beit din tzedek kashrut body (בד״ץ)",
    "chalak": "the kashrut body on the certificate (glatt / חלק)",
    "mehadrin": "the kashrut body on the certificate (מהדרין)",
    "shmitta": "the kashrut body on the certificate (shmitta supervision)",
    "kilayim": "the kashrut body on the certificate (kilayim supervision)",
    "organic-certified": "an organic control body approved by the Ministry of Agriculture",
    "olive-oil-lab": "an accredited laboratory (olive oil analysis)",
    "olive-oil-board": "the Israel Olive Board (מועצת הזית)",
    **{
        code: f"the supervising body itself ({n})"
        for code, n in SUPERVISOR_NAMES.items()
    },
    "sup-other": "the supervising body typed on the request",
}


def compute_trust_tier(producer: object) -> int:
    """Return the highest tier (1-4) the producer qualifies for.

    Tier 1 — profile exists (always)
    Tier 2 — phone_verified = true
    Tier 3 — verified_at set (document-verified, MEH-766)
    Tier 4 — reviews_count >= 10 AND avg_rating >= 4.5

    MEH-2509: Tier 5 (ambassador = true, admin-manual) is retired. It was a
    second manual badge doing the job of «בחירת העורכת» (is_recommended,
    MEH-1492) — the one the About page describes. The column is still stored;
    it no longer affects the tier.
    """
    # The About page states 10 / 4.5 (about.consumer.community_leader);
    # frontend/__tests__/TrustCopyMeh2527.test.js pins this line (MEH-2527).
    if (getattr(producer, "reviews_count", 0) or 0) >= 10 and (
        getattr(producer, "avg_rating", 0) or 0
    ) >= 4.5:
        return 4
    # MEH-766: Tier 3 sourced from verified_at (document-verified) — decoupled
    # from the legacy admin-manual is_verified boolean (writers retire ch3).
    if getattr(producer, "verified_at", None) is not None:
        return 3
    if getattr(producer, "phone_verified", False):
        return 2
    return 1
