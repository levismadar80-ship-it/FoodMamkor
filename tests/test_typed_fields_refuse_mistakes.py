"""A field a person types a phone, a link, an email or a tax number into refuses
a mistyped one (MEH-3216 follow-up, Sapir 31/12/2026: «איך תמנע את זה»).

Schemathesis (scripts/ops/api_fuzz.sh) sends random values and looks for a 500.
It cannot see a value that is wrong and saved quietly: the schema calls every
such field «a string». This test knows what the fields mean. It walks the body
of every route, so a new field is held to the same rule with nobody
remembering it.

A field that is checked elsewhere goes in CHECKED_ELSEWHERE with the place.
"""

import re

import pytest
from pydantic import BaseModel, ValidationError

from app.main import app

# kind → (which field names, what each must refuse). The names of a kind are
# read as whole words, so «phone_verified» or «url_count» is not a phone or a link.
KINDS = {
    "phone": (
        r"(^|_)(phone|whatsapp|mobile)(_number)?$",
        # letters, too short, no such number, a mobile with one digit missing
        ["abc", "123", "0000000000", "050123456"],
    ),
    "link": (
        r"(^|_)(url|website|link|whatsapp_group|external_order_form)$",
        # text, a script, a link cut after https://, one with no «.co.il»
        ["לא קישור", "javascript:alert(1)", "https://", "https://hasade"],
    ),
    "email": (r"(^|_)email$", ["a", "a@b", "a b@c.co.il"]),
    "tax number": (
        r"(^|_)(id_number|tax_id|vat_number)$",
        ["abc", "123", "1234567890"],
    ),
}

# «Model.field» → where a bad value is stopped instead, or why any text is right.
_ORDER_PHONE = "services/product_order_phone.py canonical_phone, a 422"
_LOOKUP = "only looks for a saved phone; nothing typed here is saved"
_OUR_UPLOAD = "only a photo uploaded to us passes (services/image_ownership.py)"
CHECKED_ELSEWHERE: dict[str, str] = {
    "CustomRequestIn.phone": _ORDER_PHONE,
    "OrderCreateIn.phone": _ORDER_PHONE,
    "OwnerOrderCreateIn.phone": _ORDER_PHONE,
    "PhoneCodeIn.phone": _ORDER_PHONE,
    "PhoneKnownIn.phone": _ORDER_PHONE,
    "AccessRequestIn.phone": _LOOKUP,
    "IdentityCheckIn.phone": _LOOKUP,
    "CustomerNoteIn.phone": "a customer of hers already, copied from her list",
    "CustomRequestIn.image_url": _OUR_UPLOAD,
    "MenuProductIn.packaging_stamp_url": "a menu line that carries it is refused whole",
    "ProducerPostCreate.image_url": _OUR_UPLOAD,
    "RescueReviewCreate.photo_url": _OUR_UPLOAD,
    "AdminPackagingStampApproveIn.stamp_url": "compared with the saved photo",
    "AdminPackagingStampRejectIn.stamp_url": "compared with the saved photo",
    "KashrutCertReadIn.cert_url": "read from our photo stores only, never saved",
    "OutreachLeadCreate.website": "a scraped list: text that is no link is dropped (MEH-3318)",
    "OutreachLeadUpdate.website": "a scraped list: text that is no link is dropped (MEH-3318)",
    "ProductImportRow.source_image_url": "a link that is not one is dropped",
    "SheetConnectionCreate.url": "services/catalog_sources.py parse_sheet_url",
    "SignupScanIn.url": "the scan opens the link; one that fails is an error",
    "VideoLinkIn.url": "services/producer_video.py parse_video_url",
}


def _refs(node, found, schemas):
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str) and ref.startswith("#/components/schemas/"):
            name = ref.rsplit("/", 1)[-1]
            if name not in found:
                found.add(name)
                _refs(schemas[name], found, schemas)
        for value in node.values():
            _refs(value, found, schemas)
    elif isinstance(node, list):
        for value in node:
            _refs(value, found, schemas)


def _subclasses(cls):
    for sub in cls.__subclasses__():
        yield sub
        yield from _subclasses(sub)


def _body_models() -> list[type[BaseModel]]:
    """Every Pydantic model a request body can carry, nested ones included."""
    spec = app.openapi()
    schemas = spec["components"]["schemas"]
    names: set[str] = set()
    for methods in spec["paths"].values():
        for operation in methods.values():
            if isinstance(operation, dict) and "requestBody" in operation:
                _refs(operation["requestBody"], names, schemas)
    names = {name.removesuffix("-Input") for name in names}
    found = {
        m.__name__: m
        for m in _subclasses(BaseModel)
        if m.__name__ in names and m.__module__.startswith("app.")
    }
    return [found[name] for name in sorted(found)]


def _accepted(model: type[BaseModel], field: str, bad: list[str]) -> list[str]:
    """The bad values the field takes. Other fields may be missing: only an
    error on this one counts as a refusal."""
    taken = []
    for value in bad:
        try:
            model.model_validate({field: value})
        except ValidationError as err:
            if any(e["loc"][:1] == (field,) for e in err.errors()):
                continue
        taken.append(value)
    return taken


def _is_text(annotation) -> bool:
    return "str" in str(annotation) or "Email" in str(annotation)


def _fields():
    for model in _body_models():
        for field, info in model.model_fields.items():
            for kind, (names, bad) in KINDS.items():
                if re.search(names, field) and _is_text(info.annotation):
                    yield f"{model.__name__}.{field}", kind, model, field, bad
                    break


FIELDS = list(_fields())


def test_the_walk_sees_the_fields_we_know():
    # A walk that finds nothing would pass every case below.
    seen = {name for name, *_ in FIELDS}
    assert {
        "ProducerUpdate.phone",
        "ProducerUpdate.website",
        "ProducerRegister.phone",
        "ProducerOrderSettingsIn.business_id_number",
        "EventCreate.registration_url",
    } <= seen
    assert len(seen) > 60


@pytest.mark.parametrize(
    ("name", "kind", "model", "field", "bad"), FIELDS, ids=[f[0] for f in FIELDS]
)
def test_a_mistyped_value_is_refused(name, kind, model, field, bad):
    taken = _accepted(model, field, bad)
    if name in CHECKED_ELSEWHERE:
        assert taken, (
            f"{name} refuses all of these now: its CHECKED_ELSEWHERE line is stale"
        )
        return
    assert not taken, (
        f"{name} ({kind}) saves {taken}. Use the shared type of that kind "
        "(schemas.py PhoneNumberField, _url_scheme_validator, "
        "_normalize_contact_email; product_orders.py normalize_business_id), or "
        "name the place that stops it in CHECKED_ELSEWHERE."
    )


def test_every_exception_names_a_field_that_exists():
    assert set(CHECKED_ELSEWHERE) <= {name for name, *_ in FIELDS}
