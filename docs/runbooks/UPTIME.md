# Runbook — uptime alert (MEH-2202)

> **Audience:** any thread, when GitHub opens an `uptime:` issue. Steps 1–3 run through the Railway and Vercel connectors (logs, deployments); nothing here is a step for Sapir (MEH-3151).
> **Moved here from `HANDOFF.md` on 2026-10-26 (MEH-2345).** It is a standing procedure, not session state, so it does not belong in a file that is archived every week.

**כשמגיעה התראה על issue חדש בכותרת `uptime: mehamakor.co.il probe failing` (ה-workflow) או `uptime: mehamakor.co.il core probes failing` (ה-Worker ב-Cloudflare) — לבדוק Railway logs לפני כל דבר אחר.**

| שלב | מה |
| -- | -- |
| 1 | ‏Railway → השירות → **Logs**. ‏boot loop / traceback / `alembic` תקוע = התשובה, ואין טעם לחפש במקום אחר |
| 2 | ‏`https://mehamakor.co.il/api/health/readiness` — `ready` מול `db_init_failed`. ‏readiness בודק DB, liveness לא |
| 3 | ‏Vercel → Deployments — רק אם `/` נפל וה-readiness דווקא ירוק (אז זה ה-frontend, לא ה-backend) |
| 4 | ‏ה-issue **נסגר מעצמו** בריצה הראשונה ששני ה-probes חוזרים 200. אין מה לסגור ביד |

**המנגנון:** `.github/workflows/uptime.yml` — GitHub-hosted runner, cron כל 30 דק'. בודק את `/`, את `/api/health/readiness`, את Google Places, אריח מפה של OSM, ומאז MEH-3555 גם את מסע המשתמש (`scripts/checks/smoke_production.py --quick`: הקטלוג, דף הבית, `/producers`, `/map`, דף בית עסק, תמונה מ-Cloudinary, אריח מרקע המפה שלנו ותצוגת הקישור). כשה-issue נפתח בגלל המסע, השורות `[FAIL]` בלוג של הריצה אומרות איזה צעד נשבר. issue נפתח רק אחרי **שני כשלים רצופים**, כדי ששיהוק בודד לא יצלצל. בלי חשבון חיצוני, בלי כסף, בלי secret. ההתראה מגיעה דרך **Repo → Watch → Custom → Issues** — בלי ההגדרה הזו ה-issue נפתח לחדר ריק.

**‏Cloudflare (15/12):** ‏ה-Worker `uptime-probe` (`infra/cloudflare/uptime-probe/`) מריץ את אותן בדיקות, בלי מסע המשתמש ובלי Google Places (כל בדיקה שלו עולה קריאה בתשלום), ב-:15 וב-:45 כל שעה. הוא לא מחכה בתור של GitHub: ב-14–15/12 בוטלו 8 ריצות של ה-workflow בזמן שחיכו מאחורי ה-CI של הלילה. הוא פותח issue משלו, `uptime: mehamakor.co.il core probes failing`, עם אותו כלל של שני כשלים רצופים, וכל תגובה שלו מפרטת אילו בדיקות נכשלו. שלבים 1–3 למעלה חלים גם עליו. מאותן בדיקות הוא מציג לציבור את `status.mehamakor.co.il`: מה עובד, מה לא, ומה היה (Refs MEH-4467).

**מבחוץ (MEH-4071, 04/12):** ‏Better Stack (חינם, team t647674) בודק כל 3 דקות את `/he`, את `/api/producers?limit=1` ואת `/api/health/readiness`, ושולח מייל לבעלת החשבון. הוא לא תלוי בתור של GitHub Actions, שבו ה-probe הזה חיכה עד 74 דקות כשה-CI היה עמוס. גם המוניטור של Sentry על `/api/producers?limit=1` (כל 5 דקות) נשאר. התראה מ-Better Stack: אותם שלבים 1–3 למעלה.

