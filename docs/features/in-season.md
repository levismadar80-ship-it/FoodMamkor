# מה בעונה עכשיו

**מה הוא עושה.** מגדיר מה «בעונה» באתר, ומרכז את כל החלקים העונתיים בעמוד אחד קבוע, `/producers/season` (MEH-4406). בית עסק נחשב בעונה באחד משלושה מקרים: מישהו מהצוות סימן לו תאריך עונה שלא עבר (`in_season_until`), או שאחת הקטגוריות שלו בעונה החודש לפי הלוח (`SEASON_MONTHS`: דבש באוגוסט ובספטמבר, שמנים מנובמבר עד ינואר, ושמנים רק כשהמילה «זית» כתובה בשם או בתיאור), או שבית עסק של פירות או ירקות מוכר משהו שהחודש עונתו, לפי שמות המוצרים שלו או התיאור שלו (תותים מדצמבר עד אפריל, תירס מיוני עד ספטמבר; `PRODUCE_SLUGS`, ‏`CROP_MONTHS`). «תמר», «משמש», «מלון» ו«ענב» הם גם מילים רגילות או שמות, ולכן נקראים רק בשם של מוצר (`NAME_ONLY_STEMS`). אין כאן סימון ידני. אותו כלל מזין את רצועת «עכשיו בעונה» בבית, את «מתכונים מהעונה», את המסנן `?in_season` ואת עמוד העונה. תג «בעונה» על הכרטיס נשאר לפי הלוח בלבד, בכוונה: התג נקרא בשם הקטגוריה («שמנים», «דבש») ומסביר את העונה שלה, ולסימון של הצוות אין קטגוריה לקרוא בשמה. בית עסק שמסומן רק על ידי הצוות מופיע ברשימות ובעמוד בלי התג. תג כללי לסימון הוא תג חדש, ונשאר להחלטה של ספיר (labels.md, «New badge check»). העמוד מחולק לעמודים של 24 (`?page=2`), ועמוד אחרי הסוף מחזיר 404.

העמוד מציג: בתי עסק בעונה, מתכונים של בתי העסק האלה, כל עמודי החגים לפי המועד הקרוב, וקישור למדריך לוח החגים לבעלי עסקים. הבית ועמודי החגים מקשרים אליו. כתובת אחת בלי שנה, כמו עמודי החגים.

**Routes**
* `frontend/app/[locale]/producers/season/page.js` — העמוד.
* `GET /producers?in_season=true` ב-`backend/app/routers/producers.py`, ‏`GET /recipes/in-season` ב-`backend/app/routers/producer_recipes.py`.

**קבצים מרכזיים**
* `backend/app/services/cert_badges.py` — `SEASON_MONTHS`, ‏`in_season_now_clause` (הכלל בשאילתה) ו-`attach_in_season` (התג).
* `backend/app/services/produce_season.py` — לוח הפירות והירקות (`CROP_MONTHS`) והקריאה בשמות המוצרים הציבוריים ובתיאור העסק (גידול נספר רק בתחילת מילה, `season_pattern`); התג `in_season_fruit` / ‏`in_season_veg` עם אייקון הקטגוריה.
* `backend/app/services/producer_listing.py` — המסנן.
* `frontend/lib/holiday-pages.js` — `holidaysByNextDate`, רשימת החגים של העמוד.
* `frontend/app/[locale]/home/HomeHolidayShelf.jsx` — הקישור מהבית.

**Flags.** אין.

**טסטים**
* `tests/test_meh4406_in_season_unified.py` — סימון או עונת קטגוריה, במסנן ובמתכונים.
* `tests/test_meh1287_seasonal_module.py` — הסימון והתפוגה שלו.
* `frontend/__tests__/SeasonHubPage.test.jsx` — העמוד וה-middleware.
