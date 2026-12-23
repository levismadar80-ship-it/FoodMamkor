# קטלוג הבדיקות האוטומטיות

כל בדיקה שרצה לבד ב-GitHub Actions, בדף אחד: מה היא בודקת, מתי היא רצה, האם
היא יכולה לחסום מיזוג, ומי מטפלת כשהיא אדומה.

**הטבלה נוצרת מהקוד.** העובדות על כל workflow (שם, מתי רץ, כמה jobs, האם
ריצה חדשה מבטלת ישנה) נקראות מ-`.github/workflows/`. ההסבר בעברית, השכבה,
מי מטפלת והמצב ב-GitHub נכתבים ביד ב-`docs/ci/catalog.tsv`.
‏`tests/test_ci_catalog.py` נכשל כש-workflow נוסף בלי שורה, כששורה מצביעה על
קובץ שנמחק, או כשהטבלה לא עודכנה. לחידוש:

```
python scripts/ci/ci_catalog.py
```

מה שאף קובץ בריפו לא מראה, ולכן נבדק אחרת:

* **מה חוסם מיזוג** נקבע ב-ruleset של GitHub, לא בקובץ. ‏`protect-staging`
  דורש `CI gate (required)`, `Deploy gate (required)` ו-`Staging health`;
  ‏`protect-main` דורש את שני הראשונים (נבדק 03/12/2026).
* **workflow כבוי** בלשונית Actions נראה בריפו כמו פעיל. העמודה «מצב» נבדקת
  מול GitHub עם `python scripts/ci/ci_catalog.py --live`.
* **CodeQL** רץ ב-default setup של GitHub (סריקת אבטחה על כל PR), בלי קובץ
  בריפו, ולכן אינו בטבלה.
* תזמונים של משימות בשרת (APScheduler): [JOBS.md](./JOBS.md).
* **שכבות הבדיקה בקוד** (vitest, pytest, Playwright, שומרים): הטבלה בסוף הדף,
  מ-`docs/ci/test-layers.tsv`. איך כותבים ומריצים כל סוג: [TESTING.md](./TESTING.md).

«ריצה חדשה מבטלת ישנה»: **כן** = push חדש (או אירוע מאותו סוג) עוצר את הריצה
הקודמת של אותו PR; **רק ריצת קוד** = רק ריצה של push או «מוכן לסקירה» עוצרת
ריצה קודמת, ותווית או עריכת תיאור מחכות בתור; **ברמת job** = התור מוגדר לכל
job בנפרד; **לא** = ריצה חדשה מחכה שהקודמת תסתיים.

השכבות, מהמוקדם למאוחר: **שער מיזוג** (חובה לפני מיזוג) · **בדיקה ב-PR**
(רצה על PR, לא חוסמת לבד) · **אחרי מיזוג** · **ניטור מתוזמן** · **תחזוקה** ·
**כלי ידני** (רץ רק כשמישהי לוחצת).

<!-- BEGIN GENERATED: ci-catalog (scripts/ci/ci_catalog.py) -->
34 workflows · 32 פעילים · 2 כבויים ב-GitHub · 15 רצים על PR · 13 מתוזמנים · 3 ידניים בלבד.

### שער מיזוג

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `deploy.yml` | Deploy | ב-PR: בדיקת חוזה ה-API ומוכנות הפריסה, מסוכמת ב-«Deploy gate». אחרי מיזוג: פריסה מחדש של ה-backend ב-Railway. | push → main/staging<br>PR → main/staging (opened, synchronize, reopened, ready_for_review)<br>ידני | 7 | רק ב-PR | כן (Deploy gate, ב-staging וב-main) | ה-thread שפתח את ה-PR; אחרי מיזוג, קפטן המיזוג | פעיל |
| `ios-safari-check.yml` | iOS Safari check (simulator) | שער האייפון ב-PR לשחרור (base main): החלקת Back ב-staging באפליקציית WKWebView קטנה בסימולטור, ותזמון מהלוג של WebKit. ידנית מריץ גם את סבבי ה-Safari. | PR → main (opened, synchronize, reopened, ready_for_review)<br>ידני | 1 | רק ב-PR | לא עדיין (יהיה חובה ב-main אחרי ש-#6256 על staging) | ה-thread שפתח את ה-PR לשחרור; קפטן המיזוג | פעיל |
| `pr-checks.yml` | PR Checks | כל הבדיקות של הקוד ב-PR: build, pytest, vitest, ruff, mypy, knip, tsc, guards של הריפו, pip-audit, npm audit. מסוכמות ב-«CI gate». | ידני<br>PR → staging/main (opened, synchronize, reopened, ready_for_review, labeled, unlabeled, edited) | 21 | רק ריצת קוד | כן (CI gate, ב-staging וב-main) | ה-thread שפתח את ה-PR | פעיל |
| `pr-screenshots.yml` | PR screenshots | ב-PR מוכן לבדיקה: מצלם את העמודים שהשתנו (טלפון 390 WebKit, מחשב 1280 Chromium) מהבנייה של ה-PR מול staging, מעלה ומקשר בתגובה, ומפרסם את הסטטוס «PR screenshots» (כללים 23, 38). הקריאה של «Visual review» בתשלום, ורצה רק עם התווית merge-queue או בהרצה ידנית. גם השלמה ל-PR פתוח (התווית merge-queue או הרצה ידנית עם pr). | PR → staging (opened, synchronize, reopened, ready_for_review, labeled)<br>ידני | 2 | כן | לא עדיין (יהיה תנאי תור אחרי פיילוט) | ה-thread שפתח את ה-PR | פעיל |
| `staging-health.yml` | Staging health | האם staging אדום לפי ריצת ה-E2E האחרונה שבאמת רצה (כלל 41). מפרסם status על כל PR. | PR → staging (opened, synchronize, reopened, labeled, unlabeled)<br>אחרי workflow אחר → staging (completed) אחרי E2E Tests | 1 | כן | כן (Staging health, ב-staging) | קפטן המיזוג | פעיל |
| `workflow-lint.yml` | Workflow lint | ב-PR שמשנה workflow או action מקומי: actionlint ו-zizmor על הקבצים שהשתנו, ונכשל רק על ממצא שה-PR מוסיף (scripts/ci/workflow-lint.sh). תנאי בתור של Mergify רק כשה-PR נוגע ב-.github/workflows או .github/actions. | PR → staging/main רק כשקבצים מסוימים השתנו | 1 | כן | כן (תנאי תור ב-Mergify, רק ל-PR שנוגע ב-workflows) | ה-thread שפתח את ה-PR | פעיל |

### בדיקה ב-PR

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `claude-review.yml` | Claude PR Review | סקירת קוד אוטומטית של Claude על PR. כבויה מ-08/11 עד MEH-569; הסוקר הוא subagent טרי (כלל 5a). | PR (opened, synchronize, ready_for_review) רק כשקבצים מסוימים השתנו | 1 | כן | לא | — | כבוי ב-GitHub |
| `dependency-audit.yml` | Dependency Audit | חולשות ידועות (CVE) בחבילות Python ו-npm, כשקבצי התלויות משתנים ופעם בשבוע. | PR → staging/main רק כשקבצים מסוימים השתנו<br>תזמון `0 3 * * 1` UTC<br>ידני | 2 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR; ריצה שבועית, thread תחזוקה | פעיל |
| `e2e.yml` | E2E Tests | כל בדיקות Playwright בדפדפן: ב-PR רק בבאץ׳ של תור המיזוג (Mergify) או עם תווית run-e2e (מ-21/12; עם התווית רצות רק הבדיקות שהשינוי נוגע בהן, לפי מפת הדפים מריצות staging, MEH-4467; הבאץ׳ תמיד מלא), בכל push ל-staging שנוגע ב-frontend, ובלילה (Chromium + WebKit). ב-PR גם תקציב Lighthouse על הבנייה של ה-PR, אזהרה בלבד. | PR → staging/main (opened, synchronize, reopened, labeled, ready_for_review)<br>push → staging<br>ידני<br>תזמון `30 1 * * *`, `30 2 * * 0` UTC | 7 | רק ב-PR | לא ישירות: «E2E gate» לא ב-ruleset, נאכף ע״י כללים 39–41 וע״י Staging health | ה-thread שפתח את ה-PR; ריצת לילה אדומה, ה-thread של בדיקות לא יציבות | פעיל |
| `i18n-icu-parity.yml` | ICU plural parity (he ↔ en) | צורות רבים זהות בעברית ובאנגלית בקבצי התרגום. | PR → staging/main רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR | פעיל |
| `migration-timing.yml` | Migrations on a copy of staging | מריץ את המיגרציות החדשות של ה-PR על עותק של ה-DB של staging: כמה זמן כל אחת לקחה, אילו טבלאות נכתבו מחדש, והאם נכשלה על נתונים אמיתיים. | PR רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | לא (מי שממזג PR עם מיגרציה קורא את הסיכום קודם) | ה-thread שפתח את ה-PR | פעיל |
| `skills-audit.yml` | Skills Supply Chain Audit | שרשרת האספקה של ה-skills: כל skill מאושר וה-hash שלו תואם. | PR → staging/main רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR | פעיל |
| `squawk.yml` | squawk on new migrations | בודק את ה-SQL של כל מיגרציה חדשה ב-PR (squawk): פקודה שתנעל טבלה בייצור, עמודת NOT NULL בלי ברירת מחדל, מחיקת עמודה או טבלה. | PR רק כשקבצים מסוימים השתנו | 1 | כן | לא (מי שממזג PR עם מיגרציה קורא את התוצאה קודם) | ה-thread שפתח את ה-PR | פעיל |
| `vrt-update.yml` | VRT baseline update | מייצר מחדש צילומי בסיס של בדיקות ויזואליות, כשמוסיפים ל-PR תווית vrt-regen:home (או דף אחר) או ידנית. | ידני<br>PR (labeled) | 1 | כן | לא | ה-thread שביקש | פעיל |

### אחרי מיזוג

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `changelog.yml` | Update CHANGELOG | עדכון CHANGELOG אוטומטי. כבוי; CHANGELOG נכתב ב-PR docs נפרד (כלל 31). | push → staging רק כשקבצים מסוימים השתנו | 1 | — | לא | — | כבוי ב-GitHub |
| `post-deploy-checks.yml` | Post-deploy checks | אחרי כל פריסה: smoke לפרודקשן, קישורים שבורים, כותרות אבטחה, Lighthouse, בדיקת רינדור עם rollback אוטומטי. | push → staging/main<br>תזמון `17 3 * * 0` UTC<br>ידני | 1 | כן | לא (אחרי מיזוג) | קפטן המיזוג | פעיל |
| `post-merge-lock-check.yml` | Post-merge lock check | uv.lock תואם ל-pyproject.toml אחרי כל מיזוג ל-staging. | push → staging | 1 | — | לא (אחרי מיזוג) | קפטן המיזוג | פעיל |
| `release-check.yml` | Release check | כל שעה: שגיאות ואיטיות של הגרסה החדשה ב-production מול הגרסה התקינה האחרונה, מ-Sentry (docs/SLO.md). פותח issue כשהגרסה גרועה יותר או כשאין תשובה, וסוגר לבד. לא מחזיר גרסה אחורה. | תזמון `37 * * * *` UTC<br>ידני | 1 | לא | לא | ספיר מקבלת את ה-issue; שיחה בפרויקט מטפלת | פעיל |
| `sync-generated-conflicts.yml` | Sync generated-file conflicts | אחרי כל מיזוג ל-staging: PR בתור שמתנגש רק בקבצים שנוצרים אוטומטית מקבל מיזוג של staging ובנייה מחדש של הקבצים (scripts/merge-staging.sh), ונדחף בטוקן של GitHub App. לא רץ עד שיש את הסודות MEH_SYNC_APP_ID ו-MEH_SYNC_APP_PRIVATE_KEY. | push → staging<br>ידני | 1 | לא | לא | ה-thread שפתח את ה-PR (ההתנגשות שנשארה מופיעה בסיכום הריצה) | פעיל |

### ניטור מתוזמן

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `backup-restore-verify.yml` | Backup restore drill | תרגיל שחזור גיבוי שבועי: dump, שחזור למסד ריק, אימות. | תזמון `0 4 * * 1` UTC<br>ידני | 2 | לא | לא | thread תחזוקה | פעיל |
| `codeql.yml` | CodeQL | סריקת אבטחה של הקוד (CodeQL) ב-JavaScript/TypeScript, Python ו-GitHub Actions. רצה על כל PR ל-staging שנוגע בקוד (לא על שינויי מסמכים בלבד), אחרי כל מיזוג אליו, ופעם בשבוע (ראשון 03:17 UTC). | push → staging רק כשקבצים מסוימים השתנו<br>PR → staging רק כשקבצים מסוימים השתנו<br>תזמון `17 3 * * 0` UTC<br>ידני | 1 | רק ב-PR | לא | ה-thread שפתח את ה-PR; ממצא פתוח מופיע ב-Security, Code scanning | פעיל |
| `golden-path.yml` | Golden path | שבעת חשבונות ה-golden path עוברים על staging: פעם בשבוע (שני 04:00 UTC) וידנית לפני גרסה. ריצה מתוזמנת שנכשלת פותחת ci-alert שמגיע ל-Linear. | ידני<br>תזמון `0 4 * * 1` UTC | 1 | לא | לא | ה-thread התורן (issue עם תווית ci-alert) | פעיל |
| `placeholder-search-cron.yml` | Placeholder search rot | חיפוש שבועי של טקסטים זמניים שנשכחו באתר. | תזמון `0 5 * * 0` UTC<br>ידני | 1 | — | לא | thread תחזוקה | פעיל |
| `recurring-checks.yml` | Recurring checks | שבועי: כל שומרי הריפו והקטלוג מול ה-workflows. חודשי: גרסה ראשית של MCP ותזכורת לבדיקות עם AI. חודשי (ב-4): בדיקת מוטציות על קוד הכסף וההרשאות. שבועי (א׳): סט הזהב של קוראי ה-AI על staging. רבעוני: תזכורת לפרטיות, תקנון ונגישות. פותח issue ב-GitHub רק כשיש ממצא. | תזמון `40 4 * * 1`, `23 6 1 * *`, `23 7 2 1,4,7,10 *`, `13 8 * * 0`, `17 22 3 * *`, `17 5 * * *` UTC<br>ידני | 6 | לא | לא | thread תחזוקה | פעיל |
| `scheduled-failure-alert.yml` | Scheduled failure alert | כשריצה מתוזמנת או ריצה על main נכשלת, פותח issue אחד לכל workflow עם תווית ci-alert ומשייך אותו לספיר, ומוסיף תגובה כשהוא כבר פתוח. | אחרי workflow אחר (completed) אחרי Backup restore drill, Dependency Audit, Deploy, Post-deploy checks, iOS Safari check (simulator), Placeholder search rot, E2E Tests, Golden path | 1 | לא | לא | ה-thread התורן (issue עם תווית ci-alert) | פעיל |
| `uptime.yml` | Uptime probe | האתר והשרת עונים (חי + מוכן), כל 30 דקות. שני כישלונות ברצף פותחים issue. | תזמון `*/30 * * * *` UTC<br>ידני | 1 | לא | לא | ה-thread התורן (issue עם תווית uptime) | פעיל |

### תחזוקה

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `cancel-closed-pr-runs.yml` | Cancel runs of a closed PR | כש-PR נסגר או ממוזג, מבטל את הריצות שלו שעדיין ממתינות או רצות (רק אירועי pull_request של הענף שלו). | PR (closed) | 1 | לא | לא | קפטן המיזוג | פעיל |
| `pr-reconcile.yml` | PR reconcile (Linear) | השוואה שבועית בין PRs לכרטיסי Linear (dry-run). | תזמון `0 6 * * 0` UTC<br>ידני | 1 | לא | לא | thread תחזוקה | פעיל |
| `stale-pr-runs.yml` | Reclaim stale PR checks | מבטל בדיקות ישנות שממתינות בתור אחרי מיזוג, החלפת גרסה או מעבר לטיוטה. הפעלה ידנית מציגה דוח בלבד. | תזמון `23 * * * *` UTC<br>ידני | 1 | לא | לא | צוות הפיתוח | פעיל |
| `stale.yml` | Stale PR sweep | מסמן PR שלא זז 7 ימים, וסוגר אחרי 7 נוספים. | תזמון `0 6 * * *` UTC<br>ידני | 1 | — | לא | — | פעיל |

### כלי ידני

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `cls-measure.yml` | CLS measurement (manual) | מדידת קפיצות פריסה (CLS) של דף אחד. | ידני | 1 | — | לא | מי שהריצה | פעיל |
| `iphone-real-device.yml` | Real iPhone check (BrowserStack) | Back בהחלקה על iPhone אמיתי ב-BrowserStack, וחיפוש פריים שחור בווידאו. לא עושה כלום בלי הסודות BROWSERSTACK_USERNAME ו-BROWSERSTACK_ACCESS_KEY. | push → feature/meh-4167-** רק כשקבצים מסוימים השתנו<br>ידני | 1 | לא | לא | ה-thread שהפעיל אותו | פעיל |
| `load-test.yml` | Load test (manual) | בדיקת עומס מול staging. | ידני | 1 | לא | לא | מי שהריצה | פעיל |
| `staging-smoke.yml` | Staging smoke | הרשמת בית עסק מקצה לקצה מול staging. ידני בלבד. | ידני | 1 | לא | לא | מי שהריצה | פעיל |
<!-- END GENERATED -->

## שכבות הבדיקה בקוד (MEH-4248)

הטבלה למעלה היא **מתי** בדיקות רצות. הטבלה הזאת היא **מה** הן: שורה לכל
שכבה, ולא שורה לכל טסט. רשימה של אלפי קבצים מתיישנת ואף אחת לא קוראת אותה;
טסט נמצא לפי התיקייה של השכבה שלו. כך עושות גם Google
([Test sizes](https://testing.googleblog.com/2010/12/test-sizes.html)) ו-Microsoft
([L0–L3](https://learn.microsoft.com/devops/develop/shift-left-make-testing-fast-reliable)):
הרמה קובעת במה טסט מותר לו להיות תלוי, ורוב הבדיקות צריכות להיות ברמות
הנמוכות, המהירות
([פירמידת הבדיקות](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html)).

הרמות: **L0** בלי שרת ובלי רשת, שניות · **L1** עם מסד נתונים של בדיקות ·
**L2** דפדפן מול אתר שרץ · **L3** מול staging או ריצה ארוכה, לא בכל PR.

**איפה לשים טסט חדש:** ברמה הנמוכה ביותר שיכולה לתפוס את הבאג. פונקציה או
רכיב → L0. נתיב API או הרשאה → L1. מסלול שעובר בין כמה מסכים → L2.

מספר הקבצים נספר מהעץ בכל הרצה של הסקריפט, ולכן הוא נכון ליום הרצתו האחרונה; טסט חדש לא מכשיל PR בגלל מספר ישן. ההסבר, ה-glob וה-job נכתבים ביד ב-`docs/ci/test-layers.tsv`.
‏`tests/test_ci_catalog.py` נכשל כש-glob לא מוצא אף קובץ, כש-job ששורה מצביעה
עליו לא קיים באף workflow, או כשהטבלה לא עודכנה.

<!-- BEGIN GENERATED: test-layers (scripts/ci/ci_catalog.py) -->
קבצים לפי רמה: L0 1766 (58%) · L1 1036 (34%) · L2 233 (8%) · L3 8 (0%).

| רמה | שכבה | מה היא תופסת | איפה בקוד | קבצים | איזה job מריץ | מתי |
|---|---|---|---|---|---|---|
| L0 | שומרי ריפו | כללי עבודה שאפשר לבדוק בקוד: שם ענף, גודל קובץ, מסמך שלא עודכן, שורת ראיה חסרה בתיאור ה-PR | `scripts/checks/*.sh` | 117 | `Repo guards` | כל PR, גם מסמכים בלבד |
| L0 | בדיקה סטטית | שגיאות קוד בלי להריץ אותו: סגנון, טיפוסים, קוד מת, שבירת build | — | — | `Backend lint (ruff)` · `Backend mypy (ratchet)` · `Frontend tsc strict (ratchet)` · `Frontend Knip (dead-code ratchet)` · `Frontend build (Next.js)` | PR שנוגע בקוד |
| L0 | יחידה בצד הלקוח (vitest) | רכיב או פונקציה אחת, בלי שרת ובלי דפדפן אמיתי | `frontend/__tests__/**/*.test.*` | 1649 | `Frontend unit tests (vitest)` | PR שנוגע ב-frontend |
| L1 | שרת ומסד נתונים (pytest) | נתיבי API, הרשאות ולוגיקה, מול מסד נתונים אמיתי של בדיקות | `tests/test_*.py` | 1036 | `Backend tests (pytest)` | PR שנוגע ב-backend |
| L2 | זרימות בדפדפן (Playwright) | מסלול שלם של משתמשת בדפדפן מול תצוגה מקדימה של Vercel: הרשמה, חיפוש, הזמנה | `frontend/e2e/flows/**/*.spec.ts` | 162 | `Playwright E2E (Vercel preview)` | PR שנוגע בקוד או עם run-e2e (לא בטיוטה), push ל-staging שנוגע ב-frontend, לילה. במצב פרטי: רק run-e2e ולילה |
| L2 | השוואת מסכים (VRT) | שינוי ויזואלי לא מכוון מול תמונת בסיס | `frontend/e2e/visual/**/*.spec.ts` | 6 | `Playwright E2E (Vercel preview)` | יחד עם זרימות הדפדפן |
| L2 | Safari (WebKit core) | באגים שמופיעים רק ב-Safari, ברשימת specs קבועה | `frontend/e2e/webkit-core.txt` | 65 | `Playwright E2E (WebKit core — blocking)` | PR עם run-e2e; push ל-staging רק במצב ציבורי |
| L3 | מסלולי זהב על staging | הליכה מלאה של כל סוג משתמשת על staging עם נתונים אמיתיים | `frontend/e2e/golden/*.spec.ts` | 8 | — | ידני (--project=golden), לפני גרסה |
| L3 | מוטציות בקוד כסף והרשאות | טסטים שעוברים גם כשהקוד שבור, בקבצי הכסף וההרשאות | `scripts/mutation/run.sh` | — | — | פעם בחודש (`recurring-checks.yml`, job `mutation`), וידנית ב-PR שנוגע בקבצים האלה (כשעתיים) |
<!-- END GENERATED: test-layers -->
