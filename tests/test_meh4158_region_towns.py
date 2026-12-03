"""MEH-4158 — towns of live businesses belong to a region.

Before the fix these towns were in no region list, so a region search
(«השרון», «גוש דן», «הדרום») skipped the businesses in them.
"""

import pytest

from app.data.regions import REGIONS

TOWNS = [
    "עמיעד",
    "שרונה",
    "קדמת צבי",
    "שעל",
    "רעננה",
    "בנימינה-גבעת עדה",
    "פרדס חנה-כרכור",
    "אבן יהודה",
    "קדימה-צורן",
    "גאולים",
    "שדה ורבורג",
    "קיסריה",
    "אומץ",
    "נחלים",
    "פטיש",
    "שדה משה",
]


@pytest.mark.parametrize("town", TOWNS)
def test_town_is_in_a_region(town):
    holders = [key for key, cities in REGIONS.items() if town in cities]
    assert holders, f"{town} is in no region"
