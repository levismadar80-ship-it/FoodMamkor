"""MEH-4443: the caps the forms used to type as numbers are now named on the server.

Thirteen `maxLength` literals were left after the forms started reading
`field_max` (#6674): limits a validator enforces (so no JSON schema shows
them), a route's Query limit, and the pickup-code length. Each now has one
name on the server, server-constants.json carries it, and the form reads it.
These tests run the server code with the named number, so a name that drifts
away from what the server enforces goes red.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from typing import Annotated

from pydantic import BaseModel, TypeAdapter, ValidationError

from app.constants import PICKUP_CODE_DIGITS
from app.routers.google_rating import SEARCH_QUERY_MAX
from app.schemas.community import ProducerInfoReportCreate, ReviewReportCreate
from app.schemas.schemas import (
    CUSTOM_QUESTION_MAX_LEN,
    DESCRIPTION_MAX,
    EMAIL_MAX,
    PERSON_NAME_MAX,
    _custom_questions_validator,
    _sanitized_description,
    _sanitized_person_name,
)
from app.services.rescue_writes import new_pickup_code

ROOT = Path(__file__).resolve().parents[1]
SHARED = json.loads((ROOT / "frontend/lib/server-constants.json").read_text("utf-8"))
FIELDS = json.loads(
    (ROOT / "frontend/lib/server-form-constants.json").read_text("utf-8")
)


def test_person_name_cut_at_its_name() -> None:
    assert len(_sanitized_person_name("א" * (PERSON_NAME_MAX + 50))) == PERSON_NAME_MAX


def test_description_cut_at_its_name() -> None:
    out = _sanitized_description("א" * (DESCRIPTION_MAX + 50))
    assert out is not None and len(out) == DESCRIPTION_MAX


def test_custom_question_refused_one_past_its_name() -> None:
    assert _custom_questions_validator(["א" * CUSTOM_QUESTION_MAX_LEN]) == [
        "א" * CUSTOM_QUESTION_MAX_LEN
    ]
    with pytest.raises(ValueError):
        _custom_questions_validator(["א" * (CUSTOM_QUESTION_MAX_LEN + 1)])


_BASE = {
    ReviewReportCreate: {
        "producer_slug": "x",
        "review_id": "00000000-0000-0000-0000-000000000001",
        "reason": "fake",
    },
    ProducerInfoReportCreate: {"producer_slug": "x", "message": "טעות בשעות"},
}


@pytest.mark.parametrize("model", [ReviewReportCreate, ProducerInfoReportCreate])
def test_report_email_takes_an_address_of_exactly_its_name(model: type) -> None:
    # email-validator refuses anything past 254 on its own, so the Field cap
    # names the number for the form; what can break here is a cap set below it.
    exact = "a" * (EMAIL_MAX - len("@b.co")) + "@b.co"
    assert model(**_BASE[model], reporter_email=exact).reporter_email == exact
    with pytest.raises(ValidationError):
        model(**_BASE[model], reporter_email="a" + exact)


def test_pickup_code_has_its_named_digits() -> None:
    codes = {new_pickup_code() for _ in range(50)}
    assert all(len(c) == PICKUP_CODE_DIGITS and c.isdigit() for c in codes)


def test_pickup_code_schemas_take_the_named_digits() -> None:
    # The handed-in check and the rescue order out-schemas validate the code
    # the generators mint; a pattern left at another length refuses real codes.
    good, long = "1" * PICKUP_CODE_DIGITS, "1" * (PICKUP_CODE_DIGITS + 1)
    from app.schemas import product_order_buy, rescue

    fields = [
        m.model_fields["pickup_code"]
        for mod in (product_order_buy, rescue)
        for m in vars(mod).values()
        if isinstance(m, type)
        and issubclass(m, BaseModel)
        and "pickup_code" in m.model_fields
    ]
    # Only the fields that check the code; the others pass it through.
    fields = [f for f in fields if f.metadata]
    assert len(fields) >= 5, (
        "control: the scan finds the handed-in and the two out-schemas"
    )
    adapter_good = [
        TypeAdapter(Annotated[f.annotation, f]).validate_python(good) for f in fields
    ]
    assert adapter_good == [good] * len(fields)
    for f in fields:
        with pytest.raises(ValidationError):
            TypeAdapter(Annotated[f.annotation, f]).validate_python(long)


def test_google_search_query_limit_is_the_route_limit() -> None:
    from app.main import app

    op = app.openapi()["paths"]
    params = [
        p
        for path in op.values()
        for method in path.values()
        for p in method.get("parameters", [])
        if p["name"] == "q" and "google" in method.get("operationId", "")
    ]
    assert params, "control: the Google candidates route has a q parameter"
    for p in params:
        schema = p["schema"]
        limits = [s.get("maxLength") for s in (schema, *schema.get("anyOf", []))]
        assert SEARCH_QUERY_MAX in limits


def test_server_constants_carry_the_names() -> None:
    assert SHARED["person_name_max"] == PERSON_NAME_MAX
    assert SHARED["description_max"] == DESCRIPTION_MAX
    assert SHARED["custom_question_max"] == CUSTOM_QUESTION_MAX_LEN
    assert SHARED["pickup_code_digits"] == PICKUP_CODE_DIGITS
    assert SHARED["google_search_query_max"] == SEARCH_QUERY_MAX
    assert FIELDS["field_max"]["ReviewReportCreate"]["reporter_email"] == EMAIL_MAX


# Source text on purpose: nothing at runtime notices a `SHARED.<key>` that is
# not in the JSON. It reads as `undefined`, and `maxLength={undefined}` is no
# limit at all, silently.
_IMPORT = re.compile(
    r'^import (\w+) from "[^"]*/(server-constants|server-form-constants)\.json"', re.M
)


def _refs() -> list[tuple[str, dict, str]]:
    out = []
    for sub in ("app", "components", "lib", "hooks"):
        for p in sorted((ROOT / "frontend" / sub).rglob("*")):
            if p.suffix not in (".js", ".jsx", ".ts", ".tsx") or "__tests__" in p.parts:
                continue
            text = p.read_text("utf-8")
            for name, source in _IMPORT.findall(text):
                data = SHARED if source == "server-constants" else FIELDS
                ref = re.compile(rf"\b{name}((?:\.[A-Za-z_][A-Za-z0-9_]*)+)")
                for m in ref.finditer(text):
                    out.append((str(p.relative_to(ROOT)), data, m.group(1)[1:]))
    return out


def test_every_shared_reference_resolves() -> None:
    refs = _refs()
    assert len(refs) > 50, "control: the scan finds the forms' references"
    missing = []
    for path, data, dotted in refs:
        node: object = data
        for part in dotted.split("."):
            if isinstance(node, dict) and part in node:
                node = node[part]
            elif isinstance(node, (list, str)) and part in (
                "length",
                "map",
                "includes",
                "filter",
                "find",
                "some",
                "indexOf",
                "slice",
                "forEach",
                "every",
            ):
                break
            else:
                missing.append(f"{path}: {dotted}")
                break
    assert not missing, "references with no key in the file they import:\n" + "\n".join(
        missing
    )
