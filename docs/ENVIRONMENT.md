# מפת משתני הסביבה — כל משתנה שהקוד קורא

כל שורה היא משתנה סביבה אחד שהקוד קורא: בשרת (שדה ב-`Settings` או קריאה ישירה) ובאתר (`process.env`). הטבלאות **נוצרות מהקוד** (MEH-3598) ולא נכתבות ביד: `tests/test_meh3598_env_map.py` סורק את הקוד ונכשל כשהקוד והמפה לא תואמים.

**כשמוסיפים משתנה חדש:** הטסט יאדים. מחדשים את המפה בפקודה שבראש הטסט, קוראים את השורה החדשה, ו**רושמים את המשתנה לספיר לפני ה-merge** (כלל רגרסיה 8 ב-`.claude/rules/workflow.md`): משתנה שלא הוגדר ב-Railway או ב-Vercel לא קיים בסביבה, גם אם הקוד קורא אותו.

מה המפה לא אומרת: איזה ערך מוגדר בכל סביבה. **בשביל מה כל משתנה, למי הוא שייך, האם הוא סוד ואיפה הוא מוגדר** נמצא במרשם [env-registry.toml](./env-registry.toml) (MEH-4234, למטה). איך מחליפים מפתח של ספק: [SECRETS.md](./SECRETS.md). העמודה «ברירת מחדל» אומרת רק אם יש אחת בקוד, לעולם לא מה היא, כך שהמסמך לא יכול להכיל סוד.

מה הסורק לא רואה: שם משתנה שנבנה בזמן ריצה (`process.env[x]`, `os.getenv(name)`) כשהשם לא שמור בקבוע ששמו מכיל ENV, פירוק (`const { X } = process.env`), שדה ב-`Settings` עם alias, קריאות בסקריפטי shell, ב-`.mjs` מחוץ ל-`frontend/` וב-Dockerfile, `'X' in os.environ`, `from os import environ as E`, `os.environ.get(key=...)` ו-dict של שמות. מאז MEH-4234 הוא כן רואה helper (`_int_env("DB_POOL_SIZE")`), רשימת שמות (`REQUIRED_ENV_VARS`), את `scripts/`, ‏`backend/scripts/` ו-`.github/scripts/`, ואת `secrets.*` / `vars.*` ב-workflows. נכון ל-03/12/2026 אין בקוד שרץ קריאה דינמית שהסורק לא פתר.

## מרשם: בשביל מה כל משתנה ואיפה הוא מוגדר (MEH-4234)

[`env-registry.toml`](./env-registry.toml) מחזיק שורה לכל משתנה: `owner` (השירות שקורא אותו), `integration`, `secret`, `status`, `set_in`, `purpose`. שמות בלבד.

* `owner`: ‏`api` (שירות FoodMamkor ב-Railway) · `worker` (outbox-worker) · `backup-cron` · `site` (Next ב-Vercel) · `ci` (GitHub Actions) · `ops` (סקריפט שמריצים ביד) · `platform` (מוזרק על ידי Railway / Vercel / GitHub / Next).
* `status`: ‏`active` (קוד קורא אותו) · `dead` (מוגדר בפלטפורמה ושום קוד לא קורא, מחכה להסרה) · `planned` (שם שנקבע, הקוד עוד לא במיזוג).
* `set_in`: צילום מצב מתאריך `snapshot`, לא מצב חי. ‏GitHub secrets לא ניתנים לקריאה מהסשן, ולכן `github:secret` = «workflow קורא אותו».

`tests/test_meh4234_env_registry.py` נכשל כשקוד קורא משתנה בלי שורה, כששורה `active` בלי קורא, כש-`dead`/`planned` נקרא, וכש-`NEXT_PUBLIC_*` מסומן סוד (Next מטמיע אותו בדפדפן).

**רענון `set_in`** (אחרי כל שינוי בפלטפורמה, או פעם בחודש): Railway MCP ‏`list-variables` לכל שירות × סביבה (מחזיר שמות בלבד), Vercel MCP ‏`filter_project_envs` (קוראים רק `key` ו-`target`; משתנה `plain` חוזר עם ערך, ולעולם לא מעבירים `decrypt`), ו-`grep secrets\.` ב-workflows. מעדכנים את `snapshot`.

מה המרשם לא בודק: ש-`set_in` נכון היום, ושמשתנה לא מוגדר על שירות שלא קורא אותו (ממצא 5 בטבלה נמצא ביד). `dead` ו-`planned` לא פגים מעצמם.

## שמות: הכלל למשתנה חדש (MEH-4234)

1. **`<ספק>_<שימוש>_<פרט>`**, באותיות גדולות: ‏`R2_BACKUP_ACCESS_KEY_ID`, ‏`R2_IMAGES_BUCKET`. השימוש נכנס לשם ברגע שיש לאותו ספק יותר משימוש אחד.
2. **מפתח אחד לכל שימוש.** לא משתפים credential בין שני שירותים (גיבוי ותמונות), גם כשאותו ספק. כך דליפה או החלפה של אחד לא נוגעות בשני.
3. **סיומות קבועות:** ‏`_URL` כתובת · `_API_KEY` / `_SECRET` / `_SECRET_ACCESS_KEY` / `_TOKEN` / `_PASSWORD` סוד (חריג: `CLOUDINARY_API_KEY`, שהספק עצמו מגדיר כמזהה) · `_ACCESS_KEY_ID` / `_CLIENT_ID` / `_ID` מזהה לא סודי · `_ENABLED` דגל.
4. **`NEXT_PUBLIC_` רק למה שמותר שיגיע לדפדפן.** אף פעם לא סוד.
5. **שם של ספק נשאר כמו שהספק קורא לו** (`RESEND_API_KEY`, ‏`SENTRY_DSN`), ולא ממציאים קידומת פנימית מעליו.
6. **לא משנים שם קיים בשביל הסדר.** שינוי שם עולה פריסה ומסיר משתנה חי; עושים אותו רק כשהשם מטעה ויכול לגרום נזק (R2, למטה).
7. **שינוי שם תמיד בשלושה צעדים (expand, migrate, contract):** (א) כל קורא של השם (קוד, סקריפטים, runbook) קורא את החדש ונופל לישן, ומדפיס איזה **שם** נמצא; פריסה. (ב) מוסיפים את החדש בפלטפורמה עם אותו ערך ומאמתים מהלוג שהשם החדש הוא זה שנקרא. (ג) רק אחרי שהקוד בלי fallback רץ פעם אחת וחלון ה-rollback עבר: מוחקים את הישן. מחיקה ב-production רק באישור ספיר.
8. **שירות חדש לא מעתיק את כל המשתנים.** מוסיפים רק את מה שהשירות קורא לפי המרשם, וכל ערך משותף נכתב כהפניה (`${{FoodMamkor.NAME}}`) ולא כעותק, כך שהחלפת מפתח מגיעה לכולם ומחיקה בשירות אחד לא נשכחת בשני. כך נוצרו ממצאים 2, 3 ו-5.

**שינוי השם של R2 לגיבוי, בפירוט** (ממצא 1): (א) **נעשה ב-MEH-4234, PR שני:** PR אחד משנה את `scripts/backup_production_db.py`, ‏`scripts/restore_from_backup.py` ואת ה-runbook ב-`docs/DEPLOYMENT.md` ביחד. ה-fallback יושב בתוך בדיקת `REQUIRED_ENV_VARS` (שיוצאת עם קוד 3 כשחסר משתנה), והסקריפט רושם בלוג `Env R2_BACKUP_ACCESS_KEY_ID read from R2_BACKUP_ACCESS_KEY_ID` או `Env R2_BACKUP_ACCESS_KEY_ID read from R2_ACCESS_KEY_ID (legacy name)`. (ב) מוסיפים `R2_BACKUP_ACCESS_KEY_ID`, ‏`R2_BACKUP_SECRET_ACCESS_KEY`, ‏`R2_BACKUP_BUCKET` ב-backup-cron production, מוודאים שהשירות נפרס מחדש, ומחכים לריצה מתוזמנת אחת: check-in ירוק ב-Sentry, אובייקט חדש בדלי, ובלוג השם החדש. (ג) PR שמסיר את ה-fallback, ריצה מתוזמנת נוספת, ורק אז מחיקת השמות הישנים.

## ממצאים, 03/12/2026 (מהמלאי של Railway, Vercel ו-workflows)

| # | מה | איפה | מה עושים |
|---|---|---|---|
| 1 | `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET_NAME` הם של **הגיבוי**, אבל השם לא אומר את זה | backup-cron production | שינוי שם ל-`R2_BACKUP_*` בשלושה צעדים (כלל 7). `R2_ACCOUNT_ID` ו-`R2_ENDPOINT` משותפים לחשבון ונשארים |
| 2 | מפתחות הגיבוי יושבים גם על שירות ה-API, שלא קורא אותם | api production: `R2_ACCESS_KEY_ID`, ‏`R2_SECRET_ACCESS_KEY`, ‏`R2_BUCKET_NAME`; api staging ו-worker staging: `R2_BUCKET_NAME` | להסיר את השלושה מה-API ומה-worker. `R2_ACCOUNT_ID` ו-`R2_ENDPOINT` נשארים על ה-API אם קוד התמונות (#5778) קורא אותם. API שנפרץ לא צריך גישה לגיבויים. כל ההסרות ב-production בשינוי אחד (כל שינוי משתנה ב-Railway פורס מחדש) |
| 3 | `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` מתים (Resend מחליף, Railway חוסם SMTP) | api production + staging, worker staging | להסיר (production באישור ספיר) |
| 4 | `SITE_URL`, ‏`NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` מתים | Vercel | להסיר |
| 5 | `NEXT_PUBLIC_SENTRY_DSN` מוגדר ב-Railway; ה-API קורא `BACKEND_SENTRY_DSN` | api production + staging, worker staging | להסיר מ-Railway |
| 6 | outbox-worker ב-production בלי אף משתנה של האפליקציה, ו-`OUTBOX_EXTERNAL_WORKER` לא מוגדר בשום מקום | Railway | כלומר שירות ה-API מריץ את התור בעצמו. לא נבדק אם ה-worker ב-production רץ ונופל |
| 7 | תמונות ל-R2 (PR #5778): `R2_IMAGES_BUCKET`, ‏`R2_IMAGES_ACCESS_KEY_ID`, ‏`R2_IMAGES_SECRET_ACCESS_KEY`, כבר מוגדרים ב-api production + staging. `R2_BUCKET` הוחלף לפני שקוד קרא אותו | Railway api | `planned` עד המיזוג; ה-PR שממוזג שני מעביר ל-`active`. `R2_BUCKET` להסיר אחרי ש-#5778 ב-production |

**כפילות שנשארת:** `scripts/check_env_drift.sh` (job ‏«Env drift») בודק שכל משתנה מופיע באחד משלושת קובצי `.env.example`. ה-`.env.example` הם החוזה לפיתוח מקומי ונשארים; MEH-4236 יפיק אותם מהמרשם במקום שיתוחזקו ביד.

<!-- BEGIN GENERATED: tests/test_meh3598_env_map.py -->

### שרת: שדות `Settings` (`backend/app/config.py`)

| משתנה | טיפוס | ברירת מחדל | ההערה שמעל השדה |
|---|---|---|---|
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `int` | יש | MEH-326: short-TTL access token (15 min) paired with a 14-day refresh token delivered via HttpOnly cookie. |
| `ADMIN_EMAIL` | `str` | ריק | Admin account — used as the notification recipient AND as the initial admin user seeded on first boot (see seed_data.py). |
| `ADMIN_PASSWORD` | `str` | ריק | — |
| `ADMIN_WHATSAPP_TO` | `str` | ריק | — |
| `ALGORITHM` | `str` | יש | — |
| `ANTHROPIC_API_KEY` | `str` | ריק | Anthropic (home-product moderation) |
| `ANTHROPIC_MODEL` | `str` | יש | — |
| `APPLE_CLIENT_ID` | `str` | ריק | Apple Sign In |
| `CLOUDINARY_API_KEY` | `str` | ריק | — |
| `CLOUDINARY_API_SECRET` | `str` | ריק | — |
| `CLOUDINARY_CLOUD_NAME` | `str` | ריק | Cloudinary |
| `CONTACT_EMAIL` | `str` | ריק | Destination for public contact-form submissions (POST /contact). |
| `CORS_ORIGINS` | `str` | יש | SECURITY FIX #7 (CORS). |
| `DATABASE_URL` | `str` | יש | — |
| `DATABASE_URL_PRODUCTION` | `str` | ריק | MEH-408 Phase 3: environment-aware DB URL. |
| `DATABASE_URL_STAGING` | `str` | ריק | — |
| `EMAIL_FROM_ADDRESS` | `str` | יש | MEH-453: extracted from email.py module constant. |
| `ENV` | `str` | יש | Environment flag (dev\|staging\|production). |
| `FRONTEND_URL` | `str` | יש | App |
| `GEMINI_API_KEY` | `str` | ריק | MEH-4369: Gemini API key for the meaning-based search fallback (services/semantic_search.py, gemini-embedding-001, free tier). |
| `GOOGLE_CLIENT_ID` | `str` | ריק | Google OAuth |
| `GOOGLE_CLIENT_SECRET` | `str` | ריק | MEH-3690: our own Google button sends an authorization code; the server swaps it at Google's token endpoint, which needs the client secret. |
| `GOOGLE_PLACES_API_KEY` | `str` | ריק | MEH-1490: server-side Google Maps Platform key for the quiet Google-rating trust line (Places API New, Enterprise SKU: rating/userRatingCount). |
| `LEADS_SYNC_TOKEN` | `str` | ריק | MEH-4310 — shared secret for GET /internal/leads-sync (the leads Google Sheet's Apps Script). |
| `META_PUBLISH_TOKEN` | `str` | ריק | MEH-3327 (Sapir 16/12): the token of the Meta system user «Mehamakor API», which publishes an approved brand post to our Instagram and Facebook Page (service... |
| `OTP_TEST_CODE` | `str` | ריק | — |
| `OTP_TEST_NUMBERS` | `str` | ריק | MEH-2231: a fixed OTP code for a fixed allow-list of TEST phone numbers, so a harness can pass the `phone_verified` submission gate outside production. |
| `OUTBOX_EXTERNAL_WORKER` | `bool` | יש | MEH-3535: who runs the outbox dispatchers (the email queue and the on-site order tick). |
| `PAGE_FRESHNESS_ENABLED` | `bool` | יש | MEH-3393: monthly page-freshness email to owners + the Sunday admin digest of pages unconfirmed for 60 days. |
| `PRODUCT_ORDERS_ENABLED` | `bool` | יש | MEH-3296: on-site product ordering (stages 2a-4). |
| `R2_ACCOUNT_ID` | `str` | ריק | MEH-4190: Cloudflare R2 holds a copy of every uploaded image in fixed widths, served from img.mehamakor.co.il, so Cloudinary stops serving (and billing) each... |
| `R2_IMAGES_ACCESS_KEY_ID` | `str` | ריק | — |
| `R2_IMAGES_BUCKET` | `str` | ריק | — |
| `R2_IMAGES_SECRET_ACCESS_KEY` | `str` | ריק | — |
| `RAILWAY_ENVIRONMENT` | `str` | ריק | Railway injects RAILWAY_ENVIRONMENT ("staging" / "production") into every service; declared here so the OTP test-mode gate reads it through Settings like eve... |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `int` | יש | — |
| `RESCUE_BAGS_CITIES` | `str` | ריק | — |
| `RESCUE_BAGS_ENABLED` | `bool` | יש | MEH-2644: rescue-bags pilot. |
| `RESCUE_DIGEST_ENABLED` | `bool` | יש | MEH-3605: the rescue pickup-code WhatsApp digest (MEH-2756). |
| `RESEND_API_KEY` | `str` | ריק | Email — Resend HTTP API (replaces smtplib; Railway blocks SMTP ports) Sign up at resend.com, verify mehamakor.co.il domain, copy the API key. |
| `RESEND_WEBHOOK_SECRET` | `str` | ריק | MEH-3839: the signing secret (whsec_…) of the Resend webhook that reports delivered / bounced / complained / clicked. |
| `SECRET_KEY` | `str` | יש | — |
| `SUPER_ADMIN_EMAIL` | `str` | ריק | MEH-2890 (Sapir 10/11): the one account no admin can demote or delete. |
| `VAPID_PRIVATE_KEY` | `str` | ריק | MEH-54: VAPID keys for Web Push notifications. |
| `VAPID_PUBLIC_KEY` | `str` | ריק | — |
| `VAPID_SUBJECT` | `str` | יש | MEH-2123: .co.il, and `contact@` rather than `admin@` — the latter was never a real mailbox. |
| `WATCHDOG_ENABLED` | `bool` | יש | MEH-509 PR2b: after-hours watchdog feature flag. |
| `WEBAUTHN_ORIGIN` | `str` | ריק | — |
| `WEBAUTHN_RP_ID` | `str` | ריק | MEH-3305: admin passkeys (WebAuthn). |
| `WEEKLY_OWNER_SUMMARY_ENABLED` | `bool` | יש | — |
| `WHATSAPP_ACCESS_TOKEN` | `str` | ריק | — |
| `WHATSAPP_API_VERSION` | `str` | יש | MEH-4467: לא משפיע יותר. גרסת Graph היא `GRAPH_VERSION` ב-`backend/app/services/whatsapp.py`. |
| `WHATSAPP_APP_SECRET` | `str` | ריק | MEH-509 PR2c — inbound webhook receiver (GET challenge + POST receive). |
| `WHATSAPP_BUSINESS_ID` | `str` | ריק | — |
| `WHATSAPP_COMMUNITY_INVITE_URL` | `str` | ריק | MEH-2134 — invite link to the "מהמקור · עדכונים לבתי עסק" WhatsApp community, offered in the producer-approval email and, since 27/11, in the dashboard home... |
| `WHATSAPP_PHONE_NUMBER_ID` | `str` | ריק | WhatsApp Cloud API (MEH-508 — direct Meta Graph, replaces Twilio). |
| `WHATSAPP_VERIFY_TOKEN` | `str` | ריק | — |

### שרת: קריאה ישירה מהסביבה (`os.getenv` / `os.environ`)

| משתנה | קבצים (`backend/app/`) |
|---|---|
| `ADMIN_EMAIL` | `startup.py` |
| `APP_VERSION` | `sentry.py` |
| `BACKEND_SENTRY_DSN` | `sentry.py` |
| `DB_MAX_OVERFLOW` | `database.py` |
| `DB_POOL_RECYCLE` | `database.py` |
| `DB_POOL_SIZE` | `database.py` |
| `DB_POOL_TIMEOUT` | `database.py` |
| `EDGE_PROXY_SECRET` | `rate_limit.py` |
| `EMAIL_MARKETING_FROM_ADDRESS` | `services/holiday_campaigns.py` |
| `ENV` | `logging_config.py`, `sentry.py`, `services/job_heartbeat.py` |
| `GIT_BRANCH` | `routers/health.py` |
| `GIT_SHA` | `routers/health.py` |
| `JWT_SECRET_KEY` | `config.py` |
| `LOG_FORMAT` | `logging_config.py` |
| `LOG_LEVEL` | `logging_config.py` |
| `MCP_ADMIN_ENABLED` | `services/oauth_server.py` |
| `MCP_CUSTOMER_ENABLED` | `services/oauth_server.py` |
| `MIGRATION_DATABASE_URL` | `database.py` |
| `PORT` | `startup.py` |
| `RAILWAY_ENVIRONMENT` | `services/job_heartbeat.py` |
| `RAILWAY_GIT_BRANCH` | `routers/health.py` |
| `RAILWAY_GIT_COMMIT_SHA` | `routers/health.py`, `sentry.py` |
| `REVALIDATE_SECRET` | `services/page_revalidate.py` |
| `SECRET_KEY` | `config.py`, `startup.py` |
| `TRUSTED_PROXY` | `rate_limit.py` |
| `TURNSTILE_SECRET_KEY` | `services/human_check.py` |
| `UVICORN_WORKERS` | `startup.py` |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | `services/page_revalidate.py` |
| `WEB_CONCURRENCY` | `startup.py` |

קבצים שקוראים שם שנקבע רק בזמן ריצה: אין.

### אתר: `process.env` בקוד שרץ (`frontend/`)

| משתנה | קבצים (`frontend/`) |
|---|---|
| `BACKEND_URL` | `next.config.js` |
| `CI` | `next.config.js` |
| `EDGE_PROXY_SECRET` | `lib/site-server-headers.js`, `middleware.js` |
| `NEXT_PHASE` | `app/sitemap.js`, `lib/listing-supply.js`, `lib/map-ssr-producers.js` |
| `NEXT_PUBLIC_API_URL` | `.storybook/main.mjs`, `lib/env.client.js`, `lib/env.server.js` and more |
| `NEXT_PUBLIC_APPLE_CLIENT_ID` | `lib/env.client.js`, `lib/env.server.js` |
| `NEXT_PUBLIC_APPLE_REDIRECT_URI` | `lib/env.client.js`, `lib/env.server.js` |
| `NEXT_PUBLIC_CLARITY_PROJECT_ID` | `lib/env.client.js`, `lib/env.server.js` |
| `NEXT_PUBLIC_CONTACT_EMAIL` | `lib/env.client.js` |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | `lib/env.client.js`, `lib/env.server.js` |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | `lib/places.js` |
| `NEXT_PUBLIC_POSTHOG_HOST` | `lib/analytics.js` |
| `NEXT_PUBLIC_POSTHOG_KEY` | `lib/analytics.js` |
| `NEXT_PUBLIC_RESCUE_BAGS_ENABLED` | `lib/listing-supply.js`, `lib/rescue.js`, `lib/tool-guides.js` and more |
| `NEXT_PUBLIC_SENTRY_DSN` | `instrumentation-client.js`, `next.config.js`, `sentry.edge.config.js` and more |
| `NEXT_PUBLIC_SENTRY_ENV` | `lib/sentry-browser.js` |
| `NEXT_PUBLIC_SITE_URL` | `lib/env.client.js`, `lib/env.server.js` |
| `NEXT_PUBLIC_SUPPORT_PHONE` | `lib/env.client.js`, `lib/env.server.js` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `lib/env.client.js` |
| `NEXT_RUNTIME` | `instrumentation.js` |
| `NODE_ENV` | `app/[locale]/error.js`, `app/[locale]/map/state/useMapSync.js`, `app/global-error.js` and more |
| `REVALIDATE_SECRET` | `app/revalidate.json/route.js` |
| `SENTRY_DSN` | `next.config.js`, `sentry.edge.config.js`, `sentry.server.config.js` |
| `SENTRY_ENV` | `sentry.edge.config.js`, `sentry.server.config.js` |
| `SENTRY_ORG` | `next.config.js` |
| `SENTRY_PROJECT` | `next.config.js` |
| `SKIP_ENV_VALIDATION` | `lib/env.client.js`, `lib/env.server.js` |
| `VERCEL_ENV` | `app/[locale]/dev/viewport-home/page.jsx`, `app/[locale]/dev/viewport/page.jsx`, `lib/env.client.js` and more |
| `VERCEL_GIT_COMMIT_REF` | `sentry.edge.config.js`, `sentry.server.config.js` |

### אתר: `process.env` בבדיקות ובכלים (`e2e/`, `__tests__/`, `scripts/`, `qa-*`, קובצי config)

| משתנה | קבצים (`frontend/`) |
|---|---|
| `CALENDAR_TZ_CHILD` | `__tests__/CalendarView.test.jsx` |
| `CI` | `e2e/flows/82-random-taps.spec.ts`, `e2e/flows/97-every-form.spec.ts`, `e2e/flows/_every-page.ts` and more |
| `DEMO_ADMIN_PASSWORD` | `e2e/flows/30-admin-panel-tabs.spec.ts`, `e2e/flows/33-admin-producers-tab.spec.ts`, `e2e/flows/37-outreach-prefill.spec.ts` and more |
| `DEMO_CONSUMER_PASSWORD` | `__tests__/RedactReporter.test.js`, `e2e/flows/_new-business.ts`, `e2e/flows/_persona-shared.ts` |
| `DEMO_OWNER_PASSWORD` | `e2e/flows/12-axe-a11y.spec.ts`, `e2e/flows/25-role-reachability.spec.ts`, `e2e/flows/57-order-journey.spec.ts` and more |
| `E2E_API_URL` | `e2e/flows/103-window-above-keyboard.spec.ts`, `e2e/flows/57-order-journey.spec.ts`, `e2e/flows/69-send-once-and-offline.spec.ts` and more |
| `E2E_CLOUDINARY_COUNT` | `e2e/flows/_cloudinary-stub.ts` |
| `E2E_CLOUDINARY_STUB` | `e2e/flows/75-fresh-context-stubs-images.spec.ts`, `e2e/flows/_cloudinary-stub.ts` |
| `E2E_ROUTE_MAP` | `e2e/flows/_route-map.ts` |
| `EDGE_PROXY_SECRET` | `__tests__/MiddlewareAgentMcp.test.js`, `__tests__/MiddlewareApiEdgeIp.test.js` |
| `EVERY_FORM` | `e2e/flows/97-every-form.spec.ts` |
| `GITHUB_EVENT_NAME` | `e2e/flows/82-random-taps.spec.ts`, `e2e/flows/_every-page.ts` |
| `GITHUB_REPOSITORY` | `e2e/qa-meh1853-cls.mjs` |
| `GITHUB_RUN_ID` | `e2e/flows/82-random-taps.spec.ts` |
| `GITHUB_SHA` | `e2e/qa-meh1853-cls.mjs` |
| `NEXT_PUBLIC_RESCUE_BAGS_ENABLED` | `__tests__/MEH3117RescueAlert.test.jsx` |
| `NEXT_PUBLIC_SENTRY_DSN` | `__tests__/ClaimTelemetryWiring.test.jsx`, `__tests__/SentryAfterLoad.test.js` |
| `NODE_ENV` | `__tests__/ClaimTelemetryWiring.test.jsx` |
| `PATH` | `__tests__/ThirdPartyLicenses.test.js` |
| `PLAYWRIGHT_BASE_URL` | `e2e/flows/23-ai-artifact-probe.spec.ts`, `e2e/flows/35-archetype-channel-smoke.spec.ts`, `e2e/flows/97-every-form.spec.ts` and more |
| `PLAYWRIGHT_CHROMIUM_PATH` | `e2e/marketing/join-screenshots.mjs`, `e2e/marketing/site-pictures.mjs`, `scripts/qa-ci-screenshots.mjs` |
| `PW_WEBKIT` | `e2e/webkit-tls.ts`, `playwright.config.ts` |
| `QA_BASE_URL` | `e2e/marketing/join-screenshots.mjs`, `e2e/marketing/site-pictures.mjs`, `scripts/qa-ci-screenshots.mjs` |
| `REVALIDATE_SECRET` | `__tests__/RevalidateRoute.test.js` |
| `SENTRY_DSN` | `__tests__/ClaimTelemetryWiring.test.jsx` |
| `STATE_CHECKS` | `e2e/flows/_cloudinary-stub.ts` |
| `TEST_URL` | `e2e/flows/23-ai-artifact-probe.spec.ts`, `e2e/flows/35-archetype-channel-smoke.spec.ts`, `e2e/flows/97-every-form.spec.ts` and more |
| `TITLE_PATTERN_DUMP` | `__tests__/title-pattern.test.js` |
| `UPDATE_HAND_WRITTEN_BASELINE` | `__tests__/HandWrittenRatchet.test.js` |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | `e2e/auth-fixture.ts`, `e2e/global-setup.ts`, `e2e/golden/session.ts` and more |
| `VERCEL_BYPASS_SECRET` | `e2e/auth-fixture.ts`, `e2e/global-setup.ts`, `e2e/golden/session.ts` and more |
| `VERCEL_ENV` | `scripts/icon-weights-build-check.mjs`, `scripts/postinstall.mjs`, `scripts/static-routes-guard.mjs` and more |
| `WEBKIT_CORE_WORKFLOW` | `__tests__/WebkitCoreImage.test.js` |
| `WRITE_CHAT_KNOWLEDGE` | `__tests__/ChatFaqSync.test.js`, `__tests__/ChatKnowledgeSync.test.js` |
| `WRITE_UI_NAMES` | `__tests__/UiNames.test.jsx` |

### סקריפטים שרצים מול סביבה אמיתית (`scripts/`, `backend/scripts/`, בלי `scripts/checks/`)

| משתנה | קבצים |
|---|---|
| `AGENT_GUARD_DIR` | `scripts/hooks/token_guard.py`, `scripts/usage/thread_usage_report.py` |
| `ANTHROPIC_API_KEY` | `scripts/oneoff/eval_meh2335_moderation.py` |
| `BACK_MERGE_TOKEN` | `scripts/release/register_release.py` |
| `BROWSERSTACK_ACCESS_KEY` | `scripts/ios-sim/browserstack_swipe.py` |
| `BROWSERSTACK_USERNAME` | `scripts/ios-sim/browserstack_swipe.py` |
| `BYPASS_ORIGIN` | `scripts/ios-sim/side_swipe_check.py` |
| `CLAUDE_CODE_REMOTE` | `scripts/code_map.py` |
| `CLAUDE_PROJECT_DIR` | `scripts/hooks/picture_guard.py` |
| `CLOUDINARY_API_KEY` | `scripts/ops/cloudinary-export.py` |
| `CLOUDINARY_API_SECRET` | `scripts/ops/cloudinary-export.py` |
| `CLOUDINARY_CLOUD_NAME` | `scripts/ops/cloudinary-export.py` |
| `DATABASE_URL` | `scripts/audit_orphans.py`, `scripts/backup_production_db.py`, `scripts/normalize_delivery_days.py` |
| `DATABASE_URL_PRODUCTION` | `scripts/restore_from_backup.py` |
| `DEMO_ADMIN_PASSWORD` | `backend/scripts/_seed_demo_business_p02.py`, `backend/scripts/reset_staging.py`, `backend/scripts/seed_demo_business.py` |
| `DEMO_CONSUMER_PASSWORD` | `backend/scripts/_seed_demo_business_p02.py`, `backend/scripts/example_windows.py`, `backend/scripts/reset_staging.py` and more |
| `DEMO_OWNER_PASSWORD` | `backend/scripts/_seed_demo_business_p02.py`, `backend/scripts/example_links.py`, `backend/scripts/reset_staging.py` and more |
| `ENV` | `scripts/backup_production_db.py` |
| `GH_REPO` | `scripts/ci/railway_ensure_deployed.py` |
| `GH_TOKEN` | `scripts/release/register_release.py` |
| `GITHUB_EVENT_NAME` | `scripts/ci/stale_pr_runs.py` |
| `GITHUB_EVENT_PATH` | `scripts/ci/staging_health.py` |
| `GITHUB_REF` | `scripts/ci/stale_pr_runs.py` |
| `GITHUB_REF_NAME` | `scripts/ci/railway_ensure_deployed.py` |
| `GITHUB_REPOSITORY` | `scripts/ci/staging_health.py`, `scripts/ci/stale_pr_runs.py`, `scripts/ops/slow_tests.py` and more |
| `GITHUB_RUN_ATTEMPT` | `scripts/ci/staging_health.py` |
| `GITHUB_RUN_ID` | `.github/scripts/staging_smoke.py` |
| `GITHUB_TOKEN` | `scripts/ci/staging_health.py` |
| `HTTPS_PROXY` | `scripts/ops/passive_scan.py` |
| `IOS_GATE` | `scripts/ios-sim/swipe_host.py` |
| `IOS_SAFARI_SWIPE` | `scripts/ios-sim/back_check.py` |
| `KNOWLEDGE_TODAY` | `scripts/docs/knowledge_freshness.py` |
| `LANDED_BASE` | `scripts/pr/landed-check.py` |
| `LANDED_REPO` | `scripts/pr/landed-check.py` |
| `MEH_EVAL_ANTHROPIC_API_KEY` | `scripts/oneoff/eval_meh2335_moderation.py` |
| `PATH` | `scripts/code_map.py`, `scripts/ios-sim/swipe_check.py` |
| `PENDING_PRODUCER_UUID` | `scripts/smoke_test.py` |
| `PLACEHOLDER_CHECK_BASE` | `scripts/check_placeholder_search.py` |
| `R2_ACCESS_KEY_ID` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `R2_ACCOUNT_ID` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `R2_BACKUP_ACCESS_KEY_ID` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `R2_BACKUP_BUCKET` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `R2_BACKUP_SECRET_ACCESS_KEY` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `R2_BUCKET_NAME` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `R2_ENDPOINT` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `R2_SECRET_ACCESS_KEY` | `scripts/backup_production_db.py`, `scripts/restore_from_backup.py` |
| `RAILWAY_ENVIRONMENT` | `backend/scripts/copy_live_businesses.py`, `backend/scripts/reset_staging.py`, `backend/scripts/seed_demo_business.py` and more |
| `RAILWAY_SERVICE_NAME` | `.github/scripts/staging_smoke.py` |
| `RUNNER_TEMP` | `scripts/ci/visual-review.py`, `scripts/ci/visual_review_api.py` |
| `RUN_URL` | `scripts/ci/uptime_long_fault.py` |
| `SENTRY_DSN` | `scripts/backup_production_db.py` |
| `SENTRY_RELEASE_READ_TOKEN` | `scripts/release/release_check.py` |
| `SMOKE_ADMIN_EMAIL` | `.github/scripts/staging_smoke.py` |
| `SMOKE_ADMIN_PASSWORD` | `.github/scripts/staging_smoke.py` |
| `STAGING_URL` | `.github/scripts/staging_smoke.py` |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | `scripts/ai_golden/run.py`, `scripts/check_api_contract.py`, `scripts/check_placeholder_search.py` and more |

### GitHub Actions: `secrets.*` ו-`vars.*` (`.github/workflows/`)

| משתנה | workflows |
|---|---|
| `secrets.ANTHROPIC_API_KEY_CI` | `pr-screenshots.yml` |
| `secrets.BROWSERSTACK_ACCESS_KEY` | `iphone-real-device.yml` |
| `secrets.BROWSERSTACK_USERNAME` | `iphone-real-device.yml` |
| `secrets.CLAUDE_CODE_OAUTH_TOKEN` | `claude-review.yml`, `pr-screenshots.yml`, `sync-generated-conflicts.yml` |
| `secrets.DEMO_ADMIN_PASSWORD` | `e2e.yml`, `golden-path.yml`, `pr-screenshots.yml` |
| `secrets.DEMO_CONSUMER_PASSWORD` | `e2e.yml`, `golden-path.yml`, `pr-screenshots.yml` |
| `secrets.DEMO_OWNER_PASSWORD` | `e2e.yml`, `golden-path.yml`, `post-deploy-checks.yml` and more |
| `secrets.K6_CLOUD_PROJECT_ID` | `load-test.yml` |
| `secrets.K6_CLOUD_STACK_ID` | `load-test.yml` |
| `secrets.K6_CLOUD_TOKEN` | `load-test.yml` |
| `secrets.LINEAR_API_KEY` | `e2e.yml`, `pr-checks.yml`, `pr-reconcile.yml` and more |
| `secrets.MEH_SYNC_APP_ID` | `sync-generated-conflicts.yml` |
| `secrets.MEH_SYNC_APP_PRIVATE_KEY` | `sync-generated-conflicts.yml` |
| `secrets.RAILWAY_PRODUCTION_TOKEN` | `deploy.yml` |
| `secrets.RAILWAY_STAGING_TOKEN` | `deploy.yml`, `staging-smoke.yml` |
| `secrets.SENTRY_RELEASE_READ_TOKEN` | `release-check.yml` |
| `secrets.SMOKESHOW_AUTH_KEY` | `pr-checks.yml` |
| `secrets.SMOKE_ADMIN_EMAIL` | `staging-smoke.yml` |
| `secrets.SMOKE_ADMIN_PASSWORD` | `staging-smoke.yml` |
| `secrets.STAGING_DATABASE_URL_READONLY` | `backup-restore-verify.yml`, `migration-timing.yml` |
| `secrets.VERCEL_AUTOMATION_BYPASS_SECRET` | `cls-measure.yml`, `deploy.yml`, `golden-path.yml` and more |
| `secrets.VERCEL_TOKEN` | `post-deploy-checks.yml` |
| `secrets.VRT_BOT_APP_ID` | `product-shots.yml`, `recurring-checks.yml`, `release-check.yml` and more |
| `secrets.VRT_BOT_PRIVATE_KEY` | `product-shots.yml`, `recurring-checks.yml`, `release-check.yml` and more |
| `vars.BATCH_FULL_TESTS` | `pr-checks.yml` |
| `vars.CI_MODE` | `backup-restore-verify.yml`, `changelog.yml`, `claude-review.yml` and more |
| `vars.RAILWAY_SERVICE_NAME` | `deploy.yml`, `staging-smoke.yml` |

<!-- END GENERATED -->
