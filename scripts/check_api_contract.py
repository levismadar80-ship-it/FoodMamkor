#!/usr/bin/env python3
"""MEH-245 deployment verification tool — see docs/AUDIT-API-CONTRACT.md.

Modes:
  static (default)  grep frontend calls + parse backend routes, diff both.
  --probe URL       HTTP-request every unique frontend path against URL.
  --cross-env       probe --staging and --prod, flag paths that disagree.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlsplit

REPO = Path(__file__).resolve().parent.parent
FRONTEND = REPO / "frontend"
BACKEND_ROUTERS = REPO / "backend" / "app" / "routers"
BACKEND_MAIN = REPO / "backend" / "app" / "main.py"
# MEH-2411: the ONE place routers are mounted. A router file that exists but is
# not included here serves nothing — home_products since MEH-1406 — and reading
# it as live is how the static audit passed two frontend calls to it.
BACKEND_REGISTRY = REPO / "backend" / "app" / "router_registry.py"
# `app.include_router(<module>.<var>` at line start; a `#`-commented include
# does not match, which is the point.
INCLUDE_ROUTER_RE = re.compile(
    r"""^[ \t]*app\.include_router\(\s*(?P<module>\w+)\.(?P<var>\w+)\b""",
    re.MULTILINE,
)

# Dynamic frontend paths where a non-id variable segment evaluates to one of
# several known literals, each of which IS wired on the backend. Add a new
# entry only when the variable is constrained to a finite set in the same
# file — link the call site in the comment.
KNOWN_DYNAMIC_EXPANSIONS: dict[tuple[str, str], list[tuple[str, str]]] = {
    # frontend/app/admin/experiences/page.js:95 — endpoint is "request-changes"
    # or "reject" (see lines 93-94 in the same file).
    ("POST", "/admin/experiences/{_}/{_}"): [
        ("POST", "/admin/experiences/{_}/request-changes"),
        ("POST", "/admin/experiences/{_}/reject"),
    ],
    # frontend/app/[locale]/admin/recipes/page.js:97 (MEH-997) — endpoint is
    # "request-changes" or "reject" (ternary on modalAction, same file :96);
    # 1:1 mirror of the experiences queue above.
    ("POST", "/admin/recipes/{_}/{_}"): [
        ("POST", "/admin/recipes/{_}/request-changes"),
        ("POST", "/admin/recipes/{_}/reject"),
    ],
    # frontend/components/dashboard/RescueTab.jsx `mark` (MEH-2644) — `what` is
    # "handed" or "no-show" (the two owner actions on a reserved order).
    ("POST", "/rescue/orders/{_}/{_}"): [
        ("POST", "/rescue/orders/{_}/handed"),
        ("POST", "/rescue/orders/{_}/no-show"),
    ],
    # frontend/lib/product-orders.js:229 (MEH-3316) — `action` is one of the
    # seven literals in its JSDoc type, set by OrderActions.jsx:43-61 and
    # OrderDialogs.jsx; backend product_order_business.py:129-211.
    ("POST", "/producers/me/product-orders/{_}/{_}"): [
        ("POST", "/producers/me/product-orders/{_}/confirm"),
        ("POST", "/producers/me/product-orders/{_}/decline"),
        ("POST", "/producers/me/product-orders/{_}/propose-change"),
        ("POST", "/producers/me/product-orders/{_}/ready"),
        ("POST", "/producers/me/product-orders/{_}/handed"),
        ("POST", "/producers/me/product-orders/{_}/no-show"),
        ("POST", "/producers/me/product-orders/{_}/undo-no-show"),
        ("POST", "/producers/me/product-orders/{_}/cancel"),
    ],
    # frontend/app/[locale]/admin/approvals/decisions.js `content` (MEH-4467) —
    # `item.kind` is "recipe" or "experience" there (SEND in the same file).
    ("POST", "/admin/{_}s/{_}/approve"): [
        ("POST", "/admin/recipes/{_}/approve"),
        ("POST", "/admin/experiences/{_}/approve"),
    ],
    # The same file, `reportDecision` — `take_down` is a Literal in
    # backend/app/schemas/admin_approvals.py; "business" has its own branch above.
    ("POST", "/admin/{_}s/{_}/reject"): [
        ("POST", "/admin/recipes/{_}/reject"),
        ("POST", "/admin/experiences/{_}/reject"),
    ],
    # The same file, SEND.video — a video is approved or rejected (`Decision`).
    ("POST", "/admin/producers/{_}/video/{_}"): [
        ("POST", "/admin/producers/{_}/video/approve"),
        ("POST", "/admin/producers/{_}/video/reject"),
    ],
}

FRONTEND_EXTS = {".js", ".jsx", ".ts", ".tsx"}
SKIP_DIR_PARTS = {"node_modules", ".next", "out", "dist", "build"}
SAFE_UUID = "00000000-0000-0000-0000-000000000000"

# api.get("/x") / chain-style `api\n  .post(...)`. DOTALL so newlines match \s.
API_CALL_RE = re.compile(
    r"""\bapi\s*\.\s*(?P<method>get|post|put|patch|delete)\s*\(\s*
        (?P<quote>["'`])(?P<path>[^"'`]+)(?P=quote)""",
    re.VERBOSE | re.DOTALL,
)
# MEH-3536: a read through the shared data layer, useApi("/x") /
# useUserApi("/x") (frontend/lib/use-api.js), and useAdminList("/admin/x")
# (frontend/lib/use-admin-list.js, which reads through useUserApi; MEH-4467).
# Always a GET — the layer only reads.
# Only a whole literal first argument counts: the closing quote must be followed
# by `,` or `)`, so `useApi("/x/" + id)` is not read as a call to `/x/`. A path
# held in a variable or a ternary is not seen (same limit as api.get above).
USE_API_CALL_RE = re.compile(
    r"""\b(?:use(?:User)?Api|useAdminList)\s*\(\s*(?P<quote>["'`])(?P<path>[^"'`]+)(?P=quote)\s*[,)]""",
    re.VERBOSE | re.DOTALL,
)
# fetch("..."). The method option, if present, is read from the balanced
# {...} options object that follows the URL and comma — e.g.
# fetch("/api/x", { method: "POST", ... }). Missing or unparsed option
# defaults to GET. serverFetch is the same call made while the page is built
# on the server (frontend/lib/server-fetch.js).
FETCH_CALL_RE = re.compile(
    r"""\b(?:fetch|serverFetch)\s*\(\s*(?P<quote>["'`])(?P<url>[^"'`]+)(?P=quote)""",
    re.VERBOSE | re.DOTALL,
)
FETCH_METHOD_RE = re.compile(
    r"""method\s*:\s*["'](?P<method>\w+)["']"""
)
# navigator.sendBeacon("...") — fire-and-forget POST.
SEND_BEACON_RE = re.compile(
    r"""\bsendBeacon\s*\(\s*(?P<quote>["'`])(?P<url>[^"'`]+)(?P=quote)""",
    re.VERBOSE | re.DOTALL,
)

ROUTER_DECL_RE = re.compile(
    r"""^(?P<var>\w+)\s*=\s*APIRouter\s*\((?P<args>[^)]*)\)""", re.MULTILINE
)
PREFIX_KWARG_RE = re.compile(r"""prefix\s*=\s*["'](?P<prefix>[^"']*)["']""")
ROUTE_DECORATOR_RE = re.compile(
    r"""^@(?P<var>\w+)\s*\.\s*(?P<method>get|post|put|patch|delete|api_route)
        \s*\(\s*["'](?P<path>[^"']*)["']""",
    re.MULTILINE | re.VERBOSE,
)
APP_ROUTE_RE = re.compile(
    r"""^@app\s*\.\s*(?P<method>get|post|put|patch|delete|api_route)
        \s*\(\s*["'](?P<path>[^"']*)["']""",
    re.MULTILINE | re.VERBOSE,
)
METHODS_KWARG_RE = re.compile(r"""methods\s*=\s*\[([^\]]+)\]""")


def normalise(path: str) -> str:
    # The placeholders first: a «?.» inside one is not the start of a query.
    path = re.sub(r"\$\{[^}]+\}", "{_}", path)
    path = path.split("?", 1)[0].split("#", 1)[0]
    path = re.sub(r"\{[^}]+\}", "{_}", path)
    return path[:-1] if len(path) > 1 and path.endswith("/") else path


def _strip_host_prefix(u: str) -> str | None:
    """Return the backend-relative path for a fetch/beacon URL, or None."""
    if re.match(r"https?://", u):
        return None
    u = re.sub(r"^\$\{[^}]+\}", "", u)
    if not u.startswith("/"):
        return None
    if u.startswith("/api/"):
        u = u[len("/api") :]
    elif u == "/api":
        u = "/"
    return u


def _fetch_options_object(text: str, url_end: int) -> str:
    """Return the literal chars of the `{ ... }` options object that
    follows a fetch URL, or "" if there isn't one.

    Skips whitespace, requires a `,`, skips more whitespace, then reads a
    balanced `{...}`. Using balanced braces (rather than a raw char
    window) prevents a `method:` key from an *unrelated* adjacent
    fetch/object from being misattributed to this call.
    """
    i = url_end
    while i < len(text) and text[i] in " \t\n\r":
        i += 1
    if i >= len(text) or text[i] != ",":
        return ""
    i += 1
    while i < len(text) and text[i] in " \t\n\r":
        i += 1
    if i >= len(text) or text[i] != "{":
        return ""
    depth = 1
    j = i + 1
    while j < len(text) and depth > 0:
        c = text[j]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        j += 1
    return text[i:j]


def extract_frontend_calls() -> list[tuple[str, str, str, int]]:
    calls: list[tuple[str, str, str, int]] = []
    for f in FRONTEND.rglob("*"):
        if f.suffix not in FRONTEND_EXTS:
            continue
        if any(part in SKIP_DIR_PARTS for part in f.parts):
            continue
        try:
            text = f.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        file_rel = str(f.relative_to(REPO))
        for m in API_CALL_RE.finditer(text):
            p = m.group("path")
            if not p.startswith("/"):
                continue
            line = text.count("\n", 0, m.start()) + 1
            calls.append((m.group("method").upper(), normalise(p), file_rel, line))
        for m in USE_API_CALL_RE.finditer(text):
            p = m.group("path")
            if not p.startswith("/"):
                continue
            line = text.count("\n", 0, m.start()) + 1
            calls.append(("GET", normalise(p), file_rel, line))
        for m in FETCH_CALL_RE.finditer(text):
            p = _strip_host_prefix(m.group("url"))
            if p is None:
                continue
            line = text.count("\n", 0, m.start()) + 1
            options = _fetch_options_object(text, m.end())
            mm = FETCH_METHOD_RE.search(options) if options else None
            method = mm.group("method").upper() if mm else "GET"
            calls.append((method, normalise(p), file_rel, line))
        for m in SEND_BEACON_RE.finditer(text):
            p = _strip_host_prefix(m.group("url"))
            if p is None:
                continue
            line = text.count("\n", 0, m.start()) + 1
            calls.append(("POST", normalise(p), file_rel, line))
    return calls


def _emit_route(text: str, m: re.Match, full: str, file_rel: str, out: list):
    method = m.group("method")
    line = text.count("\n", 0, m.start()) + 1
    if method != "api_route":
        out.append((method.upper(), normalise(full), file_rel, line))
        return
    close = text.find(")", m.end())
    block = text[m.start() : close + 1] if close != -1 else text[m.start() :]
    verbs = METHODS_KWARG_RE.search(block)
    if not verbs:
        return
    for verb in re.findall(r"""["'](\w+)["']""", verbs.group(1)):
        out.append((verb.upper(), normalise(full), file_rel, line))


def mounted_routers() -> set[tuple[str, str]]:
    """(module, router variable) pairs that router_registry.py includes.

    Raises instead of returning an empty set: an empty answer would make every
    frontend call an orphan for the wrong reason, or — if a caller treated it as
    "no filter" — silently restore the bug this exists to close.
    """
    pairs = {
        (m.group("module"), m.group("var"))
        for m in INCLUDE_ROUTER_RE.finditer(
            BACKEND_REGISTRY.read_text(encoding="utf-8")
        )
    }
    if not pairs:
        raise SystemExit(f"no app.include_router(...) found in {BACKEND_REGISTRY}")
    missing = sorted(
        {mod for mod, _ in pairs if not (BACKEND_ROUTERS / f"{mod}.py").exists()}
    )
    if missing:
        raise SystemExit(f"router_registry.py includes modules with no file: {missing}")
    return pairs


def extract_backend_routes() -> list[tuple[str, str, str, int]]:
    routes: list[tuple[str, str, str, int]] = []
    mounted = mounted_routers()
    for f in BACKEND_ROUTERS.glob("*.py"):
        text = f.read_text(encoding="utf-8")
        file_rel = str(f.relative_to(REPO))
        routers: dict[str, str] = {}
        for m in ROUTER_DECL_RE.finditer(text):
            pm = PREFIX_KWARG_RE.search(m.group("args"))
            routers[m.group("var")] = pm.group("prefix") if pm else ""
        for m in ROUTE_DECORATOR_RE.finditer(text):
            if m.group("var") not in routers:
                continue
            if (f.stem, m.group("var")) not in mounted:
                continue  # MEH-2411: declared but not served
            full = (routers[m.group("var")] + m.group("path")) or "/"
            _emit_route(text, m, full, file_rel, routes)
    text = BACKEND_MAIN.read_text(encoding="utf-8")
    file_rel = str(BACKEND_MAIN.relative_to(REPO))
    for m in APP_ROUTE_RE.finditer(text):
        _emit_route(text, m, m.group("path") or "/", file_rel, routes)
    return routes


def run_static():
    frontend_calls = extract_frontend_calls()
    backend_routes = extract_backend_routes()

    backend_by_path: dict[str, set[str]] = defaultdict(set)
    backend_locations: dict[tuple[str, str], tuple[str, int]] = {}
    for method, path, file, line in backend_routes:
        backend_by_path[path].add(method)
        backend_locations.setdefault((method, path), (file, line))

    frontend_by_path: dict[str, list[tuple[str, str, int]]] = defaultdict(list)
    for method, path, file, line in frontend_calls:
        frontend_by_path[path].append((method, file, line))

    orphan_frontend: list[tuple[str, list[tuple[str, str, int]]]] = []
    known_dynamic: list[tuple[str, str, list[tuple[str, str]]]] = []
    method_mismatch: list[tuple[str, str, set[str], str, int]] = []
    matches: set[tuple[str, str]] = set()
    dynamic_virtual: set[tuple[str, str]] = set()

    for path, callers in frontend_by_path.items():
        backend_methods = backend_by_path.get(path)
        if backend_methods is None:
            unmatched = []
            for method, file, line in callers:
                expansions = KNOWN_DYNAMIC_EXPANSIONS.get((method, path))
                if expansions and all(
                    vp in backend_by_path and vm in backend_by_path[vp]
                    for vm, vp in expansions
                ):
                    known_dynamic.append((method, path, expansions))
                    dynamic_virtual.update(expansions)
                else:
                    unmatched.append((method, file, line))
            if unmatched:
                orphan_frontend.append((path, unmatched))
            continue
        for method, file, line in callers:
            if method in backend_methods:
                matches.add((method, path))
            else:
                method_mismatch.append((method, path, backend_methods, file, line))

    orphan_backend: list[tuple[str, set[str], str, int]] = []
    for path, methods in backend_by_path.items():
        if path in frontend_by_path or path == "/":
            continue
        for method in sorted(methods):
            if (method, path) in dynamic_virtual:
                continue
            file, line = backend_locations[(method, path)]
            orphan_backend.append((path, {method}, file, line))

    return {
        "frontend_calls": frontend_calls,
        "backend_routes": backend_routes,
        "frontend_unique_paths": sorted(frontend_by_path),
        "backend_unique_paths": sorted(backend_by_path),
        "orphan_frontend": orphan_frontend,
        "orphan_backend": orphan_backend,
        "method_mismatch": method_mismatch,
        "known_dynamic": known_dynamic,
        "matches": sorted(matches),
    }


# --- Probe verdict contract (MEH-2077) -------------------------------------
#
# The probe used to fail on ONE literal status: `if str(status) == "404"`. Every
# other answer — 302, 500, a transport error — printed and returned exit 0. On
# 2026-08-14 all ~160 routes against staging returned 302 (Vercel Deployment
# Protection redirecting to `vercel.com/sso-api`); nothing was verified and the
# gate reported success. "Didn't 404" is not "passed", the same defect as
# AsyncHttpClient#1421 where a test passed because it only proved the request
# had not timed out.
#
# So the probe now states, per route, which statuses it will ACCEPT, and treats
# everything else as a failure that names itself.
#
# What the contract accepts: an answer only a served route can produce. The
# probe sends no credentials and a placeholder UUID, so the app's legitimate
# replies include the auth layer (401/403), the validation layer (400/422), a
# conflict (409) and the rate limiter (429) — each proves the request reached
# the router. What it rejects, and why each is not "noise to tolerate":
#
#   3xx  never expected. `grep -rn "RedirectResponse\|status_code=30" backend/app/`
#        returns nothing (2026-08-14), so NO route in this app redirects by
#        design. A 3xx therefore means something IN FRONT of the app answered —
#        which is exactly the MEH-2077 case. Requests are sent with
#        allow_redirects=False (see run_probe), so this is the status of the
#        route itself, not of whatever it pointed at.
#   404  the path is not served — deploy drift. The original, kept — but only
#        for the ROUTING 404. Starlette answers an unmatched path with exactly
#        {"detail": "Not Found"}; a handler that matched and found no row for
#        the placeholder UUID answers in its own words ("בית עסק לא נמצא",
#        "Event not found" — measured on staging 28/10, MEH-2411). That second
#        404 proves the route is served, the same way a 401 does. HTML or no
#        JSON at all is the edge answering, not the app — still drift.
#   405  the path is served under a different verb — a method mismatch, the
#        same defect static mode reports.
#   5xx  the app errored (e.g. MEH-1906's by-slug 500 on staging).
#   ERR  no HTTP response at all — DNS, TLS, timeout.
#
# If a route ever legitimately redirects, give _verdict an explicit per-route
# exception with the route named; do not widen ACCEPTED_STATUSES.
ACCEPTED_STATUSES = frozenset({200, 201, 202, 204, 400, 401, 403, 409, 422, 429})

# Share of probed routes answering with the SAME non-2xx status above which the
# verdict is about the ENVIRONMENT, not about N individually broken routes.
UNIFORM_FAILURE_RATIO = 0.20


def _is_2xx(status: object) -> bool:
    return isinstance(status, int) and 200 <= status < 300


ROUTING_404_DETAIL = "Not Found"


def _is_handler_404(detail: object) -> bool:
    """True when a 404 body came from a route handler, not from routing.

    Any JSON `detail` other than Starlette's literal "Not Found" — a string, or
    the list/dict a handler may raise with. A missing body is the edge, not the
    app. Backend handlers carry a Hebrew/explicit detail by rule
    (backend/app/routers/CLAUDE.md), so a handler that raised a bare 404 would
    read as drift: the loud direction, not the silent one.
    """
    return detail is not None and detail != "" and detail != ROUTING_404_DETAIL


def _verdict(
    method: str, path: str, status: object, detail: object = None
) -> tuple[bool, str]:
    """Decide, for THIS route, whether `status` is an answer the app may give.

    `detail` is the JSON `detail` of the response, or None when there was none.
    Returns (accepted, reason). `reason` is empty when accepted.
    """
    if not isinstance(status, int):
        return False, f"no HTTP response ({status})"
    if 300 <= status < 400:
        return False, (
            "unexpected redirect — the probe does not follow redirects, so this "
            "is the route's own status; no route in this app redirects by design"
        )
    if status == 404:
        if _is_handler_404(detail):
            return True, ""  # MEH-2411: route served, placeholder row absent
        return False, "path not served by this deployment (deploy drift)"
    if status == 405:
        return False, f"path is served but not for {method} (method mismatch)"
    if status >= 500:
        return False, "server error"
    if status in ACCEPTED_STATUSES:
        return True, ""
    return False, "status outside the accepted contract"


def _row_detail(row) -> object:
    """A probe row is (method, path, status, url[, detail]); detail optional."""
    return row[4] if len(row) > 4 else None


def _aggregate_alarms(rows) -> list[str]:
    """Environment-level verdicts that per-route checks cannot express.

    A uniform answer across the surface means the environment is unreachable or
    walled off — one fact, not N.

    Counted over REJECTED statuses only, and that restriction is measured, not
    assumed. The first version of this counted every non-2xx status, on the
    reasoning that a wall of 401s is still a wall. Run against a target that
    answers correctly, it failed: 91 of 159 routes (57%) legitimately answer 401
    and 38 (24%) answer 422, because most routes in this app are behind auth and
    the probe sends no credentials. A guard that reds every healthy run is not a
    strict guard — it is one that gets weakened the first time it blocks a merge.

    The auth-walled case it gave up is recovered by the zero-2xx alarm below,
    which is specific to it and does not fire on a healthy mix.
    """
    total = len(rows)
    if total == 0:
        return [
            "probe covered ZERO routes — nothing was verified. An empty run is "
            "not a pass; the frontend-call extraction is broken or the filter "
            "matched nothing."
        ]
    alarms = []
    counts = Counter(
        str(r[2]) for r in rows if not _verdict(r[0], r[1], r[2], _row_detail(r))[0]
    )
    for status, n in counts.most_common():
        if n > total * UNIFORM_FAILURE_RATIO:
            alarms.append(
                f"{n} of {total} probed routes ({n / total:.0%}) returned "
                f"{status} — above the {UNIFORM_FAILURE_RATIO:.0%} uniform-failure "
                f"threshold. That is one environment-level fact (unreachable or "
                f"redirected), not {n} broken routes."
            )
    if not any(_is_2xx(r[2]) for r in rows):
        alarms.append(
            f"not one of {total} probed routes returned 2xx — no route answered "
            f"successfully. Every public GET returning 2xx is the baseline of a "
            f"reachable deployment; a run with none is walled off, not verified."
        )
    return alarms


def _probe_url(base: str, path: str) -> str:
    return base.rstrip("/") + "/api" + path.replace("{_}", SAFE_UUID)


BYPASS_ENV = "VERCEL_AUTOMATION_BYPASS_SECRET"
# MEH-2411: the only host behind Deployment Protection that CI probes. Production
# is public, so `--cross-env` no longer hands it the secret.
# MEH-3405: staging moved to staging.mehamakor.co.il; the .online host stays
# behind the same protection until it only redirects there.
BYPASS_HOSTS = frozenset({"staging.mehamakor.co.il", "staging.mehamakor.online"})


def _probe_headers(env=None, base_url: str | None = None) -> dict:
    """Request headers for the probe (MEH-2404).

    staging sits behind Vercel Deployment Protection, so without the
    automation-bypass header every route answers 302 to vercel.com/sso-api.
    With the secret in the environment the probe sends the header; without it
    nothing changes. Only the bypass header, never `x-vercel-set-bypass-cookie`:
    that one answers each first hit with a 307 back to the same URL (it is for
    browsers), which allow_redirects=False would score as a failure. Measured
    27/10 from the sandbox: header alone → 200 on /api/producers, both headers
    → 307.
    """
    env = os.environ if env is None else env
    headers = {"User-Agent": "meh-245-probe/1.0"}
    secret = env.get(BYPASS_ENV, "").strip()
    host = urlsplit(base_url).hostname if base_url else None
    if secret and (base_url is None or host in BYPASS_HOSTS):
        headers["x-vercel-protection-bypass"] = secret
    return headers


def _probe_targets(frontend_calls) -> list[tuple[str, str]]:
    """Unique (method, path) pairs to request.

    A path whose variable segment is a closed set of literals
    (KNOWN_DYNAMIC_EXPANSIONS) is probed once per literal: putting the
    placeholder UUID in an action slot asks for a path that does not exist on
    purpose, and the probe would report its own construction (MEH-2411).
    """
    targets: set[tuple[str, str]] = set()
    for m, p, *_ in frontend_calls:
        targets.update(KNOWN_DYNAMIC_EXPANSIONS.get((m, p), [(m, p)]))
    return sorted(targets)


def _response_detail(r) -> object:
    try:
        body = r.json()
    except Exception:
        return None
    return body.get("detail") if isinstance(body, dict) else None


def run_probe(base_url: str, static_result):
    import requests  # lazy — not needed for static mode

    session = requests.Session()
    session.headers.update(_probe_headers(base_url=base_url))
    rows = [
        _ask(session, base_url, method, path)
        for method, path in _probe_targets(static_result["frontend_calls"])
    ]
    unanswered = [i for i, row in enumerate(rows) if _no_answer(row[2])]
    if len(unanswered) <= MAX_ASKED_AGAIN:
        for i in unanswered:
            method, path, first, *_ = rows[i]
            if not _only_reads(method, path):
                continue
            rows[i] = _ask(session, base_url, method, path)
            # The second answer says the route is served, not that it is fast:
            # the first loss stays on the run's page as a warning of its own.
            print(
                f"::warning title=Slow or lost first answer::{method} {path}: "
                f"{first}, then {rows[i][2]}"
            )
    return rows


# The probe asks whether a route is served and how it answers. A timeout or a
# gateway error is no answer to that: on 29/12 one route of 493 took 10.6 s
# behind a browser run on staging's one process, and answered 422, as it should.
# So a few routes with no answer are asked once more, after the pass.
# - Only routes that read. No answer does not mean the server did nothing, so a
#   route that writes is never sent twice.
# - Only a lost connection. Any other exception is a fault of this script.
# - Never an answer outside the contract (404, 405, 500).
# - Not more than a few: that is the server's own trouble, and stays red.
MAX_ASKED_AGAIN = 5
GATEWAY_STATUSES = frozenset({502, 503, 504})
LOST_CONNECTION = frozenset({
    "ERR:ReadTimeout", "ERR:ConnectTimeout", "ERR:ConnectionError", "ERR:ChunkedEncodingError",
})
# POST routes that only read: the token travels in the body, not in the address.
READING_POSTS = frozenset({"/producer-claim/preview"})


def _no_answer(status: object) -> bool:
    return status in GATEWAY_STATUSES or status in LOST_CONNECTION


def _only_reads(method: str, path: str) -> bool:
    return method == "GET" or (method == "POST" and path in READING_POSTS)


def _ask(session, base_url: str, method: str, path: str) -> tuple:
    url = _probe_url(base_url, path)
    try:
        # allow_redirects=False is load-bearing, not a default: requests
        # follows redirects for every verb except HEAD, and a followed
        # redirect would report the STATUS OF THE DESTINATION (200 from
        # vercel.com/sso-api) as though the route had answered it. Keep it
        # explicit — _verdict's 3xx branch assumes the status is the route's
        # own. If a redirect is ever followed deliberately, assert the final
        # status; do not assert that a response arrived.
        r = session.request(method, url, timeout=10, allow_redirects=False)
        status: object = r.status_code
        detail = _response_detail(r) if status == 404 else None
    except Exception as exc:
        status = f"ERR:{type(exc).__name__}"
        detail = None
    return (method, path, status, url, detail)


def run_cross_env(staging_url: str, prod_url: str, static_result):
    staging = run_probe(staging_url, static_result)
    prod = run_probe(prod_url, static_result)
    # MEH-2411: rows carry each side's 404 detail too, so "served here,
    # missing there" (handler 404 vs routing 404) counts as drift.
    s_idx = {(r[0], r[1]): r for r in staging}
    p_idx = {(r[0], r[1]): r for r in prod}
    missing = (None, None, "MISSING", "", None)
    return [
        (
            m,
            p,
            s_idx.get((m, p), missing)[2],
            p_idx.get((m, p), missing)[2],
            _row_detail(s_idx.get((m, p), missing)),
            _row_detail(p_idx.get((m, p), missing)),
        )
        for (m, p) in sorted(set(s_idx) | set(p_idx))
    ]


def _cross_env_answer(status: object, detail: object) -> str:
    """What one side said, at the resolution drift is judged on (MEH-2411)."""
    if status == 404:
        return "404 served" if _is_handler_404(detail) else "404 missing"
    return str(status)


def _print_static(result, *, json_output: bool) -> int:
    if json_output:
        print(json.dumps({
            "frontend_call_sites": len(result["frontend_calls"]),
            "frontend_unique_paths": len(result["frontend_unique_paths"]),
            "backend_routes": len(result["backend_routes"]),
            "orphan_frontend": [
                {"path": p, "callers": [{"method": m, "file": f, "line": l} for m, f, l in c]}
                for p, c in result["orphan_frontend"]
            ],
            "orphan_backend": [
                {"path": p, "method": next(iter(ms)), "file": f, "line": l}
                for p, ms, f, l in result["orphan_backend"]
            ],
            "method_mismatch": [
                {"called": m, "path": p, "allowed": sorted(a), "file": f, "line": l}
                for m, p, a, f, l in result["method_mismatch"]
            ],
        }, indent=2))
        return 1 if result["orphan_frontend"] or result["method_mismatch"] else 0
    print(f"Frontend call sites:   {len(result['frontend_calls'])}")
    print(f"Frontend unique paths: {len(result['frontend_unique_paths'])}")
    print(f"Backend routes:        {len(result['backend_routes'])}")
    print(f"Orphan frontend (404 risk): {len(result['orphan_frontend'])}")
    print(f"Orphan backend (dead code candidates): {len(result['orphan_backend'])}")
    print(f"Method mismatches: {len(result['method_mismatch'])}")
    print(f"Known dynamic expansions matched: {len(result['known_dynamic'])}")
    if result["orphan_frontend"]:
        print("\nOrphan frontend calls (404 risk):")
        for path, callers in result["orphan_frontend"]:
            methods = sorted({m for m, _, _ in callers})
            print(f"  {','.join(methods):<8} {path}")
            for m, f, l in callers:
                print(f"      called at {f}:{l}")
    if result["method_mismatch"]:
        print("\nMethod mismatches:")
        for m, p, allowed, f, l in result["method_mismatch"]:
            print(f"  {m} {p} — backend allows {sorted(allowed)} ({f}:{l})")
    return 1 if result["orphan_frontend"] or result["method_mismatch"] else 0


def _print_probe(rows) -> int:
    """Report what was actually seen, then decide. Counts are derived, never
    stated — a summary line that cannot go stale (testing.md)."""
    total = len(rows)
    failures = [
        (r[0], r[1], r[2], reason)
        for r in rows
        for accepted, reason in [_verdict(r[0], r[1], r[2], _row_detail(r))]
        if not accepted
    ]
    alarms = _aggregate_alarms(rows)

    print(f"Routes probed: {total}")
    print(f"Accepted:      {total - len(failures)}")
    print(f"Failed:        {len(failures)}")
    print("\nStatus breakdown:")
    counts = Counter(str(r[2]) for r in rows)
    for status, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
        share = f"{n / total:.0%}" if total else "—"
        print(f"  {status:<12} {n:>4}  ({share})")

    print(f"\n{'VERDICT':<8} {'STATUS':<10} {'METHOD':<6} PATH")
    for r in rows:
        method, path, status = r[0], r[1], r[2]
        accepted, _reason = _verdict(method, path, status, _row_detail(r))
        note = "  (handler 404 — served)" if status == 404 and accepted else ""
        print(
            f"{'ok' if accepted else 'FAIL':<8} {str(status):<10} {method:<6} {path}{note}"
        )

    if failures:
        print(f"\nFailing routes ({len(failures)}):")
        for method, path, status, reason in failures:
            print(f"  {status:<10} {method:<6} {path}  — {reason}")
    if alarms:
        print("\nAGGREGATE:")
        for a in alarms:
            print(f"  {a}")

    if failures or alarms:
        print(
            f"\nPROBE FAILED — {len(failures)} of {total} route(s) answered "
            f"outside the contract"
            + (f"; {len(alarms)} aggregate alarm(s)" if alarms else "")
            + "."
        )
        return 1
    print(f"\nPROBE OK — {total} route(s) probed, all within the contract.")
    return 0


def _print_cross_env(rows) -> int:
    drift = 0
    print(f"{'METHOD':<6} {'STAGING':<12} {'PROD':<12} PATH")
    for method, path, s, p, *details in rows:
        s_detail, p_detail = (details + [None, None])[:2]
        s_ans, p_ans = _cross_env_answer(s, s_detail), _cross_env_answer(p, p_detail)
        tag = ""
        if s_ans != p_ans:
            drift += 1
            served_here = str(s) in ("200", "204") or s_ans == "404 served"
            tag = "  ← DEPLOY DRIFT" if served_here and p_ans == "404 missing" else "  ← mismatch"
        print(f"{method:<6} {s_ans:<12} {p_ans:<12} {path}{tag}")
    print(f"\nRoutes compared: {len(rows)}")
    print(f"Drift count: {drift}")

    # Drift alone is a false green here for the same reason 404-only was in
    # probe mode: two environments that BOTH answer 302 to everything agree
    # perfectly, so drift is 0 and the gate passes having compared nothing.
    # Each side is judged on its own before their difference means anything.
    alarms = []
    for label, idx in (("staging", 2), ("prod", 3)):
        side = [(r[0], r[1], r[idx], "", r[idx + 2] if len(r) > 4 else None) for r in rows]
        alarms += [f"{label}: {a}" for a in _aggregate_alarms(side)]
    if alarms:
        print("\nAGGREGATE:")
        for a in alarms:
            print(f"  {a}")

    return 1 if drift or alarms else 0


def probe_self_test() -> int:
    """Known-answer check of the probe's verdict classifier (MEH-2077).

    Run this FIRST: if the classifier cannot tell a served route from a wall of
    redirects, nothing the probe reports afterwards is worth reading. The
    discrimination case at the end is the load-bearing one — it proves the new
    rule is red where the rule it REPLACES was green, which a suite of
    accept/reject cases alone does not establish (testing.md, MEH-1619).
    """
    failures = []
    ran = []

    # 302 is the MEH-2077 case; 500 is MEH-1906's by-slug on staging.
    STATUS_CASES = (
        [(s, True) for s in (200, 204, 401, 403, 422, 429)]
        + [(s, False) for s in (301, 302, 307, 404, 405, 500, 503, "ERR:ConnectionError")]
    )
    for status, accepted in STATUS_CASES:
        ran.append(status)
        got, _ = _verdict("GET", "/producers", status)
        if got is not accepted:
            failures.append(
                f"status {status!r}: accepted={got}, expected accepted={accepted}"
            )
    # 405 must name the verb it was refused for, not just fail.
    if "method mismatch" not in _verdict("POST", "/producers", 405)[1]:
        failures.append("405 verdict no longer explains itself as a method mismatch")

    all_302 = [("GET", f"/r{i}", 302, "u") for i in range(10)]
    all_200 = [("GET", f"/r{i}", 200, "u") for i in range(10)]
    one_404 = [("GET", "/r0", 404, "u")] + [("GET", f"/r{i}", 200, "u") for i in range(1, 10)]
    # The shape of a REAL healthy answer, taken from the control run against a
    # correctly-answering target: mostly 401 (authed routes, no credentials
    # sent), some 422 (POST/PUT with no body), the rest 200. This case is why
    # the aggregate counts rejected statuses only — the first version failed it.
    healthy_mix = (
        [("GET", f"/a{i}", 401, "u") for i in range(6)]
        + [("POST", f"/b{i}", 422, "u") for i in range(2)]
        + [("GET", f"/c{i}", 200, "u") for i in range(2)]
    )
    all_401 = [("GET", f"/r{i}", 401, "u") for i in range(10)]

    # Each check: (passed, failure message). Counts in the OK line are derived
    # from these lists, never typed (testing.md, MEH-2411).
    aggregate_checks = [
        (bool(_aggregate_alarms(all_302)), "uniform 302 raised no aggregate alarm"),
        (not _aggregate_alarms(all_200), "all-2xx raised an aggregate alarm"),
        (
            not _aggregate_alarms(one_404),
            "1-in-10 404 tripped the 20% uniform-failure threshold",
        ),
        (
            not _aggregate_alarms(healthy_mix),
            "a healthy 401/422/200 mix raised an aggregate alarm — the guard "
            "would red every good run",
        ),
        (
            bool(_aggregate_alarms(all_401)),
            "an all-401 wall (zero 2xx anywhere) raised no alarm",
        ),
        (
            bool(_aggregate_alarms([])),
            "a zero-route probe reported no alarm — an empty run must not pass",
        ),
    ]

    # Discrimination against the implementation this replaces. The old rule was
    # `any(str(status) == "404")`; on the all-302 fixture it is GREEN. If this
    # case ever stops holding, the self-test has stopped testing the change.
    discrimination_checks = [
        (
            not any(str(s) == "404" for _, _, s, _ in all_302),
            "fixture bug: the all-302 rows contain a 404",
        ),
        (
            bool([r for r in all_302 if not _verdict(r[0], r[1], r[2])[0]]),
            "all-302 fixture produced no per-route failure",
        ),
    ]

    # MEH-2411: a 404 is drift only when ROUTING produced it. Bodies are the
    # ones measured on staging 28/10.
    detail_checks = [
        (
            _verdict("GET", "/producers/{_}", 404, "בית עסק לא נמצא")[0],
            "handler 404 (Hebrew detail) rejected",
        ),
        (
            _verdict("GET", "/events/{_}", 404, "Event not found")[0],
            "handler 404 (English detail) rejected",
        ),
        (
            not _verdict("GET", "/x", 404, ROUTING_404_DETAIL)[0],
            "routing 404 {'detail':'Not Found'} accepted",
        ),
        (not _verdict("GET", "/x", 404, None)[0], "404 with no JSON body accepted"),
        (not _verdict("GET", "/x", 404, "")[0], "404 with an empty detail accepted"),
        # A wall of handler 404s is a served surface, not an environment fact.
        (
            not _aggregate_alarms(
                [("GET", f"/r{i}", 404, "u", "לא נמצא") for i in range(9)]
                + [("GET", "/ok", 200, "u")]
            ),
            "handler 404s counted toward the uniform-failure alarm",
        ),
    ]

    # MEH-2404: the bypass header rides only when the secret is set, and the
    # browser-only cookie header never does. MEH-2411: and only to staging.
    with_secret = _probe_headers({BYPASS_ENV: "s3cret"})
    bypass_checks = [
        (
            "x-vercel-protection-bypass" not in _probe_headers({}),
            "bypass header sent with no secret in the environment",
        ),
        (
            "x-vercel-protection-bypass" not in _probe_headers({BYPASS_ENV: "  "}),
            "bypass header sent for a blank secret",
        ),
        (
            with_secret.get("x-vercel-protection-bypass") == "s3cret",
            "secret in the environment did not reach the bypass header",
        ),
        (
            "x-vercel-set-bypass-cookie" not in with_secret,
            "cookie header sent — it turns every first hit into a 307",
        ),
        (
            "x-vercel-protection-bypass"
            in _probe_headers(
                {BYPASS_ENV: "s3cret"}, "https://staging.mehamakor.online"
            ),
            "bypass header not sent to staging",
        ),
        (
            "x-vercel-protection-bypass"
            in _probe_headers(
                {BYPASS_ENV: "s3cret"}, "https://staging.mehamakor.co.il"
            ),
            "bypass header not sent to the co.il staging host (MEH-3405)",
        ),
        (
            "x-vercel-protection-bypass"
            not in _probe_headers({BYPASS_ENV: "s3cret"}, "https://mehamakor.co.il"),
            "bypass header sent to production",
        ),
    ]

    for passed, message in (
        aggregate_checks + discrimination_checks + detail_checks + bypass_checks
    ):
        if not passed:
            failures.append(message)

    if failures:
        print("PROBE SELF-TEST FAILED")
        for f in failures:
            print("  -", f)
        return 1
    print(
        f"probe self-test OK — {len(ran)} status cases, {len(aggregate_checks)} aggregate "
        f"cases, {len(discrimination_checks)} discrimination cases against the 404-only "
        f"rule this replaces, {len(detail_checks)} routing-vs-handler 404 cases, "
        f"{len(bypass_checks)} bypass-header cases"
    )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--probe", metavar="URL", help="HTTP-probe frontend paths against URL")
    ap.add_argument("--cross-env", action="store_true", help="Probe --staging + --prod")
    ap.add_argument("--staging", metavar="URL")
    ap.add_argument("--prod", metavar="URL")
    ap.add_argument("--json", action="store_true", help="Machine-readable static output")
    ap.add_argument(
        "--self-test",
        action="store_true",
        help="Known-answer check of the probe verdict classifier (no network)",
    )
    args = ap.parse_args()

    if args.self_test:
        return probe_self_test()

    static_result = run_static()
    if args.cross_env:
        if not (args.staging and args.prod):
            ap.error("--cross-env requires --staging URL and --prod URL")
        return _print_cross_env(run_cross_env(args.staging, args.prod, static_result))
    if args.probe:
        return _print_probe(run_probe(args.probe, static_result))
    return _print_static(static_result, json_output=args.json)


if __name__ == "__main__":
    sys.exit(main())
