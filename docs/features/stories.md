# סיפורים

**מה הם עושים.** סיפור ארוך על בית עסק אמיתי אחד, בכתובת `/stories/<slug>`, שנגמר בכרטיס של בית העסק ובלינק לדף שלו (MEH-3994). כשחג פעיל ויש סיפור מפורסם שקשור אליו, כרטיס הסיפור מופיע גם בדף הבית. בלי תאריך ובלי זמן קריאה: הסיפורים לא גיליונות (BRAND.md §3).

**Routes**
* `frontend/app/[locale]/stories/[slug]/` — רק סיפורים מפורסמים נבנים; כל slug אחר מחזיר 404 מהדף עצמו (`notFound()`; מאז MEH-3987 אין `dynamicParams`, והתשובה נשמרת שעה לכל כתובת).
* אין עדיין דף אינדקס לסיפורים, ואין קישור בתפריט.

**קבצים מרכזיים**
* `frontend/lib/stories.js` — הרישום: איזה סיפור קיים, איפה הקופי שלו (`stories.items.<slug>` בקבצי ההודעות), על איזה בית עסק הוא, לאיזה חג הוא שייך, והאם הוא מפורסם.
* `frontend/app/[locale]/home/HomeHolidayStory.jsx` — תמונה קטנה, כותרת ו«לסיפור המלא» בדף הבית, אחרי שורות הפרק לעונה (`HomeHolidayShelf.jsx`; ספיר 13/12 החזירה את התמונה שהורדה ב-11/12). מצוירת כבר בשרת, לפי היום שהדף נבנה בו (MEH-4300).
* `frontend/lib/use-active-holiday.js` — איזה חג פעיל: הדריסה של האדמין ב-`/holiday-mode`, ואחרת התאריך.
* `frontend/components/ReadingProgress.jsx` — קו ירוק דק בראש המסך שמתמלא לאורך הכתבה, ומלא בסוף הטקסט ולא בסוף הדף. CSS בלבד (`frontend/app/globals.css`); גם במדריכים לבתי עסק וב«למה מקומי». זה לא זמן קריאה ולא תאריך.
* `frontend/components/GuideArticle.jsx` — `GuideBlocks`, מנוע גוף הטקסט המשותף למדריכים ולסיפורים; המבנה נבנה ב-`frontend/lib/guide-blocks.js`.

**איך מוסיפים סיפור.** רשומה ב-`frontend/lib/stories.js` (slug, ‏namespace, ‏`producerSlug`, ‏`holidayKey`, ‏`coverImage` מ-Cloudinary (לא כתובת `img.…/photos/`: תמונה שרק הקוד משתמש בה יורדת אחרי 30 יום, MEH-4225), ‏`structure`), והקופי תחת אותו namespace בעברית ובאנגלית: `eyebrow`, ‏`title`, ‏`preview`, ‏`cover_alt`, ‏`producer_name`, ‏`body.b0`… הקופי מאושר מילה במילה לפני שהוא נכנס (כלל 22), וכל משפט בו נכון.

**Sitemap.** כל סיפור מפורסם נכנס ל-sitemap דרך `storySitemapPages` ב-`frontend/lib/stories.js`, שנקרא מ-`frontend/app/sitemap.js`. טיוטה לא נכנסת.

**Flags.** אין. סיפור עולה ויורד עם `published` ברישום.

**טסטים**
* `frontend/__tests__/stories.test.js` — הרישום: רק מפורסם נגיש, לפי slug, לפי חג וב-sitemap.
* `frontend/__tests__/PublicPageReachabilityGuard.test.js` — ‏`/stories/[slug]` רשום כמשפחת עמודים: ב-sitemap ומקושר מכרטיס הבית.
* `frontend/__tests__/HomeHolidayStory.test.jsx` — הכרטיס: מופיעה רק כשיש סיפור מפורסם לחג הפעיל.
* `frontend/__tests__/StoryProducerLink.test.jsx` — סוף הסיפור: כשבית העסק לא קיים (404 מ-by-slug) אין קישור אליו; בקריאה שנכשלה (timeout, 5xx) הקישור נשאר.
* `frontend/e2e/flows/67-reading-progress.spec.ts` — הקו ריק לפני הכתבה, חלקי באמצע ומלא בסוף הכתבה כשהפוטר עוד למטה; דפדפן בלי scroll-driven animation לא מצייר אותו.
* `frontend/__tests__/useActiveHoliday.test.jsx` — הדריסה של האדמין מול התאריך.

**מזהי רישום שזה מכסה.** אין (זה לא כלי של בית העסק).
