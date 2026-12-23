# צ'קליסט גרסה — לפני כל `staging → main`

> **מי מריצה:** ה-thread שפותח את ה-PR של `staging → main`. הוא מסמן כל שורה ב-PR
> ומצרף לה ראיה (לינק לריצה, צילום, פלט). שורה בלי ראיה נשארת `[ ]` ומקבלת הסבר (כלל 33).
> **ספיר לא בודקת כלום (החלטה שלה, 14/11/2026, MEH-3151).** אין כאן שורה שהמבצע שלה הוא היא. כל שורה רצה ע"י ה-thread, ה-CI, connector, או Claude ב-Chrome במחשב שלה. מה שאף כלי לא יכול להוכיח נרשם ב-PR הגרסה תחת «סיכון שנותר — לא נבדק», ולא נשלח אליה. הצעדים המדויקים לכל שורה בסעיף ד׳: [release/manual-checklist.md](./release/manual-checklist.md). (עד 14/11 סעיף ד׳ היה «טלפון אמיתי (ספיר)»; טבלת ההחלפה: MEH-3151.)
> **נולד ב-07/11/2026 (MEH-2796).** הוא מחליף את `docs/MANUAL_TESTING.md`
> ([ארכיון](./archive/MANUAL_TESTING-until-2026-11-07.md)) ואת הסעיף «Sanity checks before
> promoting» שהיה ב-[DEPLOYMENT.md](./DEPLOYMENT.md).

> **פתיחת הגרסה (MEH-4762, 21/12):** `python scripts/release/release.py prepare` פותח את ה-PR של `staging → main` כטיוטה, עם מספר הגרסה, רשימת השינויים לפי סוג, ונקודת החזרה (ה-deployments של production ב-Vercel וב-Railway לפני הגרסה). אחרי שספיר ממזגת: `python scripts/release/release.py finish <PR number>` מוסיף tag, מפרסם GitHub Release עם אותן הערות, ופותח את ה-back-merge. המיזוג ל-main נשאר שלה.

## איך הקובץ הזה נשאר קצר

- **התנהגות חדשה מקבלת טסט אוטומטי, לא שורה כאן** (workflow.md כלל 10).
- שורה נכנסת לכאן רק אם טסט ב-CI לא יכול לבדוק אותה. גם אז המבצע הוא ה-thread (סימולציית WebKit,
  connector, Claude ב-Chrome), לעולם לא ספיר. מה שגם הם לא יכולים להוכיח הולך ל«סיכון שנותר» בסעיף ד׳.
- התקרה היא 30 שורות. כשמגיעים אליה, מוציאים שורה ישנה לפני שמוסיפים חדשה.
- אם בדיקה אוטומטית כבר רצה על הקומיט והסביבה הנכונים, מקשרים פעם אחת לתוצאה של הבדיקה עצמה. אם היא דולגה והכיסוי נדרש לגרסה, משלימים רק את הבדיקה החסרה.
- בדיקת תצורה שכבר אומתה נשענת על הראיה הקודמת כל עוד הסביבה והתצורה הרלוונטית לא השתנו. כשאין ראיה, לא ידוע אם התצורה השתנתה, או שיש תקלה קשורה, מאמתים מחדש.
- בדיקה תקופתית מסתמכת על הריצה האחרונה לפי ה-runbook.

מקורות לגישה: [Google SRE על אוטומציה של שחרורים](https://sre.google/workbook/canarying-releases/), [AWS על אוטומציה ובקרת שינויי תצורה](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel08-bp05.html), [Microsoft על בדיקות בריאות ובדיקות לפי השינוי](https://learn.microsoft.com/en-us/azure/well-architected/operational-excellence/safe-deployments).

---

## א׳ — שערים אוטומטיים (ה-thread)

- [ ] `CI gate` ו-`Deploy gate` ירוקים על ה-head של `staging`
- [ ] ריצת `Playwright E2E` ירוקה על ה-push האחרון ל-`staging` (MEH-2779). בפלט של אותה ריצה מצטטים את פרויקט `mobile` (Pixel 5) ואת `WebKit core — blocking` כשהם נדרשים.
- [ ] «Post-deploy checks» ירוק אחרי פריסת staging. מקשרים ל־Summary של הריצה ובודקים בו את הסביבה, הקומיט ואת מצב אימות הפריסה. תוצאה «Not confirmed» מצריכה אימות לפני שמייחסים את הבדיקות לגרסה.
- [ ] Sentry: אין issues חדשים מפריסת staging מאז שעלתה. תוצאת production מתועדת בסעיף ו׳.
- [ ] תקציב התקלות ([SLO.md](./SLO.md)): `python scripts/release/reliability.py budget --last28 …`, והשורה שהוא מדפיס ב-PR הגרסה. `SPENT` = יוצאים רק תיקוני יציבות, אבטחה וזרימה שבורה, אלא אם ספיר אמרה אחרת
- [ ] תיאור ה-PR מפרט כל שינוי התנהגות שנכנס מאז הגרסה הקודמת
- [ ] אם בגרסה השתנתה החלטה על מה האתר מבטיח או איך הוא מתואר: עברו על [decisions/README.md](./decisions/README.md) «When a decision changes», כולל המקומות שמחוץ לריפו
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
- [ ] `SUPER_ADMIN_EMAIL` ב-Railway production (MEH-2890): אם כבר אומת באותה סביבה, מציינים «אומת בעבר» ומפנים לראיה קיימת כשיש. בודקים שוב לפני מיזוג אם השתנו השירות, חשבון הבעלים, המשתנה או תצורת הפריסה הרלוונטית, אם אין אימות קודם, או אם יש תקלה שמצביעה עליו. מתעדים נוכחות בלבד, בלי הערך.

## ד׳ — מה שה-CI לא רואה (ה-thread, לא ספיר)

ה-CI כולל Chromium (Pixel 5 ו-Desktop) ו-WebKit Core חוסם כשהוא נדרש. ריצת WebKit הלילית הנפרדת היא בדיקה משלימה שאינה חוסמת. בוחרים כאן רק בדיקות שנוגעות לשינוי ואינן מכוסות בתוצאות של סעיפים א׳–ב׳. אם אף תחום לא השתנה, מציינים זאת ב-PR הגרסה.

- [ ] **אייפון (WebKit 390):** משתמשים בראיות מסעיפים א׳–ב׳ לאותם תרחישים. משלימים צילום או בדיקה ידנית ב-staging רק במסכים שהשתנו וטרם כוסו. תרחישים שדורשים יישום או מכשיר אמיתי מתועדים בנפרד.
- [ ] **מיילים ב-staging:** ה-thread נרשם עם כתובת `+` חדשה בתיבת ה-Gmail שה-connector קורא (`<תיבה>+v<גרסה>-<סוג>@gmail.com`) (לקוח, עסק, איפוס, ניוזלטר, אירוע). Resend connector: `delivered`. Gmail connector: המייל בתיבה; הקישור נשלף ונפתח ב-WebKit 390
- [ ] **מסירת מייל ב-production** (אחרי הפריסה, כשהשתנה מסלול שליחה): בודקים הגעה לתיבה ולא לספאם באמצעות כתובת בדיקה. את אימות SPF/DKIM ב-Resend חוזרים לבצע בעקבות שינוי בדומיין, ב-DNS או בספק המייל, כשאין ראיה קודמת תקפה, או בעקבות תקלת מסירה.
- [ ] **תצוגת קישור ב-WhatsApp:** כשהשינוי נוגע לתצוגת קישור, משתמשים בשורת `WhatsApp link preview` מתוך שלב `Production smoke` ב-`post-deploy-checks.yml` על ה-SHA שנפרס. השלב מסומן `continue-on-error`, ולכן בודקים את השורה עצמה. אם לא התקבלה תוצאה והבדיקה נדרשת, מריצים `python scripts/checks/smoke_production.py`. תוצאת SKIP מתועדת ככזו.
- [ ] **קוד OTP ב-WhatsApp:** הממשק מכוסה ב-E2E עם מספר בדיקה. המסירה: ה-thread שולח קוד ב-staging למספר אמיתי שלא ב-`OTP_TEST_NUMBERS`, וקורא את סטטוס המסירה מ-Meta (`OutboundMessage.status` = `delivered`/`read`, ‏`admin_whatsapp.py`)
- [ ] **התחברות Google:** Claude ב-Chrome במחשב של ספיר (קובץ prompt ב-`/mnt/project-files/sapir-tasks/`). כולל הכפתור בתוך החלונית «רוצה לשמור?» בדף בית עסק: אחרי ההתחברות נשארים בדף והעסק שמור (MEH-3661). זו לא בדיקה שלה: היא רק מאשרת את כרטיס החיבור, כמו בכל משימת Chrome. אם המחשב לא זמין, השורה נרשמת «לא נבדק» ולא נשלחת אליה
- [ ] **הכתובות הנפרדות (MEH-4467):** רק אחרי שנוספו ב-Cloudflare וב-Vercel. ה-thread מריץ `curl -sI https://business.mehamakor.co.il/` ומצפה ל-307 אל `/join`, ו-`curl -sI https://admin.mehamakor.co.il/` ומצפה ל-307 אל `/admin`.
- [ ] **יומן ההזמנות (MEH-3962):** אחרי ה-deploy ל-main, ה-thread יוצר קישור בעסק בדיקה, מוסיף אותו ל-Google Calendar ב-«מכתובת URL» בחשבון בדיקה, ומחכה שהזמנת בדיקה תופיע (Google מושך כל כמה שעות; staging לא נגיש ל-Google בגלל ה-Deployment Protection). אחר כך «הפסקת הקישור»
- [ ] **תמונת HEIC בביקורת (MEH-3034):** ה-thread מעלה ב-staging תמונת HEIC מאייפון עם מיקום ב-`/upload/review-photo`, מוריד את ה-JPEG ש-Cloudinary מגיש ובודק ב-`exiftool` שאין בו GPS ו-EXIF. רק כשהאזור השתנה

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

בפרודקשן יש בתי עסק אמיתיים (מ-20/11). לא כותבים שם שום דבר ולא נוגעים בנתונים שלהם. חריג אחד: הזמנת הבדיקה מ«סיון» (השורה האחרונה כאן).

- [ ] Railway ו-Vercel של production רצים על ה-SHA של הגרסה, וה-alembic head שלהם הוא של הגרסה
- [ ] smoke לקריאה בלבד: דפי ציבור מרכזיים ונקודות ה-API החדשות עונים (ללא התחברות: 200, או 401 במקום שדורש התחברות)
- [ ] אם הגרסה שינתה את רשימת הכלים של שרת ה-MCP או תיאור של כלי: מעלים את הגרסה ב-`docs/mcp/server.json`, בכרטיס השרת ובתשובת `initialize` (טסט מחזיק אותן שוות) ומפרסמים אותה ברישום (Remote Control במחשב של ספיר, המפתח לא יוצא ממנו), אחרת המדריכים מציגים את הרשימה הישנה ([API_VERSIONING.md](./API_VERSIONING.md), MEH-4552)
- [ ] 30 דקות אחרי ה-deploy: אין issue חדש ב-Sentry ואין שגיאות runtime חדשות ב-Vercel. אם יש תקלה, מודיעים לספיר מיד ומכינים חזרה לעוגן הקודם ([release/ROLLBACK.md](./release/ROLLBACK.md))
- [ ] 30 עד 60 דקות אחרי ה-deploy: שגיאות ומהירות מול הגרסה הקודמת, `python scripts/release/reliability.py after …` ([SLO.md](./SLO.md)). השורה שהוא מדפיס נכנסת ל-PR הגרסה. `ROLL BACK` = מודיעים לספיר מיד עם המספרים
- [ ] הזמנת בדיקה אמיתית מ«סיון», עסק הבדיקה המוסתר (ספיר 23/12/2026, refs MEH-4467): חשבון אדמין שאינו הבעלים של «סיון» מזמין, הבעלים מאשר, ההזמנה מתבטלת. בודקים שהמייל והוואטסאפ הגיעו לשני הצדדים ושהם מובנים. כשהקוד של ההזמנות השתנה, עוברים גם על דחייה, על הצעת שעה אחרת ועל בקשה שלא נענתה בזמן. טסט ב-CI לא רואה הודעה שהגיעה באמת
