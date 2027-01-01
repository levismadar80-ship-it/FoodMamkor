"""
Module:   _seed_type_demos_data
Purpose:  The rows of seed_type_demos.py: one fictional business per type of
          docs/business-types.md (T1-T9), with the values that table gives
          (units, lead times, pickup points, market days).
Touches:  nothing, data only.
Does NOT: hold T10 (seed_organizer_demo.py seeds the organizer).
Related:  docs/business-types.md, the roster; seed_type_demos.py, the writer;
          tests/test_meh4878_type_demos.py, a new T-row without a business here
          fails.
History:  MEH-4878 (creation).

A product is (name, description, price_min, price_max, price_unit, extra
columns). No price means «מחיר בפנייה». Photos are the demo photos already in
Cloudinary: a new upload costs quota and staging shows no more than these.
"""

from typing import Any

_CLOUD = "https://res.cloudinary.com/dfzpscjks/image/upload"
VEG = f"{_CLOUD}/v1797116416/demo/hagina-rotem.jpg"
JARS = f"{_CLOUD}/v1796511617/demo/kvushim-savta-miriam.jpg"
HONEY = f"{_CLOUD}/v1796511612/demo/kaveret-ayal.jpg"
CHEESE = f"{_CLOUD}/v1797116412/demo/gvinot-tamar.jpg"
DAIRY = f"{_CLOUD}/v1797116409/demo/machlevet-emek-haela.jpg"
BEEF = f"{_CLOUD}/v1797116420/demo/meshek-harel-bakar.jpg"
BREAD = f"{_CLOUD}/v1797116405/demo/lehem-vezman.jpg"
SOURDOUGH = f"{_CLOUD}/v1784235663/mehamakor/demo/ruach-hasadeh-sourdough.jpg"
COOKIES = f"{_CLOUD}/v1784235677/mehamakor/demo/ruach-hasadeh-cookies.jpg"
SPELT = f"{_CLOUD}/v1784235905/mehamakor/demo/ruach-hasadeh-spelt.jpg"
CHALLAH = f"{_CLOUD}/v1784236374/mehamakor/demo/ruach-hasadeh-challah.jpg"

# The photo of each product that has a fitting one. The rest have none: a wrong
# photo (beef on a tray of eggs) misleads more than a missing one.
PRODUCT_PHOTOS = {
    "סל ירקות שבועי": VEG,
    "כתף טלה": BEEF,
    "צלעות טלה": BEEF,
    "כיכר מחמצת": SOURDOUGH,
    "לחם שיפון": SPELT,
    "לחם זיתים": BREAD,
    "חלה לשבת": CHALLAH,
    "עוגיות שיבולת שועל": COOKIES,
    "דבש פרחי בר": HONEY,
    "דבש הדרים": HONEY,
    "גבינת עיזים קשה": CHEESE,
    "גבינת עיזים רכה": CHEESE,
    "קממבר כבשים": CHEESE,
    "לבנה": DAIRY,
    "ממרח פלפלים קלויים": JARS,
    "מגש גבינות": CHEESE,
}

_GF_PLANT = {"is_vegan": True, "is_vegetarian": True, "is_gluten_free": True}

TYPE_BUSINESSES: list[dict[str, Any]] = [
    {
        "type": "T1",
        "slug": "meshek-arugot-vatelem",
        "name": "משק ערוגה ותלם",
        "contact_name": "הדס רימון",
        "category": "ירקות",
        "city": "כפר יחזקאל",
        "address": "משק 31, כפר יחזקאל",
        "lat": 32.5686,
        "lng": 35.3594,
        "phone": "050-0000031",
        "short_description": "ירקות ופירות מהעמק, לפי מה שהבשיל השבוע.",
        "description": (
            "משק משפחתי בעמק יזרעאל שמגדל ירקות ופירות לפי העונה. מזמינים "
            "עד יום רביעי, ואוספים ביום חמישי מאחת משלוש נקודות האיסוף. "
            "הסל השבועי משתנה לפי מה שהבשיל, ותות שדה יש רק בחורף. לביקור "
            "במשק מתאמים מראש."
        ),
        "images": [VEG, JARS, HONEY],
        "fields": {"by_arrangement": True, "order_lead_days": 1},
        "locations": [
            {
                "kind": "pickup",
                "label": label,
                "city": city,
                "lat": lat,
                "lng": lng,
                "pickup_days": ["חמישי"],
                "order_cutoff_day": "רביעי",
                "order_cutoff_time": "20:00",
                "pickup_note": "איסוף ביום חמישי בין 16:00 ל-19:00.",
            }
            for label, city, lat, lng in (
                ("נקודת איסוף עפולה", "עפולה", 32.6078, 35.2897),
                ("נקודת איסוף חיפה", "חיפה", 32.7940, 34.9896),
                ("נקודת איסוף חדרה", "חדרה", 32.4340, 34.9196),
            )
        ],
        "products": [
            (
                "סל ירקות שבועי",
                "שמונה עד עשרה סוגי ירקות, לפי מה שהבשיל.",
                120,
                120,
                "box",
                _GF_PLANT,
            ),
            ("עגבניות", "עגבניות שדה, נקטפות בשלות.", 12, 12, "kg", _GF_PLANT),
            ("מלפפונים", "מלפפונים קטנים ופריכים.", 9, 9, "kg", _GF_PLANT),
            ("תות שדה", "רק בחורף. קופסה של חצי קילו.", 25, 25, "box", _GF_PLANT),
            (
                "משמש",
                "עונה קצרה של שלושה שבועות בתחילת הקיץ.",
                22,
                22,
                "kg",
                {**_GF_PLANT, "in_stock": False},
            ),
            ("צרור עשבי תיבול", "פטרוזיליה, כוסברה ושמיר.", 6, 6, "unit", _GF_PLANT),
            ("בצל יבש", "נשמר היטב כמה שבועות במקום קריר.", 7, 7, "kg", _GF_PLANT),
        ],
    },
    {
        "type": "T2",
        "slug": "meshek-beitzei-hagiva",
        "name": "משק ביצי הגבעה",
        "contact_name": "אמיר כרמון",
        "category": "ביצים",
        "city": "ברקת",
        "address": "משק 17, ברקת",
        "lat": 32.0153,
        "lng": 34.9536,
        "phone": "050-0000032",
        "short_description": "ביצי חופש מהבוקר, בדוכן בכניסה למשק.",
        "description": (
            "משק ביצים קטן במושב. הדוכן בכניסה פתוח בכל יום חוץ משבת, "
            "והביצים נאספות באותו בוקר. ביום שלישי יש סבב משלוחים באזור. פעם בחודש יש גם בשר טלה, רק בהזמנה "
            "מראש, ומודיעים לכל מי שהזמין באיזה יום לבוא."
        ),
        "images": [VEG, BEEF],
        "fields": {
            "opening_hours": "א'-ה' 08:00-18:00, ו' 08:00-13:00",
            "kosher": "כשר",
            "offers_delivery": True,
        },
        # From seven towns the page has the «do you deliver to me» box
        # (lib/delivery-coverage.js); specs 26 and 81 open it on staging.
        "delivery_areas": [
            {"city": city, "min_order": 90, "delivery_day": "שלישי", "delivery_fee": 20}
            for city in (
                "אלעד",
                "לוד",
                "רמלה",
                "יהוד-מונוסון",
                "אור יהודה",
                "ראש העין",
                "פתח תקווה",
                "מודיעין-מכבים-רעות",
            )
        ],
        "locations": [],
        "products": [
            (
                "תבנית ביצי חופש",
                "30 ביצים בגודל L.",
                45,
                45,
                "tray",
                {"is_vegetarian": True},
            ),
            (
                "12 ביצי חופש",
                "קרטון של תריסר, גודל L.",
                20,
                20,
                "pack",
                {"is_vegetarian": True},
            ),
            ("ביצי שליו", "קופסה של 18.", 18, 18, "pack", {"is_vegetarian": True}),
            (
                "כתף טלה",
                "פעם בחודש, רק בהזמנה מראש.",
                110,
                110,
                "kg",
                {"lead_days": 14},
            ),
            (
                "צלעות טלה",
                "פעם בחודש, רק בהזמנה מראש.",
                145,
                145,
                "kg",
                {"lead_days": 14},
            ),
        ],
    },
    {
        "type": "T3",
        "slug": "maafiyat-kikar-veshibolet",
        "name": "מאפיית כיכר ושיבולת",
        "contact_name": "נורית אלמוג",
        "category": "לחמים ואפייה",
        "city": "חיפה",
        "address": "רחוב מסדה 22, חיפה",
        "lat": 32.8068,
        "lng": 34.9977,
        "phone": "050-0000033",
        "short_description": "לחמי מחמצת בימי שלישי, חמישי ושישי, עד שנגמר.",
        "description": (
            "מאפיית מחמצת שכונתית. אופים שלוש פעמים בשבוע, בימי שלישי, "
            "חמישי ושישי, ורוב הלחמים נגמרים עד הצהריים. אפשר להיכנס לחנות, "
            "או להזמין באתר עד יום קודם ולאסוף בשעה שנוחה לכם."
        ),
        "images": [SOURDOUGH, BREAD, SPELT, CHALLAH],
        "fields": {
            "opening_hours": "ג', ה', ו' 07:00-13:00",
            "kosher": "כשר",
        },
        "locations": [],
        # Pickup on the baking days only. 17 hours before a slot, so even the
        # last one (13:00) closes by 20:00 the day before (business-types.md T3).
        "orders": {
            "weekdays": (2, 4, 5),
            "start": "08:00",
            "end": "13:00",
            "lead_time_hours": 17,
            "min_order_agorot": 3000,
        },
        "products": [
            (
                "כיכר מחמצת",
                "קמח חיטה, מים ומלח. התפחה של לילה.",
                32,
                32,
                "loaf",
                {"is_orderable": True, "is_vegan": True, "is_vegetarian": True},
            ),
            (
                "לחם שיפון",
                "70 אחוז שיפון, עם זרעי קימל.",
                36,
                36,
                "loaf",
                {
                    "is_orderable": True,
                    "is_vegan": True,
                    "is_vegetarian": True,
                    "daily_limit": 12,
                },
            ),
            (
                "לחם זיתים",
                "עם זיתי קלמטה ורוזמרין.",
                38,
                38,
                "loaf",
                {"is_orderable": True, "is_vegan": True, "is_vegetarian": True},
            ),
            (
                "חלה לשבת",
                "רק ביום שישי.",
                24,
                24,
                "unit",
                {
                    "is_orderable": True,
                    "is_vegetarian": True,
                    "available_weekdays": 1 << 5,
                },
            ),
            (
                "קרואסון חמאה",
                "נאפה בבוקר, רק בחנות.",
                16,
                16,
                "unit",
                {"is_vegetarian": True},
            ),
            (
                "עוגיות שיבולת שועל",
                "שקית של עשר עוגיות.",
                28,
                28,
                "pack",
                {"is_orderable": True, "is_vegetarian": True},
            ),
        ],
    },
    {
        "type": "T4",
        "slug": "haugot-shel-efrat",
        "name": "העוגות של אפרת",
        "contact_name": "אפרת נבון",
        "category": "לחמים ואפייה",
        "city": "רעננה",
        "address": None,
        "lat": 32.1848,
        "lng": 34.8713,
        "phone": "050-0000034",
        "short_description": "עוגות יום הולדת בהזמנה אישית, החל משלושה ימים מראש.",
        "description": (
            "קונדיטוריה ביתית ברעננה. כל עוגה נאפית לפי הזמנה, עם הכיתוב "
            "והצבעים שבחרתם. כדאי לשלוח תמונה לדוגמה, תאריך ומספר הסועדים, "
            "ולקבל הצעת מחיר. מזמינים בין שלושה לשבעה ימים מראש, והכתובת "
            "נשלחת אחרי אישור ההזמנה."
        ),
        "images": [COOKIES, SPELT],
        "fields": {"by_arrangement": True, "order_lead_days": 3},
        "precision": "approximate",
        "locations": [],
        "orders": {
            "weekdays": (0, 1, 2, 3, 4),
            "start": "10:00",
            "end": "18:00",
            "lead_time_hours": 72,
            "custom_requests": True,
            "custom_lead_days": 3,
        },
        "products": [
            (
                "עוגת יום הולדת",
                "לפי קוטר ומספר סועדים, עם כיתוב.",
                250,
                None,
                "unit",
                {"is_vegetarian": True, "lead_days": 3},
            ),
            (
                "עוגת מספרים",
                "שתי שכבות של בצק פריך, קרם ופירות.",
                280,
                None,
                "unit",
                {"is_vegetarian": True, "lead_days": 5},
            ),
            (
                "קאפקייקס מעוצבים",
                "12 יחידות בעיצוב אחיד.",
                140,
                140,
                "box",
                {"is_orderable": True, "is_vegetarian": True, "lead_days": 3},
            ),
            (
                "שולחן מתוקים לאירוע",
                "המחיר לפי מספר האורחים.",
                None,
                None,
                "unit",
                {"is_vegetarian": True, "lead_days": 7},
            ),
        ],
    },
    {
        "type": "T5",
        "slug": "hamitbach-shel-orli",
        "name": "המטבח של אורלי",
        "contact_name": "אורלי דגן",
        "category": "מוצרים מוכנים",
        "city": "מודיעין",
        "address": None,
        "lat": 31.8903,
        "lng": 35.0104,
        "phone": "050-0000035",
        "short_description": "אוכל ביתי לשבת. מזמינים עד רביעי ואוספים בשישי.",
        "description": (
            "אורלי מבשלת אוכל לשבת בכמויות קטנות, והתפריט מתחלף בכל שבוע. "
            "מזמינים עד יום רביעי בערב, ואוספים ביום שישי בין 11:00 ל-14:00. "
            "בחגים המטבח סגור. לאירועים עד 30 סועדים שולחים הודעה ומקבלים "
            "הצעת מחיר."
        ),
        "images": [CHALLAH, JARS],
        # No licence: such a business is listed without the «מאומת» badge.
        "verified": False,
        "fields": {"by_arrangement": True, "order_lead_days": 2},
        "precision": "approximate",
        "locations": [],
        "products": [
            (
                "מגש מג׳דרה",
                "אורז, עדשים ובצל מטוגן, לשישה סועדים.",
                90,
                90,
                "tray",
                _GF_PLANT,
            ),
            ("קציצות ברוטב עגבניות", "קציצות בקר ברוטב ביתי.", 75, 75, "kg", {}),
            ("דג מרוקאי", "עם פלפלים, חומוס ועשבי תיבול.", 95, 95, "kg", {}),
            (
                "סלט חצילים",
                "חצילים קלויים על האש, בלי מיונז.",
                28,
                28,
                "box",
                _GF_PLANT,
            ),
            ("מרק עוף", "עם ירקות שורש. קופסה של שני ליטרים.", 60, 60, "box", {}),
            (
                "אוכל לאירוע קטן",
                "עד 30 סועדים, המחיר לפי התפריט.",
                None,
                None,
                "person",
                {"lead_days": 7},
            ),
        ],
    },
    {
        "type": "T6",
        "slug": "kerem-arbel-shemen-udvash",
        "name": "שמן ודבש ממשפחת ארבל",
        "contact_name": "יואב ארבל",
        "category": "שמנים",
        "city": "כפר תבור",
        "address": None,
        "lat": 32.6872,
        "lng": 35.4210,
        "phone": "050-0000036",
        "short_description": "שמן זית ודבש מהגליל, במשלוח לכל הארץ.",
        "description": (
            "משפחת ארבל מוסקת זיתים פעם בשנה, בסתיו, ורודה דבש בכמה "
            "מועדים. מהמסיק האחרון נשאר שמן בדרך כלל עד האביב. אין חנות "
            "ואין מקום לבקר בו: מזמינים בהודעה, ושליח מגיע עד הבית תוך "
            "שלושה עד חמישה ימי עסקים."
        ),
        "images": [HONEY, JARS, VEG],
        "fields": {
            "has_physical_location": False,
            "offers_delivery": True,
            "delivery_nationwide": True,
            "delivery_fee": 35,
            # No free_delivery_above: with it the phone's /map filter has all
            # seven topics at once, over the six its design allows (spec 76).
            "delivery_days_min": 3,
            "delivery_days_max": 5,
            "kosher": "כשר",
        },
        "locations": [],
        "products": [
            (
                "שמן זית כתית מעולה",
                "בקבוק של 750 מ״ל, מהמסיק האחרון.",
                75,
                75,
                "bottle",
                {**_GF_PLANT, "ships": True},
            ),
            (
                "פח שמן זית",
                "חמישה ליטרים, למטבח שמבשל הרבה.",
                420,
                420,
                "unit",
                {**_GF_PLANT, "ships": True},
            ),
            (
                "דבש פרחי בר",
                "צנצנת של חצי קילו.",
                60,
                60,
                "jar",
                {"is_vegetarian": True, "is_gluten_free": True, "ships": True},
            ),
            (
                "דבש הדרים",
                "צנצנת של חצי קילו, טעם עדין.",
                55,
                55,
                "jar",
                {
                    "is_vegetarian": True,
                    "is_gluten_free": True,
                    "ships": True,
                    "in_stock": False,
                },
            ),
            (
                "מארז שמן ודבש",
                "בקבוק שמן וצנצנת דבש בקופסה.",
                125,
                125,
                "box",
                {"is_vegetarian": True, "is_gluten_free": True, "ships": True},
            ),
        ],
    },
    {
        "type": "T7",
        "slug": "maadaniyat-hapina",
        "name": "המעדנייה בפינה",
        "contact_name": "גיל סגל",
        "category": "חלב וגבינות",
        "city": "גבעתיים",
        "address": "רחוב כצנלסון 48, גבעתיים",
        "lat": 32.0722,
        "lng": 34.8108,
        "phone": "050-0000037",
        "short_description": "גבינות, נקניקים ומוצרי מזווה מבתי עסק קטנים.",
        "description": (
            "מעדנייה שכונתית שמוכרת מוצרים של בתי עסק קטנים מכל הארץ. "
            "ליד כל מוצר בחנות כתוב מי הכין אותו. נכנסים, טועמים "
            "ובוחרים, או מתקשרים ומבקשים להכין מגש גבינות לשעה מסוימת."
        ),
        "images": [CHEESE, DAIRY, JARS, HONEY],
        "fields": {
            "opening_hours": "א'-ה' 09:00-20:00, ו' 08:00-15:00",
            "primary_contact_method": "phone",
        },
        "locations": [],
        # A shop's catalogue is long on purpose: production's longest has 53.
        "products": [
            (
                "גבינת עיזים קשה",
                "מיושנת שישה חודשים.",
                24,
                24,
                "100g",
                {"is_vegetarian": True},
            ),
            (
                "גבינת עיזים רכה",
                "גליל של 200 גרם.",
                34,
                34,
                "unit",
                {"is_vegetarian": True},
            ),
            (
                "קממבר כבשים",
                "עיגול של 250 גרם.",
                42,
                42,
                "unit",
                {"is_vegetarian": True},
            ),
            (
                "גבינה כחולה",
                "מחלב בקר, חריפה.",
                26,
                26,
                "100g",
                {"is_vegetarian": True},
            ),
            ("לבנה", "גביע של 500 גרם.", 22, 22, "box", {"is_vegetarian": True}),
            ("פטה כבשים", "במי מלח.", 14, 14, "100g", {"is_vegetarian": True}),
            (
                "חמאה מתובלת",
                "עם שום ועשבי תיבול.",
                28,
                28,
                "unit",
                {"is_vegetarian": True},
            ),
            ("פסטרמה בקר", "פרוסה דק לפי בקשה.", 19, 19, "100g", {}),
            ("נקניק בקר מיובש", "מיושן חודשיים.", 27, 27, "100g", {}),
            ("זיתים דפוקים", "בלימון ושום.", 6, 6, "100g", _GF_PLANT),
            ("זיתי קלמטה", "עם גלעין.", 7, 7, "100g", _GF_PLANT),
            ("עגבניות מיובשות", "בשמן זית.", 32, 32, "jar", _GF_PLANT),
            ("ממרח פלפלים קלויים", "חריף במידה.", 29, 29, "jar", _GF_PLANT),
            ("ריבת תאנים", "הולכת טוב עם גבינות.", 34, 34, "jar", _GF_PLANT),
            ("טחינה גולמית", "משומשום מלא.", 26, 26, "jar", _GF_PLANT),
            (
                "קרקרים עם זעתר",
                "חבילה של 150 גרם.",
                22,
                22,
                "pack",
                {"is_vegetarian": True},
            ),
            (
                "יין אדום",
                "בקבוק מיקב קטן בגליל.",
                89,
                89,
                "bottle",
                {"contains_alcohol": True},
            ),
            (
                "מגש גבינות",
                "חמש גבינות, פירות וקרקרים, לשישה סועדים.",
                190,
                190,
                "tray",
                {"is_vegetarian": True, "lead_days": 1},
            ),
        ],
    },
    {
        "type": "T8",
        "slug": "studio-tzintzenet",
        "name": "סטודיו צנצנת",
        "contact_name": "מאיה ברוש",
        "category": "מותססים וכבושים",
        "city": "תל אביב",
        "address": "רחוב הרצל 112, תל אביב",
        "lat": 32.0541,
        "lng": 34.7702,
        "phone": "050-0000038",
        "short_description": "סדנאות כבישה והתססה, פעם בחודש, עד 12 משתתפים.",
        "description": (
            "סטודיו קטן שמלמד לכבוש ולהתסיס בבית. פעם בחודש נפתחת סדנה "
            "לשנים עשר משתתפים, וכל אחד יוצא עם שתי צנצנות משלו. הסטודיו "
            "פתוח רק בזמן הסדנאות, ולכן נרשמים לתאריך מראש."
        ),
        "images": [JARS, VEG],
        # She sells no products, only dates.
        "fields": {"by_arrangement": True},
        "locations": [],
        "products": [],
        "workshops": [
            {
                "title": "סדנת כבישה למתחילים",
                "description": "לומדים שלוש שיטות כבישה ומכינים שתי צנצנות לקחת הביתה. כל חומרי הגלם כלולים.",
                "min_days_ahead": 12,
                "event_time": "18:00",
                "duration_minutes": 150,
                "max_participants": 12,
                "price_per_person": 280,
            },
            {
                "title": "סדנת קימצ׳י",
                "description": "מכינים קימצ׳י מכרוב סיני ולומדים איך לשמור עליו במקרר. מתאים גם למתחילים.",
                "min_days_ahead": 40,
                "event_time": "18:00",
                "duration_minutes": 150,
                "max_participants": 12,
                "price_per_person": 280,
            },
        ],
    },
    {
        "type": "T9",
        "slug": "hadochan-shel-naomi",
        "name": "הדוכן של נעמי",
        "contact_name": "נעמי שדה",
        "category": "פירות",
        "city": "פרדס חנה-כרכור",
        "address": None,
        "lat": 32.4746,
        "lng": 34.9698,
        "phone": "050-0000039",
        "short_description": "פירות וירקות בדוכן, בשני שווקים בשבוע.",
        "description": (
            "נעמי מגדלת פירות וירקות ומוכרת אותם רק בשוק. ביום שלישי הדוכן "
            "בחדרה, וביום שישי בתל אביב. אין חנות ואין משלוחים, אז כדאי "
            "להגיע בבוקר, כשהמבחר הכי גדול."
        ),
        "images": [VEG],
        "fields": {"has_physical_location": False, "sells_at_markets": True},
        "locations": [
            {
                "kind": "market_stand",
                "label": "שוק האיכרים בנמל",
                "city": "תל אביב",
                "lat": 32.0972,
                "lng": 34.7739,
                "opening_hours": "ו' 08:00-14:00",
            },
            {
                "kind": "market_stand",
                "label": "השוק העירוני",
                "city": "חדרה",
                "lat": 32.4340,
                "lng": 34.9196,
                "opening_hours": "ג' 08:00-14:00",
            },
        ],
        "products": [
            ("תפוזים", "מהפרדס, בלי שעווה.", 8, 8, "kg", _GF_PLANT),
            ("אבוקדו", "מוכן לאכילה או קשה, לפי בקשה.", 18, 18, "kg", _GF_PLANT),
            ("קלמנטינות", "קלות לקילוף, מתאימות לילדים.", 9, 9, "kg", _GF_PLANT),
            ("תרד", "צרור שנקטף באותו בוקר.", 8, 8, "unit", _GF_PLANT),
        ],
    },
]
