# חגים לפי מדינה

**מה הוא עושה.** החגים באתר (מדף החג בדף הבית, עמודי החג, הרמז בלוח הבקרה, הצעות «שעות מיוחדות», רשימת עקיפת החג באדמין) מגיעים מ«חבילת חגים» של מדינה אחת (MEH-4351). האתר מציג את החבילה של `SITE_REGION`, היום `IL`. החג נקבע לפי המדינה של העסקים באתר, לא לפי המיקום של הגולשת: ישראלית בחו״ל קונה מעסק ישראלי. כך עושים לוחות החגים הגדולים (Google Calendar «Regional holidays», אזור ב-Apple Calendar, ‏Shopify Markets): המדינה היא הגדרה, ומיקום לפי IP הוא לכל היותר הצעה להחליף אותה. «היום» נמדד בשעון של אותה מדינה.

**Routes.** אין route משלו. הצרכנים: `frontend/app/[locale]/home/HomeHolidayShelf.jsx`, ‏`frontend/app/[locale]/producers/holiday/[holidaySlug]/page.js`, ‏`frontend/app/[locale]/admin/settings/page.js`.

**קבצים מרכזיים**
* `frontend/lib/site-region.js` — `SITE_REGION` והגדרות כל מדינה (`REGIONS`, ‏`MARKET`); ראו `docs/features/market-settings.md`.
* `frontend/lib/holidays.js` — `HOLIDAY_PACKS`: לכל מדינה `datesOn` (חישוב התאריכים), ‏`eveDays` ו-`meta` (אייקון, קטגוריה, מילת חיפוש). כל הפונקציות מקבלות קוד מדינה אופציונלי, ברירת מחדל `SITE_REGION`.
* `frontend/lib/hebrew-holidays.js` — התאריכים של החבילה הישראלית, מהלוח העברי המובנה (ICU).
* `frontend/lib/israel-date.js` — `calendarDayIn`, היום הקלנדרי בכל אזור זמן.

**איך מוסיפים מדינה**
1. שורה ב-`REGIONS` עם אזור הזמן.
2. חבילה ב-`HOLIDAY_PACKS`: פונקציית תאריכים, ‏`eveDays` ו-`meta`. מפתח חג ייחודי בכל החבילות. מקורות חינמיים לתאריכים: לוחות `Intl` המובנים (`hebrew`, ‏`islamic-umalqura`), תאריך גרגוריאני קבוע, פסחא בנוסחה. רשימת חגים רשמיים מלאה: הספרייה `date-holidays` (קוד ISC, נתונים CC-BY-3.0 שדורשים ייחוס), ועדיין צריך לכתוב ידנית איזה אוכל שייך לכל חג.
3. מילים ב-`messages/{he,en}.json`: ‏`holidays.<key>` ו-`admin.settings.fields.holiday_<key>` (קופי חדש, באישור ספיר).
4. slug לעמוד החג ב-`frontend/lib/holiday-pages.js` אם יש לחג קטגוריה.
5. אתר שכולו במדינה אחרת: לשנות את `SITE_REGION`. משתנה סביבה במקומו רק אחרי אישור.

**מה עוד ישראלי ולא עבר לחבילה (מכוון)**
* שעון האתר כולו (`israelToday`), ימי המנוחה להזמנות (`backend/app/services/hebrew_calendar.py`), וקמפייני החג במייל (שעון ישראל).
* שוק יהודי בחו״ל ישתמש בלוח העברי עם אורכי חו״ל (שני ימי חג), חבילה נפרדת.

**Flags.** אין.

**טסטים**
* `frontend/__tests__/HolidayRegionPacks.test.js` — מדינה שנייה עוברת דרך אותן פונקציות, בשעון שלה; מדינה בלי חבילה לא מציגה חג; לכל חג בכל חבילה יש מילים ותווית אדמין.
* `frontend/__tests__/AdminSettingsHolidaySelect.test.jsx` — רשימת העקיפה באדמין היא החבילה של האתר.
* `frontend/__tests__/holidays.test.js` — התאריכים הישראליים.
