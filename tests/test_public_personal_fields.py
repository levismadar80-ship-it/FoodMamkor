"""MEH-4467 — what an answer sends about a person to someone who did not sign in.

Asked by Sapir 28/12/2026: every name, phone, email, address or ID number that
leaves the API without a sign-in is on one list, with the reason. The list is
docs/privacy/public-fields.tsv. OWASP ASVS 5.0 V14.2.6: an answer returns only
the data that is needed.

Red when:
  1. an open route starts to answer with a personal-looking field that has no row;
  2. an open route answers with no declared shape (nobody can read what it
     sends) and has no row, or a declared answer holds a free-form object;
  3. a row names something that is no longer sent.

«Open» is read from the mounted app (test_meh4454_route_access_map), so a route
where signing in is optional counts too. The fields come from the app's own
OpenAPI answer schemas.

To fix 1 and 2: first ask if the screen shows it. If not, stop sending it. If it
does, add `Schema.field<TAB>why it may be public` (or `GET /path<TAB>…`).

Does NOT see: a personal value inside a field with an innocent name, a WRONG
value in a listed field (a name filled in from an email address), free text a
person typed, the body of a refusal (4xx), or routes behind sign-in. The rule-5a reviewer reads those.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from pathlib import Path

from test_meh4454_route_access_map import PUBLIC, _audit, access_rows

REPO = Path(__file__).resolve().parents[1]
LEDGER = REPO / "docs" / "privacy" / "public-fields.tsv"
OPEN = (PUBLIC, "anyone (sign-in optional)")
MIN_REASON = 15

# A field whose name says it can hold something about a person.
PERSONAL = re.compile(
    r"(^|_)(names?|fullname|phones?|emails?|mail|address(es)?|street|location"
    r"|(delivery|customer|buyer)_city|lat|lng|latitude|longitude|numbers?|whatsapp"
    r"|contacts?|birth|users?|owners?|host|author|customers?|buyers?|tax_id|id_number|ip"
    r"|notes?|reason|feedback|suggestion|testimonial_images"
    r"|instagram|facebook|tiktok|tokens?|claim_link)(_|$)",
    re.IGNORECASE,
)
# A shape that describes a person: every field of it counts, `id` included.
PERSON_SHAPE = re.compile(r"(Host|User|Reviewer|Author(?!iz)|Customer|Person|Member)")


def _is_free_form(schema: object) -> bool:
    """An object (or anything at all) whose keys the contract does not name,
    also inside a list, a map or an «or nothing»."""
    if not isinstance(schema, dict) or schema.get("$ref"):
        return False
    if "enum" in schema or "const" in schema:
        return False
    options = [p for key in ("anyOf", "oneOf", "allOf") for p in schema.get(key, [])]
    if options:
        return any(_is_free_form(part) for part in options)
    kind = schema.get("type")
    if kind is None:
        return True
    if kind == "array":
        return _is_free_form(schema.get("items", {}))
    if kind == "object":
        extra = schema.get("additionalProperties")
        if isinstance(extra, dict):
            # Any key with any text under it says as little as no shape at all.
            return extra.get("type") == "string" or _is_free_form(extra)
        return extra is True or not schema.get("properties")
    return False


def fields_of(
    schema: object, shapes: dict, seen: set[str], owner: str
) -> Iterator[str]:
    """Every `Schema.field` under an answer that needs a row."""
    if not isinstance(schema, dict):
        return
    ref = schema.get("$ref")
    if ref:
        name = ref.rsplit("/", 1)[-1]
        if name in seen:
            return
        seen.add(name)
        if _is_free_form(shapes[name]):
            yield name
        yield from fields_of(shapes[name], shapes, seen, name)
        return
    for key in ("anyOf", "oneOf", "allOf"):
        for part in schema.get(key, []):
            yield from fields_of(part, shapes, seen, owner)
    for part in (schema.get("items"), schema.get("additionalProperties")):
        yield from fields_of(part, shapes, seen, owner)
    for field, value in (schema.get("properties") or {}).items():
        if PERSONAL.search(field) or PERSON_SHAPE.search(owner) or _is_free_form(value):
            yield f"{owner}.{field}"
        yield from fields_of(value, shapes, seen, owner)


def sent_without_sign_in(rows: list[dict], openapi: dict) -> dict[str, str]:
    """What needs a row -> one route that sends it."""
    shapes = openapi["components"]["schemas"]
    found: dict[str, str] = {}
    for row in rows:
        if row["access"] not in OPEN:
            continue
        route = f"{row['method']} {row['path']}"
        operation = openapi["paths"].get(row["path"], {}).get(row["method"].lower(), {})
        answers = [
            answer.get("content", {}).get("application/json", {}).get("schema")
            for code, answer in operation.get("responses", {}).items()
            if code.startswith("2") and code != "204"
        ]
        silent = "204" in operation.get("responses", {}) and not answers
        if not silent and (
            not answers or any(not a or _is_free_form(a) for a in answers)
        ):
            found.setdefault(route, route)
        for answer in answers:
            for field in fields_of(answer, shapes, set(), route):
                found.setdefault(field, route)
    return found


def read_ledger() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in LEDGER.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        what, _, reason = line.partition("\t")
        assert len(reason.strip()) >= MIN_REASON, (
            f"public-fields.tsv: say why {what} is public"
        )
        assert what not in out, f"public-fields.tsv: {what} twice"
        out[what] = reason.strip()
    return out


def test_every_personal_field_sent_without_sign_in_has_a_reason():
    sent = sent_without_sign_in(access_rows(), _audit()._load_app().openapi())
    rows = read_ledger()
    missing = [
        f"{what}  (sent by {sent[what]})" for what in sorted(set(sent) - set(rows))
    ]
    assert not missing, (
        "Sent to anyone, with no reason in docs/privacy/public-fields.tsv. If no "
        "screen shows it, stop sending it; if one does, add a row:\n  "
        + "\n  ".join(missing)
    )
    stale = sorted(set(rows) - set(sent))
    assert not stale, (
        "public-fields.tsv: no longer sent, delete the row:\n  " + "\n  ".join(stale)
    )


def _found(
    properties: dict, *, access: str = PUBLIC, shape: str = "CardOut"
) -> set[str]:
    openapi = {
        "components": {
            "schemas": {shape: {"type": "object", "properties": properties}}
        },
        "paths": {
            "/x": {
                "get": {
                    "responses": {
                        "200": {
                            "content": {
                                "application/json": {
                                    "schema": {
                                        "type": "array",
                                        "items": {
                                            "$ref": f"#/components/schemas/{shape}"
                                        },
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
    }
    return set(
        sent_without_sign_in(
            [{"method": "GET", "path": "/x", "access": access}], openapi
        )
    )


def test_the_check_sees_a_planted_field():
    text = {"type": "string"}
    assert _found({"title": text, "seller_phone": text}) == {"CardOut.seller_phone"}
    assert _found({"seller_phone": text}, access=OPEN[1]) == {"CardOut.seller_phone"}
    assert _found({"seller_phone": text}, access="signed in") == set()
    # An account's id has an innocent name; the shape gives it away.
    assert _found({"id": text}, shape="WorkshopHostOut") == {"WorkshopHostOut.id"}
    # A free-form object can hold anything.
    assert _found({"extra": {"type": "object", "additionalProperties": True}}) == {
        "CardOut.extra"
    }
    for shape in (
        {"anyOf": [{"type": "array", "items": {"type": "object"}}, {"type": "null"}]},
        {
            "type": "object",
            "additionalProperties": {"type": "array", "items": {"type": "object"}},
        },
    ):
        assert _found({"extra": shape}) == {"CardOut.extra"}
    # Any key with any text; named keys that let others in.
    assert _found({"extra": {"type": "object", "additionalProperties": text}}) == {
        "CardOut.extra"
    }
    loose = {"type": "object", "properties": {"a": text}, "additionalProperties": True}
    assert _found({"extra": loose}) == {"CardOut.extra"}
    assert _found({"moderation_reason": text}) == {"CardOut.moderation_reason"}
    assert _found({"hours": {"type": "array", "items": {"type": "string"}}}) == set()
    # Plurals, and a nullable field.
    assert _found({"phones": {"type": "array", "items": text}}) == {"CardOut.phones"}
    nullable = {"anyOf": [{"type": "string"}, {"type": "null"}]}
    assert _found({"email": nullable}) == {"CardOut.email"}


def test_the_check_sees_an_answer_with_no_shape():
    openapi = {
        "components": {"schemas": {}},
        "paths": {
            "/x": {
                "get": {
                    "responses": {
                        "200": {"content": {"application/json": {"schema": {}}}}
                    }
                }
            }
        },
    }
    rows = [
        {"method": "GET", "path": p, "access": PUBLIC}
        for p in ("/x", "/not-in-openapi")
    ]
    assert set(sent_without_sign_in(rows, openapi)) == {"GET /x", "GET /not-in-openapi"}
