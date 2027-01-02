"""MEH-2894 — every backend route and every business tool has a row in the
action map.

The map is a generated REPORT (Sapir 10/11, option ג), built here and not
committed: the copy in the repo changed in nearly every PR, and was the most
common conflict between two of them (MEH-4467, 30/12). Nothing here judges its
cells or its `file:line` citations. What IS guarded is completeness, matched by identity and never by line:

  - a route the app serves  → a row with the same METHOD, path and handler
    (`module.function`) in the «API routes» table or the allowlisted
    «Internal routes» table;
  - a tool in frontend/lib/business-features.js → a row with the same id.

Runs where pytest runs (backend PRs and the pre-release full run). No
database: the app is imported, never connected to; the repo conftest's DB
fixtures are not used by these tests.

Fix when red: the generator skipped that route or tool (scripts/release/_action_map_p0*.py).
"""

from __future__ import annotations

import importlib.util
import os
import re
import sys
from functools import cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("ENV", "test")

_SPEC = importlib.util.spec_from_file_location(
    "action_map", ROOT / "scripts" / "release" / "action_map.py"
)
am = importlib.util.module_from_spec(_SPEC)
sys.modules["action_map"] = am  # dataclasses resolve their module by name
_SPEC.loader.exec_module(am)

FIX = "scripts/release/action_map.py left them out of the report"


@cache
def _report() -> str:
    return am.render(am.generate())


def _cells(line: str) -> list[str]:
    return [c.strip() for c in re.split(r"(?<!\\)\|", line.strip())[1:-1]]


def _doc_route_rows(doc: str) -> set[tuple[str, str, str]]:
    """(METHODS, path, module.function) of every row of the two route tables,
    read from the written report, not from the generator's own lists."""
    rows, inside = set(), False
    for line in doc.splitlines():
        if line.startswith("## "):
            inside = line.startswith("## API routes")
            continue
        if not inside or not line.startswith("| "):
            continue
        c = _cells(line)
        if len(c) >= 4 and c[0].isdigit():  # `| # | Method | Path | Handler | …`
            rows.add((c[1], c[2].strip("`"), c[3].strip("`")))
    return rows


def _doc_tool_ids(doc: str) -> set[str]:
    ids, inside = set(), False
    for line in doc.splitlines():
        if line.startswith("## "):
            inside = line.startswith("## Business tools")
            continue
        if inside and line.startswith("| `"):
            ids.add(_cells(line)[0].strip("`"))
    return ids


def _app_routes() -> set[tuple[str, str, str]]:
    routes = am.collect_routes(am.load_app())
    return {(",".join(r.methods), r.path, f"{r.module}.{r.func}") for r in routes}


def missing_route_rows(app_routes, doc: str) -> set[tuple[str, str, str]]:
    return set(app_routes) - _doc_route_rows(doc)


def test_every_backend_route_has_a_row():
    app_routes = _app_routes()
    # Controls: the walk reached the included routers (the app's own OpenAPI
    # schema is a subset of what was collected), and the report's table parsed.
    schema = {
        (m.upper(), p)
        for p, ops in am.load_app().openapi()["paths"].items()
        for m in ops
    }
    collected = {(m, p) for ms, p, _ in app_routes for m in ms.split(",")}
    assert len(app_routes) > 200 and schema <= collected
    doc = _report()
    assert len(_doc_route_rows(doc)) > 200, "the report's route tables did not parse"

    missing = missing_route_rows(app_routes, doc)
    assert not missing, f"routes with no row: {FIX}:\n" + "\n".join(
        f"  {m} {p} ({h})" for m, p, h in sorted(missing, key=lambda x: (x[1], x[0]))
    )


def test_every_internal_allowlist_entry_is_a_real_route():
    """INTERNAL_ROUTES exempts paths from the actor table; an entry whose
    route was removed or renamed would exempt nothing and say so nowhere."""
    served = {p for _, p, _ in _app_routes()}
    stale = set(am.INTERNAL_ROUTES) - served
    assert not stale, (
        f"INTERNAL_ROUTES entries that resolve to no route: {sorted(stale)}"
    )


def test_every_business_tool_has_a_row():
    text = am.FEATURES_PATH.read_text(encoding="utf-8")
    block = text[text.index("export const BUSINESS_FEATURES") :]
    block = block[: block.index("\n];")]
    # An independent reading of the registry (a plain `id:` regex), so a
    # parser that silently skips an entry cannot agree with itself.
    registry = set(re.findall(r"\bid:\s*\"([^\"]+)\"", block))
    assert len(registry) > 40, "the registry reading found too few tools"
    assert registry == {t.id for t in am.parse_business_features(text)}

    missing = registry - _doc_tool_ids(_report())
    assert not missing, f"tools with no row: {FIX}: {sorted(missing)}"


def test_the_guard_reports_a_route_without_a_row():
    """The guard itself can fail: a route the report has never heard of — or
    one whose handler was renamed — is reported, by identity, not by line."""
    doc = _report()
    real = next(iter(sorted(_doc_route_rows(doc))))
    new = ("POST", "/zz-never-in-the-report", "zz.handler")
    renamed = (real[0], real[1], real[2] + "_renamed")
    assert missing_route_rows({real, new, renamed}, doc) == {new, renamed}


# CodeQL py/redos (alert 46, PR #4999): the codeRef list regex in
# parse_business_features was ambiguous — `(?:\s*"..."\s*,?)*` matches a run of
# `""\t""` many ways, so an unclosed list took exponential time (measured 20/11:
# 0.47 s at 20 repeats, x4 per 2 more). The unrolled form is linear.
def _features(line: str) -> str:
    return f"export const BUSINESS_FEATURES = [\n{line}\n];\n"


def test_coderef_parse_reads_paths_with_brackets():
    tools = am.parse_business_features(
        _features(
            '  { id: "x", codeRef: ["frontend/app/[locale]/a.jsx", "backend/b.py"], },'
        )
    )
    assert [t.code_refs for t in tools] == [
        ["frontend/app/[locale]/a.jsx", "backend/b.py"]
    ]


def test_coderef_parse_is_linear_on_an_unclosed_list():
    import time

    line = '  { id: "x", codeRef: [""' + '\t""' * 26 + "x"
    started = time.perf_counter()
    am.parse_business_features(_features(line))
    # The old pattern needs minutes here (x4 per 2 repeats from 0.47 s at 20);
    # the linear one needs microseconds. 1 s is a ceiling, not a budget.
    assert time.perf_counter() - started < 1.0


def test_every_audit_exempt_section_still_has_its_heading():
    """AUDIT_EXEMPT_SECTIONS: an exemption whose `## N.` heading is gone is
    stale and hides nothing any more (MEH-4821)."""
    sections = am.parse_audit_sections(am.AUDIT_PATH.read_text(encoding="utf-8"))
    stale = sorted(set(am.AUDIT_EXEMPT_SECTIONS) - set(sections))
    assert not stale, (
        f"AUDIT_EXEMPT_SECTIONS names sections the audit no longer has, delete: {stale}"
    )


def test_every_audit_site_names_a_function_that_exists():
    """The state-machine rows are found by function name (MEH-4467). A new
    audit line without a name, or a function renamed since, would leave its
    row pointing nowhere."""
    from _action_map_sites import SITE_FUNCTIONS

    not_functions = {"schemas.py", "router_registry.py"}
    audit = am.AUDIT_PATH.read_text(encoding="utf-8")
    cited = {
        f"{fname}:{line}"
        for _n, _title, _transition, site in am.audit_entries(audit)
        for fname, line in am._refs(site)
        if fname not in not_functions
    }
    assert cited, "the audit yields no sites — the parser no longer reads it"
    assert cited == set(SITE_FUNCTIONS), (
        "scripts/release/_action_map_sites.py is out of step with the audit"
    )
    mm = am.ModuleMap([])
    gone = [
        f"{site} → {func}"
        for site, func in SITE_FUNCTIONS.items()
        if func and mm._file_of(func, site.split(":")[0]) is None
    ]
    assert not gone, f"renamed or removed, write the name of today: {gone}"


def test_an_audit_site_is_found_by_name_not_by_line():
    """rescue.py:901 was `mark_handed` on the audit day; by line it pointed at
    the route that saves typical items."""
    from app.main import app

    mm = am.ModuleMap(am.collect_routes(app))
    routes, func, note = mm.routes_for("rescue.py", 901)
    assert (func, note) == ("mark_handed", None)
    assert [r.path for r in routes] == ["/rescue/orders/{order_id}/handed"]
