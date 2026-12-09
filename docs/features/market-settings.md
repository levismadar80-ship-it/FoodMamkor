# הגדרות שוק (מדינה)

**מה הוא עושה.** כל ערך שתלוי במדינה של האתר (אזור זמן, מטבע, סימן המטבע, קידומת טלפון, המדינה שחיפוש כתובות מוגבל אליה, locale) נקרא מטבלת «שוק» אחת, בשרת ובפרונט (MEH-4444, חלק A של MEH-4443). אתר במדינה אחרת הוא פריסה נפרדת על אותו קוד, עם שורה אחרת בטבלה. כך עובדים Shopify Markets ו-Airbnb (הגדרות לכל שוק). וולט שומרים אזור זמן לכל עיר ומטבע לכל עסק; הטבלה כאן היא ברירת המחדל שאליה עמודה כזאת תתווסף אם יהיה צורך.

**Routes.** אין route משלו.

**קבצים מרכזיים**
* `backend/app/market.py` — `MARKETS`, ‏`MARKET_CODE`, ‏`MARKET`. ‏`backend/app/config.py` (`BUSINESS_HOURS_TIMEZONE`), ‏`backend/app/utils/clock.py` (`ISRAEL_TZ`), קבועי הקרון ב-`backend/app/services/job_heartbeat.py` והמטבע ב-`backend/app/services/mcp_directory.py` / `backend/app/services/mcp_activities.py` קוראים ממנו.
* `frontend/lib/site-region.js` — `REGIONS`, ‏`SITE_REGION`, ‏`MARKET`, ‏`MARKET_TIME_ZONE`. אותם ערכים כמו בשרת.
* סוף שבוע, מרכז המפה וכתובת האתר (MEH-4443, חלק B3): `MARKET.weekend` / `weekend_days` (ראשון = 0) נקרא ב-`backend/app/utils/clock.py` (ימי עסקים), ב-`backend/app/services/page_freshness.py` (ימים שלא שולחים בהם) וב-`frontend/lib/event-date-filter.js` («סוף השבוע»); `MARKET.map` ב-`frontend/components/MapComponent.jsx`, ב-`frontend/app/[locale]/map/MapClient.jsx` וב-`frontend/components/HomepageMiniMap.jsx`; `MARKET.siteDomain` ב-`frontend/lib/env.client.js` (ברירת המחדל של `SITE_URL`).
* כתובת האתר בשאר הקוד (MEH-4443): `MARKET.site_domain` / `MARKET.siteDomain` בונים את כתובת השולח, ה-Origins של MCP, בסיס ה-OpenAPI הציבורי, מארח התמונות `img.` (`frontend/lib/cloudinary.js`), זיהוי סביבת Sentry, ה-UID של קובץ היומן ואת הכתובת המודפסת בדף היום ובערכת ההדפסה. מה שנשאר בשומר: הערות, הנחיות ה-AI ותבניות WhatsApp שאושרו במטא (משתנים רק כשנבחרת מדינה), והדומיין הישן `mehamakor.online`.
* `scripts/checks/market-hardcode-guard.sh` + `scripts/checks/market-hardcode-baseline.txt` — ratchet: מספר הערכים הקשיחים (`Asia/Jerusalem`, ‏`"ILS"`, ‏₪, ‏`countrycodes=` / `regionCode`, ‏`mehamakor.co.il`) בכל קובץ רק יורד.

**איך מוסיפים מדינה**
1. שורה ב-`MARKETS` (שרת) ושורה זהה ב-`REGIONS` (פרונט). הטסט משווה ביניהן.
2. חבילת חגים: `docs/features/holiday-regions.md`.
3. מה שעדיין לא עבר לטבלה: מספרי טלפון ותצוגת מחירים (חלק B), עמודות זמן בלי אזור זמן (חלק C), ערים ואזורים, כשרות, טקסטים משפטיים ותבניות וואטסאפ (נכתבים לכל מדינה).

**Flags.** אין. קבוע בקוד, לא משתנה סביבה (משתנה סביבה חדש מחכה לאישור).

**טסטים**
* `tests/test_meh4444_market.py` — כל קבוע שעון של הקרונים הוא אזור הזמן של השוק; ימי עסקים והימים בלי שליחה הולכים אחרי סוף השבוע של השוק; מטבע במחבר ה-AI הולך אחרי השוק; הטבלה בפרונט זהה לשרת.
* `frontend/__tests__/MarketWeekend.test.js` — «סוף השבוע» בשוק שבת–ראשון.
* `frontend/__tests__/MarketSettings.test.js` — `MARKET` הוא השורה של `SITE_REGION`; חיפוש כתובות מוגבל למדינת השוק.
* שפת תבניות WhatsApp (MEH-4443): `MARKET.whatsapp_language` קובע את קוד השפה בכל שליחת תבנית (`backend/app/services/whatsapp_templates.py`), ו-`META_BODIES_BY_LANGUAGE` ב-`backend/app/services/whatsapp_template_bodies.py` מחזיק את הנוסח המאושר של כל שפה (כל התבניות שיש להן מחלקה, שהועתקו מ-WhatsApp Manager ב-9/12), כולל ₪ והדומיין. השומר: `tests/test_whatsapp_template_lint.py`.
* ₪ בהודעות השרת (MEH-4443): `MARKET.currency_symbol` בכל f-string של מחיר במיילים, בהודעות, בכלי ה-MCP ובהקשר של הצ'אט (`backend/app/services/`, `backend/app/routers/group_buys.py`). נשארו בשומר: נוסחי WhatsApp המאושרים, `backend/app/services/prepay_refunds.py` (בסט המוטציות), ומחרוזות `.format` של `backend/app/services/product_order_outbox.py`.
