"""
Module:   test_reserved_slugs_cover_site_routes
Purpose:  A business can never be given an address a site page already uses.
          The backend reads those names from backend/app/data/site_route_names.json,
          generated from the frontend's route lists by scripts/site_route_names.py;
          this fails when the generated copy is stale, so a new page cannot be
          missed.
Related:  app/slug_utils.py RESERVED_SLUGS · frontend/__tests__/RouteManifestSync.test.js
          (filesystem → static-routes.json) · ProducerRouteGate.test.jsx
          (routes → slug.js RESERVED).
History:  03/12/2026 (refs MEH-2109): /order and /draft-preview had never
          reached the backend's hand-kept list; the list is now generated.
"""

import importlib.util
from pathlib import Path

from app.slug_utils import RESERVED_SLUGS, is_reserved

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "site_route_names", ROOT / "scripts/site_route_names.py"
)
assert _spec and _spec.loader
gen = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gen)


def test_generated_route_names_are_up_to_date() -> None:
    committed = gen.OUT.read_text(encoding="utf-8")
    assert committed == gen.render(), (
        "backend/app/data/site_route_names.json is stale — a page was added or "
        "removed in the frontend. Run: python scripts/site_route_names.py"
    )


def test_every_site_route_name_is_refused_as_a_business_address() -> None:
    names = gen.build()["names"]
    assert isinstance(names, list)
    refused = [n for n in names if is_reserved(n)]
    assert refused == names, f"not refused: {sorted(set(names) - set(refused))}"


def test_the_two_routes_that_were_missing_stay_reserved() -> None:
    # The incident this file exists for: both had pages and no reservation.
    assert {"order", "draft-preview"} <= RESERVED_SLUGS
