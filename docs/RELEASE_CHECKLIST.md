# צ'קליסט גרסה — לפני כל `staging → main`

> **מי מריצה:** ה-thread שפותח את ה-PR של `staging → main`. הוא מסמן כל שורה ב-PR
> ומצרף לה ראיה (לינק לריצה, צילום, פלט). שורה בלי ראיה נשארת `[ ]` ומקבלת הסבר (כלל 33).
> **ספיר לא בודקת כלום (החלטה שלה, 14/11/2026, MEH-3151).** אין כאן שורה שהמבצע שלה הוא היא. כל שורה רצה ע"י ה-thread, ה-CI, connector, או Claude ב-Chrome במחשב שלה. מה שאף כלי לא יכול להוכיח נרשם ב-PR הגרסה תחת «סיכון שנותר — לא נבדק», ולא נשלח אליה. הצעדים המדויקים לכל שורה בסעיף ד׳: [release/manual-checklist.md](./release/manual-checklist.md). (עד 14/11 סעיף ד׳ היה «טלפון אמיתי (ספיר)»; טבלת ההחלפה: MEH-3151.)
> **נולד ב-07/11/2026 (MEH-2796).** הוא מחליף את `docs/MANUAL_TESTING.md`
> ([ארכיון](./archive/MANUAL_TESTING-until-2026-11-07.md)) ואת הסעיף «Sanity checks before
> promoting» שהיה ב-[DEPLOYMENT.md](./DEPLOYMENT.md).

## איך הקובץ הזה נשאר קצר

- **התנהגות חדשה מקבלת טסט אוטומטי, לא שורה כאן** (workflow.md כלל 10).
- שורה נכנסת לכאן רק אם טסט ב-CI לא יכול לבדוק אותה. גם אז המבצע הוא ה-thread (סימולציית WebKit,
  connector, Claude ב-Chrome), לעולם לא ספיר. מה שגם הם לא יכולים להוכיח הולך ל«סיכון שנותר» בסעיף ד׳.
- התקרה היא 30 שורות. כשמגיעים אליה, מוציאים שורה ישנה לפני שמוסיפים חדשה.
- שורה שהפכה לטסט אוטומטי נמחקת מכאן באותו PR.

---

## א׳ — שערים אוטומטיים (ה-thread)

- [ ] `CI gate` ו-`Deploy gate` ירוקים על ה-head של `staging`
- [ ] ריצת `Playwright E2E` ירוקה על ה-push האחרון ל-`staging` (היא רצה תמיד על staging, MEH-2779)
- [ ] «Post-deploy checks» (`post-deploy-checks.yml`) ירוק אחרי ה-deploy האחרון של staging. ‏`staging-smoke` לא רץ מאז 05/2026 (MEH-2846)
- [ ] Sentry: אין issues חדשים מה-deploy של staging
- [ ] תיאור ה-PR מפרט כל שינוי התנהגות שנכנס מאז הגרסה הקודמת
- [ ] «מה חדש» לבתי עסק: רשומה לגרסה הזו ב-`frontend/lib/whats-new.js`, בנוסח שספיר אישרה, או `items: 0` כשאין שינוי שבית עסק מרגיש ([release/whats-new.md](./release/whats-new.md)). `whats-new-release-guard.sh` חוסם PR ל-main בלעדיה

## ב׳ — סיבוב על staging (ה-thread, Playwright ב-375 וב-1440)

- [ ] דף הבית נטען, וה-hero מוצג
- [ ] המפה מציגה בתי עסק
- [ ] כפתור WhatsApp בדף בית עסק נפתח עם הטקסט הנכון
- [ ] הצ'אט עונה על שאלת בדיקה
- [ ] אין שגיאות בקונסולה בדפים האלה
- [ ] **סבב קבוע על הזרימות הקריטיות, בכל גרסה, גם כשלא השתנו** (ספיר 02/12, MEH-4183): הרשמה והתחברות, חיפוש ודף בית עסק, הצטרפות בית עסק עד אישור המנהלת והופעה במפה, הזמנה, ימי משלוח, קישורי הפנייה לבתי עסק. ה-thread מריץ על staging, ב-WebKit 390 עם ה-headers של testing.md, את חבילת ה-golden ואת `frontend/e2e/flows/30-login-journey-c.spec.ts`, `frontend/e2e/flows/17-producers-search.spec.ts`, `frontend/e2e/flows/29-register-journey-a.spec.ts`, `frontend/e2e/flows/19-publish-approve-visible.spec.ts`, `frontend/e2e/flows/57-order-journey.spec.ts`, `frontend/e2e/flows/27-delivery-day-discoverability.spec.ts` ו-`frontend/e2e/flows/61-outreach-links.spec.ts`, ומצטט ב-PR הגרסה את שורת התוצאה של כל אחד. זרימה אדומה חוסמת את הגרסה
- [ ] **כל פיצ'ר שנכנס בגרסה** (רשימה מה-PRs שבתיאור ה-PR): ה-thread מבצע את הפעולה עצמה בחשבון הדמו המתאים (בעלת עסק / לקוחה / מנהלת), מוודא שהיא נשמרה (רענון) ושהיא מופיעה בעמוד הציבורי, ומצלם ב-390 WebKit וב-1280 Chromium. שורה לכל פיצ'ר בטבלה ב-PR הגרסה (ספיר 20/11, MEH-3494)
- [ ] **פיצ'רי AI שבגרסה** עונים תשובה אמיתית מהמודל, ולא את תשובת הגיבוי שמופיעה כשאין `ANTHROPIC_API_KEY` (AI fail-open)
- [ ] [release/verified-features.md](./release/verified-features.md): שורה לכל פיצ'ר בגרסה, עם תוצאת staging, ואחרי ו׳ גם תוצאת prod. כל שורה שנשארה «—» מגרסה קודמת נבדקת עכשיו, או שכתוב בה למה לא

## ג׳ — דגלים ומשתני סביבה (ה-thread, טבלה ב-PR)

- [ ] לכל פיצ'ר שנכנס מאז הגרסה הקודמת ותלוי בדגל, במשתנה סביבה או בתבנית Meta: המצב הרצוי בפרודקשן (דולק/כבוי) מול המצב בפועל. דוגמאות נכון ל-07/11: `RESCUE_BAGS_ENABLED` + `NEXT_PUBLIC_RESCUE_BAGS_ENABLED` + `RESCUE_BAGS_CITIES`, `RESCUE_DIGEST_ENABLED` + תבנית `rescue_codes_digest_v1`, `WATCHDOG_ENABLED`, תבנית `admin_business_pending_v1` (התראת וואטסאפ למנהלת על עסק שמחכה לאישור, MEH-3147 — עד ש-Meta מאשרת רק המייל מגיע)
- [ ] משתנה סביבה חדש בפרודקשן? רק אחרי אישור של ספיר (כלל רגרסיה 8)
- [ ] `SUPER_ADMIN_EMAIL` מוגדר ב-Railway **production** לפני המיזוג ל-main. בלעדיו הבקאנד לא עולה (MEH-2890). הערך: האימייל של חשבון הבעלים בדיוק כפי שהוא מופיע ב-`/admin/users`. ה-thread בודק שהמשתנה קיים דרך Railway connector (`list-variables`, שם בלבד, בלי להדפיס ערך)

## ד׳ — מה שה-CI לא רואה (ה-thread, לא ספיר)

ה-CI החוסם מריץ Chromium בלבד (Pixel 5 באמולציה + Desktop). WebKit (מנוע Safari, iPhone 13) רץ כל לילה ולא חוסם (`e2e.yml` → `e2e-webkit`). השורות כאן משלימות את זה. ה-thread בוחר **רק את השורות שהאזור שלהן השתנה בגרסה**; אם אף אזור לא השתנה, PR הגרסה אומר את זה.

- [ ] **אייפון (WebKit 390):** חבילת ה-golden ו-`webkit-iphone13` (‏`PW_WEBKIT=1`) על staging עם ה-headers של testing.md; צילומי לוח בקרה, דף בית עסק ומפה שה-thread קרא. ריצת ה-WebKit הלילית האחרונה מצוטטת
- [ ] **אנדרואיד:** פרויקט `mobile` (Pixel 5) ירוק בריצת ה-E2E של staging (כבר בסעיף א׳; מצטטים את השורה)
- [ ] **מיילים ב-staging:** ה-thread נרשם עם כתובת `+` חדשה בתיבת ה-Gmail שה-connector קורא (`<תיבה>+v<גרסה>-<סוג>@gmail.com`) (לקוח, עסק, איפוס, ניוזלטר, אירוע). Resend connector: `delivered`. Gmail connector: המייל בתיבה; הקישור נשלף ונפתח ב-WebKit 390
- [ ] **ספאם ב-production** (אחרי ה-deploy ל-main): איפוס סיסמה + ניוזלטר לכתובת `+` חדשה באותה תיבה. ב-Gmail connector ה-`labelIds` כולל `INBOX` ולא `SPAM`; Resend `get-domain` מראה SPF/DKIM מאומתים
- [ ] **תצוגת קישור ב-WhatsApp:** ה-thread מריץ `python scripts/checks/smoke_production.py` אחרי ה-deploy ל-main ומצטט את שורות `WhatsApp link preview`. (ב-«Post-deploy checks» היא רצה רק כשה-push נגע ב-frontend/backend, ועם `continue-on-error` — לכן ירוק של ה-workflow לא מספיק; קוראים את השורה.) דף בית עסק: SKIP עד שיש עסק ב-production
- [ ] **קוד OTP ב-WhatsApp:** הממשק מכוסה ב-E2E עם מספר בדיקה. המסירה: ה-thread שולח קוד ב-staging למספר אמיתי שלא ב-`OTP_TEST_NUMBERS`, וקורא את סטטוס המסירה מ-Meta (`OutboundMessage.status` = `delivered`/`read`, ‏`admin_whatsapp.py`)
- [ ] **התחברות Google:** Claude ב-Chrome במחשב של ספיר (קובץ prompt ב-`/mnt/project-files/sapir-tasks/`). כולל הכפתור בתוך החלונית «רוצה לשמור?» בדף בית עסק: אחרי ההתחברות נשארים בדף והעסק שמור (MEH-3661). זו לא בדיקה שלה: היא רק מאשרת את כרטיס החיבור, כמו בכל משימת Chrome. אם המחשב לא זמין, השורה נרשמת «לא נבדק» ולא נשלחת אליה
- [ ] **יומן ההזמנות (MEH-3962):** אחרי ה-deploy ל-main, ה-thread יוצר קישור בעסק בדיקה, מוסיף אותו ל-Google Calendar ב-«מכתובת URL» בחשבון בדיקה, ומחכה שהזמנת בדיקה תופיע (Google מושך כל כמה שעות; staging לא נגיש ל-Google בגלל ה-Deployment Protection). אחר כך «הפסקת הקישור»
- [ ] **תמונת HEIC בביקורת (MEH-3034):** ה-thread מעלה ב-staging תמונת HEIC מאייפון עם מיקום ב-`/upload/review-photo`, מוריד את ה-JPEG ש-Cloudinary מגיש ובודק ב-`exiftool` שאין בו GPS ו-EXIF. רק כשהאזור השתנה
- [ ] **Sentry:** ה-thread דרך Sentry connector — אין issue חדש ב-environment של הגרסה מאז ה-deploy

**סיכון שנותר — לא נבדק בשום כלי** (נכתב ב-PR הגרסה כ«לא נבדק», ולא חוסם):

- מקלדת iOS אמיתית והסרגל התחתון (MEH-2652). הלוגיקה מכוסה ב-`IosViewportPin.test.jsx`; המקלדת עצמה לא קיימת בשום סימולציה בלי Xcode. ראיה ממכשיר אמיתי: אירוע `ios_viewport_drift` ב-PostHog (MEH-3889)
- «מרגיש חלק» באנימציה ובגלילה במכשיר אמיתי. המדד האוטומטי: Lighthouse ב-«Post-deploy checks»
- הוספת יומן ההזמנות באנדרואיד (MEH-3962): באפליקציית Google Calendar אין הוספה מכתובת URL, אז הכפתור פותח את Google Calendar בדפדפן; אחרי ההוספה היומן מסתנכרן לאפליקציה. אין סימולציה לזה
- חלון השיתוף של iOS/Android עצמו. הקריאה ל-`navigator.share` מכוסה ב-`share.spec.ts`
- התחברות Apple: קוד ה-2FA נשלח למכשיר Apple. רלוונטי רק אם `NEXT_PUBLIC_APPLE_CLIENT_ID` מוגדר (ה-thread בודק ב-Vercel connector)
- תצוגת המייל באפליקציית Gmail עצמה. ה-HTML מצולם ב-WebKit במקום
- ציור של Safari באייפון בחזרה (Back): הרצועה מאחורי הסרגל העליון לא צוירה 2–5 פריימים (MEH-4161), ובהקלטה של 06/12 כל הסרגל לא צויר כ-9 פריימים במעבר עמוד. MEH-4059 הסיר את ה-transform מה-header ואת כל המצב שתלוי בגלילה (הרצועה קרם תמיד); לא נבדק עדיין באייפון אמיתי. זו בעיית compositing של iOS, והסגנון המחושב נשאר נכון, לכן טסט DOM ירוק גם כשהבאג קיים, ולא ידוע ש-WebKit על Linux (ה-compositor שלו שונה מזה של iOS) משחזר אותה. ראיה: הקלטת מסך מאייפון של המסלול רשימה → כרטיס → Back, שה-thread מנתח פריים-פריים (בהירות שורות 56–64). ההקלטה מגיעה רק כשספיר שולחת אותה ביוזמתה

## ה׳ — לא בכל גרסה (runbooks)

- בדיקת עומס, כשאחד התנאים שלה מתקיים: [runbooks/load-testing.md](./runbooks/load-testing.md)
- תרגיל שחזור גיבוי: אוטומטי, `backup-restore-verify.yml` שבועי (MEH-1517). ה-thread מצטט את הריצה האחרונה. [runbooks/dr-drill.md](./runbooks/dr-drill.md) רק אם היא אדומה
- שאר ה-runbooks: [runbooks/](./runbooks/)

## ו׳ — אחרי ה-deploy ל-main (ה-thread, קריאה בלבד)

בפרודקשן יש בתי עסק אמיתיים (מ-20/11). לא כותבים שם שום דבר ולא נוגעים בנתונים שלהם.

- [ ] Railway ו-Vercel של production רצים על ה-SHA של הגרסה, וה-alembic head שלהם הוא של הגרסה
- [ ] smoke לקריאה בלבד: דפי ציבור מרכזיים ונקודות ה-API החדשות עונים (ללא התחברות: 200, או 401 במקום שדורש התחברות)
- [ ] אם הגרסה שינתה את רשימת הכלים של שרת ה-MCP או תיאור של כלי: מעלים את הגרסה ב-`docs/mcp/server.json`, בכרטיס השרת ובתשובת `initialize` (טסט מחזיק אותן שוות) ומפרסמים אותה ברישום (Remote Control במחשב של ספיר, המפתח לא יוצא ממנו), אחרת המדריכים מציגים את הרשימה הישנה ([API_VERSIONING.md](./API_VERSIONING.md), MEH-4552)
- [ ] 30 דקות אחרי ה-deploy: אין issue חדש ב-Sentry ואין שגיאות runtime חדשות ב-Vercel. אם יש תקלה, חוזרים לעוגן הקודם ([release/ROLLBACK.md](./release/ROLLBACK.md))
