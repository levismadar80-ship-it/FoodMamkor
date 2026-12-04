"""
Module:   test_reserved_slugs_cover_site_routes
Purpose:  A business can never be given a slug that a site page already uses.
          Every slug-shaped name the frontend reserves (frontend/lib/slug.js
          RESERVED) and every static route segment (frontend/lib/static-routes.json)
          must be in the backend's RESERVED_SLUGS, which is what slug assignment
          checks.
Related:  app/slug_utils.py RESERVED_SLUGS · frontend/__tests__/RouteManifestSync.test.js
          (filesystem → static-routes.json) · ProducerRouteGate (routes → RESERVED).
History:  03/12/2026 (owner MCP chunk A, refs MEH-2109): /oauth was added to the
          frontend lists only; checking why found /order and /draft-preview had
          never reached the backend list either, and no test joined the two.

Reads the two frontend files as text: they are registries, nothing in the
backend runs them, and the slug.js set is not exported as data.
"""

import json
import re
from pathlib import Path

from app.slug_utils import RESERVED_SLUGS

ROOT = Path(__file__).resolve().parents[1]
# A name that slug assignment could produce (lowercase latin, digits, hyphens).
# "_next", "favicon.ico", "sw.js" etc. are reserved in the frontend too but
# cannot come out of slugify, so they need no backend entry.
SLUG_SHAPED = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def _frontend_reserved() -> set[str]:
    src = (ROOT / "frontend/lib/slug.js").read_text(encoding="utf-8")
    m = re.search(r"const RESERVED = new Set\(\[(.*?)\]\)", src, re.S)
    assert m, "frontend/lib/slug.js: RESERVED set not found"
    body = re.sub(r"//[^\n]*", "", m.group(1))
    names = set(re.findall(r"[\"']([^\"']+)[\"']", body))
    assert len(names) > 20, f"parsed only {len(names)} names from RESERVED"
    return names


def _static_route_segments() -> set[str]:
    data = json.loads((ROOT / "frontend/lib/static-routes.json").read_text(encoding="utf-8"))
    routes = data["routes"]
    assert len(routes) > 20, f"static-routes.json lists only {len(routes)} routes"
    return {r.strip("/").split("/")[0] for r in routes}


def test_every_static_route_segment_is_reserved_in_backend() -> None:
    missing = sorted(s for s in _static_route_segments() if SLUG_SHAPED.match(s) and s not in RESERVED_SLUGS)
    assert not missing, (
        f"site routes a business could be given as its slug: {missing}. "
        "Add each to RESERVED_SLUGS in backend/app/slug_utils.py."
    )


def test_every_frontend_reserved_name_is_reserved_in_backend() -> None:
    missing = sorted(s for s in _frontend_reserved() if SLUG_SHAPED.match(s) and s not in RESERVED_SLUGS)
    assert not missing, (
        f"reserved in frontend/lib/slug.js but not in the backend: {missing}. "
        "Add each to RESERVED_SLUGS in backend/app/slug_utils.py."
    )
