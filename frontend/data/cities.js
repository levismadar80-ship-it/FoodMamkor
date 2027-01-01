/**
 * Israeli cities + major neighborhood list for search autocomplete.
 *
 * Used by the shared CitySearch component (see components/CitySearch.jsx).
 * Real consumer list (9 wirings, verified MEH-201, 14 May 2026; /neighbor + HomeProductForm removed MEH-133):
 *   - /map MapClient (desktop + mobile filters)
 *   - /group-buys filter
 *   - /experiences filter + /producer/dashboard/experiences/new form
 *   - /events filter + /producer/dashboard/events/new form
 *   - LocationModal
 *   - /settings (profile city — single field in ProfileTab)
 *
 * ALSO wired (MEH-1343 header fix — the old "intentionally NOT wired"
 * note was stale since MEH-853):
 *   - /register/producer step 2 ("עסק") — CitySearch feeds form.city.
 *
 * CANONICAL SOURCE (MEH-1343 Chunk A): the backend cities TABLE, seeded
 * with the ~1,270 official data.gov.il localities (one-time per env:
 * backend/scripts/seed_cities.py or POST /admin/seed-cities). GET /cities
 * serves table ∪ live business cities; this static list is only the
 * offline/unseeded baseline that CitySearch merges client-side so the
 * autocomplete works before the backend responds (or on an unseeded env).
 *
 * SYNC DUTY (MEH-1349): backend/app/data/cities.py holds a byte-for-byte
 * copy of ISRAEL_CITIES, same order. Enforced by
 * __tests__/IsraelCitiesParity.test.js (MEH-3337), which fails when they differ.
 */
/**
 * MEH-2797 — everyday short names for a locality whose official name is longer.
 *
 * A BYTE-FOR-BYTE MIRROR of `CITY_ALIASES` in backend/app/data/cities.py
 * (MEH-2602), and unlike the ISRAEL_CITIES sync duty above, this one is
 * ENFORCED: `__tests__/CityAliasParity.test.js` reads the Python file and
 * fails if the two maps diverge in either direction. A prose "must land there
 * in the same PR" is a docs patch over missing enforcement; this is the
 * enforcement.
 *
 * WHY THE CLIENT NEEDS IT AT ALL. Every write path has canonicalised city
 * since MEH-2602 (`DeliveryArea.@validates("city")`, models.py:1179), but rows
 * written BEFORE it keep their old spelling — `city_variants`' own docstring
 * in cities.py says so, and the backend's own city filter already folds
 * aliases for exactly that reason (producer_listing.py:436). The delivery
 * checker had no equivalent, so a business that saved «בנימינה» before
 * MEH-2602 answered «עדיין לא מגיעים» to a visitor who picked the only
 * spelling the autocomplete offers, «בנימינה-גבעת עדה». That is MEH-2797.
 *
 * Only unambiguous names belong here: a short form that could mean two
 * localities («יקנעם», «רמות») stays out, same rule as the backend's.
 */
export const CITY_ALIASES = {
  "בנימינה": "בנימינה-גבעת עדה",
  "גבעת עדה": "בנימינה-גבעת עדה",
  "מודיעין": "מודיעין-מכבים-רעות",
  "מכבים": "מודיעין-מכבים-רעות",
  "רעות": "מודיעין-מכבים-רעות",
  "תל אביב": "תל אביב-יפו",
  "ת\"א": "תל אביב-יפו",
  // The short names people type. «ראשל"צ», «פ"ת» found nothing on 24/12/2026.
  "ראשל\"צ": "ראשון לציון",
  "ראשלצ": "ראשון לציון",
  "פ\"ת": "פתח תקווה",
  "ב\"ש": "באר שבע",
  "כ\"ס": "כפר סבא",
  "ר\"ג": "רמת גן",
  "רמה\"ש": "רמת השרון",
  "פרדס חנה": "פרדס חנה-כרכור",
  "כרכור": "פרדס חנה-כרכור",
  // MEH-4158: a live row is stored with a space, so the sharon region missed it.
  "פרדס חנה כרכור": "פרדס חנה-כרכור",
  // MEH-4735: a live row is stored without the parentheses.
  "עין חרוד מאוחד": "עין חרוד (מאוחד)",
  "נצרת עילית": "נוף הגליל",
  "פתח תקוה": "פתח תקווה",
  "קרית שמונה": "קריית שמונה",
  "סח'נין": "סחנין",
  "באקה אל-גרביה": "בקה אל-גרבייה",
  "בני עיש": "בני עי״ש",
  // Refs MEH-4467: other spellings of the same official name.
  "הרצלייה": "הרצליה",
  "נהרייה": "נהריה",
  "טברייה": "טבריה",
  "קיסרייה": "קיסריה",
  "זיכרון יעקב": "זכרון יעקב",
  "יהוד": "יהוד-מונוסון",
  "אום אלפחם": "אום אל-פחם",
  "בקה אל-גרביה": "בקה אל-גרבייה",
  "יוקנעם עילית": "יקנעם עילית",
  "כוכב יאיר": "כוכב יאיר-צור יגאל",
  "צור יגאל": "כוכב יאיר-צור יגאל",
  "מגדל שמס": "מג'דל שמס",
};

// Neighbourhoods the pick list offers beside the towns, and the town whose
// delivery reaches them. The same list as the server's _TOWN_OF_PART.
export const TOWN_OF_PART = {
  "יפו": "תל אביב-יפו",
  "פלורנטין": "תל אביב-יפו",
  "נווה צדק": "תל אביב-יפו",
  "הצפון הישן": "תל אביב-יפו",
  "רמת אביב": "תל אביב-יפו",
  "רחביה": "ירושלים",
  "קטמון": "ירושלים",
  "הדר הכרמל": "חיפה",
};

/** The one spelling a city is matched on: a known alias folds to its official
 *  name, anything else is returned trimmed. Deliberately does NOT invent a
 *  city — an unknown name comes back as given, so the checker keeps answering
 *  «no» for a town the business genuinely does not serve. */
export function canonicalCity(value) {
  const cleaned = (value || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return cleaned;
  return CITY_ALIASES[cleaned] || cleaned;
}

export const ISRAEL_CITIES = [
  // Major cities
  "ירושלים",
  "תל אביב-יפו",
  "חיפה",
  "ראשון לציון",
  "פתח תקווה",
  "אשדוד",
  "נתניה",
  "באר שבע",
  "בני ברק",
  "רמת גן",
  "אשקלון",
  "רחובות",
  "בת ים",
  "בית שמש",
  "כפר סבא",
  "הרצליה",
  "חולון",
  "לוד",
  "חדרה",
  "מודיעין-מכבים-רעות",
  "רמלה",
  "נצרת",
  "עפולה",
  "נהריה",
  "טבריה",
  "צפת",
  "דימונה",
  "אילת",
  "קריית גת",
  "אום אל-פחם",
  "אופקים",
  "יבנה",
  "קריית אתא",
  "קריית ביאליק",
  "קריית מוצקין",
  "קריית ים",
  "רהט",
  "הוד השרון",
  "כפר יונה",
  "נס ציונה",
  "קריית שמונה",
  "ערד",
  "מגדל העמק",
  "שדרות",
  "טירת כרמל",
  "יקנעם עילית",
  "זכרון יעקב",
  "עתלית",
  "נשר",
  "קריית טבעון",
  // Additional cities (FIXES_V2.md fix 1)
  "אבו גוש",
  "אבו סנאן",
  "אור יהודה",
  "אור עקיבא",
  "אלעד",
  "אפרת",
  "אריאל",
  "באר יעקב",
  "בית דגן",
  "בית שאן",
  "בני עי״ש",
  "בקה אל-גרבייה",
  "גבעת שמואל",
  "גבעתיים",
  "גדרה",
  "גן יבנה",
  "טייבה",
  "טירה",
  "טמרה",
  "יהוד-מונוסון",
  "כפר קאסם",
  "כרמיאל",
  "מעלה אדומים",
  "מעלות-תרשיחא",
  "נצרת עילית",
  "נתיבות",
  "סחנין",
  "עכו",
  "עראבה",
  "קלנסווה",
  "קריית אונו",
  "קריית מלאכי",
  "ראש העין",
  "רמת השרון",
  "תל מונד",
  "חצור הגלילית",
  // MEH-3334: עמק חפר regional-council settlements (region chip "hefer_valley")
  "בית חירות",
  "בית יצחק-שער חפר",
  "הדר עם",
  "העוגן",
  "כפר הס",
  "כפר ויתקין",
  "כפר חיים",
  "כפר ידידיה",
  "מעברות",
  "משמר השרון",
  "נורדיה",
  "צור משה",
  "חופית",
  // MEH-3334: חוף הכרמל regional-council settlements (region chip "carmel_coast").
  // עתלית is already above (also in REGIONS "haifa") — listed once here.
  "עין איילה",
  "הבונים",
  "כרם מהר\"ל",
  "גבע כרמל",
  "כפר גלים",
  "מגדים",
  "דור",
  "נווה ים",
  "נחשולים",
  "ניר עציון",
  "עופר",
  "עין הוד",
  "עין כרמל",
  "צרופה",
  "החותרים",
  "שדות ים",
  // Major neighborhoods (תל אביב)
  "פלורנטין",
  "נווה צדק",
  "יפו",
  "הצפון הישן",
  "רמת אביב",
  // Major neighborhoods (ירושלים)
  "רחביה",
  "בקעה",
  "קטמון",
  "מושבת הגרמנים",
  "מרכז העיר",
  // Major neighborhoods (חיפה)
  "כרמל",
  "נווה שאנן",
  "הדר הכרמל",
  "רמת הנשיא",
  // MEH-4158: towns of live businesses that no region listed
  "רעננה",
  "בנימינה-גבעת עדה",
  "פרדס חנה-כרכור",
  "אבן יהודה",
  "קדימה-צורן",
  "קיסריה",
  "גאולים",
  "שדה ורבורג",
  "אומץ",
  "נחלים",
  "עמיעד",
  "שרונה",
  "קדמת צבי",
  "שעל",
  "פטיש",
  "שדה משה",
  // MEH-4735: towns of live businesses that no region listed
  "הזורעים",
  "כפר קיש",
  "עין חרוד (מאוחד)",
  "כפר נטר",
  "אליכין",
  "קדרון",
  "עין הבשור",
];
