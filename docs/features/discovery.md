# גילוי וחיפוש

**מה הוא עושה.** כל הדרכים למצוא בית עסק שאינן המפה: רשימת בתי העסק, דפי קטגוריה ואזור, דפי תזונה, החיפוש בעמוד הבית, ובדיקת משלוח לכתובת.

**Routes**
* `frontend/app/[locale]/producers/` — הרשימה.
* `frontend/app/[locale]/producers/[category]/` — קטגוריה בכל הארץ, נפתח מ-5 בתי עסק (MEH-4406).
* `frontend/app/[locale]/producers/[category]/[region]/` — קטגוריה באזור.
* `frontend/app/[locale]/producers/region/[region]/` — בתי העסק שממוקמים באזור, נפתח מ-5 (MEH-4406). הקריאות וסמנטיקת ה-404 ב-`frontend/lib/landing-listing.js`, הגוף המשותף ב-`frontend/components/landing/LandingListingPage.jsx`.
* `frontend/app/[locale]/producers/diet/[dietSlug]/` — דפי תזונה.
* `frontend/app/[locale]/producers/holiday/[holidaySlug]/` — עמוד לכל חג שיש לו קטגוריה (MEH-4285).
* `frontend/app/[locale]/` — עמוד הבית והחיפוש בגיבור.

**קבצים מרכזיים**
* `frontend/components/HeroSearch.jsx` — החיפוש בעמוד הבית.
* `frontend/components/SearchCorrectionNote.jsx` — שורת «מציגים תוצאות עבור…» כשהחיפוש תיקן מקלדת הפוכה, ו«לחפש בכל זאת» (MEH-3415).
* `frontend/components/FilterSheet.jsx` — גיליון הסינון בנייד.
* `frontend/lib/use-catalog-snapshot.js` — הקטלוג הלא-מסונן שהמסננים בדף הבית וב-/producers סופרים עליו. בדף הבית הוא מקבל את הרשימה שהשרת כבר קרא לציור הראשון (כשהשרת אמר שהיא מלאה, ורק בכתובת בלי סינון: כתובת עם סינון נטענת בדפדפן בכל מקרה), והמפה הקטנה `frontend/components/HomepageMiniMap.jsx` קוראת מאותו מקום. כך דף הבית לא שולח עוד שתי בקשות `GET /producers` מהדפדפן (~34KB כל אחת, MEH-4088). הטסטים `frontend/__tests__/useCatalogSnapshot.test.jsx` · `frontend/__tests__/HomepageMiniMap.test.jsx`.
* `frontend/lib/catalog-chip-gate.js` — הספירות של הצ'יפים שתלויים בספירה, כפי שהשרת מחשב אותן (דף הבית, ‏/producers, ‏/map דרך `frontend/lib/chip-gate-ssr.js`). הן נספרות על השורות ש-`ProducersFeedSchema` משאיר, כמו בדפדפן, כך שצ'יפ שהשרת צייר לא נעלם כשהקטלוג של הדפדפן מוכן; האם הרשימה מלאה נקבע לפי השורות שהשרת שלח (MEH-4400). הטסט `frontend/__tests__/ChipGateParsedCatalog.test.js`.
* `frontend/components/Breadcrumb.jsx` · הקישור «הצגה במפה» ב-`frontend/components/ProducersClient.jsx` — טוענים את הדף שאליו הם מובילים רק בנגיעה, ריחוף או פוקוס (`frontend/lib/use-intent-prefetch.js`), לא כשהם נראים במסך. הטעינה המוקדמת שלהם הוסיפה כ-250KB לכל טעינה של הרשימה (MEH-4088).
* `frontend/lib/diet-pages.js` · `frontend/lib/category-registry.js` — הרישומים שמהם הדפים נגזרים.
* `frontend/lib/category-label.js` — השם המוצג של קטגוריה לפי השפה: `category_names.<slug>` ב-`frontend/messages/`, ושם ה-DB כשאין ערך. ב-/en שמות באנגלית, ב-/he כמו קודם (MEH-3076).
* `frontend/components/DeliveryChecker.jsx` · `frontend/lib/delivery-coverage.js` — בדיקת משלוח. העיר השמורה מוצעת בשדה הריק ולא ממולאת אחרי הטעינה (MEH-3857; `frontend/e2e/flows/49-saved-city-no-flip.spec.ts`). כפתור «המיקום שלי» ממלא את העיר מהמיקום של המכשיר ובודק מיד; אפשר עדיין להקליד עיר אחרת (MEH-4017, `frontend/lib/locate-city.js`, משותף עם `frontend/components/LocationModal.jsx`).
* `frontend/lib/next-delivery.js` · `frontend/components/NextDeliveryLine.jsx` — «המשלוח הבא: יום שלישי 24.11» מתחת לכל כותרת יום ובתשובת «מגיעים אלייך?» (MEH-3485). תאריך לפי ימי המשלוח של העיר ושעת סגירת ההזמנות כשיש אחת ברורה; בלי תאריך בחופשה או בלי יום.
* `backend/app/services/producer_listing.py` · `backend/app/services/producer_queries.py` — הרשימה, הסינון והמיון בשרת.
* `backend/app/services/search_service.py` — נקודת הכניסה האחת לחיפוש (MEH-4366): `search()` עם `SearchFilters` (כל ציר של `/producers`), `text_condition()` לחלונית החיפוש, ו-`build_search_document()`, מה שמנוע חיפוש עתידי יאנדקס מכל עסק. `/producers`, החלונית וכלי ה-MCP עוברים דרכה; מנוע אחר מחליף רק אותה.
* כשרות לפי רמה וסוג מטבח (MEH-4372, חלק API של MEH-4367): `?kosher_level=mehadrin` («מהדרין ומעלה»: תג מהדרין או בד"ץ) ו-`?kashrut_dairy=dairy|meat|parve`. שניהם מצמצמים רק לכשרות מאומתת ובתוקף, כמו `?kosher`. התנאים ב-`backend/app/services/kashrut_filters.py`. MEH-4379 (חלק ב): בעלת העסק בוחרת «המטבח שלכם» ב-`frontend/app/[locale]/producer/dashboard/edit/cards/KashrutKitchenField.jsx`, והסימון «· חלבי» מוצג ליד תג הכשרות (`frontend/components/KashrutBadgeStrip.jsx`) רק כשהכשרות מאומתת. בגיליון הסינון ארבעת המסננים מופיעים מתחת ל«כשרות מאומתת» רק כשהוא דלוק (`parent` ב-`frontend/lib/filter-taxonomy.js`, `applyAxisToggle`); הטסטים: `frontend/__tests__/filterTaxonomy.test.js`, `frontend/__tests__/FilterSheet.test.jsx`, `frontend/__tests__/KashrutKitchenField.test.jsx`.
* סינון «הזמנה במהמקור» (`?site_orders=true`, ציר `site_orders` ב-`frontend/lib/filter-taxonomy.js`): בתי עסק שאפשר לשלוח להם הזמנה מהדף. `site_orders_condition` בשרת הוא התאום ב-SQL של `takes_orders` ב-`backend/app/services/product_order_menu.py`, וכל כרטיס ברשימה מקבל `takes_site_orders` מאותה תשובה. מאז 29/11 נדרש גם מוצר אחד לפחות שהתפריט מציג (`menu_product_clause`: לא טיוטה, «להזמנה», עם מחיר, ואלכוהול רק עם רישיון). הצ'יפ מופיע מבית עסק אחד (MEH-4000).
* שורת «למתי?» (`?order_date=`, `frontend/components/OrderDateRow.jsx`, התאריכים ב-`frontend/lib/order-date.js`): היום, מחר או תאריך אחר, עד 59 יום אחרי היום. נשארים בתי עסק שמקבלים הזמנות באתר ויש להם לפחות חלון אחד פנוי באותו יום, לפי אותו מנוע חלונות של התפריט (`backend/app/services/order_date_filter.py`). סינון משלוח מבקש חלון משלוח, נקודת איסוף מבקשת חלון איסוף. כשנבחר תאריך, צ'יפ ימי המשלוח מוסתר והימים שנבחרו מתנקים, כדי שלא יוצגו שני מנגנוני תאריך בבת אחת (MEH-4074).
* סינון «איך מקבלים» / «איך מזמינים» (MEH-4222, ספיר 03/12): בגיליון שלוש קבוצות שירות — «איך מקבלים» (משלוח, איסוף עצמי), «איך מזמינים» (הזמנה במהמקור, פתוחים להזמנות עכשיו), «מקור ואיכות» (מאומת, כשרות). «איסוף עצמי» (`?pickup_points=true`) מחזיר גם חנות שנכנסים אליה, ולכן הציר `on_site` («חנות עם שעות פתיחה») ירד מכל המשטחים; `?on_site=true` עדיין עונה בשרת לקישורים ישנים (`backend/app/services/producer_listing.py`).
* `frontend/components/CardFulfillmentLine.jsx` — שורת «איך מקבלים» בכרטיס הרשימה, אותן עובדות כמו בכרטיס המפה (`frontend/lib/fulfillment-tags.js`), ושורת «הזמנה במהמקור» בירוק (MEH-4222).
* `frontend/lib/use-home-page.js` — הזנת עמוד הבית. כשסינון עיר מחזיר אפס תוצאות, ההצעות מהאזור נטענות לפני שהרשת מתעדכנת, ושתיהן מוצגות יחד (MEH-3821).
* `frontend/lib/home-filter-gate-inline.js` · `frontend/lib/use-home-filter-gate.js` — קישור לבית עם סינון (`?city=`, `?category=`, צ'יפ): עמוד הבית נבנה מראש בלי ה-query, ולכן ה-HTML שלו מחזיק את כל בתי העסק. סקריפט קטן בראש הדף מסמן את זה לפני הציור, והרשת הכללית וכל מה שמתחתיה לא מצוירים: שלד ממלא מסך אחד עד שהרשימה המסוננת מגיעה. כך הרשימה לא מתחלפת מתחת לעיני הקוראת ושום דבר לא זז. נמדד על `?city=`; ב-`?category=` ובצ'יפ שורת המסננים הפעילים עדיין נוספת אחרי ה-hydration מעל השלד (MEH-3887; `frontend/e2e/flows/64-home-filtered-link-no-swap.spec.ts`, `frontend/__tests__/HomeFilterGate.test.jsx`).
* `frontend/app/[locale]/home/HomeProducersGrid.jsx` — רשת בתי העסק בעמוד הבית. השלד מוצג רק בטעינה הראשונה. בשינוי סינון התוצאות הקודמות נשארות מעומעמות עד שהחדשות מגיעות (MEH-3821).
* `frontend/app/[locale]/home/HomeHolidayShelf.jsx` · `frontend/lib/holiday-shelf-rows.js` — מדף החג בעמוד הבית. קודם בתי העסק בקטגוריה של החג (`categorySlug` ב-`frontend/lib/holidays.js`: חנוכה ← `oil`), ואז השלמה מהחיפוש רק למי שכותב את ביטוי החג כמו שהוא (`?q=` מחפש כל מילה בנפרד, ולכן מאפייה עם «שמן» ו«זיתים» נמצאה תחת «שמן זית»). פחות מ-3 → אין מדף (MEH-3993, MEH-4051). המדף נפתח 21 יום לפני החג, והרמז בלוח הבקרה 28 יום לפני. ט״ו בשבט ← `fruit` עם «פירות יבשים», ופורים ← `chocolate` עם «משלוח מנות» (MEH-4283). כשהשורות באו מהקטגוריה, הקישור במדף מוביל לעמוד החג. השורות נקראות בשרת ומגיעות עם העמוד (`frontend/lib/holiday-shelf-ssr.js`, 05/12 (MEH-4110 pattern)), כי מדף שנכנס אחרי הטעינה דחף את «מה קורה» אל מחוץ למסך בטלפון. הדפדפן קורא אותן בעצמו רק כשהקריאה בשרת נכשלה.
* `frontend/lib/holiday-pages.js` — עמודי החגים (MEH-4285): מפתח החג ← slug באנגלית ← `/producers/holiday/<slug>`, אותה כתובת בכל שנה. העמוד קיים כל השנה לכל חג עם קטגוריה (לפסח אין): 0 בתי עסק → מצב ריק, 1–2 → הכרטיסים בלי אינדוקס (`noindex`), 3 ומעלה → באינדקס וב-sitemap. כשל רשת זורק ולא מציג מצב ריק (MEH-1754). `frontend/middleware.js` מחזיר 404 אמיתי רק ל-slug לא מוכר, בלי קריאה לשרת.
* `backend/app/routers/search.py` · `backend/app/utils/hebrew_search.py` — ההצעות בחיפוש, וכללי ההתאמה בעברית לשני מסלולי החיפוש: תחיליות, סמיכות, ניקוד, ומקלדת בשפה הלא נכונה (`sca` → «דבש», השדה `corrected_query`; MEH-3415).
* `backend/app/services/spelling.py` — תיקון מילה שגויה למילה מהקטלוג (pg_trgm + מרחק עריכה), צעד בשרשרת החלופות של החלונית כשאין תוצאות (MEH-1665).
* `backend/app/services/natural_search.py` · `backend/app/data/regions.py` — קריאת החיפוש כמשפט: עיר או אזור ← נמצא שם או שולח לשם, «משלוח» ← שולח, «איסוף עצמי» ← נקודת איסוף, מילות מילוי נשמטות, כמה מילים באנגלית. כשאין תוצאות בחלונית, מילה אחת פחות בכל פעם, בלי לוותר על המקום (MEH-4095).
* `backend/app/services/natural_search.py` · `backend/app/data/regions.py` — קריאת החיפוש כמשפט: עיר או אזור ← נמצא שם או שולח לשם, «משלוח» ← שולח, «איסוף עצמי» ← נקודת איסוף, מילות מילוי נשמטות, כמה מילים באנגלית, מילות תזונה («טבעוני», «ללא גלוטן») ואלרגיה («בלי בוטנים») ← אותו תנאי כמו הפילטר (MEH-4342). כשאין תוצאות בחלונית, מילה אחת פחות בכל פעם, בלי לוותר על המקום (MEH-4095).
* `backend/app/services/semantic_search.py` — חיפוש לפי משמעות כשאף מילה לא נמצאה (MEH-4369): embedding של Gemini לכל עסק (מתעדכן כל שעה) ולשאילתה, השוואה ב-Python, ואז כל שאר המסננים. בלי `GEMINI_API_KEY` כבוי.

**Flags.** אין.

**טסטים**
* `frontend/e2e/flows/02-search-producer.spec.ts` · `frontend/e2e/flows/16-producers-browse.spec.ts` · `frontend/e2e/flows/17-producers-search.spec.ts`
* `frontend/e2e/flows/58-back-keeps-the-list.spec.ts` — «חזרה» מדף עסק מציגה את הרשימה שנשארה (אותו DOM, אותו מקום גלילה, הכרטיס שנלחץ לא זז), ב-`/producers` ובדף הבית (MEH-3987). ב-Chromium הוא גם קורא את הפיקסלים בזמן החזרה דרך `frontend/e2e/flows/_flash-detect.ts`: רצועה במסך שמשתנה וחוזרת תוך 150 ms נכשלת, ופס שנצבע בכוונה בסוף אותה הקלטה חייב להימצא (MEH-4167). ההקלטה מתחילה לפני הלחיצה על הכרטיס, ונבדק רק שינוי שמתחיל אחרי החזרה (MEH-3983). החזרה נשלחת רק אחרי שההקלטה עצמה מחזיקה פריים של דף העסק, ולא כשה-h1 שלו כבר ב-DOM אבל עוד לא על המסך (MEH-4363).
* `frontend/e2e/flows/64-card-badge-tap.spec.ts` · `frontend/e2e/flows/65-tap-steal-sweep.spec.ts` (`frontend/e2e/flows/_tap-steal.ts`) — נגיעה בתמונת הכרטיס ליד תגית פותחת את דף העסק, ושום חלק שקוף של כפתור לא לוקח נגיעה שנועדה לרכיב אחר, ב-`/` וב-`/producers` (MEH-4162, MEH-4307).
* `frontend/e2e/flows/53-producers-footer-after-list.spec.ts` — בגלילה אינסופית הפוטר נשאר מחוץ למסך עד שהעמוד האחרון הגיע, והעמוד הבא לא מזיז שום דבר שנראה (MEH-3874).
* `frontend/e2e/flows/manual/producers.spec.ts` · `frontend/e2e/flows/manual/home-01.spec.ts` · `frontend/e2e/flows/manual/home-02.spec.ts` · `frontend/e2e/flows/manual/home-03.spec.ts` (fixtures: `frontend/e2e/flows/manual/_home-shared.ts`)
* `frontend/e2e/flows/26-delivery-checker.spec.ts` · `frontend/e2e/flows/27-delivery-day-discoverability.spec.ts`
* `frontend/__tests__/HomeGridRefetchKeepsResults.test.jsx` · `frontend/__tests__/HomeRegionFallbackOneCommit.test.jsx` — שינוי סינון בעמוד הבית לא מכווץ את הרשת (MEH-3821).
* `frontend/__tests__/nextDelivery.test.js` (כולל בדיקה מול אורקל סביב החלפת שעון) · `frontend/__tests__/NextDeliveryLine.test.jsx`
* `tests/test_producers_sort.py` · `tests/test_producers_cities_filter.py` · `tests/test_producer_listing_stable_order.py`
* `tests/test_meh2598_on_site_filter.py` (`test_pickup_also_matches_walk_in_stores`) · `frontend/__tests__/ProducerCard.test.jsx` («איך מקבלים») · `frontend/__tests__/badges.test.js` (`CARD_HIDDEN_BADGES`) — MEH-4222.
* `tests/test_meh4000_site_orders_filter.py` · `frontend/__tests__/SiteOrdersChip.test.js` — הסינון והכרטיס מסכימים על כל צורה של בית עסק, והצ'יפ מוסתר באפס (MEH-4000).
* `tests/test_meh4074_order_date_filter.py` · `frontend/__tests__/ProducersClientCityChip.test.jsx` — כל כלל של «למתי?» (זמן הכנה, תקרה, שבת, יום סגור, משלוח מול איסוף, 422) והשורה ברשימה (MEH-4074).
* `frontend/__tests__/HomeHolidayShelf.test.jsx` — מדף החג: קטגוריה, השלמה בביטוי שלם, כלל ה-3 (MEH-4051).
* `frontend/__tests__/HolidayLandingPage.test.jsx` — עמוד החג: 0 / 1 / רבים, `noindex`, כשל רשת זורק, sitemap, וה-404 ב-middleware (MEH-4285).
* `tests/test_search.py` · `tests/test_hebrew_search.py` · `tests/test_meh3415_search_layout.py` · `frontend/__tests__/HeroSearchLayoutCorrection.test.jsx` — התאמת החיפוש, כולל מקלדת הפוכה.
* `tests/test_meh4366_search_service.py` — כל פרמטר של `/producers` הוא שדה ב-`SearchFilters`, ומסננים חלקיים מחזירים בדיוק את מה שהקריאה הישנה החזירה.
* `tests/test_meh4367_kashrut_level_dairy.py` — «מהדרין ומעלה» ו«חלבי · בשרי · פרווה»: רק כשרות מאומתת ובתוקף, 0 / 1 / רבים, 422 על ערך אחר.
* `tests/test_meh1665_spelling.py` — תיקון שגיאת הקלדה בחלונית («גבינע» ← «גבינה»), רק כשאין תוצאות.
* `tests/test_meh4342_diet_words_search.py` — מילות תזונה ואלרגיה בחיפוש.
* `tests/test_meh4360_allergen_free_filter.py` · `frontend/__tests__/PersonalMatch.test.jsx` — שאלון «התאמה אישית» (`frontend/lib/personal-match.js`, `frontend/lib/use-personal-match.js`, `frontend/components/PersonalMatchSheet.jsx`): התשובות נשמרות רק במכשיר, העסקים שמתאימים עולים ראשונים עם «מתאים לך», אף עסק לא מוסתר. בקטלוג המלא נשלפים עד 100 עסקים מתאימים בבקשה אחת; מעבר לזה הם מופיעים בסדר הרגיל בגלילה. התשובות נשלחות לשרת רק כפרמטרים של אותה בקשת סינון, ולאנליטיקה נשלח רק שהשאלון מולא.
* `tests/test_meh4369_semantic_search.py` — בלי מפתח אין קריאה; רענון רק לעסק שהשתנה ובלי לגעת ב-`updated_at`; סדר לפי דמיון; שאר המסננים חלים; כשל, תקרה יומית או דמיון נמוך משאירים 0.
* `tests/test_meh4095_natural_search.py` · `frontend/__tests__/RegionsBackendParity.test.js` — חיפוש בשפה טבעית («משלוח שמן זית אשדוד») ושני העותקים של רשימת האזורים.

**מזהי רישום שזה מכסה.** `discovery`, `delivery_areas`, `delivery_checker`, `waitlist`.
