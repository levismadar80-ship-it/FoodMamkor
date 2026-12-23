"""
Module:   city_center (schemas)
Purpose:  Answer of GET /cities/center: where a town is, so a map can open on
          it before the business has a point of its own (MEH-2944).
Does NOT: describe a business's location. The point is the town's centre.
Related:  app/routers/cities.py (city_center) ·
          app/services/city_centroid.py (where the point comes from)
History:  MEH-2944 (creation)
"""

from pydantic import BaseModel


class CityPoint(BaseModel):
    """A town's centre."""

    lat: float
    lng: float


class CityCenterOut(BaseModel):
    """`center` is null for a town we have no point for; that is not an error."""

    center: CityPoint | None
