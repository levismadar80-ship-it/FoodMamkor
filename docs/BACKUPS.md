# מהמקור — גיבוי ושחזור Postgres (Railway)

> **גיבוי שלא שוחזר פעם אחת = לא קיים.** המסמך הזה הוא הצ'קליסט: איך מוודאים
> שיש גיבוי, איך מגבים ידנית, ואיך מריצים restore drill שמוכיח שהגיבוי שמיש.
> קהל: ספיר, טרמינל Windows/MINGW (Git Bash).
>
> **Alembic הוא הסמכות היחידה לשינויי סכמה** ([MEH-267](./MIGRATIONS.md)) — ה-runbook
> הזה לא מציע עריכות schema, רק `dump` / `restore`. שחזור מחזיר את המצב שהיה
> בגיבוי; מיגרציות מתקנות סכמה, גיבויים מתקנים data.
>
> **אזהרת credentials:** כל הפקודות למטה משתמשות ב-`$DATABASE_URL` בלבד — לעולם
> אל תדביקי URL אמיתי או סיסמה לתוך המסמך, ל-shell history, או ל-PR. קבלי את
> ה-URL מ-Railway בזמן ריצה (ראו §2).

---

## 1 · מה באמת מגובה (נבדק חי ב-27/12/2026)

| גיבוי | מצב |
|---|---|
| **dump לילי ל-R2** (שירות `backup-cron`, ‏23:00 UTC) | הגיבוי היחיד שרץ לבד. נשמר לפי כלל ה-lifecycle של ה-bucket ([DEPLOYMENT.md](./DEPLOYMENT.md) «R2 lifecycle rule»). |
| **snapshots אוטומטיים של Railway** | **אין.** ‏Railway פותחת אותם רק בתוכנית Pro, וה-workspace לא בה: בקשה להפעיל לוח גיבויים נדחתה. |
| **snapshot ידני של Railway** | אחד, מ-12/12/2026, נמחק ב-11/01/2027. |
| **תמונות** | אין גיבוי אוטומטי. הישנות ב-Cloudinary; תמונה חדשה של בית עסק (MEH-4225) נמצאת רק ב-R2, ואחרי מחיקה מחכה 30 יום ב-`deleted/`. ספיר דחתה גיבוי בתשלום (30/12/2026) עד בערך 1,000 תמונות חדשות. |

המשמעות: מה שנכתב מאז הגיבוי הלילי האחרון אבוד אם המסד אובד (עד יממה), ותקלה
שמוחקת נתונים ומתגלה אחרי שחלון השמירה נגמר אי אפשר לשחזר. אין point-in-time
restore. drill על נתוני staging רץ כל שבוע (§3א); על dump של production עוד לא
תועד אף drill.

### 1א · איך מצמצמים את היממה (מחירים ציבוריים, נבדק 31/12/2026)

| אפשרות | מה מקבלים | מחיר |
|---|---|---|
| **שחזור לנקודת זמן (PITR)** | כל שינוי במסד נשמר ברצף, ואפשר לשחזר לרגע מסוים בערך בארבעת השבועות האחרונים. לא תלוי בתוכנית Pro | רק על האחסון, ‏0.015$ ל-GB בחודש. המסד קטן (כ-25MB), ולכן ההערכה היא פחות מדולר לחודש. לא נמדד |
| **תוכנית Pro** | גיבוי יומי, שבועי וחודשי, שנשמרים 6, 27 ו-89 יום. עדיין אפשר לאבד עד יממה | ‏20$ לחודש, שכוללים 20$ של שימוש |

PITR מתחיל מהגיבוי הראשון שאחרי ההפעלה ולא חל על מה שקרה לפני. ההפעלה מעלה
את המסד מחדש, ולכן עושים אותה בשעה שקטה. ה-dump הלילי ל-R2 נשאר בכל מקרה: הוא
היחיד שנמצא מחוץ ל-Railway. עוד לא הופעל דבר, ההחלטה של ספיר.
מקורות: [PITR](https://docs.railway.com/volumes/point-in-time-recovery),
[מחיר האחסון](https://docs.railway.com/storage-buckets/billing),
[גיבויים ב-Pro](https://docs.railway.com/volumes/backups),
[תוכניות](https://docs.railway.com/pricing/plans).

---

## 2 · Manual dump (גיבוי ידני לפני שינוי מסוכן)

לפני migration מסוכן, seed גדול, או כל פעולה שעלולה לאבד data — קחי dump ידני.

```bash
# 1. קבלי את ה-DATABASE_URL של הסביבה מ-Railway (Variables של שירות ה-Postgres),
#    והכניסי אותו למשתנה סביבה בטרמינל שלך בלבד — לא לקובץ, לא ל-git.
export DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DBNAME"   # placeholder — הדביקי את האמיתי בטרמינל

# 2. dump בפורמט custom (-Fc) — דחוס וניתן ל-pg_restore סלקטיבי.
#    שם הקובץ כולל תאריך כדי לא לדרוס גיבוי קודם.
pg_dump "$DATABASE_URL" -Fc -f "mehamakor_$(date +%Y%m%d_%H%M%S).dump"

# 3. ודאי שהקובץ נוצר ואינו ריק.
ls -lh mehamakor_*.dump
```

> **לעולם אל תשמרי את קובץ ה-dump או את ה-URL בתוך הריפו.** ה-dump מכיל data
> אמיתי (מיילים, טלפונים) — שמרי אותו מחוץ ל-git, במקום מוצפן/פרטי.
>
> אחרי סיום העבודה: `unset DATABASE_URL` כדי לא להשאיר את ה-URL בסביבת הטרמינל.

---

## 3 · Restore drill (ההוכחה שהגיבוי שמיש)

drill = שחזור של גיבוי ל-DB **זמני** (לא production, לא staging) + הרצת שאילתות
אימות. זה הצעד שהופך "יש לנו גיבוי" ל-"הגיבוי עובד".

```bash
# 1. הרימי DB זמני מקומי (Docker) — לא נוגעים ב-Railway.
docker run --rm -d --name mm_restore_drill \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=mehamakor_drill \
  -p 5433:5432 postgres:18
# 18, the version production runs (MEH-2950). A dump from pg_dump 17+ starts
# with `SET transaction_timeout = 0;`, which 15 and 16 reject — an older drill
# DB reports errors even when the backup is fine. The pg_restore client in
# step 2 must be 17+ too (an older one rejects the dump's header); without one
# on the host, run it inside the container: `docker exec -i mm_restore_drill
# pg_restore --no-owner --no-acl -U postgres -d mehamakor_drill < <file>.dump`.

# 2. שחזרי את ה-dump מ-§2 ל-DB הזמני.
export DRILL_URL="postgresql://postgres:postgres@localhost:5433/mehamakor_drill"
pg_restore --no-owner --no-acl -d "$DRILL_URL" mehamakor_YYYYMMDD_HHMMSS.dump
# MEH-3406: a raw pg_restore leaves real personal details in the drill DB.
# Anonymize before anything else touches it (scripts/restore_from_backup.py
# does both steps on its own and is the supported path for a production dump).
# The raw file below assumes the newest schema: on an older dump it stops with
# "column ... does not exist" and changes nothing, so use the script instead.
PGCLIENTENCODING=UTF8 psql "$DRILL_URL" -X --single-transaction -v ON_ERROR_STOP=1 -f scripts/anonymize_restored_db.sql

# 3. שאילתות אימות — הן ה-Definition of Done של ה-drill.
```

**אימות א' — ספירת טבלאות.** חייבת להתאים למספר הטבלאות שהמודלים מגדירים
(`backend/.venv/bin/python scripts/ci/schema_tables.py --count`; מאז MEH-4428 אין
מספר ידני ב-`pr-checks.yml`). המספר זז כל שבוע, ולכן הסקריפט ב-§3א סופר בזמן
ריצה ולא מעתיק אותו.

```bash
psql "$DRILL_URL" -tAc \
  "SELECT COUNT(*) FROM information_schema.tables
   WHERE table_schema='public'
     AND table_type='BASE TABLE'
     AND table_name <> 'alembic_version';"
# מצופה: הפלט של scripts/ci/schema_tables.py --count
```

**אימות ב' — data אמיתי קיים.** הטבלאות המרכזיות חייבות להחזיר count > 0
(גיבוי ריק = data-drift כמו ב-[MEH-1349](https://linear.app/mehamakor/issue/MEH-1349)):

```bash
psql "$DRILL_URL" -tAc "SELECT COUNT(*) FROM producers;"   # מצופה: > 0
psql "$DRILL_URL" -tAc "SELECT COUNT(*) FROM users;"       # מצופה: > 0
psql "$DRILL_URL" -tAc "SELECT COUNT(*) FROM producer_reviews;"   # מצופה: > 0  (השם בפועל — אין טבלה `reviews`; models.py:1641)
```

```bash
# 4. ניקוי — הפילי את ה-DB הזמני.
docker stop mm_restore_drill
unset DRILL_URL
```

**ה-drill נחשב מוצלח רק אם:** `pg_restore` הסתיים ללא שגיאות, ספירת הטבלאות =
מספר טבלאות המודלים, ושלוש הספירות > 0. תעדי תוצאה + תאריך ב-Chunk 2 של
[MEH-1442](https://linear.app/mehamakor/issue/MEH-1442).

### 3א · אותו drill כסקריפט (MEH-1517) — ידני נשאר ה-fallback

`scripts/ci/backup-restore-verify.sh` מריץ את §3 — `pg_dump -Fc` → יצירת ה-roles
החסרים (בלי login) → `pg_restore --no-owner` ל-DB **ריק** → אימות א' (`--expect-table-count auto`
סופר את טבלאות המודלים בזמן ריצה) ואימות ב'
(`--expect-nonempty producers,users,producer_reviews`) — ומוסיף השוואת ספירת שורות
לכל טבלה שה-models מגדירים (נגזר מ-`models.py`, לא מוקלד), והשוואת הרשאות (§3ב).
`--self-test` מוכיח שהוא מאדים על טבלה שנמחקה מהעותק, על שורות ועל הרשאות שאבדו, וירוק על עותק נאמן — גם כשכותבים
למקור באמצע הריצה (ספירת המקור נלקחת מה-snapshot של ה-dump, MEH-2912).

```bash
bash scripts/ci/backup-restore-verify.sh --source "$DATABASE_URL" --target "$DRILL_URL" \
  --expect-table-count auto --expect-nonempty producers,users,producer_reviews
```

**ה-workflow המתוזמן שמריץ אותו הוחל** —
[`.github/workflows/backup-restore-verify.yml`](../.github/workflows/backup-restore-verify.yml)
(cron שבועי + `workflow_dispatch`, job `mechanics`). הצעדים הידניים למעלה
נשארים ה-fallback למקרה שהאוטומציה לא זמינה. שימי לב: ה-job ב-CI מוכיח את
**מכניקת** ה-drill על DB מזורע (הרצת `--self-test` שלו כבקרה קודם); הוא אינו
מוכיח שהגיבוי **האמיתי** של staging משוחזר. לזה יש job שני, `staging-drill`.

**`staging-drill` (MEH-1517).**
- **החיבור:** קורא את ה-DB **האמיתי** של staging דרך ה-secret `STAGING_DATABASE_URL_READONLY`.
  - ה-role הוא `ci_backup_ro`, ‏SELECT בלבד. ספיר יצרה אותו ב-10/11/2026. גם `migration-timing.yml` (מיגרציות של PR על עותק של staging) משתמש בו ובסוד שלו, אז החלפה או מחיקה של ה-role נוגעת בשניהם.
  - שתי בדיקות ה-read-only עברו.
  - ה-job מוודא שה-secret מצביע על ה-proxy של staging, ונכשל אם לא. ‏production לא נקרא אף פעם.
- **סדר הצעדים:**
  1. בדיקה שה-role הוא read-only: `CREATE TABLE` חייב להיחסם. אם הוא לא נחסם, ה-job נכשל ואומר איך למחוק את ה-role.
  2. שחזור ל-PostgreSQL 18 ריק. ‏staging רץ על 18, ו-`pg_dump` לא יכול להיות ישן ממנו.
  3. אותו סקריפט ואותם אימותים כמו ב-`mechanics`.
- **ה-dump** מכיל נתונים אמיתיים, ולכן הוא לא עולה כ-artifact.
- **ספירת המקור באה מאותו snapshot של ה-dump (MEH-2912):**
  - session אחד על המקור: `BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY` → `pg_export_snapshot()` → `COUNT(*)` לכל טבלה → `pg_dump --snapshot=<id>` → `COMMIT`. הספירה באה **לפני** ה-dump, כך שנעילות ה-AccessShare שלה מוחזקות עד ה-`COMMIT`, לאורך כל ה-dump: ‏`TRUNCATE` או שכתוב טבלה במקור (שאינם MVCC-safe) לא יכולים להיכנס בין ה-dump לספירה. אין צורך בהרשאה מעבר ל-SELECT; ה-self-test מריץ את זה כ-role שהוא SELECT בלבד.
  - כתיבה ל-staging באמצע הריצה (למשל ריצת E2E) לא נכנסת לא ל-dump ולא לספירה. לכן «row count differs» הוא תמיד אובדן אמיתי. אין סף «הפרש קטן מותר», ואין «מריצים שוב».
  - עד MEH-2912 הספירה נלקחה חיה **אחרי** השחזור. הריצה האמיתית הראשונה נכשלה כך על `producer_page_views` (‏180347 במקור, 180344 בעותק).

### 3ב · אחרי שחזור אמיתי: להחזיר את ההרשאות

**כל השורות חוזרות, וההרשאות לא.** הגיבוי הלילי נשמר בלי הרשאות
(`--no-privileges`), ו-roles אף פעם לא נכנסים ל-dump. ב-DB **חדש** שישמש את האתר
הצ'אט באתר (`mcp_reader`) נשאר בלי גישה, וכך גם `app_runtime` בסביבה שמשתמשת בו.
מיגרציה לא מתקנת את זה, כי `alembic_version` כבר בסוף השרשרת. נמדד ב-02/01/2027:
23 הרשאות עמודה במקור, 0 בעותק. אין צורך בצעד הזה ב-DB זמני של drill.

לפני שמחברים את האתר, על ה-DB החדש, כבעלים של הסכמה (`postgres`):

```bash
export RESTORED_URL="postgresql://USER:PASSWORD@HOST:PORT/DBNAME"   # placeholder
# 1. mcp_reader: the role, its column grants and its membership. Safe to run again.
(cd backend && DATABASE_URL="$RESTORED_URL" .venv/bin/python -c \
  'from app.services.chat_db_tools import READER_ROLE_SQL as S; print(*(x.strip().rstrip(";") + ";" for x in S), sep="\n")') \
  | psql "$RESTORED_URL" -X --single-transaction -v ON_ERROR_STOP=1
# 2. Only if the app logs in as app_runtime: DEPLOYMENT.md §1.3, step 3.
# 3. ci_backup_ro (staging only): the weekly drill's role is created again by hand.
```

ה-DB הישן עוד חי? אותו סקריפט משווה את שניהם, הרשאות כולל, בלי לכתוב לאף אחד:
`backup-restore-verify.sh --compare-only --source <הישן> --target <החדש>`.

---

## 4 · תדירות

| מתי | פעולה |
|---|---|
| לפני כל migration מסוכן / seed גדול | manual dump (§2) |
| **חודשי — עד ההשקה** | restore drill מלא (§3) + תיעוד תוצאה + תאריך |
| אחרי ההשקה | drill רבעוני (או אחרי כל שינוי סכמה מרכזי) |

drill שלא תועד = drill שלא קרה. רשמי תאריך + תוצאה כל פעם.

---

## 5 · Disaster scenarios — הצעד הראשון

| תרחיש | צעד ראשון |
|---|---|
| **מחיקת data בטעות** (DELETE/TRUNCATE שגוי, seed שדרס) | אל תריצי כלום נוסף על ה-DB. קחי dump של המצב הנוכחי (§2), ואז שחזרי את ה-dump האחרון מ-R2 שקדם למחיקה ל-DB זמני, אמתי (§3), ורק אז החליטי מה מעתיקים חזרה. אם ה-DB המשוחזר מחליף את הקיים, לפני החיבור: §3ב. |
| **Migration שגוי** (סכמה נשברה) | `alembic downgrade -1` ידנית דרך Railway Shell ([MIGRATIONS.md → Rollback](./MIGRATIONS.md)). אם ה-data נפגע ולא רק הסכמה — שחזרי מה-dump כמו בתרחיש המחיקה. |
| **Railway outage** (השירות למטה) | בדקי [status.railway.app](https://status.railway.app). זו לא בעיית data — אין מה לשחזר. אל תריצי restore בזמן outage. חכי לחזרת השירות, ואז ודאי ש-`GET /health` של ה-backend חוזר 200. |

---

## קישורים

- [docs/MIGRATIONS.md](./MIGRATIONS.md) — Alembic, rollback, ה-CI drift gate + ספירת הטבלאות הנגזרת
- [MEH-265](https://linear.app/mehamakor/issue/MEH-265) — post-mortem schema/data drift (הרציונל)
- [MEH-1263](https://linear.app/mehamakor/issue/MEH-1263) / [MEH-1349](https://linear.app/mehamakor/issue/MEH-1349) — data drift ב-staging (ה-evidence)

---

## ניטור הגיבוי הלילי ב-Sentry (MEH-3533)

כל ריצה של `scripts/backup_production_db.py` מדווחת ל-Sentry:

* **Crons check-in** למוניטור `production-db-backup` (‏`0 23 * * *` UTC, מרווח 60 דקות): ריצה שנכשלה, נתקעה או לא קרתה בכלל פותחת issue. המוניטור צריך מקום פנוי ב-Crons של Sentry; בלי מקום פנוי הוא מוצג כ«disabled» ומתעלם מה-check-ins. זה המצב גם ב-22/12/2026.
* **אירוע שגיאה** בכל ריצה שנכשלה (exit 1/2/3), שמגיע להתראות ה-issues הקיימות של הפרויקט, בכל תוכנית.
* **גיבוי שלא רץ בכלל:** אחרי העלאה מוצלחת ל-R2 הסקריפט רושם את השעה ב-`admin_settings` (מפתח `job_ok:production-db-backup`). ה-backend ב-production בודק את השורה כל 30 דקות, וכשעברו יותר מ-26 שעות הוא שולח `ops_alert` ל-Sentry (או מייל לאדמין כש-Sentry כבוי), פעם ביום עד שיש גיבוי חדש. הקוד: `backend/app/services/job_staleness.py`, ‏`OUTSIDE_JOBS`. deploy לא מאפס את השעון הזה. אם הרישום עצמו נכשל הגיבוי עדיין תקין, וההתראה תגיע למחרת: בודקים קודם את הלוג של `backup-cron` («Could not record the backup time»).

תנאי: משתנה הסביבה `SENTRY_DSN` מוגדר בשירות `backup-cron` ב-Railway כהפניה `${{FoodMamkor.BACKEND_SENTRY_DSN}}`. בשירות ה-backend אין משתנה בשם `SENTRY_DSN`, השם שם הוא `BACKEND_SENTRY_DSN`. ההפניה מוגדרת ב-production מ-21/11/2026. בלעדיו הגיבוי רץ כרגיל ושום דבר לא נשלח.

