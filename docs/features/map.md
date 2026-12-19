# מפה

* שורת המיקום קודמת לסינון אופן קבלה ולסוג האוכל. כשמסנן המשלוח פעיל, שדה העיר מציג «לאן לשלוח?» ומשתמש בסינון כיסוי המשלוח הקיים; אחרת הוא שומר על חיפוש העיר הרגיל.

**מה היא עושה.** ‏`/map` מציגה את בתי העסק כסיכות על מפת Leaflet, עם סינון, חיפוש עיר, «קרוב אליי», ומעטפת נפרדת לנייד שבה גיליון תחתון וכרטיס של העסק הנבחר.

**Routes**
* `frontend/app/[locale]/map/` — המסך היחיד.
* הדף נבנה מראש לכל שפה ומתחדש פעם בשעה (`frontend/static-routes.expected.json`, ‏MEH-3628), ולכן ‏`setRequestLocale` ו-`getTranslations({ locale })` ב-`frontend/app/[locale]/map/page.js`. בשרת הוא קורא את רשימת בתי העסק לאינדקס הנסתר (`frontend/lib/map-ssr-producers.js`); אם הקריאה נכשלת בזמן ריצה, הדף הקודם נשאר. הוא קורא גם את הספירות של הצ'יפים שתלויים בספירה (`frontend/lib/chip-gate-ssr.js`, ‏MEH-4109), כך ששורת הצ'יפים כבר ב-HTML של השרת; אם הקריאה הזאת נכשלת, הצ'יפים ממתינים לקריאה של הדפדפן כמו קודם. בלי זה הדף חוזר להיות דינמי, וכל מעבר אליו מציג את מסך הטעינה המלא. מעבר מהתפריט התחתון מתחיל לטעון את הדף כבר בנגיעה (`frontend/lib/use-intent-prefetch.js`).

**קבצים מרכזיים**
* `frontend/app/[locale]/map/MapClient.jsx` — **רכיב מרכזי** (`.claude/central-components.json`). עריכה שלו מחייבת את הפרוטוקול ב-`docs/CENTRAL_COMPONENTS.md`.
* `frontend/app/[locale]/map/components/MapPane.jsx` — הלוח, הפקדים, המקרא.
* סיכה «משוערת» (בית) מגיעה מה-API מעוגלת לכקילומטר, ו«קרוב אליי» נמדד אל הנקודה המעוגלת ולא אל הדלת (`backend/app/services/producer_queries.py`, MEH-4423).
* `frontend/lib/category-registry.js` · `frontend/lib/category-taxonomy.js` — צבע הסיכה לפי אחת מ-6 הקבוצות והאייקון לפי הקטגוריה עצמה; המקרא מציג את 6 הקבוצות בשפת הקוראת ומסנן קבוצה שלמה (MEH-3076). הצ'יפים, הסיכות והאריחים בדף הבית מתאימים קטגוריה לפי ה-`slug` בלבד, לא לפי השם בעברית (MEH-4467).
* `frontend/app/[locale]/map/components/MobileSheetSelectedCard.jsx` — כרטיס העסק הנבחר בנייד, כולל סגירה ב-Escape.
* `frontend/app/[locale]/map/components/MapPickupPointPanel.jsx` — מתחת לכרטיס הנבחר בנייד, לכל סיכה: Waze ו-Google לנקודה מדויקת וכפתור «לדף בית העסק» (כרטיס אחד לכל הסיכות, ספיר 25/11). בסיכה של נקודת איסוף או דוכן גם ימי איסוף והוראות איסוף (MEH-3756), וקישור «קבוצת וואטסאפ» כשבהוראות יש הזמנה לקבוצה (`frontend/components/PickupGroupLink.jsx`, MEH-4195). טסטים: `frontend/__tests__/MapPickupPointPanel.test.jsx`, `frontend/__tests__/PickupGroupLink.test.jsx`.
* `frontend/app/[locale]/map/components/MapRescueRow.jsx` — מתחת לבית העסק שנבחר (הכרטיס הצף בנייד, והכרטיס הפעיל ברשימה): סל ההפתעה של היום, עם חלון האיסוף והמחיר וקישור לדף הסל (MEH-3824). הסל מגיע בשדה `rescue_today` של רשימת בתי העסק, בלי בקשה נוספת. אין תג על הסיכה, לפי החלטת ספיר מ-25/11. טסט: `frontend/__tests__/MapRescueOnMap.test.jsx`.
* `frontend/app/[locale]/map/components/MapPickedCardExtras.jsx` — בכרטיס העסק הנבחר בנייד, בין הכרטיס לניווט (MEH-4622, ספיר 11/12): «פתוח עכשיו · עד…», «נסגר בקרוב» בשעה האחרונה או «סגור · נפתח…» לפי שעות בית העסק (`frontend/lib/store-open-status.js`). בסיכת איסוף או דוכן משתמשים במקום זאת רק בשעות של הנקודה עצמה; אם אין לנקודה שעות שאפשר לקרוא, לא מוצג סטטוס. שעות שחוצות חצות ממשיכות ליום הבא; בעסק שפתוח 24/7 מוצג «פתוח עכשיו» בלי שעת סגירה. בכרטיס יש גם תגים לקבוצת רכישה פתוחה, לאירוע קרוב ולמבצע של העסק, כפתור וואטסאפ או חיוג כשזה ערוץ הקשר של העסק, ולב לשמירה. הדירוג נשאר בכרטיס עצמו (מ־3 ביקורות). טסטים: `frontend/__tests__/MapPickedCardExtras.test.jsx`, `frontend/__tests__/store-open-status.test.js`.
* `frontend/lib/map-offer-marks.js` — ארבעת מתגי ההצעות ב«סינון» של המפה (MEH-3824, ספיר 25/11): סלי הפתעה, קבוצות רכישה, אירועים וחוויות, בשתי קבוצות, «הזדמנויות» ו«אירועים וסדנאות». מתג מוצג רק כשיש במפה לפחות בית עסק אחד שהוא יתאים לו (`gateMin: 1` ב-`frontend/lib/filter-taxonomy.js`), ומתג דלוק נשאר כדי שאפשר יהיה לכבות אותו. כשמתג דלוק, הסיכות של בתי העסק שמתאימים לו מקבלות סימון קטן, באותו אייקון שליד המתג. למקרא המפה (`MapKey`, MEH-3119) אין שורה לסימון הזה, וזו החלטה (ספיר 25/11): הסימון מופיע רק אחרי שמדליקים מתג, והמתג הדלוק עם האייקון שלו הוא ההסבר. מקרא שמונה רק את מה שעל המפה כרגע זה גם הכיוון של כלי מפות כמו ArcGIS. השרת מסנן לפי `?rescue_today` / `?group_buy` / `?event` / `?experience` (`backend/app/services/offer_supply.py`). טסטים: `tests/test_meh3824_offer_filters.py` · `frontend/__tests__/mapOfferSwitches.test.js` · `frontend/__tests__/gatePredicateFields.test.js` · `frontend/__tests__/mapOfferMarkPins.test.jsx`.
* `frontend/components/MapBottomSheet.jsx` — הגיליון התחתון. מאז MEH-4547 (ספיר 10/12) שורת הספירה שלו מחזיקה את אותו מיון כמו רשימת המחשב (`renderSortSelect` ב-`frontend/app/[locale]/map/MapClient.jsx`, שני מזהי טסט: `map-sort-select` ו-`map-sort-select-sheet`).
* `frontend/app/[locale]/map/state/useProducersFeed.js` — הזנת הנתונים, עם אימות Zod. השרת מחזיר עד 100 בתי עסק בעמוד, ולכן ההזנה עוברת על כל העמודים לפי `X-Next-Cursor`, עד 50 עמודים (5,000 בתי עסק). רק רשימה שלמה נמסרת הלאה: cursor שחוזר על עצמו, או cursor שנשאר אחרי 50 עמודים, מראים את מצב השגיאה ולא רשימה חלקית; בית עסק שמופיע פעמיים נשמר פעם אחת; טעינה חדשה יותר עוצרת טעינת רשימה ישנה, אבל לא את ה-snapshot של הצ'יפים, ויציאה מהדף עוצרת כל טעינה (MEH-4694). טסט: `frontend/__tests__/useProducersFeed.test.js`.
* `frontend/lib/producer-points.js` — מאיפה מגיעה נקודה לכל בית עסק.
* `frontend/components/MiniMap.jsx` — המפה הקטנה בעמוד בית העסק (ובאירוע / חוויה / הרשמה), והמסך המלא שלה.
* `frontend/components/MiniMapLazy.jsx` — הדרך היחידה לשים את המפה הקטנה בדף (MEH-4452): עד ש-Leaflet נטען בדפדפן הוא מצייר שומר מקום בגודל המדויק שלה, כבר ב-HTML מהשרת, כך שהגעת המפה לא מזיזה את מה שמתחתיה. מה המפה תצייר (האם בכלל, והאם עם שורת Waze / Google) נקבע במקום אחד, `frontend/lib/mini-map-points.js`, ושורת הכפתורים היא `MiniMapNavRow` ב-`frontend/components/NavAppGlyphs.jsx`. השומר `frontend/__tests__/MiniMapLazy.test.jsx`.
* `frontend/lib/use-visual-viewport-box.js` — מצמיד את המסך המלא של המפה הקטנה לחלון הנראה, כדי שכפתור הסגירה לא ייצא מהמסך בדף מוגדל באייפון (MEH-3509).

**Flags.** אין. ה-FAB של הצ'אט כבוי ב-`/map` לפי pathname — ראו `.claude/rules/rtl.md` «Floating-elements corner ownership».

**טסטים**
* `frontend/__tests__/MEH2863ReshowKeepsList.test.jsx` — «חזרה» ל-`/map` שנשמר ברקע (`<Activity>` של `cacheComponents`): הרשימה שנשארה מוצגת בלי שלד ובלי טעינה נוספת. אם הטעינה הראשונה נכשלה או לא הגיעה, הדף טוען שוב (`useShownAgain` ב-`frontend/lib/route-memory.js`, MEH-2863).
* `frontend/e2e/flows/05-map-navigation.spec.ts` · `frontend/e2e/flows/15-map-markers.spec.ts`
* `frontend/e2e/flows/manual/map-01.spec.ts` · `frontend/e2e/flows/manual/map-02.spec.ts` (fixtures and `tapMarker`: `frontend/e2e/flows/manual/_map-shared.ts`) — כולל המקרה של MEH-2776, ב-`frontend/e2e/flows/manual/map-02.spec.ts` (פקד אחד, שתי מעטפות).
* `frontend/e2e/flows/manual/map-back-restore.spec.ts` · `frontend/e2e/flows/manual/map-banner-controls.spec.ts`
* `frontend/e2e/flows/07-gps-button.spec.ts` · `frontend/e2e/flows/43-minimap-buttons-over-tiles.spec.ts`
* `frontend/__tests__/CookieBannerHeightBeforePaint.test.jsx` · המקרה של MEH-3820 ב-`frontend/__tests__/MapManualOrigin.test.jsx` — המפה בנייד לא זזה בזמן הטעינה: הסרגל העליון בזרימה, ושטח באנר העוגיות נשמר כבר בציור הראשון (MEH-3820).
* `frontend/__tests__/MiniMap.test.jsx` — כולל MEH-3509 (המסך המלא מכסה את החלון הנראה).
* `frontend/__tests__/CategoryPinGroupColours.test.jsx` · `frontend/__tests__/useMapFilters.legendGroups.test.js` — צבע לקבוצה, אייקון לקטגוריה, מקרא של 6 קבוצות (MEH-3076).
* `frontend/__tests__/CookedFoodCategoryReady.test.js` · `tests/test_meh3738_cooked_food_slug.py` — הקטגוריה «בישול לפי הזמנה» (נוצרת מהאדמין): אייקון משלה, קבוצת המזווה במפה, שם ושורת דוגמה בשתי השפות, והכתובת `cooked-to-order` (MEH-3738, אנגלית מ-MEH-3911).
* `frontend/__tests__/ChipScrollRowEndEdgeScroll.test.jsx` · `frontend/e2e/flows/manual/map-01.spec.ts` (צ'יפ בקצה) — צ'יפ שנבחר כשהוא חתוך בקצה השורה (או מתחת לדהייה) נגלל לתחילת השורה ונשאר גלוי כולו; ה-snap של השורה כבר לא מחזיר אותו חצי מוסתר (MEH-3911).
* `frontend/__tests__/CakesCategoryReady.test.js` · `tests/test_meh3911_english_category_slugs.py` — הקטגוריה «עוגות וקינוחים» (נוצרת מהאדמין): אייקון משלה, קבוצת המאפים במפה (הצ'יפ של הקבוצה נקרא «מאפים וקינוחים» מ-27/11, כדי שמי שמחפשת קינוחים תמצא אותם; `map_category_chips.bread` ב-`frontend/messages/he.json`), שם ושורת דוגמה בשתי השפות. כתובות הקטגוריות באנגלית: האדמין מקליד כתובת באנגלית ביצירה, והמיגרציה `b3d5f7a9c1e2` מתקנת את `coffee` / `cooked-to-order` / `cakes-desserts` (MEH-3911).

**מזהי רישום שזה מכסה.** `map_precision`, `multi_locations` (הצד הציבורי).
