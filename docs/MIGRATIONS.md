# מהמקור — מדריך מיגרציות (Alembic)

> **Baseline:** `ef8fb1858f5b` — 34 טבלאות (ללא `alembic_version`). מוטמע על staging ו-production.
> **Alembic הוא הסמכות היחידה לשינויי סכמה.** ⚠️ **`Base.metadata.create_all` עדיין על נתיב ה-boot** — `backend/app/startup.py:150`, בתוך `_run_db_init_sync`. השורה הזו אמרה קודם שהוא «הוסר מ-boot path ב-MEH-267», וזה **לא נכון**: MEH-267 הסיר את `_migrate_columns()`, ‏ADR-003 §Consequences שימר את `create_all` במפורש כרשת ביטחון ל-dev/CI, ו-MEH-352 (27/04, *אחרי* MEH-267) דווקא **הוסיף** אותו — ‏DB ריק ⇒ `seed()` קרס. תוקן 01/09 מול הקוד. שאלת ההסרה שייכת ל-MEH-2219 — אל תסירי אותו מכאן.
>
> **למה זה לא סותר את «סמכות יחידה» בפרודקשן:** ה-`Dockerfile` מריץ את המיגרציות לפני uvicorn: ב-staging דרך `backend/scripts/migrate_on_boot.py`, שמריץ `alembic upgrade head` חוץ ממצב rollback שבו ה-DB כבר מקדים את ה-image (MEH-2903); ב-production עדיין `alembic upgrade head` ישירות, עד v1.5.1. בסביבות האלה `create_all` בכלל לא נקרא (`startup.py`, ‏MEH-2219), ובפיתוח מקומי הוא מוסיף רק טבלאות חסרות. הוא **אינו** מוסיף עמודות לטבלה קיימת — רק טבלאות חסרות — ולכן אינו יכול להסביר דריפט ברמת עמודה. ‏`alembic check` ב-CI (job ה-pytest ב-`pr-checks.yml`) חוסם טבלה שקיימת במודלים ואין לה revision.
> **גיבוי ושחזור:** מיגרציות מתקנות סכמה; גיבויים מתקנים data. ל-runbook של גיבוי/שחזור Postgres ראו [docs/BACKUPS.md](./BACKUPS.md).

---

## הוספת עמודה חדשה

```bash
cd backend

# 1. הוסיפי את השדה ב-ORM (backend/app/models/ — הקובץ של התחום, למשל catalog.py; טבלאות הליבה ב-models.py)
#    לדוגמה: new_field = Column(String, nullable=True)

# 2. צרי revision אוטומטי
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mehamakor_dev \
  .venv/bin/alembic revision --autogenerate -m "add_new_field_to_producers"

# 3. בדקי את הקובץ שנוצר ב-backend/alembic/versions/
#    ודאי שה-upgrade() + downgrade() נכונים לפני הֶמשך

# 4. החלי מקומית
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mehamakor_dev \
  .venv/bin/alembic upgrade head

# 5. בדקי שהסכמה תואמת
psql -h localhost -U postgres -d mehamakor_dev -c "\d producers"
```

> **חשוב:** תמיד הוסיפי `nullable=True` לעמודות חדשות על טבלאות קיימות — NOT NULL ללא ברירת מחדל ייכשל על שורות קיימות.

---

## Expand-Contract לשינויים מסוכנים

שינויי סכמה מסוכנים — `DROP COLUMN` / `RENAME COLUMN` / שינוי טיפוס / הוספת `NOT NULL` על עמודה קיימת / היפוך כיוון FK — חייבים לעבור דרך **Expand-Contract**. תיעוד מלא ומחייב: [ADR-007](./decisions/ADR-007-expand-contract-schema-changes.md). 4 שלבים, 4 PRs נפרדים, soak של ≥7 ימים על staging לפני Phase 4 (`[DESTRUCTIVE]` בכותרת ה-PR).

1. **Phase 1 — Expand:** ADD עמודה/טבלה/אינדקס. Backfill ב-loop של `UPDATE` עם `LIMIT`, לא בגוף ה-migration.
2. **Phase 2 — Dual-write:** כתיבות ל-old וגם ל-new. קריאות עדיין מ-old.
3. **Phase 3 — Read cutover:** קריאות עוברות ל-new בכל ה-surfaces. old נשאר ל-rollback.
4. **Phase 4 — Contract:** `DROP` של old. תנאי-קדם (כל ארבעה): 7-day soak ✓, R2 backup ≤24h ✓, ללא dual-write divergence ✓, traffic על ה-new endpoint מוודא כתיבות אמיתיות ✓.

**לפני Phase 4, release אחד קודם: העמודה יוצאת מהמיפוי של המודל ומתשובות ה-API (MEH-903).** המיגרציה רצה כשהשרת הקודם עוד עונה. אם ה-`SELECT` או ה-`INSERT` שלו מזכיר עמודה שנמחקה, כל דף עסק, כל רשימה וכל הרשמה נופלים עד שהוא מוחלף. איך: העמודה נשארת רק ב-`__table_args__` (כדי ש-`alembic check` יעבור) ושמה נכנס ל-`__mapper_args__["exclude_properties"]`. עמודת `NOT NULL` צריכה לפני כן ברירת מחדל ב-DB. **`deferred(...)` לא מספיק:** הוא מוציא את העמודה מה-`SELECT` בלבד, וה-`INSERT` ממשיך לכתוב אותה. דוגמה: ה-revisions `3e34086fbb85` (ברירת המחדל ב-DB, לפני ההוצאה מהמיפוי) ו-`8ec6d047f15a` (המחיקה), וטסט הלוך-חזור ב-`tests/test_meh903_old_columns_not_loaded.py`.

דוגמה קנונית: MEH-291 (Phase 1-3) → **MEH-1854** (Phase 4) — availability-state consolidation.

> **תוקן ב-MEH-1857 (02/08).** השורה הזו הפנתה ל-MEH-456 כטיקט ה-Phase 4. **הטיקט הזה אינו קיים ב-Linear** (נבדק 02/08 — `Could not find referenced Issue`). כלומר המדריך שמחייב Expand-Contract הצביע בעצמו על שלב contract שאף אחד לא פתח, וה-overlap של MEH-291 — שהוגדר ל-**7 ימים** — נמשך ~14 חודשים. זה המופע הרביעי של אותה מחלקה שנמצא באותו ציד, והוא הסיבה שהסקשן הבא קיים.

---

## קטגוריות מערכת: `categories.is_system` (revision `b7d3e5a9c1f4`, PR #3392)

18 הקטגוריות שה-seed זורע (`CATEGORIES` ב-`backend/seed_data.py`) מסומנות `is_system = true`. קטגוריה שנוצרה באדמין היא `false`, ערך ברירת המחדל של העמודה.

- ה-backfill במיגרציה סימן את השורות לפי `name`, ולא לפי `slug`: השם הוא UNIQUE, והוא גם ה-conflict key של ה-seed (`CATEGORY_CONFLICT_KEY`).
- ‏`seed_categories` כותב `is_system=True` בעצמו. ב-DB חדש המיגרציות רצות לפני ה-seed, ולכן ה-backfill לבדו היה משאיר את השורות `false`.
- שינוי שם או מחיקה של קטגוריית מערכת נחסמים באדמין, עם 422 והודעה בעברית (`update_category` / `delete_category` ב-`backend/app/routers/admin_extra.py`, ‏PR #3443). **שינוי שם של קטגוריית מערכת נעשה במיגרציה**, אף פעם לא בפאנל.
- הפרונט מזהה קטגוריה לפי `slug` בלבד (`frontend/lib/category-taxonomy.js`, ‏`frontend/lib/map-chips.js`, ‏PR #6186). שם בעברית הוא תצוגה בלבד.

---

## שער LEGACY-expiry — לכל overlap יש תאריך תפוגה (MEH-1857)

**כשפותחים expand, קובעים מתי ה-contract קורה.** לא "ב-PR נפרד", לא "אחר כך" — תאריך.

```
LEGACY(YYYY-MM-DD, MEH-1234)
```

בכל הערה, לצד הטקסט שהייתם כותבים ממילא. התאריך = מתי ה-overlap חייב להיעלם; הטיקט = מי מסיר אותו.

`scripts/checks/legacy-expiry-check.sh` סורק את `backend/` ו-`frontend/` ו**נכשל** כאשר:

| מצב | התנהגות |
| -- | -- |
| התאריך עבר | ❌ נכשל, מדפיס `file:line` + הטיקט |
| מרקר **malformed** (בלי תאריך ISO או בלי טיקט) | ❌ נכשל — מרקר שלא יכול לפוג הוא בדיוק הפרצה שמחזירה את הבעיה |
| התאריך היום או בעתיד | ✅ עובר |
| הערת "legacy" רגילה **בלי** המרקר | ✅ מתעלם — ראו grandfather למטה |

**אפס עריכות workflow.** הסקריפט יושב ב-`scripts/checks/`, ו-`run-all.sh` מגלה אותו לבד תחת ה-job הנדרש **Repo guards** — זו בדיוק הסיבה שהתיקייה קיימת (`.github/workflows/**` הוא CC-deny, MEH-671). אומת: הדיספצ'ר עבר מ-9 ל-**10 guards ran**, עם `PASS legacy-expiry-check`.

### escape hatch — א-סימטרי בכוונה

`guard-ok: <reason>` (במוסכמה של [`scripts/checks/README.md`](../scripts/checks/README.md)) משתיק ממצא **malformed** — ו**לעולם לא** ממצא **expired**.

ה-hatch נועד ל"השער זיהה את השורה הזו לא נכון": הערה ב-`backend/` שמצטטת את תבנית המרקר בזמן שהיא מסבירה את המוסכמה נראית לסורק בדיוק כמו מרקר אמיתי. זה false positive ומגיע לו פתח.

תאריך שפג אינו זיהוי שגוי — הוא **הממצא**. השתקה שלו הייתה בונה מחדש את החור שהשער סוגר: הערה אחת וה-overlap פטור לנצח, כלומר אותה פרצה של "מרקר בלי תאריך" בתחפושת. כדי להפסיק כישלון תפוגה — או מסיימים את ה-contract, או מזיזים את התאריך במקום שreviewer רואה.

### איך מאריכים

עורכים את התאריך ב-PR שעובר review. זו הנקודה: ההארכה הופכת ל**החלטה גלויה** במקום לשכחה שקטה. שתי האפשרויות — לסיים את ה-contract או להאריך במודע — הן שתיהן החלטות, וזה ההבדל מהמצב הקודם.

### Grandfather (מכוון)

הערות "legacy" קיימות **בלי** המרקר אינן נסרקות, ואין סריקה רטרואקטיבית. השער מכסה חוב **חדש** ואת שלושת האתרים שנזרעו. סריקה רטרואקטיבית הייתה מייצרת קיר אדום בלי בעלים לכל שורה — ושער שאי אפשר להוריק הוא שער שמכבים.

### שלושת המרקרים החיים

| קובץ | טיקט | מה זה |
| -- | -- | -- |
| `producer_me.py:418` | MEH-1854 | dual-write של MEH-291 — חלון 7 ימים שנמשך ~14 חודשים |
| ~~`models.py:119`~~ | MEH-1855 | ~~`starting_price_label` — alias שהבעלות עליו **התהפכה**~~ — **הוסר (03/09, chunk 2, revision `9849fab1637a`)**: ה-contract בוצע, העמודה נמחקה והמרקר איתה. הדוגמה הראשונה בריפו של מרקר שהגיע ל-contract לפני התאריך שלו |
| `models/catalog.py:45` | MEH-1857 | `products.price_range` — ה-follow-up שהוא מפנה אליו מעולם לא נפתח; מפנה לטיקט הזה עד שייפתח אחד אמיתי |
| `alembic/versions/9494f32ec563_meh4443_bool_defaults_backfill.py` | MEH-4443 | Expand של 26 עמודות כן/לא (ברירת מחדל בשרת + מילוי NULL, 14/12). ה-Contract (`SET NOT NULL`, מריץ שוב את ה-UPDATE, מוציא את שורות `bool_null` מ-`tests/table_rules_exempt.txt`) עד 31/01/2027, שחרור אחרי ה-Expand |
| `services/producer_approval.py` (`SLUG_UNIQUE_CONSTRAINTS`) | MEH-4443 | מקבל גם את השם הישן `producers_slug_key` עד ש-production מריץ את `5c1e9a7d3b20` (שינוי שמות האילוצים, 15/12). מוחקים את השם הישן עד 28/02/2027 |

### הרצה

```bash
bash scripts/checks/run-all.sh                          # כל השערים (כולל זה)
bash scripts/checks/legacy-expiry-check.sh              # רק זה
bash scripts/checks/legacy-expiry-check.sh --self-test  # מוכיח שהוא מבחין
```

ה-`--self-test` רץ מול `scripts/fixtures/legacy-expiry-fixture.txt` — **חמישה** מקרים: פג-תוקף, עתידי, malformed, grandfathered, ו-malformed-שהושתק-ב-guard-ok — ומאמת גם את **הספירות**, לא רק את קוד היציאה. שער שנכשל מהסיבה הלא נכונה, או שמסמן גם את המרקר העתידי, אינו עושה את עבודתו. הריצו אותו לפני שסומכים על ירוק כלשהו.

⚠️ **אל תכתבו את התבנית המילולית `LEGACY(` בתוך `backend/` או `frontend/`** אלא כמרקר אמיתי — הסורק מוצא את המחרוזת בכל מקום, כולל בתוך תיעוד של המוסכמה עצמה. (זה קרה ב-fixture בזמן הכתיבה: הפרוזה שהסבירה את case 3 הכילה את התבנית והספירה קפצה מ-1 ל-3. התיעוד של המוסכמה חי כאן ב-`docs/` וב-`scripts/`, ששניהם מחוץ לסריקה.)

### מה השער מגן עליו — רישום בעלות הדאטה (MEH-2145)

השער למעלה אוכף **תאריך**. הוא לא אומר דבר על השאלה שקדמה לו: לאיזו עובדה יש
שדה קנוני אחד, ומי רשאי לכתוב אליו. זה [docs/DATA_OWNERSHIP.md](./DATA_OWNERSHIP.md)
— טבלה של עובדה → שדה קנוני → עורך יחיד → aliases מיושנים → כרטיס contract.

השניים משלימים ואינם חופפים, וכדאי לשמור על ההפרדה:

| | מה הוא אוכף | המנגנון |
|---|---|---|
| שער ה-LEGACY (MEH-1857) | ש-overlap **ייגמר** בתאריך שהוצהר | מרקר בקוד + `legacy-expiry-check.sh` |
| רישום הבעלות (MEH-2145) | שדה שנסגר לכתיבת בעלת העסק **לא יחזור** בשקט | `backend/app/data_ownership.py` + `tests/test_data_ownership.py` |

הרישום הוא **fitness function**, לא מנעול: מותר להחזיר שדה — התנאי הוא שהעורך
שלו נשלח באותו PR, והשורה בטבלה זזה איתו. מה שאסור הוא שזה יקרה בלי ששמים לב.

**סגירת נתיב כתיבה אינה הוצאת עמודה משימוש.** ה-admin, ייבוא ה-XLSX וה-seeds
ממשיכים לכתוב לכל השדות ברישום, וערכים היסטוריים עדיין נקראים ומוגשים. מה
שנסגר הוא הנתיב היחיד שבו ה-API קיבל ערך ש**שום ממשק של בעלת עסק לא יכול היה
לייצר**, או ש**שום משטח צרכן לא היה מרנדר** — ערך שלא הייתה לה דרך לראות את
השפעתו.

---

## בדיקה מקומית לפני PR

```bash
cd backend

# Reset מלא + upgrade מאפס — מדמה את ה-CI gate
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mehamakor_dev \
  .venv/bin/alembic downgrade base

DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mehamakor_dev \
  .venv/bin/alembic upgrade head

# ודאי שהגעת ל-revision הנכון
psql -h localhost -U postgres -d mehamakor_dev \
  -tAc "SELECT version_num FROM alembic_version;"
```

ה-CI gate (`.github/workflows/pr-checks.yml`) עושה בדיוק את זה על Postgres טרי — אם לא עובד מקומית, לא יעבור ב-CI.

---

## Rollback (downgrade)

```bash
cd backend

# חזרה revision אחד אחורה
DATABASE_URL=postgresql://... .venv/bin/alembic downgrade -1

# חזרה ל-revision ספציפי
DATABASE_URL=postgresql://... .venv/bin/alembic downgrade ef8fb1858f5b

# בדיקת ה-revision הנוכחי
DATABASE_URL=postgresql://... .venv/bin/alembic current
```

**Rollback ב-Railway (production / staging):** הנוהל המלא ב-[`docs/release/ROLLBACK.md`](./release/ROLLBACK.md) §2.
- image ישן שמריץ `alembic upgrade head` ישירות **לא עולה** על DB שמקדים אותו (*Can't locate revision*), ו-Railway משאיר את הגרסה הנוכחית חיה. לכן קודם downgrade, ורק אז rollback (§2b/§2c).
- image עם `backend/scripts/migrate_on_boot.py` (MEH-2903) עולה במצב rollback אם ה-head שלו רשום ב-`alembic_lineage` (§2d).

---

## CI Migration Drift Gate

כל PR מריץ את השלבים הבאים (`.github/workflows/pr-checks.yml`):

```
Postgres 18 service (fresh DB; the major version production runs, MEH-2914)
  → alembic upgrade head          ← broken-chain gate (revision / down_revision)
  → schema_tables.py: table set (excl. alembic_version) = Base.metadata  ← MEH-4428
  → alembic check                ← MEH-492 — sole model↔migration drift gate
  → pytest
```

**כשה-gate נכשל:**
- `alembic upgrade head` נכשל → migration chain שבורה (revision חסר, down_revision שגוי) — נתפס ישירות ב-upgrade. **MEH-836** הסיר את ה-assertion על `EXPECTED_REV` / `alembic_version` (היה toil ידני; `alembic check` + upgrade מכסים את אותו class).
- «table in the models but not in the migrated database» (או ההפך) → טבלה נוספה למודלים בלי revision, או revision יצר/מחק טבלה שהמודלים לא מכירים. הפלט מונה כל טבלה בשמה.
- `alembic check` נכשל (MEH-492) → drift בין `Base.metadata` (מודלים) לסכמה ש-`upgrade head` יצרה. הסיבה הקלאסית: הוסיפי שדה ל-`models.py` בלי `alembic revision --autogenerate`. הפלט מצביע על העמודה/הטבלה החסרה. תיקון: ג'נרטי revision חדש, הריצי `upgrade head` מקומית.

טבלה חדשה לא דורשת שום שינוי ב-pr-checks.yml (MEH-4428): קבוצת הטבלאות נגזרת מ-`Base.metadata` בזמן ריצה (`scripts/ci/schema_tables.py`).

### ספירת ראשים — `alembic heads` בלבד. לא grep. (MEH-1909)

**הפקודה הסמכותית:**

```bash
cd backend && uv run alembic heads   # ראש יחיד = שורה אחת
```

`alembic upgrade head` נכשל ממילא על ריבוי ראשים (*"Multiple head revisions are present"*), אז ה-gate מכסה את זה — **אבל רק ב-job של ה-backend, שהוא paths-filtered ומדלג על PR שנוגע ב-frontend בלבד.** לכן בהכנת release, שבה סופרים ראשים ידנית מול טווח, כדאי להריץ את הפקודה במפורש.

⚠️ **אל תספרי ראשים ב-grep על הקבצים.** זו לא הקפדה תיאורטית — סקריפט אד-הוק שעשה בדיוק את זה דיווח **שני ראשים** בהכנת release #2 (MEH-1909), והשרשרת הייתה תקינה לחלוטין.

**המלכודת, כדי שלא תחזור:** קבצי revision בריפו נושאים את המחרוזת `down_revision` **גם בתוך docstrings**, בצורת פרוזה בלי מרכאות —

```python
"""
down_revision = a9f2c7d41b6e (MEH-1490 producer_google_place_id) — the single
...
"""
revision: str = "d51508a7c9e2"
down_revision: Union[str, None] = "a9f2c7d41b6e"   # ← ההשמה האמיתית, 14 שורות מתחת
```

regex עם `re.search` על `^down_revision.*=` תופס את **שורת ה-docstring** ועוצר שם. אין בה ערך מרוכאה, כלומר לא נחלץ מזהה, וההורה האמיתי לא נספר — ומי שההורה שלו לא נספר **נראה כמו ראש**.

**שתי הנגזרות, ושתיהן חלות מעבר לאלמביק:**

1. אם בכל זאת סופרים בכלי משלכן — `findall` על **כל** שורות ההשמה, וחילוץ מזהים **מרוכאים בלבד**; ו-`down_revision` יכול להיות tuple (`("a", "b")`) ב-merge revisions, אז המזהים הם רבים ולא אחד.
2. **הכלי צריך self-test על קישור שידוע כתקין.** הסקריפט המתוקן מאמת ש-`d51508a7c9e2 → a9f2c7d41b6e` נפתר לפני שהוא סופר משהו. בלי זה, "שני ראשים" ו"הכלי שבור" נראים זהה.

> ### ✅ הכלל הזה נאכף עכשיו — `scripts/checks/alembic-head-guard.sh`
>
> **הפסקה שמעליה נכתבה ב-06/08. ב-07/08 סשן אחר כתב בדיוק את אותו regex ונפל
> בדיוק באותה מלכודת** — דיווח שני ראשים על שרשרת תקינה, על אותו קובץ `meh_1508`.
> מסמך מתעד לקח; הוא לא אוכף אותו. **כלל שצריך לזכור הוא כלל שנכשל.**
>
> לכן הלקח הפך לסקריפט תחת [`scripts/checks/`](../scripts/checks/README.md),
> שרץ אוטומטית ב-job **Repo guards** (בלי עריכת workflow):
>
> ```bash
> bash scripts/checks/alembic-head-guard.sh   # exit 1 על יותר מראש אחד
> ```
>
> * **סופר ב-AST, לא ב-regex** — docstring הוא ביטוי מחרוזת, לעולם לא צומת השמה,
>   כך שהדקוי הפרוזאי אינו יכול להטעות אותו. מעדיף `alembic` אמיתי כשהוא מיובא.
> * **ה-self-test רץ ראשון בכל הרצה** ומעוגן ל**קובץ אמיתי בריפו** (`meh_1508`),
>   לא ל-fixture סינתטי: הוא מוודא שהדקוי עדיין שם, ש-regex התמים **כן** נופל
>   עליו, ושה-AST **כן** מחלץ את ההורה. אם הקובץ יאבד את הצורה הזו — הסקריפט
>   נכשל בקול, במקום לבדוק כלום בשקט.
> * **מוכיח שהוא יודע לומר "יותר מאחד"** — fixture דו-ראשי מובנה בתוכו; בלי זה
>   סקריפט שמחזיר תמיד `1` היה עובר כל בדיקה.
> * **נכשל על מזהה revision כפול** (08/12/2026) — שני קבצים עם אותו `revision`:
>   ה-AST שמר רק את האחרון ודיווח ראש אחד תקין, בזמן ש-alembic עצמו ראה מעגל
>   (`a9c3e5f7b1d2` שימש פעמיים). fixture כפול מובנה גם לזה.
>
> `uv run alembic heads` נשאר הסמכות ל-release. הסקריפט הוא השער שתופס את המקרה
> לפני שמישהי סופרת ידנית.

זה המקרה של *"validate a probe on a case whose answer you already know"* (`.claude/rules/testing.md`) על משטח שבו **עצירה שגויה יקרה במיוחד** — release שנעצר על שרשרת תקינה עולה יותר מ-grep שנכתב נכון מלכתחילה.

**מקומית, לפני PR:** `cd backend && uv run alembic check` — אם CI ייכשל, זה ייכשל מקומית קודם. דורש Postgres רץ + `alembic upgrade head` ניקיון לפני זה.

**MEH-836 — CC רשאית לכתוב migrations:** עם הסרת ה-deny על `backend/alembic/versions/**` (Edit+Write ב-`.claude/settings.json`), Claude Code יכולה לחבר revision כתוב-ביד בעצמה (hand-written, לא `--autogenerate`). ה-apply נשאר אוטומטי ב-boot של ה-Dockerfile (`alembic upgrade head`) — אין צעד ידני להחלת המיגרציה.

### אודיט DROP ב-`upgrade()` — שלוש מחלקות חומרה, לא מילה אחת (MEH-1909)

**«אפס DROPs ב-`upgrade()`» היא טענה שאסור לכתוב, כי "DROP" מכסה שתי תשובות שונות.** בהכנת release #2 גוף ה-PR טען בדיוק את זה, והוא היה **שגוי** — בעוד שמסקנת הבטיחות שנשענה עליו הייתה **נכונה**. זהו הצירוף המסוכן: משפט שקורא סומכת עליו בלי לגזור מחדש, שמסקנתו במקרה יצאה נכונה.

בכל אודיט release, סווגי כל קריאת `op.*` הרסנית ב-`upgrade()` לאחת משלוש:

| מחלקה | פעולות | משמעות | שער |
|---|---|---|---|
| **A · אובדן נתונים** | `drop_table` · `drop_column` | טבלה או עמודה נעלמת. **זו המחלקה שחוסמת release.** | חייבת להיות **0** |
| **B · סכימה בלבד** | `drop_constraint` · `drop_index` | אין אובדן נתונים. לרוב DROP+ADD להרחבה — ל-Postgres אין `ALTER … ALTER CONSTRAINT` ל-CHECK, אז זו הצורה **היחידה** לשנות תנאי | מותרת · לתעד פר-מופע |
| **C · `op.execute` גולמי** | SQL חופשי | עלול להסתיר `DROP` בטקסט | לקרוא בעין · לבדוק טוקן `DROP` |

**דוגמה חיה מהטווח של release #2:** `e4b1c72d9a35:93` מריצה `op.drop_constraint("producer_offer_type", …)` בתוך `upgrade()` ומיד אחריה `create_check_constraint` עם תנאי רחב יותר. מחלקה B: כל שורה שסיפקה את התנאי הישן מספקת את החדש, אפס אובדן, אפס סיכון rollback. **ניסוח נכון:** *"אפס `drop_table`/`drop_column` ב-`upgrade()`; `drop_constraint` אחד, מחלקה B, מתועד"* — ולא *"אפס DROPs"*.

**המכשיר: `ast`, לא grep.** כל קריאת `op.*` מיוחסת לפונקציה ש**עוטפת אותה לקסיקלית**, כולל קריאות בתוך helper ברמת המודול שה-`upgrade()` קורא לו. `grep` על קרבה למילה `downgrade` לא יכול לבצע את הייחוס הזה — והוא גם יסווג helper כזה כבטוח.

**ה-`downgrade()` הריק אינו פגם כשמדובר ב-merge revision.** גוף ה-PR טען *"כל 14 הרביזיות נושאות `downgrade()` מלא"*; בפועל **12** נושאות, ושתי ה-merge revisions ריקות **מעצם הבנייה** — merge revision מחברת שני קווי שושלת ואין לה תוכן משלה להפוך. לספור אותן כפגם מייצר אזעקת שווא; לספור אותן כמלאות מייצר טענה שקרית. לתעד בנפרד.

**כשכותבים את האודיט הזה, `check-bash-safety.sh` יחסום heredoc שמכיל `drop_table` — זו התנהגות תקינה. כתבו את הקובץ ב-Write/Edit, לא ב-`cat <<EOF`.** ה-hook חוסם **הרצה** ואינו יודע להבחין בין פקודה הרסנית לפרוזה שמצטטת אותה; כלי הקבצים הוא המסלול הנכון, לא עקיפה. **אין לרכך את ה-hook בשביל נוחות תיעוד** — בריפו שבו לפקודה הרסנית אחת יש יום רע אחד, זהו כיוון שגוי, וכלל 32 ממילא אוסר על CC להסיר אילוץ. (נתקל בפועל בהכנת release #2, בכתיבת גוף PR שציטט את הטבלה שלמעלה.)

---

## מיגרציה על עותק של staging לפני מיזוג (MEH-4458)

PR שנוגע ב-`backend/alembic/versions/` מריץ את ה-revisions החדשות, אחת אחת, על עותק טרי של ה-DB של staging (אותו תפקיד קריאה בלבד ואותן בדיקות כמו ב-Restore drill, MEH-1517). סיכום ה-job מראה לכל revision: כמה שניות לקחה, אילו טבלאות קיימות נכתבו מחדש (rewrite, למשל `ALTER TYPE`), והאם נכשלה על הנתונים האמיתיים (`NOT NULL` על שורות ריקות, `CHECK` על ערכים ישנים).

* הסקריפט: `scripts/ci/migration-timing.sh` (`--self-test` מראה מקרים ירוקים ואדומים, ורץ ב-CI לפני כל בדיקה).
* **הלוך, חזור ושוב הלוך (MEH-4467).** אחרי ה-`upgrade` הסקריפט מריץ `downgrade` וחוזר ל-`upgrade`, ומשווה את הסכמה בכל שלב: אחרי החזרה היא זהה למה שהייתה, ואחרי הריצה השנייה זהה לראשונה. `downgrade()` ריק שלא מחזיר כלום נכשל גם אם הפקודה עברה. כך עושה GitLab. מה שלא נבדק: שהנתונים עצמם חוזרים (רק הסכמה מושווית). כל revision רצה לבד, גם כשיש כמה heads.
* **כשעותק staging שונה ממה שה-revisions בונות**, החזרה תקינה גם אם היא מגיעה למה שהן בונות, וההבדל מודפס כ-notice. כך CHECK ש-Postgres מנסח אחרת אחרי שחזור לא נכשל, ושינוי שנעשה ב-staging ביד לא נזקף לחובת ה-PR.
* revision שבאמת אי אפשר להחזיר כותב בקובץ `# no-way-back: <למה, ומה עושים במקום>`; בלי סיבה זה לא נספר, והסיבה מודפסת בסיכום.
* **חוסם מיזוג:** התור (`.mergify.yml`) לא מקבל PR שנוגע ב-`backend/alembic/versions/` בלי הבדיקה הזאת ובלי squawk ירוקות.
* נכשל על שגיאה, ועל revision שלוקחת יותר מ-180 שניות (ההנחיה של GitLab למיגרציה רגילה, docs.gitlab.com/development/migration_style_guide). ב-staging יש פחות שורות מבייצור, אז הזמן כאן הוא גבול תחתון.
* טבלה שנכתבה מחדש היא אזהרה, לא כישלון: בייצור היא נעולה כל זמן השכתוב. אם היא גדולה, עדיף Expand-Contract.
* בפריסה כל ה-revisions רצות בטרנזקציה אחת, אז נעילה של הראשונה מוחזקת עד סוף האחרונה. הזמן לכל revision כאן לא מראה את זה.
* הלוג ציבורי: בשגיאה מודפסות רק שורות השגיאה, בלי `DETAIL` ובלי `[parameters: …]`, שבהן Postgres ו-SQLAlchemy שמים ערכי שורות. גם שרת ה-Postgres של ה-job לא כותב שגיאות ללוג שלו, כי GitHub מדפיס אותו בסוף הריצה.
* ענף שמאחורי staging נכשל עם הודעה לעשות merge ל-`origin/staging`.
* ה-workflow: `.github/workflows/migration-timing.yml` (רץ מ-23/12/2026; הרקע ב-`docs/ci/migration-timing.patch.md`).

## Troubleshooting

### `FAILED: Can't locate revision identified by 'xxxxxxx'`
```
down_revision ב-revision החדש מצביע על SHA שלא קיים.
פיתרון: בדקי backend/alembic/versions/ — ודאי ש-down_revision תואם ל-id של הקובץ הקודם.
```

### `connection refused` בעת הרצת alembic
```
DATABASE_URL לא מוגדר, או ה-DB לא רץ.
בדקי: echo $DATABASE_URL && psql "$DATABASE_URL" -c "\l"
```

### `Target database is not up to date`
```
alembic current ≠ alembic heads. הרצי alembic upgrade head.
```

### `Multiple head revisions`
```
שתי branches הוסיפו revisions במקביל ללא merge.
פיתרון: alembic merge heads -m "merge_parallel_revisions"
```

### `Column already exists` / `relation already exists`
```
Migration כותבת DDL ישיר (CREATE/ALTER) ללא IF NOT EXISTS.
הוסיפי IF NOT EXISTS, או השתמשי ב-op.execute עם בדיקה קודמת.
```

---

## ספירת טבלאות — נגזרת, לא נכתבת (MEH-4428)

`EXPECTED_TABLES` הוסר מ-`pr-checks.yml` ב-08/12/2026. במקומו
`scripts/ci/schema_tables.py --verify-db "$DATABASE_URL"` משווה את הטבלאות במסד
אחרי `upgrade head` לטבלאות של `Base.metadata`, אחת-אחת. בדיקה מקומית:
`backend/.venv/bin/python scripts/ci/schema_tables.py --verify-db postgresql://…`.
הסיבה: כל טבלה חדשה דרשה עריכה ב-`.github` דרך Chrome, ושני PRs עם טבלאות לא
יכלו להיות נכונים שניהם (#6022 / #6026). השוואת קבוצות גם מחמירה יותר: rename
או טבלה אחת שנוספה ואחת שנמחקה עברו את הספירה.

> **MEH-836:** `EXPECTED_REV` הוסר מ-`pr-checks.yml` — אין יותר head hardcoded לשמור מסונכרן (היה toil ידני בכל מיגרציה). drift מודל↔מיגרציה נתפס ע"י `alembic check` בלבד; chain שבורה ע"י `alembic upgrade head`. מאז MEH-4428 גם `EXPECTED_TABLES` הוסר; שום מספר בסכמה לא נשמר ביד.

## נעילות: lock_timeout ו-squawk (MEH-4275)

**מיגרציה מחכה לנעילה עד 5 שניות.** `backend/alembic/env.py` קובע `lock_timeout=5s` כערך ההתחלתי של חיבור המיגרציה. בלי זה, ALTER שמחכה מאחורי שאילתה ארוכה עוצר כל קריאה וכתיבה לטבלה עד שהשאילתה נגמרת. עם זה ה-boot נכשל אחרי 5 שניות עם `canceling statement due to lock timeout` בלוג, Railway ממשיך להגיש את הגרסה הקודמת ומנסה שוב (עד 10 פעמים, `RESTART_ON_FAILURE` ב-`.railway/railway.ts`). המגבלה חלה על כל משפט, גם נעילות שורה של backfill, ועל כל ה-revisions באותה ריצה. `SET LOCAL lock_timeout TO DEFAULT` בתוך revision מחזיר ל-5 שניות. ההמתנה לרץ מקביל (advisory lock, MEH-273) לא מוגבלת, והוא נעילת session, כך שהוא מכסה גם `autocommit_block`.

revision שצריך לחכות יותר בתוך הטרנזקציה: `op.execute("SET LOCAL lock_timeout = '30s'")`.

**CREATE INDEX CONCURRENTLY.** בתוך `autocommit_block` אין `SET LOCAL`, ו-CONCURRENTLY מחכה לכל טרנזקציה פתוחה שהתחילה לפניו בכל מסד הנתונים, לא רק לכותבות לאותה טבלה, כך ש-5 שניות היו מפילים אותו ומשאירים אינדקס INVALID. המתכון (נבדק ב-`tests/test_meh4275_migration_lock_timeout.py`):

```python
# squawk-ok: require-lock-timeout — the CONCURRENTLY recipe of docs/MIGRATIONS.md «נעילות»

def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        op.execute("DROP INDEX CONCURRENTLY IF EXISTS ix_name")  # שארית INVALID מניסיון קודם
        op.create_index("ix_name", "table", ["col"], postgresql_concurrently=True)
        op.execute("RESET lock_timeout")
```

ההמתנה כאן לא חוסמת קריאות וכתיבות (CONCURRENTLY לוקח SHARE UPDATE EXCLUSIVE). אבל טרנזקציה ארוכה (גיבוי, session שנשאר idle in transaction) עוצרת את ה-boot עד שהיא נגמרת; בזמן הזה הגרסה הקודמת ממשיכה לשרת. squawk מסמן את המתכון כ-`require-lock-timeout`, ולכן ה-revision נושא את שורת ה-`squawk-ok` שלמעלה.

**שני runners בבת אחת (MEH-4443).** `env.py` מחכה לנעילת ה-advisory בלולאה של `pg_try_advisory_lock` שסוגרת את הטרנזקציה בין ניסיון לניסיון. `pg_advisory_lock` חוסם החזיק snapshot בזמן ההמתנה, ה-build של ה-runner הראשון חיכה לו, ו-Postgres הרג אחד מהם כ-deadlock (`test_5` ב-`tests/test_meh4275_migration_lock_timeout.py`).

**squawk על כל revision חדש ב-PR** (`scripts/ci/squawk-new-revisions.sh`, workflow `squawk.yml`, squawk-cli מקובע ב-`scripts/ci/squawk/package-lock.json`). נכשל על CREATE INDEX בלי CONCURRENTLY, שינוי סוג עמודה, עמודת NOT NULL בלי default, מחיקת עמודה/טבלה, lock_timeout שבוטל, SQL שלא נקרא, ו-revision שאי אפשר להפיק לו SQL. מזהיר בלבד על CHECK/FK בלי NOT VALID (זול בטבלאות של מאות שורות) ועל `timestamp` בלי tz (עד שהקוד של שלב C ב-MEH-4443 משווה זמנים עם tz). revision שכלל לא חל עליו כותב בקובץ `# squawk-ok: <rule> — <why>`; ויתור בלי סיבה נדחה, וכל ויתור מודפס בסיכום. **ה-workflow חוסם merge** ל-PR עם revision, דרך תנאי התור ב-`.mergify.yml` (MEH-4467).

**revision שמוחק נתונים אומר איך הם חוזרים (MEH-4467).** מחיקת טבלה (`ban-drop-table`), מחיקת עמודה (`ban-drop-column`) ומחיקת שורות (`deletes-rows`) או שינוי שורות (`updates-rows`; שני כללים שלנו: `DELETE`, `TRUNCATE`, `UPDATE`, `MERGE` ו-`ON CONFLICT DO UPDATE` ב-SQL, `scripts/ci/sql_removes_rows.py`) ו-revision שאי אפשר להפיק לה SQL (`not-renderable`) עוברות רק עם ויתור שיש בו `way back:`, למשל `# squawk-ok: ban-drop-column — nothing reads it since #7000; way back: the daily backup`. «none» או «n/a» לא נחשבים דרך חזרה. ה-reviewer של כלל 5a קורא כל revision, ושורת ה-`Reviewer:` שלו חובה (`pr-evidence-guard.sh`).

**revision שמוחק או משנה מידע קיים מחכה לספיר (24/12/2026, MEH-4467).** תוספת (טבלה, עמודה nullable או עם default, אינדקס) לא מחכה לה. ויתור על `ban-drop-table`, `ban-drop-column`, `deletes-rows`, `updates-rows`, `changing-column-type`, `adding-not-nullable-field` או `not-renderable` עובר רק כשיש בקובץ גם שורה אחת עם קישור להודעה שבה היא אישרה: `# sapir-ok: https://claude.ai/code/project/…cmsg_…`. הסקריפט בודק שיש קישור, לא מה כתוב בו; ה-reviewer פותח אותו. `-- squawk-ignore` בתוך ה-SQL נדחה. revision שמריץ קוד אחר מול מסד נתונים חי (`as_sql`, `is_offline_mode`) נעצר עד ששורת `# squawk-ok: online-branch — <מה רץ שם>` אומרת מה הוא עושה, וה-reviewer קורא את זה.

## כללי בסיס לכל טבלה חדשה (MEH-4460)

`tests/test_table_rules.py` עובר על כל הטבלאות במודלים ונכשל כשטבלה חדשה:

1. בלי `created_at` ו-`updated_at`;
2. עם עמודת FK שאף אינדקס, PK או unique לא מתחיל בה (Postgres לא יוצר אינדקס ל-FK מעצמו);
3. עם עמודה בוליאנית nullable;
4. בלי שורה ב-`docs/data/retention.tsv` שאומרת כמה זמן נשמרות השורות ומי מוחק אותן.
5. עם FK שלא אומר מה קורה כשמוחקים את השורה שהוא מצביע עליה (`ondelete=`: `CASCADE` כשהשורה שייכת לה, `SET NULL` כששומרים אותה, או `RESTRICT`). ברירת המחדל של Postgres היא NO ACTION, שחוסמת מחיקה בלי הסבר (MEH-4443).

מה שחרג לפני הטסט (נמדד 8/12: 65 בלי חותמות זמן, 33 עמודות FK בלי אינדקס מלא (תוקנו ב-revision `d7528873d405`, 14/12), 26 בוליאנים nullable, 65 בלי שורת שמירה) רשום ב-`tests/table_rules_exempt.txt`, והרשימה רק מתכווצת: שורה שהפער שלה תוקן מכשילה את הטסט עד שמוחקים אותה. התיקונים עצמם הם מיגרציות שלב C של MEH-4443.

**כלל שמות לאילוצים (MEH-4443 C4, revision `5c1e9a7d3b20`, 15/12).** ‏`NAMING_CONVENTION` ב-`backend/app/database.py`: ‏`pk_<טבלה>`, ‏`fk_<טבלה>_<עמודות>_<טבלת יעד>`, ‏`uq_<טבלה>_<עמודות>`, ‏`ix_` כמו קודם. אילוצי CHECK נקראים ביד ונשארו כמו שהם. ה-revision שינה את שמות 229 האילוצים הקיימים, כל אחד לפי מה שהוא (טבלה, סוג, עמודות, טבלת יעד) ולא לפי שמו הישן, ובודק את כולם לפני השינוי הראשון.

**CHECK על אורך טקסט (MEH-4443, revision `87f92b7a76b5`, 21/12).** ה-CHECK נוסף `NOT VALID`, ואחר כך כל אחד עובר `VALIDATE` רק אם אין שורה שמורה מעל הגבול. שורה ישנה ארוכה מדי לא מפילה את ה-deploy: ה-CHECK שלה נשאר `NOT VALID` (בודק שורות חדשות ומעודכנות בלבד) וה-log של ה-migration כותב «left NOT VALID». אחרי deploy בודקים `SELECT conname FROM pg_constraint WHERE NOT convalidated AND conname LIKE 'ck_%_len'`; שורה שחזרה מקצרים ביד ומריצים `VALIDATE CONSTRAINT`. גבול חדש שווה תמיד לגבול הגדול ביותר ש-API מקבל לאותה עמודה (`tests/test_meh4443_text_length_checks.py`).

**CHECK על מחירים וכמויות (MEH-4467, revision `f4d8b1e6a3c9`, 23/12).** אותה דרך בדיוק: `NOT VALID`, ואז `VALIDATE` רק כשאין שורה שמורה שעוברת את הכלל. אחרי deploy בודקים `SELECT conname FROM pg_constraint WHERE NOT convalidated AND conname LIKE 'ck_%_amounts'`. שורה שחזרה מתקנים ביד ומריצים `VALIDATE CONSTRAINT`: עד אז כל עדכון שלה נדחה, גם של שדה אחר, והשרת מחזיר 500. עמודת מחיר, עמלה או כמות חדשה מקבלת CHECK באותו revision (`tests/test_meh4467_amount_checks.py`).

**מסד שנולד לפני Alembic (MEH-4467, revision `e5a9c3d7f1b4`, 24/12).** ה-staging נבנה ב-`create_all` ורק אחר כך סומן ב-baseline, ולכן נשארו בו ארבעה אינדקסים חסרים, שלושה מיותרים, תשעה ערכי ברירת מחדל וסוג עמודה אחד שהקוד לא מכיר. ה-revision מביא כל מסד לצורה שה-migrations בונות, ועל מסד שכבר בצורה הזאת הוא לא עושה דבר. ה-CI בודק מסד חדש, ולכן הוא לא רואה הבדל כזה במסד חי.

**תאריך לטבלה שכבר יש בה שורות (MEH-4467, revision `a6d2f8b4c1e7`, 24/12).** קודם `ADD COLUMN` בלי default, ואחריו `SET DEFAULT now()`. כך שורה ישנה נשארת NULL ורק שורה חדשה מקבלת תאריך. `ADD COLUMN … DEFAULT now()` היה כותב בכל שורה ישנה את יום ה-deploy. במודל משתמשים ב-`CreatedAt` / `UpdatedAt` (`backend/app/models/utc_datetime.py`), ו-upsert של Core קובע את `updated_at` בעצמו, כי הוא לא מריץ `onupdate`.

* ‏`env.py` מעביר ל-Alembic את ה-metadata **כרשימה**, כדי שה-revisions הישנים ימשיכו ליצור את השמות של Postgres (אלה שיש ב-production ושמיגרציות מאוחרות מוחקות לפיהם). לכן `op.create_table` / `op.create_foreign_key` **לא** מקבלים את הכלל: כל PK, FK ו-unique ב-revision חדש נקרא בשם מפורש, או דרך `op.f(...)` שה-autogenerate כותב.
* ‏`alembic check` משווה רק שמות unique. מי שבודק את כל השמות הוא `tests/test_meh4443_constraint_names.py`: מסד שעבר את כל ההיסטוריה עד head מול מסד מ-`create_all`.
