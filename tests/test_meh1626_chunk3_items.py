"""MEH-1626 chunk 3 — items 2 and 3, the two intentional behaviour changes.

Item 2: ProducerCreate.name gained bleach (it had the >=3-letter floor but no
sanitize, unlike its two siblings). Its tests went with the schema and
POST /producers in MEH-4139. Found in review of chunk 2; invisible to
the asymmetry scan, which tests presence of a validator rather than
equivalence of rule.

Item 3: _url_scheme_validator normalizes empty input to None instead of "",
aligning every schema that shares it with the MEH-1537 convention already
followed by contact_email / phone / whatsapp_group.

Both are deliberate behaviour changes, so each gets an explicit pin rather
than riding on the guard.
"""
import pytest
from app.schemas.schemas import (
    OutreachLeadCreate,
    OutreachLeadUpdate,
    ProducerAdminCreate,
    ProducerRegister,
    ProducerUpdate,
)
from pydantic import ValidationError


# ---------- Item 3: website ""->None ----------


@pytest.mark.parametrize(
    "factory",
    [
        lambda v: OutreachLeadCreate(name="ליד בדיקה", website=v),
        lambda v: OutreachLeadUpdate(website=v),
        lambda v: ProducerUpdate(website=v),
        lambda v: ProducerAdminCreate(name="מאפיית שקד", website=v),
    ],
    ids=[
        "OutreachLeadCreate",
        "OutreachLeadUpdate",
        "ProducerUpdate",
        "ProducerAdminCreate",
    ],
)
def test_empty_website_normalizes_to_none_everywhere(factory):
    """Every schema sharing _url_scheme_validator inherits the change — that
    is why item 3 was applied at the validator rather than per field."""
    assert factory("").website is None
    assert factory("   ").website is None


@pytest.mark.parametrize(
    "factory",
    [
        lambda v: OutreachLeadCreate(name="ליד בדיקה", website=v),
        lambda v: ProducerUpdate(website=v),
    ],
    ids=["OutreachLeadCreate", "ProducerUpdate"],
)
def test_valid_url_still_round_trips(factory):
    assert factory("https://example.com").website == "https://example.com"


def test_producer_register_website_also_normalizes():
    """ProducerRegister uses the decorator form of the same validator, so it
    must inherit the change too — the whole point of fixing it in one place."""
    reg = ProducerRegister(
        producer_name="מאפיית שקד",
        # MEH-2015 chunk B: city is now required (no default) on this schema.
        city="תל אביב",
        category_ids=[1],
        declaration_accepted=True,
        terms_accepted=True,  # MEH-2080: mandatory on the schema
        website="",
    )
    assert reg.website is None


def test_bad_scheme_still_rejected():
    """Regression floor: normalizing empty input must not weaken the scheme
    guard itself."""
    with pytest.raises(ValidationError):
        OutreachLeadCreate(name="ליד בדיקה", website="ftp://example.com")


# ---------- the 5 fields the family guard surfaced ----------


def test_guard_surfaced_fields_are_now_validated():
    """contact_name / top_product_name / product_name were invisible to the
    asymmetry scan because BOTH siblings were unvalidated — symmetric, so
    nothing to compare. The family-based guard is what found them."""
    assert ProducerUpdate(contact_name="<b>שרה לוי</b>").contact_name == "שרה לוי"
    assert (
        ProducerAdminCreate(name="מאפיית שקד", top_product_name="<b>חלה</b>").top_product_name
        == "חלה"
    )
    with pytest.raises(ValidationError):
        ProducerUpdate(contact_name="   ")
