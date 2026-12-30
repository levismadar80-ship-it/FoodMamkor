"""
MEH-1608 — producers.instagram stores a bare handle.

The public renderer (frontend ContactCard.jsx:105-106) composes
https://instagram.com/{handle} itself, so a stored full URL becomes a
doubled, dead link on the public contact card. instagram was the only
ContactChannels field with no validator (MEH-1537 covered phone /
whatsapp_group / contact_email); _normalize_instagram closes the gap on all
every producer write schema (MEH-4139 deleted the fourth, ProducerCreate): forgiving in input (full URL, www, leading @,
trailing slash, query/# tails), canonical (bare handle) in storage.
Empty/whitespace → None, per the MEH-1537 empty-contact convention.

MEH-1616 extends the same helper to the outreach_leads table: the admin list
(admin/outreach/page.jsx:223) composes the profile link from the stored value
exactly as the public card does, so it carried the identical defect.
"""
from __future__ import annotations

import pytest
from pydantic import ValidationError

# _normalize_instagram is private by convention; importing it here is a
# deliberate coupling — the unit matrix tests the helper directly, and the
# schema-level cases below cover the public surface if it is ever renamed.
from app.schemas.schemas import (
    OutreachLeadCreate,
    OutreachLeadUpdate,
    ProducerAdminCreate,
    ProducerRegister,
    ProducerUpdate,
    _normalize_instagram,
)

# Shared by the helper matrix and the per-schema matrices below, so a case
# added here is automatically enforced on every schema that writes the column.
_NORMALIZER_CASES = [
    # canonical input passes through
    ("maafiat_hasade", "maafiat_hasade"),
    # leading @ (any count) is stripped
    ("@maafiat_hasade", "maafiat_hasade"),
    ("@@maafiat_hasade", "maafiat_hasade"),
    # full URLs normalize to the handle — the exact class that produced
    # the doubled https://instagram.com/https://instagram.com/… link
    ("https://instagram.com/maafiat_hasade", "maafiat_hasade"),
    ("http://instagram.com/maafiat_hasade", "maafiat_hasade"),
    ("https://www.instagram.com/maafiat_hasade", "maafiat_hasade"),
    ("www.instagram.com/maafiat_hasade", "maafiat_hasade"),
    ("instagram.com/maafiat_hasade", "maafiat_hasade"),
    # trailing slash / query / fragment tails
    ("https://instagram.com/maafiat_hasade/", "maafiat_hasade"),
    ("https://instagram.com/maafiat_hasade?igsh=abc123", "maafiat_hasade"),
    ("https://instagram.com/maafiat_hasade/#posts", "maafiat_hasade"),
    # URL + @ combined
    ("https://instagram.com/@maafiat_hasade", "maafiat_hasade"),
    # MEH-4467: a tab of the profile is still the profile
    ("https://www.instagram.com/maafiat_hasade/reels/", "maafiat_hasade"),
    # MEH-4467: the mobile site, and what the app's «share profile» gives
    ("https://m.instagram.com/maafiat_hasade/", "maafiat_hasade"),
    ("https://www.instagram.com/maafiat_hasade/profilecard/?igsh=abc", "maafiat_hasade"),
    # MEH-4467: direction marks copied along with the name from Hebrew text
    ("\u200e@maafiat_hasade\u200f", "maafiat_hasade"),
    # surrounding whitespace
    ("  maafiat_hasade  ", "maafiat_hasade"),
    # empty-ish → None (MEH-1537 convention)
    (None, None),
    ("", None),
    ("   ", None),
    # a URL with no handle left after stripping → None, not ""
    ("https://instagram.com/", None),
    ("@", None),
    # ACKNOWLEDGED out-of-scope: bare "instagram.com" (no slash, no handle)
    # is not URL-shaped per _INSTAGRAM_URL_PREFIX_RE (which requires the
    # trailing slash) and passes through as-is. It would render as a
    # profile link to a handle literally named "instagram.com" — wrong,
    # but a low-probability paste; widening the regex to eat it risks
    # eating real handles containing dots. Documented, not normalized.
    ("instagram.com", "instagram.com"),
]


@pytest.mark.parametrize(("raw", "expected"), _NORMALIZER_CASES)
def test_normalize_instagram(raw, expected):
    assert _normalize_instagram(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "אין לי אינסטגרם",
        "maafiat hasade",
        "https://www.instagram.com/p/DAbc123/",
        "https://www.instagram.com/reels/",
        "instagram.com/explore/tags/bread/",
        "https://www.facebook.com/maafiat",
        "owner@example.com",
        "a" * 31,
    ],
)
def test_what_is_not_an_instagram_name_is_refused(raw):
    """MEH-4467: any text used to be stored and drawn as a dead button. The
    sentence is Sapir's, approved word for word on 27/12/2026."""
    with pytest.raises(
        ValueError, match="שם המשתמש באינסטגרם לא תקין. לדוגמה: your_business"
    ):
        _normalize_instagram(raw)


def test_the_refusal_carries_the_code_of_the_sites_sentence():
    """MEH-4467: a visitor on /en/recommend reads it in English, by its code
    (`error.api.invalid_instagram`), as the buyers' order form does."""
    with pytest.raises(ValidationError) as refused:
        ProducerUpdate(instagram="הדף שלנו")
    (error,) = refused.value.errors()
    assert error["type"] == "invalid_instagram"
    assert error["ctx"]["code"] == "invalid_instagram"
    assert error["ctx"]["params"] == {"example": "your_business"}


@pytest.mark.parametrize(
    "schema_kwargs_factory",
    [
        pytest.param(lambda ig: ProducerUpdate(instagram=ig), id="ProducerUpdate"),
        pytest.param(
            lambda ig: ProducerRegister(
                email="owner@example.com",
                name="ספיר ניסוי",
                producer_name="חוות הניסוי",
                # MEH-2015 chunk B: city is now required (no default) on this
                # schema; unrelated to what this test exercises (instagram
                # normalization).
                city="תל אביב",
                terms_accepted=True,  # MEH-2080: mandatory on the schema
                instagram=ig,
                category_ids=[1],
                licensing_declaration_confirmed=True,
            ),
            id="ProducerRegister",
        ),
        pytest.param(
            lambda ig: ProducerAdminCreate(name="חוות הניסוי", instagram=ig),
            id="ProducerAdminCreate",
        ),
    ],
)
def test_every_producer_write_schema_normalizes(schema_kwargs_factory):
    """Every schema that writes producers.instagram runs the normalizer —
    fixing only ProducerUpdate would leave the register/create/admin paths
    storing broken values (the MEH-1537 four-of-five-fields lesson)."""
    model = schema_kwargs_factory("https://www.instagram.com/@maafiat_hasade/")
    assert model.instagram == "maafiat_hasade"


# --- MEH-1616: outreach_leads.instagram, same helper, same matrix ---
#
# OutreachLeadOut / OutreachPrefillResponse are deliberately NOT wired: they
# are read schemas, and normalizing on read would mask which stored rows are
# still dirty (the count query in the ticket depends on reading them raw).
_OUTREACH_WRITE_SCHEMAS = [
    pytest.param(
        lambda ig: OutreachLeadCreate(name="חוות הניסוי", instagram=ig),
        id="OutreachLeadCreate",
    ),
    pytest.param(
        lambda ig: OutreachLeadUpdate(instagram=ig),
        id="OutreachLeadUpdate",
    ),
]


@pytest.mark.parametrize("schema_factory", _OUTREACH_WRITE_SCHEMAS)
@pytest.mark.parametrize(("raw", "expected"), _NORMALIZER_CASES)
def test_outreach_write_schemas_normalize(schema_factory, raw, expected):
    """The full MEH-1608 matrix, re-run against both outreach write schemas.

    The admin list composes the profile link from the stored value exactly as
    the public ContactCard does (admin/outreach/page.jsx:223), so the same
    inputs must produce the same canonical handle in this table too.
    """
    assert schema_factory(raw).instagram == expected


def test_outreach_create_max_length_applies_to_raw_input():
    """ACKNOWLEDGED boundary: OutreachLeadCreate.instagram carries
    max_length=100 (matching models.py String(100)), and the validator runs in
    the default "after" mode — so the cap is enforced against the RAW input,
    not the normalized handle. A >100-char paste is rejected rather than
    normalized.

    "before" mode would move the cap onto the normalized value, but it also
    hands non-str input straight to .strip() — raising a bare AttributeError
    (a 500) instead of a clean ValidationError. Measured: a realistic share
    URL with an igsh token is 87 chars, comfortably under the cap, so "after"
    is the correct trade. Documented rather than silently accepted.
    """
    realistic = "https://www.instagram.com/maafiat_hasade_zichron/?igsh=MzRlODBiNWFlZDFlNiZhbXA9MQ%3D%3D"
    assert len(realistic) < 100
    assert OutreachLeadCreate(name="חוות הניסוי", instagram=realistic).instagram == (
        "maafiat_hasade_zichron"
    )
