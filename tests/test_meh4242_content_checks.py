"""
Module:   test_meh4242_content_checks
Purpose:  Every place a business or a user can send free text or a file to the
          site declares which check runs on it (app/content_checks.py). A new
          route, or a new free-text field on an existing one, fails here until
          someone decides — so a reader the site already has (the AI text
          check) can no longer be skipped by a new input type unnoticed.
Touches:  every mounted POST/PUT/PATCH route that is not admin-gated.
Does NOT: prove the declared check really runs on the route — a declaration is
          a claim the rule-5a reviewer reads against the diff. The four
          surfaces MEH-4242 wired are proven by behaviour tests below.
Related:  app/content_checks.py · tests/test_meh3022_resource_caps.py (the
          same whole-app walk) · services/approved_edit_moderation.py.
History:  MEH-4242 (creation, after the kashrut certificate never reached the
          AI reader MEH-4238 — Sapir 03/12: «איך לתקן מהשורש»).

Each guard runs a CONTROL first, so a walk that enumerates nothing fails
loudly instead of passing green (testing.md, "a probe whose null output is
also its reassuring output").
"""

from __future__ import annotations

import enum
import importlib
import json
import importlib.util
import inspect
import os
import re
import sys
import typing
from pathlib import Path

from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("ENV", "test")

# REUSES: tests/test_meh3022_resource_caps.py:38 — load the route collector.
_SPEC = importlib.util.spec_from_file_location(
    "action_map", ROOT / "scripts" / "release" / "action_map.py"
)
am = importlib.util.module_from_spec(_SPEC)
sys.modules.setdefault("action_map", am)
_SPEC.loader.exec_module(am)

from app import content_checks as cc  # noqa: E402

_WRITE = {"POST", "PUT", "PATCH"}
FILE_FIELD = "<file>"


# --------------------------------------------------------------------------
# The classifier: which body fields are free text
# --------------------------------------------------------------------------


def _models_in(ann):
    if inspect.isclass(ann) and issubclass(ann, BaseModel):
        yield ann
        return
    for a in typing.get_args(ann):
        yield from _models_in(a)


def _holds_free_str(ann) -> bool:
    """str anywhere in the annotation, except a Literal or an Enum (a fixed
    set of values is not free text)."""
    if ann is str:
        return True
    if typing.get_origin(ann) is typing.Literal:
        return False
    if inspect.isclass(ann) and issubclass(ann, enum.Enum):
        return False
    return any(_holds_free_str(a) for a in typing.get_args(ann))


def _has_pattern(field) -> bool:
    # A regex-bound string (a 4-digit code, a slug) is not free text.
    return any(getattr(m, "pattern", None) for m in field.metadata)


def text_fields(model, prefix: str = "", seen=None) -> set[str]:
    """Dotted names of the free-text fields of `model`, nested models included,
    minus the names content_checks declares are never content."""
    seen = set() if seen is None else seen
    if model in seen:
        return set()
    seen.add(model)
    out: set[str] = set()
    for name, f in model.model_fields.items():
        if (
            name not in cc.NOT_CONTENT_FIELDS
            and _holds_free_str(f.annotation)
            and not _has_pattern(f)
        ):
            out.add(prefix + name)
        for sub in _models_in(f.annotation):
            out |= text_fields(sub, f"{prefix}{name}.", seen)
    return out


def _route_fields(dependant) -> set[str]:
    out: set[str] = set()
    # MEH-4242 review: a query string param prints as easily as a body one,
    # and `str | None` / `list[str]` are as free as a bare `str`.
    for bp in [*dependant.body_params, *dependant.query_params]:
        ann = bp.field_info.annotation
        if "UploadFile" in str(ann):
            out.add(FILE_FIELD)
            continue
        if (
            not _models_in(ann)
            and _holds_free_str(ann)
            and bp.name not in cc.NOT_CONTENT_FIELDS
        ):
            out.add(bp.name)
        for m in _models_in(ann):
            out |= text_fields(m)
    return out


def text_routes() -> dict[str, frozenset[str]]:
    """'METHOD /path' → its free-text fields, for every write route that is not
    admin-gated (read off the dependency tree, not the /admin prefix — the
    MEH-3022 lesson: a non-admin route under /admin/ must not slip through)."""
    deps = {
        (frozenset(r.methods), r.path): r.deps for r in am.collect_routes(am.load_app())
    }
    out: dict[str, frozenset[str]] = {}
    for methods, path, _ep, dependant in am._iter_api_routes(am.load_app()):
        if "require_admin" in deps.get((frozenset(methods), path), frozenset()):
            continue
        for method in sorted(set(methods) & _WRITE):
            fields = _route_fields(dependant)
            if fields:
                out[f"{method} {path}"] = frozenset(fields)
    return out


# --------------------------------------------------------------------------
# Controls — the walk and the classifier work on cases whose answer is known
# --------------------------------------------------------------------------


def test_control_walk_sees_known_text_routes():
    routes = text_routes()
    assert len(routes) > 60, "route walk found almost nothing — guard is void"
    # Anchored to real routes: the owner's page text, and an image upload.
    assert {"description", "short_description"} <= routes["PUT /producers/me"]
    assert routes["POST /upload/image"] == frozenset({FILE_FIELD})
    # An admin-gated route is out of scope; the walk must actually skip it.
    assert not any(k.split(" ", 1)[1].startswith("/admin/") for k in routes), (
        "an /admin/ route reached the walk — the require_admin skip is void"
    )


def test_control_classifier_tells_free_text_from_fixed_values():
    class _Mode(enum.Enum):
        A = "a"

    class _Inner(BaseModel):
        note: str

    class _Body(BaseModel):
        title: str
        maybe: str | None = None
        kind: typing.Literal["x", "y"]
        mode: _Mode
        code: typing.Annotated[str, __import__("pydantic").Field(pattern=r"^\d{4}$")]
        password: str  # a NOT_CONTENT_FIELDS name
        names: list[str]
        inner: list[_Inner]

    assert text_fields(_Body) == {"title", "maybe", "names", "inner.note"}


# --------------------------------------------------------------------------
# Guards
# --------------------------------------------------------------------------


def test_every_text_route_declares_its_check():
    routes = text_routes()
    missing = sorted(set(routes) - set(cc.ROUTES))
    assert missing == [], (
        "These routes accept free text or a file and declare no check. Add each "
        "to ROUTES in backend/app/content_checks.py — the check that runs on it "
        "(ai_text: wire services/approved_edit_moderation like its siblings), "
        f"or why none is needed: {missing}"
    )


def declared_fields(key: str) -> frozenset[str]:
    return frozenset().union(*(d.fields for d in cc.ROUTES[key]))


def test_declared_fields_match_the_route():
    """A NEW free-text field on a declared route is the MEH-4242 gap in
    miniature (pickup-point labels went public beside checked products)."""
    routes = text_routes()
    drift = {
        k: {
            "new": sorted(routes[k] - declared_fields(k)),
            "gone": sorted(declared_fields(k) - routes[k]),
        }
        for k in cc.ROUTES
        if k in routes and routes[k] != declared_fields(k)
    }
    assert drift == {}, (
        "Free-text fields changed on a declared route. Decide whether the "
        "declared check covers each new field, then update its `fields` in "
        f"backend/app/content_checks.py: {drift}"
    )


def test_no_declaration_for_a_route_that_is_gone():
    stale = sorted(set(cc.ROUTES) - set(text_routes()))
    assert stale == [], (
        f"content_checks.ROUTES names routes that no longer exist: {stale}"
    )


def _entries():
    return [(k, d) for k, ds in cc.ROUTES.items() for d in ds]


def test_no_field_is_declared_twice_on_one_route():
    for key, ds in cc.ROUTES.items():
        total = sum(len(d.fields) for d in ds)
        assert total == len(declared_fields(key)), f"{key}: a field in two entries"


def test_every_ai_check_names_a_real_function():
    for key, d in _entries():
        if d.check in ("ai_text", "ai_read"):
            assert d.via, f"{key}: an AI check names the function that runs it"
            module, _, name = d.via.rpartition(".")
            assert callable(getattr(importlib.import_module(module), name)), key


def test_every_gap_has_a_card_and_the_list_only_shrinks():
    gaps = [(k, d) for k, d in _entries() if d.check == "gap"]
    for key, d in gaps:
        assert re.search(r"MEH-\d+", d.why), f"{key}: a known gap names its card"
    assert len(gaps) <= cc.GAP_CEILING, (
        f"{len(gaps)} known gaps > ceiling {cc.GAP_CEILING}. A new input closes "
        "its check in the same PR; the ceiling never goes up."
    )
    assert len(gaps) == cc.GAP_CEILING, (
        f"A gap was closed ({len(gaps)} < {cc.GAP_CEILING}) — lower GAP_CEILING."
    )


def test_every_declaration_says_why():
    for key, d in _entries():
        assert d.check in cc.CHECKS, f"{key}: unknown check {d.check!r}"
        assert len(d.why.strip()) >= 10, f"{key}: say why in a sentence"


def seen_problems(entries, seen_at, root=ROOT) -> list[str]:
    """Every `private` field whose reader is missing or no longer there."""
    out = []
    for key, declared in entries:
        if declared.check != "private":
            continue
        for field in sorted(declared.fields):
            place = seen_at.get(key, {}).get(field, "")
            path, _, words = place.partition("::")
            if place.startswith("none: ") and len(place) > len("none: ") + 10:
                continue
            if not words or not (root / path).is_file():
                out.append(f"{key} {field}: no reader")
            elif words not in (root / path).read_text(encoding="utf-8"):
                out.append(f"{key} {field}: {words!r} is not in {path}")
    return out


def test_control_a_field_nobody_reads_is_found():
    entry = [("POST /x", cc.d("private", "stars", "kept for the pilot numbers"))]
    here = "tests/test_meh4242_content_checks.py"
    assert seen_problems(entry, {}) == ["POST /x stars: no reader"]
    assert seen_problems(entry, {"POST /x": {"stars": "gone.jsx::stars"}})
    assert seen_problems(entry, {"POST /x": {"stars": f"{here}::" + "no" + "Such"}})
    assert seen_problems(entry, {"POST /x": {"stars": f"{here}::seen_problems"}}) == []


def test_everything_kept_private_is_read_by_someone():
    """MEH-4467: the bag rating was kept and no screen showed it to anyone."""
    problems = seen_problems(_entries(), cc.SEEN_AT)
    assert problems == [], (
        "Say in SEEN_AT (backend/app/content_check_readers.py) on which screen a "
        f"person reads each of these, or do not ask for it: {problems}"
    )
    assert sorted(set(cc.SEEN_AT) - set(cc.ROUTES)) == []


# Routes that are not a customer's form to a business: an account, a machine,
# an email link, or the business's own dashboard. A new route is in none of
# them, so it needs a row in OWN_WORDS or, for an owner's form, one here.
NOT_A_CUSTOMER = re.compile(
    r"/(auth|admin|oauth|mcp|upload|webhooks|internal|register|chat|pricing"
    r"|producers/me|producers/search-impressions|producer-claim"
    r"|producer-identity-check|producer-access-request|newsletter|users/me"
    r"|staff-invites|cities|cart-reminders|delivery-waitlist|holiday-hours"
    r"|order-destinations|owner-emails|page-freshness|weekly-summary)(/|$)"
)
OWNER_FORMS = {
    "POST /events",
    "PUT /events/{event_id}",
    "POST /experiences",
    "POST /experiences/validate",
    "PUT /experiences/{experience_id}",
    "POST /group-buys",
    "PATCH /group-buys/{group_buy_id}/settings",
    "PATCH /group-buys/{group_buy_id}/status",
    "PATCH /registrations/{registration_id}/attendance",
    "PUT /reviews/{review_id}/reply",
    "PUT /products/{product_id}/option-groups",
    "PUT /products/{product_id}/variants",
    "POST /rescue/offers",
    "POST /rescue/orders/{order_id}/paid",  # the business marks a prepayment
}
IDS = re.compile(r"(^|_)(id|token|key)$|^phone$")


def customer_forms(spec) -> dict[str, set[str]]:
    """{"POST /path": body fields} of what a customer fills and sends."""
    out = {}
    for path, methods in spec["paths"].items():
        if NOT_A_CUSTOMER.match(path):
            continue
        for method, op in methods.items():
            body = op.get("requestBody") if method in ("post", "put", "patch") else None
            if not body or f"{method.upper()} {path}" in OWNER_FORMS:
                continue
            # JSON or a form with a file; an optional body is anyOf [it, null].
            fields: set[str] = set()
            for content in body["content"].values():
                schema = content.get("schema", {})
                for part in schema.get("anyOf", [schema]):
                    name = part.get("$ref", "").rpartition("/")[2]
                    row = spec["components"]["schemas"].get(name, part)
                    fields |= set(row.get("properties", {}))
            if any(not IDS.search(f) for f in fields):
                out[f"{method.upper()} {path}"] = fields
    return out


def own_words_problems(forms, own_words) -> list[str]:
    out = [f"{k}: not declared" for k in sorted(set(forms) - set(own_words))]
    for key, said in own_words.items():
        if said.startswith("none: "):
            if len(said) <= len("none: ") + 10:
                out.append(f"{key}: say why in a sentence")
        elif said not in forms.get(key, set()):
            out.append(f"{key}: no field {said!r}")
    return out


def test_control_a_form_with_ticks_alone_is_found():
    spec = {
        "paths": {
            "/bags/{id}/rate": {
                "post": {
                    "requestBody": {
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/Rate"}
                            }
                        }
                    }
                }
            }
        },
        "components": {"schemas": {"Rate": {"properties": {"tags": {}}}}},
    }
    key = "POST /bags/{id}/rate"
    forms = customer_forms(spec)
    assert forms == {key: {"tags"}}
    assert own_words_problems(forms, {}) == [f"{key}: not declared"]
    assert own_words_problems(forms, {key: "note"}) == [f"{key}: no field 'note'"]
    assert own_words_problems(forms, {key: "none: x"})
    assert own_words_problems(forms, {key: "none: " + "y" * 20}) == []


def test_control_an_optional_body_and_a_form_with_a_file_are_found():
    ref = {"$ref": "#/components/schemas/Rate"}
    content = {
        "/a": {"application/json": {"schema": {"anyOf": [ref, {"type": "null"}]}}},
        "/b": {"multipart/form-data": {"schema": ref}},
    }
    spec = {
        "paths": {
            p: {"post": {"requestBody": {"content": c}}} for p, c in content.items()
        },
        "components": {"schemas": {"Rate": {"properties": {"tags": {}}}}},
    }
    assert set(customer_forms(spec)) == {"POST /a", "POST /b"}


def test_every_form_to_a_business_has_a_line_to_write_in():
    """MEH-4467 (Sapir 30/12/2026): «מה היה בסל?» had ticks and no line."""
    spec = json.loads((ROOT / "backend/openapi.json").read_text(encoding="utf-8"))
    forms = customer_forms(spec)
    assert own_words_problems(forms, cc.OWN_WORDS) == [], (
        "Give the form a field for her own words, or say in OWN_WORDS "
        "(backend/app/content_check_readers.py) why it needs none."
    )
    assert sorted(set(cc.OWN_WORDS) - set(forms)) == []
