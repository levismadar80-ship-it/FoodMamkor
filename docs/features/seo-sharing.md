# ‏SEO ושיתוף

**מה הוא עושה.** איך דף נראה לגוגל ולסוכן AI, ואיך הוא נראה כשמישהי משתפת אותו בוואטסאפ: canonical, ‏hreflang, ‏og:url, ‏sitemap, ‏structured data, ‏robots, כרטיסי שיתוף ו-QR.

**Routes**
* `frontend/app/sitemap.js` — ה-sitemap. ‏robots הוא קובץ סטטי: `frontend/public/robots.txt`. מאז MEH-3638: דפי תוכן נכנסים רק בעברית ובלי hreflang, כל `<loc>` מקודד, ו-`<lastmod>` יש רק לעמוד בית עסק, מתוך `updated_at` האמיתי של השורה. לעסק שלא נערך אין `<lastmod>`, ולשאר הכתובות אין בכלל (MEH-4455).
* `frontend/app/[locale]/layout.js` — ה-metadata הבסיסי וה-`generateMetadata` לכל locale.
* `frontend/app/global-not-found.js` — דף ה-404: הכותרת היא הכותרת של הדף בשפת הכתובת, בתבנית האתר ("לא מצאנו את הדף הזה | מהמקור"), ולא "404" לבד (MEH-4605). הקובץ מחליף את ה-layout, אז המותג נוסף בו עצמו. השומר: `frontend/__tests__/GlobalNotFoundTitle.test.js`.
* `frontend/app/[locale]/help/` — Help: questions of customers and of businesses in one place, with a search that also covers the owner guides. "בעיה בהזמנה?" stands first: write to the business from the order page (`/my-orders`), and to us when it did not answer or for fraud and food safety (MEH-1266, MEH-4118). `frontend/app/[locale]/help/cancel/` says how each kind of deal is cancelled; it reads the button names from the screens that own them (MEH-4467).

**קבצים מרכזיים**
* `frontend/lib/i18n-seo.js` — ‏`urlForLocalePath` ו-`buildAlternates`: מקור אחד ל-canonical ול-og:url, כך שהשניים לא יכולים לסתור.
  ‏`buildUntranslatedEntityMeta` (MEH-3638): לדף שהתוכן העיקרי שלו עברית שבית העסק כתב (עסק, מתכון, אירוע, מארגן, חוויה, רכישה קבוצתית) אין צמד hreflang, וגרסת ה-/en שלו היא `noindex, follow`. כך גוגל לא רואה בדף שרק המסגרת שלו תורגמה כפילות. כשיהיה תרגום אמיתי (MEH-3637), מסירים את זה רק לדף שתורגם.
* `frontend/lib/env.client.js` — ‏`SITE_URL`. ‏`resolveSiteUrl()` מפיל את הבנייה כש-`VERCEL_ENV=production` וה-host נראה כמו staging.
* `frontend/lib/sitemap-static.js` — הדפים הסטטיים ב-sitemap, ובהם `/producers`.
* `frontend/lib/seo.js` — ה-structured data.
* `frontend/lib/seo.js` ‏`structuredImageUrl` — כל תמונה ב-JSON-LD (בית עסק, מוצרים, אירועים, סדנאות, מארגנים, מתכונים) היא העותק ב-R2 ולא המקור ב-Cloudinary: Google מוריד את התמונות האלה, וכל הורדה של מקור עלתה בקרדיטים (MEH-4190; `frontend/__tests__/StructuredImageR2MEH4190.test.js`). תמונת השיתוף (og:image) באה מעותק ה-JPEG הנפרד, בשורה הבאה.
* `frontend/lib/seo.js` — ‏`ogImage(url)`: תמונת השיתוף של עסק (התמונה הראשונה שלו, ב-`buildProducerMetadata`; עסק בלי תמונה מקבל את הכרטיס הממותג `producerOgCardUrl`), של מתכון ושל קישור בעלות, וגם של אירוע, סדנה, רכישה קבוצתית ומארגן, היא עותק ה-JPEG שלנו ב-R2 ‏(`og/w1200`, ‏1200x630, נוצר ב-`backend/app/services/image_mirror.py`). העותק נשמר עד 300KB: מעל זה וואטסאפ לא מציג תמונה בתצוגה המקדימה, ולכן האיכות יורדת בשלבים מ-82 עד שהוא נכנס (`tests/test_meh4190_image_mirror.py`). כתובת בלי עותק נשארת עם חיתוך ה-1200x630 של Cloudinary כמו קודם (MEH-4190).
* `frontend/lib/og-site-image.js` — ‏`siteOgImageUrl(locale)`: תמונת השיתוף של האתר (JPEG קל, אנגלית ב-/en). דף שכותב `openGraph` משלו מאבד את התמונה של ה-layout, ולכן נותן אותה בעצמו, מכאן (MEH-3590).
* `frontend/lib/top-categories.js` — ‏`siteTopCategoryList` / `topCategoryList` (MEH-4459): 4 הקטגוריות שיש בהן הכי הרבה בתי עסק כרגע, בשמות מ-`category_names`. התיאור של דף הבית, של `/producers` ושל עמודי האזור נבנה מהן, כך שהוא מתעדכן לבד כשהקטלוג משתנה. `frontend/__tests__/MetaDescriptionLength.test.js` שומר שכל תיאור של עמוד ב-sitemap הוא 100–160 תווים, בעברית ובאנגלית.
* `frontend/lib/seo.js` — ‏`clampDescription` (MEH-4459): תיאור בשורה אחת, בלי מעברי שורה, תבליטים ואימוג׳י, ונחתך אחרי מילה שלמה עד 160 תווים. עמודי עסק, אירוע, מארגן, סדנה ורכישה קבוצתית משתמשים בו. לעסק בלי טקסט משלו מצורפים לתיאור שמות המוצרים.
* `frontend/lib/seo.js` — ‏`buildEventMetaText` (MEH-4605): הכותרת והתיאור של דף אירוע כוללים את התאריך שלו ("שוק איכרים · יום שישי, 18 בדצמבר"), והתיאור גם את השעה. "האירוע חוזר כל שבוע" שומר אירוע נפרד לכל שבוע עם אותה כותרת ואותו טקסט, ובלי התאריך לכל השבועות היו אותה כותרת ואותו תיאור בתוצאות החיפוש. כל שבוע נשאר עמוד משלו ולא מפנה ב-canonical לשבוע אחר, כי לכל שבוע תאריך, מקומות והרשמות משלו. השומר: `frontend/__tests__/EventRecurringMetaDistinct.test.js`.
* `frontend/lib/guide-metadata.js` — ‏`buildGuideMetadata`: ה-metadata של שלושת המדריכים לבתי עסק, במקום שלושה עותקים (MEH-3590). גם דף הסיפור `frontend/app/[locale]/stories/[slug]/page.js` משתמש בו (MEH-3994), ו-`storySitemapPages` מוסיף ל-sitemap כל סיפור מפורסם.
* `frontend/lib/legal-page-metadata.js` — ‏`buildLegalPageMetadata`: ה-metadata של דפי הפרטיות, התנאים והצהרת הנגישות, במקום שלושה עותקים (MEH-3623).
* `frontend/lib/not-found-metadata.js` — כתובת שלא קיימת ב-/stories או ב-/join/for מקבלת כותרת "לא נמצא" ו-noindex. גם /producers אחרי העמוד האחרון הוא `noindex, follow` (MEH-4467).
* `frontend/lib/noindex-page-metadata.js` — ‏`buildNoindexPageMetadata`: ה-metadata של הדפים שלא נכנסים לחיפוש (כניסה, הרשמה, סיסמה, אימות מייל, מועדפים, יצירת קשר), במקום שבעה עותקים (MEH-3465).
* `frontend/components/StoryCardCanvas.jsx` · `frontend/components/ReviewCardCanvas.jsx` — כרטיסי שיתוף.
* `frontend/components/producer/StoryDesignPicker.jsx` — הסטורי של בית העסק ב"שיתוף" ← "פוסטים מוכנים" (MEH-4467, ספיר 29/12): בחירה בין שישה עיצובים מהסטורי של מהמקור (`frontend/components/admin/tagged-story-draw.js`). חוות בשר לא מקבלת את דף הציורים. התמונות הקטנות קבועות (`frontend/public/story-designs/`), ורק העיצוב שנבחר מצויר. מודפס בהם האינסטגרם של בית העסק, ובלי חשבון זה של מהמקור. בלי תמונה של בית העסק אין בחירה, רק הכרטיס הקודם, בלי חשבון. הורדה ושיתוף: `frontend/lib/share-picture.js`. השומר: `frontend/__tests__/StoryDesignPicker.test.jsx`.
* `frontend/components/producer/FeedPostCanvas.jsx` · `frontend/components/producer/feed-post-draw.js` · `frontend/lib/share-post.js` — פוסט 4:5 מוכן לשיתוף, לפי רגע (השבוע · מוצר חדש · חג), עם קישור מתויג `?from=share` (MEH-3330). מוצר שסומן "אזל" לא מופיע באף פוסט, וכשכל המוצרים אזלו הפוסט לא מוצג (MEH-4467). תיבת הכיתוב היא `frontend/components/producer/CaptionPreview.jsx`, שמציגה את ‎@mehamakor בכיוון הנכון; הטקסט שמועתק לא משתנה. הכיתובים המוכנים של בעל העסק (הפוסט, כרטיס הסטורי וכרטיס הביקורת) נגמרים בשורה "אנחנו מופיעים במהמקור @mehamakor", והחשבון נקרא מ-`frontend/lib/brand-profiles.js` (ספיר, 22/12/2026). כרטיס הסטורי של האדמין, הפוסט של מהמקור עצמו, בלי השורה. השומר: `frontend/__tests__/ShareCaptionsTagMehamakor.test.jsx`.
* `frontend/components/producer/LinkEverywhere.jsx` — "קישור אחד לכל מקום": רשימת סימון של חמישה מקומות לקישור, ובכל שורה "העתקה" ותיבת סימון (localStorage, MEH-4821). השורה החמישית, "האתר שלכם", מעתיקה קוד HTML של תג "מופיעים במהמקור" (`badgeSnippet` ב-`frontend/lib/share-post.js`, התמונה `frontend/public/site-badge.svg`): קישור ישר לעמוד הקנוני עם `from=share&utm_source=badge`, בלי סקריפט, ובעוגן רק התמונה (MEH-2854). הכניסות מהקישורים האלה הן השורה "קישורים ששיתפתם" בכרטיס "מאיפה הגיעו אליכם" בתובנות, `frontend/components/producer/TrafficSourcesCard.jsx` (MEH-4609; עד אז שורה נפרדת, ShareVisitsLine, MEH-3331).
* `frontend/lib/qr.js` · `frontend/components/producer/BusinessQrCard.jsx`
* `frontend/public/robots.txt` — מי חסום ומי לא. ‏ClaudeBot חסום, ‏Claude-User מותר; ‏GPTBot חסום, ‏OAI-SearchBot מותר. הדוח: `docs/audits/2026-11-ai-crawler-access.md`.

**Flags.** אין.

**טסטים**
* `frontend/__tests__/OgUrlPerLocale.test.js`
* `frontend/__tests__/GoogleSeoRulesMeh3638.test.js` · `frontend/__tests__/sitemap.test.js` (`MEH-3638`) — noindex ל-/en, כתובת וטלפון ‎+972 ב-JSON-LD, קידוד ה-sitemap.
* `frontend/app/llms.txt/route.js` · `frontend/lib/llms-txt.js` · `frontend/lib/llms-txt.json` · `frontend/__tests__/LlmsTxtBusinesses.test.js` (`MEH-3953`) — ‏`/llms.txt` נבנה מהקטלוג החי: העמודים הראשיים ושורה לכל בית עסק מאושר (שם, תיאור קצר, עיר, קישור). ההליכה על הקטלוג משותפת עם ה-sitemap ב-`frontend/lib/all-producers.js`.
* `frontend/__tests__/ProducerEventRefsJsonLd.test.js` (`MEH-3953`) — דף בית העסק מצביע ב-JSON-LD על האירועים והחוויות שלו (`event`), באותו `@id` שדף האירוע עצמו פולט. סדנה "בתיאום מראש" לא מופיעה שם (MEH-4467).
* `frontend/__tests__/OgSiteImage.test.js` · `scripts/checks/og-site-image-guard.sh` — כל openGraph עם תמונה, ואין PNG כבד (MEH-3590).
* `frontend/e2e/flows/39-en-locale-direction.spec.ts` · `frontend/e2e/flows/41-not-found-chrome.spec.ts`
* `frontend/e2e/flows/manual/link-crawl.spec.ts`
* `tests/test_link_preview_check.py`
* `frontend/__tests__/FeedPostCanvas.test.jsx` · `frontend/__tests__/LinkEverywhere.test.jsx` · `tests/test_analytics.py` (`TestShareVisits`) — ערכת השיתוף וספירת הכניסות (MEH-3330, MEH-3331).

**מזהי רישום שזה מכסה.** `structured_data`, `share_cards`, `qr_code`, `vanity_link`.
