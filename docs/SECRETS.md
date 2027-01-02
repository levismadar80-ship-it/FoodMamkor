# מפתחות וסודות — איפה כל אחד גר

> **שמות בלבד. אף ערך לא נכתב כאן, ולא בשום מקום אחר בריפו.**
> נכתב 20/11/2026 (MEH-3520), אחרי שמפתח Places הוחלף במפתח מפרויקט Google
> עם חיוב שפג (MEH-3517). המטרה: לכל סוד יש ספק, חשבון, פרויקט ומקום אחד שבו
> הוא מוגדר, ומי שמחליפה אותו יודעת מאיפה לקחת את החדש.

**מה כאן ומה לא (MEH-4234):** כאן ספק, חשבון, פרויקט בקונסול ואיך מחליפים.
באיזה שירות וסביבה כל משתנה מוגדר, למה הוא משמש והאם הוא סוד: רק
[env-registry.toml](./env-registry.toml). עמודת «איפה» למטה היא רמז, והמרשם קובע.

«נבדק» = מישהו פתח את הקונסול של הספק ובדק בתאריך הזה. «לא נבדק» = ידוע רק
מהקוד ומ-`.env.example`, והשורה מחכה לבדיקה.

---

## לפני שמחליפים מפתח (כל ספק)

1. פותחים את הפרויקט או החשבון של המפתח, ובודקים שהוא זה שבטבלה למטה.
2. בגוגל: *Billing* של אותו פרויקט מחובר לחשבון חיוב פעיל, לא trial שנגמר.
3. מחליפים ב-Railway (production ו-staging) או ב-Vercel, לפי העמודה «איפה».
4. אחרי ה-redeploy מריצים את בדיקת הבריאות של אותו שירות (עמודה «בדיקה»).
   אדום → מחזירים את הערך הקודם קודם, ואז חוקרים.
5. מעדכנים את השורה כאן (תאריך, שם המפתח בקונסול).

---

## Google Cloud

חשבון Google של ספיר (בכרום: `authuser=2`). **פרויקט אחד: `mehamakor`**
(מספר 591935721343), מחובר לחשבון החיוב «Mehamkor». נבדק 20/11/2026.

| משתנה | איפה | המפתח בקונסול | הגבלות | בדיקה |
|---|---|---|---|---|
| `GOOGLE_PLACES_API_KEY` | Railway production + staging | «mehamakor server places» (נוצר 20/11/2026) | API: Places API (New) בלבד · אפליקציה: None (השרת קורא, אין Referer) | `GET /api/health/places` → `{"status":"ok"}` |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Vercel | «Maps Platform API Key» | HTTP referrers · 35 APIs. ציבורי מעצם הגדרתו (נשלח לדפדפן) | המפה בעמוד בית עסק נטענת |
| `GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Railway + Vercel | OAuth client «מהמקור» (591935721343-jjrc…) | Web application | כניסה עם Google ב-`/login` |
| `GOOGLE_CLIENT_SECRET` | Railway production + staging (נוסף 24/11/2026) | סוד של אותו client «מהמקור» (Client secrets) | — (צד שרת בלבד) | כניסה עם Google: בלעדיו `POST /api/auth/google/code` עונה 503. החלפה: «Add secret» בקונסול, הדבקה בשתי הסביבות, ורק אז מחיקת הישן (MEH-3690) |

**לא להשתמש:** הפרויקט `project-cddabfa3-9d77-4d7a-862` («My First Project»,
ארגון levismadar80-org) יושב על חשבון חיוב trial שנגמר. כל מפתח ממנו מחזיר 403
מ-Places. מפתח השרת שנוצר שם נמחק ב-20/11; עדיין יש בו «Maps Platform API Key»
שאף אחד לא משתמש בו (מועמד למחיקה, באישור ספיר). בחשבון `authuser=0` יש עוד
שישה פרויקטים לא קשורים, גם הם על trial.

---

## שאר הספקים

| משתנה | ספק | איפה | חשבון / פרויקט | מצב |
|---|---|---|---|---|
| `JWT_SECRET_KEY` (או `SECRET_KEY`) | — (נוצר מקומית) | Railway | — | חובה ב-production, אחרת השרת לא עולה (`config.py`). לא נבדק מתי הוחלף לאחרונה |
| `EDGE_PROXY_SECRET` | — (נוצר מקומית) | Railway + Vercel, אותו ערך בשניהם | — | לא נבדק |
| `DATABASE_URL` | Railway Postgres | Railway (מוזרק) | פרויקט Railway `67ecffa1…` | מנוהל ע"י Railway |
| `MIGRATION_DATABASE_URL`, `DATABASE_URL_PRODUCTION`, `DATABASE_URL_STAGING` | Railway Postgres | Railway api (`_PRODUCTION` ב-production, `_STAGING` ב-staging); `MIGRATION_DATABASE_URL` מקומי | אותו פרויקט | `DATABASE_URL_PRODUCTION` אסור בסשן של Claude (security.md) |
| `ANTHROPIC_API_KEY` | Anthropic | Railway | `/api/health/ai` (MEH-3724) | חסר → AI במצב fail-open (CLAUDE.md); לקוח שלא נבנה או לא עונה → 503 ב-`/api/health/ai` + Sentry |
| `RESEND_API_KEY` | Resend | Railway, נפרד ל-staging (MEH-3405) | לא נבדק; בדיקה: `/api/health/email` (MEH-4132) | מפתח שפג או בוטל → 503 ב-`/api/health/email` + Sentry |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ID` | Meta (WhatsApp Cloud API) | Railway, staging על מספר בדיקות נפרד (MEH-3405) | לא נבדק; בדיקה: `/api/health/whatsapp` (MEH-4132) | טוקן שפג או בוטל → 503 ב-`/api/health/whatsapp` + Sentry |
| `LEADS_SYNC_TOKEN` | — (נוצר מקומית) | Railway, ערך נפרד ל-staging; ב-production אותו ערך גם ב-Script properties של ה-Apps Script בגיליון הלידים | — | ריק → `/internal/leads-sync` עונה 404 והגיליון מפסיק להתעדכן (MEH-4310) |
| `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY` | — (נוצר מקומית, Web Push) | Railway, נפרד ל-staging (MEH-3405) | — | |
| `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_CLOUD_NAME` | Cloudinary | Railway | לא נבדק | |
| `R2_ACCOUNT_ID`, `R2_IMAGES_ACCESS_KEY_ID`, `R2_IMAGES_SECRET_ACCESS_KEY`, `R2_IMAGES_BUCKET` | Cloudflare R2 (token מוגבל לדלי `mehamakor-images`, Object Read & Write) | Railway, אותו דלי ל-staging ול-production (MEH-4190) | לא נבדק | חסר → אין עותק ב-R2, תמונות העסקים נשארות ב-Cloudinary, והעלאת תמונת פרופיל או תמונה לביקורת נכשלת (MEH-4837) |
| `BACKEND_SENTRY_DSN`, `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Sentry | Railway + Vercel | לא נבדק | DSN אינו סוד במלוא מובן המילה, אבל לא מפרסמים |
| `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile | Railway production (הסוד) + Vercel (ציבורי), לא ב-staging | חשבון Cloudflare של ספיר | לא הוגדרו עדיין (23/12). הסוד נכנס אחרון ויוצא ראשון (MEH-4467) |
| `NEXT_PUBLIC_POSTHOG_KEY` | PostHog | Vercel | לא נבדק | ציבורי (נשלח לדפדפן) |
| `NEXT_PUBLIC_CLARITY_PROJECT_ID` | Microsoft Clarity | Vercel | לא נבדק | ציבורי |
| `APPLE_CLIENT_ID`, `NEXT_PUBLIC_APPLE_CLIENT_ID` | Apple | Railway + Vercel | לא נבדק | |
| `ADMIN_PASSWORD`, `SMOKE_ADMIN_PASSWORD` | — | `ADMIN_PASSWORD`: Railway api production + staging; `SMOKE_ADMIN_PASSWORD`: GitHub secret | — | |
| `DEMO_OWNER_PASSWORD`, `DEMO_CONSUMER_PASSWORD`, `DEMO_ADMIN_PASSWORD` | — | Railway staging + סביבת הסשן | — | חשבונות QA של staging בלבד (testing.md) |
| `OTP_TEST_CODE` | — | Railway staging | — | staging בלבד |
| `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY`, `R2_BACKUP_BUCKET` (השמות הישנים `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` נקראים כגיבוי עד סוף שינוי השם), `R2_ENDPOINT`, `R2_ACCOUNT_ID` | Cloudflare R2 | backup-cron production (ונמצאים גם על api, ראו ENVIRONMENT.md ממצא 2) | חשבון Cloudflare של ספיר, דלי `mehamakor-backups` | מפתח **הגיבוי** בלבד. תמונות משתמשות ב-`R2_IMAGES_*` (MEH-4234). בדיקה: ריצת backup-cron מתוזמנת עם check-in ב-Sentry |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Vercel | GitHub secrets + סביבת הסשן + Railway staging (השרת, MEH-4758; הוגדר 26/12) | פרויקט Vercel | לא לכתוב לקובץ, ללוג או ל-PR. גם עוגיית `_vercel_jwt` מכילה את הסוד עצמו; הקלטות ודוחות Playwright ב-CI מנוקים ממנו לפני העלאה, חוץ מצילומי מסך ווידאו (`frontend/e2e/_redact-reporter.ts`, MEH-3607) |

---

## סביבת השרשורים וכלים חיצוניים (MEH-4821, Sapir 01/01/2027)

- כל תוכנה שרצה בשרשור יכולה לקרוא את משתני הסביבה, וגם `env -i` לא מסתיר
  אותם: תוכנה שהופעלה ככה עדיין קראה אותם מתהליכים אחרים דרך `/proc`
  (נמדד 01/01/2027). לכן מפתח שלא צריך שם לא נשמר שם. מפתח שנשלח בכותרת של
  בקשה נשמר ב-Network secrets של הסביבה ולא כמשתנה.
- תוכנה כזאת מגיעה גם לקבצים של השרשור: תיקיית הקבצים של הפרויקט ותמליל השיחה.
- כלי שלא נמצא ב-lockfile ולא בסקריפט בריפו רץ רק ב-`outside-tool.yml` (הרצה ידנית ב-GitHub), לא
  בשרשור ולא במחשב של ספיר.

---

## מה עוד לא נבדק

כל שורה עם «לא נבדק» בעמודת החשבון. הבדיקה לכל אחת: לפתוח את הקונסול של
הספק, לרשום איזה חשבון ואיזה פרויקט, ומתי המפתח נוצר. Claude יכולה לנווט
בכרום ולקרוא את הקונסול, אבל לא מעתיקה ולא כותבת ערכים: את ההעתקה וההדבקה
עושה ספיר.
