"""
Module:   city_centroid
Purpose:  Answer "where is this town?" from the seeded `cities` table, so a
          business that gave only a town (no street address) still gets a
          usable, approximate map point — server-side, with no third-party
          call. This is what makes the registration promise «אין כתובת
          מדויקת? היישוב מספיק» actually true.
Touches:  reads `cities` (name_he, lat, lng), then the bundled
          app/data/city_coordinates.json. No writes, no network.
Does NOT: geocode a street address, call Google or Nominatim, or decide
          precision semantics — callers stamp `location_precision=
          "approximate"` themselves (producer_queries.create_primary_branch_
          location, producer_me_locations.py endpoints). The submission gate
          (services/submission_gate.py) is untouched: it keeps demanding real
          coordinates, and this module is how a town-only business obtains them.
Related:  backend/app/data/cities.py:144 (city_key — the one comparison form,
          MEH-2456); backend/app/routers/cities.py (same table, read side);
          backend/scripts/seed_cities.py (where lat/lng come from).
History:  MEH-2669 — the `cities` seed (data.gov.il) carries NO coordinates,
          so every row has lat/lng NULL on every environment and the lookup
          below returned None for every town: the MEH-2480 promise was dead
          on arrival (measured on staging 05/11 for זכרון יעקב, חיפה,
          תל אביב - יפו …). The bundled file is the fallback source. A row
          that does carry coordinates still wins, so a future seed with real
          values needs no code change.
          MEH-2480 (creation) — 28/10/2026 the Google Places key answered 403
          on every lookup, no business could obtain coordinates, and
          «שליחה לבדיקה» stayed locked for everyone. One provider must never be
          the only way to pass a required step.
"""

from __future__ import annotations

import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from app.data.cities import canonical_city, city_key, town_key
from app.models.models import City
from app.services.submission_gate import _is_usable_coord

Centroid = tuple[float, float]

logger = logging.getLogger(__name__)


def _as_centroid(row: City | None) -> Centroid | None:
    if row is None or not (_is_usable_coord(row.lat) and _is_usable_coord(row.lng)):
        return None
    return float(row.lat), float(row.lng)


_COORDS_FILE = Path(__file__).resolve().parent.parent / "data" / "city_coordinates.json"


class _Unreadable(Exception):
    """The bundled file could not be read; raised so lru_cache never stores it."""


@lru_cache(maxsize=1)
def _load_bundled() -> tuple[dict[str, Centroid], dict[str, Centroid]]:
    """(by exact name, by city_key) from the bundled file. Read once per process.

    Raises _Unreadable instead of returning empties, so a transient read error
    is retried on the next call rather than cached for the life of the process.
    """
    try:
        raw = json.loads(_COORDS_FILE.read_text(encoding="utf-8"))["cities"]
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise _Unreadable from exc
    exact: dict[str, Centroid] = {}
    by_key: dict[str, Centroid] = {}
    for name, pair in raw.items():
        try:
            lat, lng = float(pair[0]), float(pair[1])
        except (TypeError, ValueError, IndexError):
            continue
        if not (_is_usable_coord(lat) and _is_usable_coord(lng)):
            continue
        exact[name] = (lat, lng)
        for key in (city_key(name), town_key(name)):
            if key:
                by_key.setdefault(key, (lat, lng))
    return exact, by_key


def _bundled() -> tuple[dict[str, Centroid], dict[str, Centroid]]:
    """The bundled maps, or empties when unreadable — never an exception
    inside registration. Loud on every failed read: a missing file silently
    re-creates the MEH-2669 bug."""
    try:
        return _load_bundled()
    except _Unreadable:
        logger.error(
            "city_centroid: bundled %s unreadable — no town-centre fallback",
            _COORDS_FILE,
        )
        return {}, {}


def bundled_town_names() -> list[str]:
    """Every locality the bundled file names (services/listed_town.py)."""
    return list(_bundled()[0])


def _bundled_centroid(clean: str) -> Centroid | None:
    exact, by_key = _bundled()
    found = exact.get(clean)
    return found or by_key.get(city_key(clean)) or by_key.get(town_key(clean))


def known_town(name: str | None) -> str | None:
    """The one spelling of a town in Israel, or None for any other text (a
    street address, an area, a typing error). Reads only the bundled file."""
    town = canonical_city(name)
    return town if town and _bundled_centroid(town) else None


def city_centroid(db: Session, name: str | None) -> Centroid | None:
    """`(lat, lng)` of the town's seeded centre, or None.

    Exact `name_he` match first — the registration CitySearch hands us the
    table's own spelling, so this is the common path and costs one indexed
    lookup. Then a normalised match through `city_key`, so «תל אביב - יפו» and
    «תל אביב-יפו» (the MEH-2456 pair) resolve to the same row. None when the
    town is unknown, blank, or seeded without coordinates — the caller then
    behaves exactly as before this module existed (no location row).

    Never raises on bad input: this sits inside registration, and a lookup
    failure must not take the signup down with it.
    """
    clean = (name or "").strip()
    if not clean:
        return None

    exact = db.query(City).filter(City.name_he == clean).first()
    found = _as_centroid(exact)
    if found:
        return found

    key = city_key(clean)
    if not key:
        return None
    # The table is ~1.3K rows; a full scan here is cheaper than a functional
    # index for a path that only runs when the exact match missed.
    for row in db.query(City).filter(City.lat.isnot(None)).all():
        if city_key(row.name_he) == key:  # type: ignore[arg-type]
            found = _as_centroid(row)
            if found:
                return found
    # MEH-2669: no row carries coordinates for this town — the bundled file.
    return _bundled_centroid(clean)


def follow_town(
    db: Session, place: Any, town_before: str | None, point_before: tuple[Any, Any]
) -> None:
    """Move a point that stood at the old town's centre to the new town's.

    `place` is a Producer or a ProducerLocation after its fields were written.
    An address (any other point) and a point given with this very save stay. A
    town no list can locate leaves no point: none is better than the old town's.
    """
    if (
        place.city == town_before or (place.lat, place.lng) != point_before
    ):  # guard-ok: asks if the saved text changed
        return
    if point_before != city_centroid(db, town_before):
        return
    if not (place.city or "").strip() or town_key(place.city) == town_key(town_before):
        return
    place.lat, place.lng = city_centroid(db, place.city) or (None, None)


def drop_old_private_address(place: Any, town_before: str | None) -> None:
    """MEH-4467: the private pickup address of a ProducerLocation whose town
    changed is a street in the old town, and a buyer would read it beside the
    new one. Without it she gets the town, as before one was written."""
    if town_key(place.city) != town_key(town_before):
        place.private_pickup_address = None


def bundled_city_names() -> tuple[str, ...]:
    """Every town name in the bundled file (services/address_line.py)."""
    return tuple(_bundled()[0])
