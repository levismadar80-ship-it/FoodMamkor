"""MEH-4423 — an «משוער» point never publishes its exact coordinates.

The business-type audit (docs/audits/2026-12-business-types-features.md §1)
found that choosing «משוער» only changed the pin's style: a home cook who
picked her street from the address search and then switched to «משוער» still
sent the exact coordinates to every visitor, and the business page centred a
zoom-14 map on her door with Waze and Google buttons. The public shape
(ProducerLocationOut) now coarsens an approximate point to a ~1 km grid
(2 decimals), and the business-level lat/lng, derived from the primary point,
follows. The owner's own editor shape keeps the exact values.
"""

from conftest import auth_header
from test_rescue import rescue_on, shop  # noqa: F401 — fixtures

# ruff: noqa: F811 — the fixtures imported above are test parameters by name.

HOME = (32.794137, 34.989651)  # a street-level point, 6 decimals


def _set_primary_precision(db, shop, precision):
    loc = shop["location"]
    loc.lat, loc.lng = HOME
    loc.is_primary = True
    loc.kind = "branch"
    loc.location_precision = precision
    db.commit()
    return loc


def test_an_approximate_point_is_coarsened_on_the_public_page(client, db, rescue_on, shop):
    _set_primary_precision(db, shop, "approximate")
    body = client.get(f"/producers/{shop['producer'].id}").json()
    (row,) = [loc for loc in body["locations"] if loc["is_primary"]]
    assert row["precision"] == "approximate"
    assert (row["lat"], row["lng"]) == (32.79, 34.99)
    # The business-level pin (map, JSON-LD geo) is derived from that row.
    assert (body["lat"], body["lng"]) == (32.79, 34.99)


def test_an_exact_point_keeps_its_coordinates(client, db, rescue_on, shop):
    _set_primary_precision(db, shop, "exact")
    body = client.get(f"/producers/{shop['producer'].id}").json()
    (row,) = [loc for loc in body["locations"] if loc["is_primary"]]
    assert (row["lat"], row["lng"]) == HOME
    assert (body["lat"], body["lng"]) == HOME


def test_the_owner_still_reads_her_exact_point(client, db, rescue_on, shop):
    loc = _set_primary_precision(db, shop, "approximate")
    rows = client.get("/producers/me/locations", headers=auth_header(shop["owner"])).json()
    (mine,) = [r for r in rows if r["id"] == str(loc.id)]
    assert (mine["lat"], mine["lng"]) == HOME


def test_coarsening_is_idempotent_and_keeps_a_missing_pin_missing():
    from app.schemas.catalog import ProducerLocationOut

    first = ProducerLocationOut(
        kind="pickup", city="חיפה", lat=HOME[0], lng=HOME[1], location_precision="approximate"
    )
    again = ProducerLocationOut.model_validate(first.model_dump())
    assert (first.lat, first.lng) == (again.lat, again.lng) == (32.79, 34.99)
    none = ProducerLocationOut(kind="pickup", city="חיפה", location_precision="approximate")
    assert (none.lat, none.lng) == (None, None)


# Distances are measured to the public point, or three «near me» queries from
# known spots would find the door the coordinates no longer show (fresh
# reviewer, PR body). Both lists round the VISITOR to 2 decimals too
# (MEH-3219), so every test asks from the 2-decimal spot ORIGIN: 1.11 km to
# the exact door, 1.45 km to the public point.
ORIGIN = (32.80, 34.98)


def test_near_me_distance_is_measured_to_the_rounded_point(client, db, rescue_on, shop):
    _set_primary_precision(db, shop, "approximate")
    body = client.get(
        "/producers", params={"lat": ORIGIN[0], "lng": ORIGIN[1], "sort": "distance"}
    ).json()
    rows = body["items"] if isinstance(body, dict) else body
    (row,) = [p for p in rows if p["id"] == str(shop["producer"].id)]
    assert round(row["distance_km"], 2) == 1.45


def test_near_me_distance_to_an_exact_point_is_unchanged(client, db, rescue_on, shop):
    _set_primary_precision(db, shop, "exact")
    body = client.get(
        "/producers", params={"lat": ORIGIN[0], "lng": ORIGIN[1], "sort": "distance"}
    ).json()
    rows = body["items"] if isinstance(body, dict) else body
    (row,) = [p for p in rows if p["id"] == str(shop["producer"].id)]
    assert round(row["distance_km"], 2) == 1.11


def test_a_bag_distance_is_measured_to_the_rounded_point(client, db, rescue_on, shop):
    from test_rescue import _seed_offer

    loc = _set_primary_precision(db, shop, "approximate")
    _seed_offer(db, loc, qty_total=3)
    (row,) = client.get("/rescue/offers", params={"lat": ORIGIN[0], "lng": ORIGIN[1]}).json()
    assert row["distance_km"] == 1.45
