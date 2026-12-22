"""
Module:   regions
Purpose:  Region -> cities, so a search for «נגב», «הצפון» or «השרון» reaches
          the businesses in (or delivering to) that region's cities.
Does NOT: own the mapping. frontend/data/regions.js is the source of truth
          (MEH-1256); this is a copy for the backend, which cannot read the
          frontend at runtime. Held equal by
          frontend/__tests__/RegionsBackendParity.test.js (same shape as
          IsraelCitiesParity, MEH-3337).
Related:  app/services/natural_search.py (REGION_WORDS below is read there).
History:  MEH-4095 (creation).

SYNC DUTY: REGIONS is the frontend list, same keys, same cities, same order.
"""

# MEH-4095: every word a person types for a region, as the key it means.
# A word may name several regions («מרכז» is גוש דן and the שפלה).
REGION_WORDS: dict[str, tuple[str, ...]] = {
    "צפון": ("north",),
    "הצפון": ("north",),
    "גליל": ("north",),
    "הגליל": ("north",),
    "גולן": ("north",),
    "הגולן": ("north",),
    "עמק יזרעאל": ("north",),
    "הקריות": ("haifa",),
    "קריות": ("haifa",),
    "חוף הכרמל": ("carmel_coast",),
    "שרון": ("sharon",),
    "השרון": ("sharon",),
    "עמק חפר": ("hefer_valley",),
    "גוש דן": ("gush_dan",),
    "מרכז": ("gush_dan", "shfela"),
    "המרכז": ("gush_dan", "shfela"),
    "שפלה": ("shfela",),
    "השפלה": ("shfela",),
    "דרום": ("south",),
    "הדרום": ("south",),
    "נגב": ("south",),
    "הנגב": ("south",),
}

REGIONS: dict[str, tuple[str, ...]] = {
    "north": (
        "קריית שמונה",
        "צפת",
        "חצור הגלילית",
        "כרמיאל",
        "מעלות-תרשיחא",
        "נהריה",
        "עכו",
        "טבריה",
        "בית שאן",
        "עפולה",
        "נצרת",
        "נצרת עילית",
        "מגדל העמק",
        "סחנין",
        "עראבה",
        "טמרה",
        "יקנעם עילית",
        "קריית טבעון",
        "עמיעד",
        "שרונה",
        "קדמת צבי",
        "שעל",
        "הזורעים",
        "כפר קיש",
        "עין חרוד (מאוחד)",
    ),
    "haifa": (
        "חיפה",
        "קריית אתא",
        "קריית ביאליק",
        "קריית מוצקין",
        "קריית ים",
        "נשר",
        "טירת כרמל",
        "עתלית",
        "זכרון יעקב",
        "אור עקיבא",
    ),
    "carmel_coast": (
        "עתלית",
        "החותרים",
        "כפר גלים",
        "ניר עציון",
        "עין הוד",
        "עין כרמל",
        'כרם מהר"ל',
        "גבע כרמל",
        "עופר",
        "עין איילה",
        "צרופה",
        "מגדים",
        "דור",
        "נחשולים",
        "הבונים",
        "נווה ים",
        "שדות ים",
    ),
    "sharon": (
        "חדרה",
        "אום אל-פחם",
        "בקה אל-גרבייה",
        "נתניה",
        "כפר יונה",
        "תל מונד",
        "כפר סבא",
        "הוד השרון",
        "הרצליה",
        "רמת השרון",
        "ראש העין",
        "טייבה",
        "טירה",
        "קלנסווה",
        "רעננה",
        "בנימינה-גבעת עדה",
        "פרדס חנה-כרכור",
        "אבן יהודה",
        "קדימה-צורן",
        "גאולים",
        "שדה ורבורג",
        "קיסריה",
        "כפר נטר",
    ),
    "hefer_valley": (
        "בית יצחק-שער חפר",
        "כפר ידידיה",
        "כפר ויתקין",
        "כפר חיים",
        "כפר הס",
        "העוגן",
        "מעברות",
        "משמר השרון",
        "נורדיה",
        "צור משה",
        "הדר עם",
        "בית חירות",
        "חופית",
        "אומץ",
        "אליכין",
    ),
    "gush_dan": (
        "תל אביב-יפו",
        "רמת גן",
        "גבעתיים",
        "בני ברק",
        "גבעת שמואל",
        "פתח תקווה",
        "אלעד",
        "קריית אונו",
        "יהוד-מונוסון",
        "אור יהודה",
        "חולון",
        "בת ים",
        "כפר קאסם",
        "נחלים",
    ),
    "shfela": (
        "ראשון לציון",
        "נס ציונה",
        "רחובות",
        "באר יעקב",
        "בית דגן",
        "לוד",
        "רמלה",
        "מודיעין-מכבים-רעות",
        "יבנה",
        "גדרה",
        "גן יבנה",
        "בני עי״ש",
        "קדרון",
    ),
    "jerusalem": (
        "ירושלים",
        "בית שמש",
        "מעלה אדומים",
        "אבו גוש",
        "אפרת",
    ),
    "south": (
        "אשדוד",
        "אשקלון",
        "קריית מלאכי",
        "קריית גת",
        "באר שבע",
        "רהט",
        "אופקים",
        "נתיבות",
        "שדרות",
        "דימונה",
        "ערד",
        "אילת",
        "פטיש",
        "שדה משה",
        "עין הבשור",
    ),
}


def region_cities(word: str) -> list[str]:
    """The cities of every region `word` names, in file order; [] if none."""
    cities: list[str] = []
    for key in REGION_WORDS.get(word, ()):
        for city in REGIONS[key]:
            if city not in cities:
                cities.append(city)
    return cities
