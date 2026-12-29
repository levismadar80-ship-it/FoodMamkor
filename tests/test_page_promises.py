"""Every field a business fills says, in docs/page-promises.tsv, what makes it
true (MEH-4467).

Purpose:  A benefit was shown on every page and no order gave it; a minimum for
          a workshop was shown and nobody read it. Both had tests, of the saving
          and of the showing. This one asks the question those did not: what
          happens when the customer acts?
Touches:  nothing: reads docs/page-promises.tsv, backend/openapi.json (kept in
          step with the code by test_openapi_contract_snapshot.py) and tests.
Does NOT: prove that a named test checks the right thing. It proves the test
          exists, names the field and does what a customer does; the reviewer
          reads the rest.
Related:  scripts/checks/lib/unwired_fields.py (a field no screen sends) ·
          test_meh3012_chat_feature_coverage.py (the same pattern).
History:  Refs MEH-4467 (creation, 2026-12-29).
"""

import ast
import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterator, NamedTuple

import pytest

from app.schemas.catalog import OFFER_TYPES

REPO = Path(__file__).resolve().parents[1]
REGISTRY = REPO / "docs/page-promises.tsv"
KINDS = {"held", "by-person", "text", "internal", "gap", "outside", "same"}

# A field with one of these in its name states a term.
TERM = re.compile(
    r"price|fee(_|$)|(^|_)min(_|$)|(^|_)max(_|$)|limit|days?(_|$)|until|expires"
    r"|cutoff|deadline|percent|threshold|reward|needed|above|ends_at|cap(_|$)"
    r"|hours|(^|_)steps?$|lead(_|$)|in_stock|window"
)
# The terms that really are only text. This set only shrinks: a new term that
# «is only text» is how the benefit got in.
TEXT_TERMS = {
    ("ProducerUpdate", "opening_hours"),
    ("ProducerUpdate", "extra_hours"),
    ("ProducerUpdate", "order_window"),
    ("ProducerUpdate", "price_range"),
    ("ProductUpdate", "price_range"),
    ("ProducerLocationUpdate", "opening_hours"),
    ("GroupBuyCreate", "price_per_unit_regular"),
    ("RescueOfferCreate", "value_min_agorot"),
    ("RescueOfferCreate", "value_max_agorot"),
    ("RescueScheduleEditIn", "value_min_agorot"),
    ("RescueScheduleEditIn", "value_max_agorot"),
}
# What a customer does, or the code that decides what one is offered, charged or
# told. Saving a field and reading it back is not here: that is what every test of
# the benefit did.
ACTION = re.compile(
    r"/product-orders|/registrations|/commit\b|/rescue/orders|order-menu"
    r"|compute_slots|still_open|open_on|apply_transition|ledger|charge"
    r"|\b_kinds\(|in (sent|mails)\b|= (sent|mails)\b|\b(sent|mails) ==|offered_slots|takes_orders|\.quote\(|prep_list|publish_due"
    r"|upcoming"
)


class Row(NamedTuple):
    kind: str
    evidence: str
    why: str


def parse(text: str) -> tuple[dict[tuple[str, str], Row], list[str]]:
    """{(schema, field): row} and what is wrong with the file itself."""
    rows: dict[tuple[str, str], Row] = {}
    faults = []
    for number, line in enumerate(text.splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) != 5 or parts[2] not in KINDS:
            faults.append(f"line {number}: not SCHEMA, FIELDS, KIND, EVIDENCE, WHY")
            continue
        for field in parts[1].split(","):
            if (parts[0], field) in rows:
                faults.append(f"line {number}: {parts[0]}.{field} is listed twice")
            rows[parts[0], field] = Row(*parts[2:])
    return rows, faults


def refs(node: Any) -> Iterator[str]:
    if isinstance(node, dict):
        if "$ref" in node:
            yield str(node["$ref"]).rsplit("/", 1)[-1]
        for value in node.values():
            yield from refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from refs(value)


def request_schemas(spec: dict[str, Any]) -> dict[str, set[str]]:
    """{schema: its fields} for everything any route takes, nested included."""
    schemas = spec["components"]["schemas"]
    queue = [
        name
        for methods in spec["paths"].values()
        for route in methods.values()
        for name in refs(route.get("requestBody", {}))
    ]
    found: dict[str, set[str]] = {}
    while queue:
        name = queue.pop()
        if name not in found:
            found[name] = set(schemas[name].get("properties", {}))
            queue += refs(schemas[name])
    return found


def unlisted(
    taken: dict[str, set[str]], rows: dict[tuple[str, str], Row]
) -> tuple[set[str], set[str]]:
    """(fields with no row, rows with no field)."""
    watched = {schema for (schema, _), row in rows.items() if row.kind != "same"}
    missing, stale = set(), set()
    for schema, fields in taken.items():
        whole = rows.get((schema, "*"))
        if whole and whole.kind != "same":
            continue
        # A form that writes another form's fields names it. The same field name
        # in a form nobody listed proves nothing: `expires_at` of a new benefit is
        # not the `expires_at` of an old one.
        twins = whole.evidence.split() if whole else []
        missing |= {
            f"{schema}.{f}"
            for f in fields
            if (schema, f) not in rows
            and not any((twin, f) in rows for twin in twins)
            and (schema in watched or TERM.search(f))
        }
    for schema, field in rows:
        if schema == "*":
            if not any(field in fields for fields in taken.values()):
                stale.add(field)
        elif schema not in taken or (field != "*" and field not in taken[schema]):
            stale.add(f"{schema}.{field}")
    return missing, stale


@lru_cache(maxsize=None)
def functions(path: Path) -> tuple[dict[str, str], str]:
    """({name: source} of every function and constant in a test file and in the
    test files it imports from, a method under its own name; their whole text)."""
    text = path.read_text(encoding="utf-8")
    found: dict[str, str] = {}
    whole = text
    modules = re.findall(
        r"from (?:tests\.)?(_?test_\w+) import|from tests import (\w+)", text
    )
    for module in {a or b for a, b in modules}:
        helper = path.parent / f"{module}.py"
        if module != "conftest" and helper.exists():
            inner, inner_text = functions(helper)
            found |= inner
            whole += inner_text
    lines = text.splitlines()
    for node in ast.parse(text).body:
        for item in node.body if isinstance(node, ast.ClassDef) else [node]:
            if isinstance(item, ast.FunctionDef | ast.AsyncFunctionDef):
                first = min([item.lineno, *(d.lineno for d in item.decorator_list)])
                found[item.name] = "\n".join(lines[first - 1 : item.end_lineno])
    return found, whole


def reach(name: str, known: dict[str, str]) -> str:
    """The source of a test and of every helper it uses."""
    seen, queue = set(), [name]
    while queue:
        current = queue.pop()
        if current in known and current not in seen:
            seen.add(current)
            queue += re.findall(r"\w+", known[current])
    return "\n".join(known[n] for n in seen)


def evidence_faults(field: str, row: Row) -> list[str]:
    """Why the evidence of one row does not stand. Empty = it does."""
    if row.kind == "gap":
        return (
            [] if re.fullmatch(r"MEH-\d+", row.evidence) else ["a gap needs its card"]
        )
    if row.kind == "by-person":
        path = REPO / row.evidence
        if not path.is_file():
            return [f"{row.evidence} does not exist"]
        shown = re.search(rf"\b{field}\b", path.read_text(encoding="utf-8"))
        return [] if shown else [f"{row.evidence} does not name it"]
    if row.kind == "same":
        return [
            f"{twin} has no row"
            for twin in row.evidence.split() or ["nothing"]
            if tuple(twin.split(".")) not in ROWS
            and ("." in twin or twin not in {schema for schema, _ in ROWS})
        ]
    if row.kind != "held":
        return []
    faults = []
    for proof in row.evidence.split():
        file, _, test = proof.partition("::")
        path = REPO / file
        if not test or path.suffix != ".py" or not path.is_file():
            faults.append(f"no test at {proof}")
            continue
        known, whole = functions(path)
        if test not in known:
            faults.append(f"no test named {test} in {file}")
        elif re.search(r"mark\.(skip|xfail)\b", known[test]):
            faults.append(f"{test} is skipped")
        elif not ACTION.search(reach(test, known)):
            faults.append(f"{test} never orders, signs up or reserves")
        elif not re.search(rf"\b{field}\b", whole):
            faults.append(f"{file} does not name it")
    return faults


ROWS, FILE_FAULTS = parse(REGISTRY.read_text(encoding="utf-8"))
SPEC = json.loads((REPO / "backend/openapi.json").read_text(encoding="utf-8"))


def test_the_file_reads():
    assert not FILE_FAULTS, FILE_FAULTS
    assert len(ROWS) > 300


def test_every_field_a_business_fills_has_a_row():
    missing, stale = unlisted(request_schemas(SPEC), ROWS)
    assert not missing, (
        f"{sorted(missing)}: what does a customer expect this to do, and what makes "
        "it happen? Add it to docs/page-promises.tsv (how: the top of that file)"
    )
    assert not stale, f"{sorted(stale)} is gone from the server: remove the row"


def test_every_row_stands():
    faults = [
        f"{schema}.{field}: {fault}"
        for (schema, field), row in ROWS.items()
        for fault in evidence_faults(field, row)
    ]
    assert not faults, "\n".join(faults)


def test_a_term_is_never_only_text():
    called_text = {
        key for key, row in ROWS.items() if row.kind == "text" and TERM.search(key[1])
    }
    assert called_text <= TEXT_TERMS, sorted(called_text - TEXT_TERMS)
    assert TEXT_TERMS <= called_text, "remove from TEXT_TERMS what is held now"


def test_every_type_of_benefit_was_thought_of():
    row = ROWS["ProducerOfferCreate", "offer_type"]
    listed = re.search(r"values=([\w|]+)", row.why)
    assert listed and set(listed[1].split("|")) == set(OFFER_TYPES)


# --- the check itself, on the benefit as it was ------------------------------------


@pytest.mark.parametrize(
    "row",
    [
        Row("held", "tests/test_no_such_file.py::test_x", ""),
        Row("held", "tests/test_page_promises.py::test_no_such", ""),
        # A test that only saves and shows it is what let the benefit through.
        Row(
            "held",
            "tests/test_producer_offers.py::test_each_offer_type_round_trips",
            "",
        ),
        Row("by-person", "backend/app/services/product_order_create.py", ""),
        Row("gap", "later", ""),
        Row("same", "NoSuchForm", ""),
        Row("same", "", ""),
        # A screen that saves a setting is not a customer who orders.
        Row("held", "frontend/__tests__/DeliveryOnePlace.test.jsx::nationwide", ""),
    ],
)
def test_weak_evidence_is_refused(row):
    assert evidence_faults("threshold_value", row)


def test_a_new_term_with_no_row_fails():
    rows = {k: v for k, v in ROWS.items() if k[0] != "ProducerOfferCreate"}
    missing, _ = unlisted(request_schemas(SPEC), rows)
    assert {
        "ProducerOfferCreate.threshold_value",
        "ProducerOfferCreate.expires_at",
    } <= missing


def test_a_second_benefit_made_of_known_names_fails():
    # Found by the review: a name listed under an old form hid it in a new one.
    taken = request_schemas(SPEC)
    taken["LoyaltyDealIn"] = {"threshold_value", "expires_at", "percent", "title"}
    assert unlisted(taken, ROWS)[0] == {
        "LoyaltyDealIn.threshold_value",
        "LoyaltyDealIn.expires_at",
        "LoyaltyDealIn.percent",
    }


def test_a_term_only_one_twin_has_fails():
    taken = request_schemas(SPEC)
    taken["AdminEventCreate"] = taken["AdminEventCreate"] | {"deposit_percent"}
    assert unlisted(taken, ROWS)[0] == {"AdminEventCreate.deposit_percent"}


def test_a_new_field_in_a_known_form_fails():
    taken = request_schemas(SPEC)
    taken["PunchCardIn"] = taken["PunchCardIn"] | {"colour"}
    assert unlisted(taken, ROWS)[0] == {"PunchCardIn.colour"}
