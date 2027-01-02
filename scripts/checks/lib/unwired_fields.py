#!/usr/bin/env python3
"""
Module:   unwired_fields
Purpose:  Fail when a request field the server accepts is sent by no screen and
          is not listed, with a reason, in unwired-field-baseline.txt. The
          route guard cannot see it: the route HAS a caller, which leaves the
          field out (Sapir 26/12: «ותתקן משורש שהבעיות האלו לא יקרו שוב»).
Touches:  nothing: reads backend/openapi.json (kept in step with the code by
          tests/test_openapi_contract_snapshot.py) and frontend/, and prints.
Does NOT: find callers of a route. That is unwired_routes.py /
          scripts/check_api_contract.py. It proves a field is ABSENT from the
          screens around its route, never that a present one works: a screen
          that has the same key for another purpose hides a gap.
Related:  scripts/checks/unwired-route-guard.sh (runs both) ·
          scripts/checks/unwired-field-baseline.txt (the frozen list).
History:  MEH-4467 (creation, 2026-12-26). Found the backup order recipient
          (`step`) and the text and photo of a rescue-bag review, both built on
          the server with no screen.

WHERE A FIELD IS LOOKED FOR: the files that call a route taking the schema, the
files that import those, and what all of these import. There it must appear as a
KEY (`step:`, `"step"`, `{ step }`, `body.step =`), not as a word: `.step` alone
is a read, and «const step» is somebody else's variable.

BASELINE FORMAT (tab-separated, `#` comments):

    SCHEMA <TAB> FIELD[,FIELD…] <TAB> REASON <TAB> DETAIL

    sent-from   DETAIL = the frontend file that sends it (another screen of the
                same data, or a call the scan cannot follow). The guard checks
                that the file names every field outside its comments.
    on-purpose  DETAIL = the file that says why no screen sends it. The guard
                checks that the file names every field.
    pending-ui  DETAIL = MEH-<N>: the card that builds its screen.
    unused      DETAIL = MEH-<N>: the card that deletes it.

A field that is unsent and not listed fails. A listed field that is sent now,
or is gone from the schema, fails too, so the list only shrinks.
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterator

sys.path.insert(0, str(Path(__file__).resolve().parent))
import unwired_routes as routes  # noqa: E402

REPO = routes.REPO
FRONTEND = REPO / "frontend"
OPENAPI = REPO / "backend" / "openapi.json"
BASELINE = REPO / "scripts" / "checks" / "unwired-field-baseline.txt"
BASELINE_REL = "scripts/checks/unwired-field-baseline.txt"
SKIP_DIRS = {"node_modules", ".next", "out", "__tests__", "e2e", "generated", "scripts"}
# Written from the backend's lists (scripts/server_lists.py): a field name there
# is the server's own word, never proof that a screen sends it (MEH-4821).
SERVER_LISTS = FRONTEND / "lib" / "server-lists.js"
NEEDS_CARD = {"pending-ui", "unused"}
NEEDS_FILE = {"sent-from", "on-purpose"}

Gaps = dict[str, set[str]]
Rows = dict[tuple[str, str], tuple[str, str, int]]

_IMPORT = re.compile(r"""(?:from\s*|import\s*\(\s*|import\s+)["']([^"']+)["']""")


def refs(node: Any) -> Iterator[str]:
    """Every schema name a piece of the spec points at."""
    if isinstance(node, dict):
        if "$ref" in node:
            yield str(node["$ref"]).rsplit("/", 1)[-1]
        for value in node.values():
            yield from refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from refs(value)


def body_schemas(body: Any, schemas: dict[str, Any]) -> set[str]:
    """The schemas a request body is made of, nested ones included."""
    seen: set[str] = set()
    todo = list(refs(body))
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        seen.add(name)
        todo.extend(refs(schemas.get(name, {}).get("properties", {})))
    return seen


def read_sources() -> dict[str, str]:
    """Path from the repo root → source without comments, tests left out."""
    out: dict[str, str] = {}
    for f in routes.source_files(FRONTEND, SKIP_DIRS):
        if f == SERVER_LISTS:
            continue
        text = f.read_text(encoding="utf-8", errors="replace")
        out[f.relative_to(REPO).as_posix()] = routes.strip_comments(text)
    return out


def _resolve(src: str, spec: str, files: dict[str, str]) -> str | None:
    if spec.startswith("@/"):
        base = FRONTEND / spec[2:]
    elif spec.startswith("."):
        base = (REPO / src).parent / spec
    else:
        return None
    for tail in ("", ".js", ".jsx", ".ts", ".tsx", "/index.js", "/index.jsx"):
        path = Path(f"{base}{tail}").resolve()
        if path.is_relative_to(REPO):
            rel = path.relative_to(REPO).as_posix()
            if rel in files:
                return rel
    return None


def import_graph(files: dict[str, str]) -> tuple[Gaps, Gaps]:
    """(what a file imports, who imports a file)."""
    imports: Gaps = defaultdict(set)
    importers: Gaps = defaultdict(set)
    for src, text in files.items():
        for spec in _IMPORT.findall(text):
            target = _resolve(src, spec, files)
            if target:
                imports[src].add(target)
                importers[target].add(src)
    return imports, importers


def is_key(field: str, text: str) -> bool:
    e = re.escape(field)
    return bool(
        re.search(
            rf"(?<![\w.$-]){e}\s*:"  # step: 2
            rf"|[\"']{e}[\"']"  # "step"
            rf"|[{{,]\s*{e}\s*(?=[,}}])"  # {{ step }}
            rf"|\.{e}\s*=(?!=)",  # body.step = 2
            text,
        )
    )


def unsent(
    spec: dict[str, Any], calls: dict[tuple[str, str], set[str]], files: dict[str, str]
) -> Gaps:
    """SCHEMA → fields no screen around its routes sends. A schema whose routes
    have no caller at all is the route guard's business, not counted here."""
    schemas = spec["components"]["schemas"]
    used: Gaps = defaultdict(set)
    for path, ops in spec["paths"].items():
        for method, op in ops.items():
            if not isinstance(op, dict) or "requestBody" not in op:
                continue
            callers = calls.get((method.upper(), routes.normalise(path)), set())
            for name in body_schemas(op["requestBody"], schemas) if callers else ():
                used[name] |= callers & files.keys()
    imports, importers = import_graph(files)
    out: Gaps = {}
    for name, callers in used.items():
        near = set(callers)
        for f in callers:
            near |= importers[f]
        for f in list(near):
            near |= imports[f]
        text = "\n".join(files[f] for f in sorted(near))
        missing = {
            p
            for p in schemas.get(name, {}).get("properties", {})
            if not is_key(p, text)
        }
        if callers and missing:
            out[name] = missing
    return out


def parse_baseline(text: str) -> tuple[Rows, list[str]]:
    rows: Rows = {}
    errors: list[str] = []
    for n, line in enumerate(text.splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        parts = [p.strip() for p in line.split("\t")]
        where = f"{BASELINE_REL}:{n}"
        if len(parts) != 4:
            errors.append(f"{where}: needs SCHEMA<TAB>FIELDS<TAB>REASON<TAB>DETAIL")
            continue
        schema, fields, reason, detail = parts
        if reason not in NEEDS_CARD | NEEDS_FILE:
            errors.append(f"{where}: unknown reason «{reason}»")
        elif reason in NEEDS_CARD and not routes.CARD_RE.match(detail):
            errors.append(f"{where}: «{reason}» needs a MEH-<N> card, got «{detail}»")
        for field in (f.strip() for f in fields.split(",")):
            if (schema, field) in rows:
                errors.append(f"{where}: {schema}.{field} is listed twice")
            rows[(schema, field)] = (reason, detail, n)
    return rows, errors


def check_file(field: str, reason: str, detail: str) -> str | None:
    target = REPO / detail
    if not target.is_file():
        return f"{detail} does not exist"
    text = target.read_text(encoding="utf-8", errors="replace")
    if reason == "sent-from":
        text = routes.strip_comments(text)
    if not re.search(rf"\b{re.escape(field)}\b", text):
        return f"{detail} does not name {field}"
    return None


def evaluate(found: Gaps, text: str) -> list[str]:
    rows, errors = parse_baseline(text)
    for schema, fields in sorted(found.items()):
        for field in sorted(fields):
            if (schema, field) not in rows:
                errors.append(
                    f"backend/openapi.json:1: {schema}.{field} is accepted by the server and "
                    f"sent by no screen. Add it to the screen, delete it from the schema, or "
                    f"list it in {BASELINE_REL} with a reason "
                    f"(scripts/checks/lib/unwired_fields.py says which)."
                )
    for (schema, field), (reason, detail, n) in rows.items():
        where = f"{BASELINE_REL}:{n}"
        if field not in found.get(schema, set()):
            errors.append(
                f"{where}: {schema}.{field} is sent now, or is gone from the schema: "
                f"remove it from this line. The list only shrinks."
            )
        elif reason in NEEDS_FILE:
            problem = check_file(field, reason, detail)
            if problem:
                errors.append(f"{where}: {problem}")
    return errors


def self_test() -> int:
    """Known answers through the real unsent() and evaluate()."""
    spec = {
        "paths": {
            "/a": {"post": {"requestBody": {"$ref": "#/components/schemas/A"}}},
            "/b": {"post": {"requestBody": {"$ref": "#/components/schemas/B"}}},
        },
        "components": {
            "schemas": {
                "A": {
                    "properties": {"step": {}, "label": {}, "kid": {"$ref": "#/x/Kid"}}
                },
                "Kid": {"properties": {"note": {}}},
                "B": {"properties": {"alone": {}}},
            }
        },
    }
    lib = "frontend/lib/a.js"
    calls = {("POST", "/a"): {lib}}

    def gaps(screen: str) -> Gaps:
        return unsent(
            spec,
            calls,
            {
                lib: "export const add = (body) => api.post('/a', body);",
                "frontend/components/A.jsx": f"import {{ add }} from '@/lib/a';\n{screen}",
                "frontend/components/Far.jsx": "const x = { step: 1 };",
            },
        )

    sends = "add({ label, kid: { note } });"
    row = "A\tstep\tpending-ui\tMEH-1\n"
    real = "frontend/lib/order-destinations.js"
    checks = [
        ("a field no screen sends", gaps(sends) == {"A": {"step"}}),
        (
            "a variable of that name is not a sender",
            gaps(f"const step = 1; x.step; {sends}") == {"A": {"step"}},
        ),
        ("sent as a key", gaps(f"{sends} add({{ step: 2 }});") == {}),
        ("sent by assignment", gaps(f"{sends} body.step = 2;") == {}),
        (
            "a nested field nobody sends",
            gaps("add({ step: 1, label, kid });") == {"Kid": {"note"}},
        ),
        ("listed is clean", evaluate({"A": {"step"}}, row) == []),
        ("not listed is red", len(evaluate({"A": {"step", "label"}}, row)) == 1),
        ("listed but sent now is red", len(evaluate({}, row)) == 1),
        (
            "pending-ui without a card is red",
            len(evaluate({"A": {"step"}}, "A\tstep\tpending-ui\tlater\n")) == 1,
        ),
        (
            "unknown reason is red",
            len(evaluate({"A": {"step"}}, "A\tstep\tbecause\tMEH-1\n")) == 1,
        ),
        (
            "sent-from a file that names it",
            evaluate({"A": {"address"}}, f"A\taddress\tsent-from\t{real}\n") == [],
        ),
        (
            "sent-from a file that does not",
            len(
                evaluate(
                    {"A": {"no_such_field"}}, f"A\tno_such_field\tsent-from\t{real}\n"
                )
            )
            == 1,
        ),
    ]
    for name, ok in checks:
        print(f"{'ok  ' if ok else 'FAIL'} {name}")
    failed = sum(not ok for _, ok in checks)
    print(f"self-test: {len(checks) - failed}/{len(checks)} passed")
    return 1 if failed else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    spec = json.loads(OPENAPI.read_text(encoding="utf-8"))
    found = unsent(spec, routes.callers(), read_sources())
    if "--list" in argv:
        for schema, fields in sorted(found.items()):
            print(f"{schema}\t{','.join(sorted(fields))}")
        return 0
    if not BASELINE.is_file():
        print(f"{BASELINE_REL}:1: baseline missing")
        return 1
    errors = evaluate(found, BASELINE.read_text(encoding="utf-8"))
    for e in errors:
        print(e)
    count = sum(len(v) for v in found.values())
    print(f"unwired-field-guard: {count} unsent fields, {len(errors)} problems")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
