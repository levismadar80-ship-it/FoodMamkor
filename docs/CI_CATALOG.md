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
* תזמונים של משימות בשרת (APScheduler): [JOBS.md](./JOBS.md).
* **שכבות הבדיקה בקוד** (vitest, pytest, Playwright, שומרים): הטבלה «שכבות הבדיקה בקוד»,
  מ-`docs/ci/test-layers.tsv`. איך כותבים ומריצים כל סוג: [TESTING.md](./TESTING.md).

«ריצה חדשה מבטלת ישנה»: **כן** = push חדש (או אירוע מאותו סוג) עוצר את הריצה
הקודמת של אותו PR; **רק ריצת קוד** = רק ריצה של push או «מוכן לסקירה» עוצרת
ריצה קודמת, ותווית או עריכת תיאור מחכות בתור; **ברמת job** = התור מוגדר לכל
job בנפרד; **לא** = ריצה חדשה מחכה שהקודמת תסתיים.

השכבות, מהמוקדם למאוחר: **שער מיזוג** (חובה לפני מיזוג) · **בדיקה ב-PR**
(רצה על PR, לא חוסמת לבד) · **אחרי מיזוג** · **ניטור מתוזמן** · **תחזוקה** ·
**כלי ידני** (רץ רק כשמישהי לוחצת).

<!-- BEGIN GENERATED: ci-catalog (scripts/ci/ci_catalog.py) -->
### שער מיזוג

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `deploy.yml` | Deploy | ב-PR: בדיקת חוזה ה-API ומוכנות הפריסה, מסוכמת ב-«Deploy gate». אחרי מיזוג: פריסה מחדש של ה-backend ב-Railway. | push → main/staging<br>PR → main/staging (opened, synchronize, reopened, ready_for_review)<br>ידני | 7 | רק ב-PR | כן (Deploy gate, ב-staging וב-main) | ה-thread שפתח את ה-PR; אחרי מיזוג, קפטן המיזוג | פעיל |
| `ios-safari-check.yml` | iOS Safari check (simulator) | שער האייפון ב-PR לשחרור (base main): החלקת Back ב-staging באפליקציית WKWebView קטנה בסימולטור, ותזמון מהלוג של WebKit. ידנית מריץ גם את סבבי ה-Safari. במקביל, אצבע שמחליקה כל שורה וגלריה שנגללות לצד בדפים הציבוריים (MEH-4467). | PR → main (opened, synchronize, reopened, ready_for_review)<br>ידני | 2 | רק ב-PR | לא עדיין (יהיה חובה ב-main אחרי ש-#6256 על staging) | ה-thread שפתח את ה-PR לשחרור; קפטן המיזוג | פעיל |
| `pr-checks.yml` | PR Checks | כל הבדיקות של הקוד ב-PR: build, pytest, vitest, ruff, mypy, knip, tsc, guards של הריפו, pip-audit, npm audit, ורישיון וחולשות של ספרייה חדשה (dependency-review). מסוכמות ב-«CI gate». | ידני<br>PR → staging/main (opened, synchronize, reopened, ready_for_review, labeled, unlabeled, edited) | 21 | רק ריצת קוד | כן (CI gate, ב-staging וב-main) | ה-thread שפתח את ה-PR | פעיל |
| `pr-screenshots.yml` | PR screenshots | ב-PR מוכן לבדיקה: מצלם את העמודים שהשתנו (טלפון 390 WebKit, מחשב 1280 Chromium) מהבנייה של ה-PR מול staging, מעלה ומקשר בתגובה, ומפרסם את הסטטוס «PR screenshots» (כללים 23, 38). הקריאה של «Visual review» בתשלום, ורצה רק עם התווית merge-queue או בהרצה ידנית. באותה הרצה מצלם גם מצבים של מסך שאין להם כתובת (עסק שנדחה, מושהה, חדש), לפני השינוי ואחריו, ורק מה שהשתנה נקרא, עד 12 תמונות. גם השלמה ל-PR פתוח (התווית merge-queue או הרצה ידנית עם pr). | PR → staging (opened, synchronize, reopened, ready_for_review, labeled)<br>ידני | 2 | כן | לא עדיין (יהיה תנאי תור אחרי פיילוט) | ה-thread שפתח את ה-PR | פעיל |
| `staging-health.yml` | Staging health | האם staging אדום לפי ריצת ה-E2E האחרונה שבאמת רצה (כלל 41). מפרסם status על כל PR. | PR → staging (opened, synchronize, reopened, labeled, unlabeled)<br>אחרי workflow אחר → staging (requested, completed) אחרי E2E Tests | 1 | כן | כן (Staging health, ב-staging) | קפטן המיזוג | פעיל |
| `workflow-lint.yml` | Workflow lint | ב-PR שמשנה workflow או action מקומי: actionlint ו-zizmor על הקבצים שהשתנו, ונכשל רק על ממצא שה-PR מוסיף (scripts/ci/workflow-lint.sh). תנאי בתור של Mergify רק כשה-PR נוגע ב-.github/workflows או .github/actions. | PR → staging/main רק כשקבצים מסוימים השתנו | 1 | כן | כן (תנאי תור ב-Mergify, רק ל-PR שנוגע ב-workflows) | ה-thread שפתח את ה-PR | פעיל |

### בדיקה ב-PR

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `claude-review.yml` | Claude PR Review | סקירת קוד אוטומטית של Claude על PR. כבויה מ-08/11 עד MEH-569; הסוקר הוא subagent טרי (כלל 5a). | PR (opened, synchronize, ready_for_review) רק כשקבצים מסוימים השתנו | 1 | כן | לא | — | כבוי ב-GitHub |
| `dependency-audit.yml` | Dependency Audit | חולשות ידועות (CVE) בחבילות Python ו-npm, כשקבצי התלויות משתנים ופעם בשבוע. | PR → staging/main רק כשקבצים מסוימים השתנו<br>תזמון `0 3 * * 1` UTC<br>ידני | 2 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR; ריצה שבועית, thread תחזוקה | פעיל |
| `e2e.yml` | E2E Tests | כל בדיקות Playwright בדפדפן: ב-PR רק בבאץ׳ של תור המיזוג (Mergify) או עם תווית run-e2e (מ-21/12; עם התווית רצות רק הבדיקות שהשינוי נוגע בהן, לפי מפת הדפים מריצות staging, MEH-4467; הבאץ׳ תמיד מלא), אחרי מיזוג ל-staging רק חיפוש, הזמנה, כניסה ולוח בקרה (after-landing.txt; מלא כל עוד staging לא ירוק), ובלילה הכול (Chromium + WebKit). ב-PR גם תקציב Lighthouse על הבנייה של ה-PR, אזהרה בלבד. | PR → staging/main (opened, synchronize, reopened, labeled, ready_for_review)<br>push → staging<br>ידני<br>תזמון `30 1 * * *`, `30 2 * * 0` UTC | 9 | רק ב-PR | לא ישירות: «E2E gate» לא ב-ruleset, נאכף ע״י כללים 39–41 וע״י Staging health | ה-thread שפתח את ה-PR; ריצת לילה אדומה, ה-thread של בדיקות לא יציבות | פעיל |
| `i18n-icu-parity.yml` | ICU plural parity (he ↔ en) | צורות רבים זהות בעברית ובאנגלית בקבצי התרגום. | PR → staging/main רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR | פעיל |
| `migration-timing.yml` | Migrations on a copy of staging | מריץ את המיגרציות החדשות של ה-PR על עותק של ה-DB של staging, הלוך, חזור ושוב הלוך: כמה זמן כל אחת לקחה, אילו טבלאות נכתבו מחדש, והאם נכשלה על נתונים אמיתיים. | PR רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | כן, ל-PR עם מיגרציה (תנאי בתור של Mergify) | ה-thread שפתח את ה-PR | פעיל |
| `similar-code.yml` | Similar code | מזהיר כש-PR מוסיף פונקציה שהמבנה שלה כמו של פונקציה שכבר קיימת, גם כשהשמות אחרים (jscpd, `scripts/ci/similar_code.py`). לא חוסם. | PR רק כשקבצים מסוימים השתנו | 1 | כן | לא | ה-thread שפתח את ה-PR | פעיל |
| `skills-audit.yml` | Skills Supply Chain Audit | שרשרת האספקה של ה-skills: כל skill מאושר וה-hash שלו תואם. | PR → staging/main רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR | פעיל |
| `squawk.yml` | squawk on new migrations | בודק את ה-SQL של כל מיגרציה חדשה ב-PR (squawk): פקודה שתנעל טבלה בייצור, עמודת NOT NULL בלי ברירת מחדל, מחיקת עמודה, טבלה או שורות בלי דרך חזרה. | PR רק כשקבצים מסוימים השתנו | 1 | כן | כן, ל-PR עם מיגרציה (תנאי בתור של Mergify) | ה-thread שפתח את ה-PR | פעיל |
| `vrt-update.yml` | VRT baseline update | מייצר מחדש צילומי בסיס של בדיקות ויזואליות, כשמוסיפים ל-PR תווית vrt-regen:home (או דף אחר) או ידנית. | ידני<br>PR (labeled) | 1 | כן | לא | ה-thread שביקש | פעיל |

### אחרי מיזוג

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `changelog.yml` | Update CHANGELOG | עדכון CHANGELOG אוטומטי. כבוי; CHANGELOG נכתב ב-PR docs נפרד (כלל 31). | push → staging רק כשקבצים מסוימים השתנו | 1 | — | לא | — | כבוי ב-GitHub |
| `lint-cache.yml` | Lint results for PRs | בודק את הקוד של staging ב-ESLint ושומר את התוצאות, כדי ש-PR יבדוק רק את הקבצים ששינה (בערך 10 דקות פחות). | push → staging רק כשקבצים מסוימים השתנו | 1 | לא | לא (אחרי מיזוג) | קפטן המיזוג | פעיל |
| `post-deploy-checks.yml` | Post-deploy checks | אחרי כל פריסה: smoke לפרודקשן, קישורים שבורים, כותרות אבטחה, Lighthouse, בדיקת רינדור עם rollback אוטומטי. | push → staging/main<br>תזמון `17 3 * * 0` UTC<br>ידני | 1 | כן | לא (אחרי מיזוג) | קפטן המיזוג | פעיל |
| `post-merge-lock-check.yml` | Post-merge lock check | uv.lock תואם ל-pyproject.toml אחרי כל מיזוג ל-staging. | push → staging | 1 | — | לא (אחרי מיזוג) | קפטן המיזוג | פעיל |
| `release-check.yml` | Release check | כל שעה: שגיאות ואיטיות של הגרסה החדשה ב-production מול הגרסה התקינה האחרונה, מ-Sentry (docs/SLO.md). פותח issue כשהגרסה גרועה יותר או כשאין תשובה, וסוגר לבד. לא מחזיר גרסה אחורה. ועוד: גרסה שמוזגה ל-main ולא נרשמה מקבלת tag, GitHub Release ו-PR שמחזיר את main ל-staging. | תזמון `37 * * * *` UTC<br>ידני | 2 | לא | לא | ספיר מקבלת את ה-issue; שיחה בפרויקט מטפלת | פעיל |
| `release-pictures.yml` | Home page before a release | ב-PR של גרסה ל-main: מצלם את דף הבית המלא באתר מול staging, בטלפון ובמחשב, זה ליד זה, ומקשר בתגובה עם מה שהמדידה מצאה רק בחדש. | PR → main (opened, synchronize, reopened, ready_for_review)<br>ידני | 1 | כן | לא | ה-thread שפתח את ה-PR לשחרור | פעיל |
| `sync-generated-conflicts.yml` | Sync generated-file conflicts | אחרי כל מיזוג ל-staging: PR בתור שמתנגש רק בקבצים שנוצרים אוטומטית מקבל מיזוג של staging ובנייה מחדש של הקבצים (scripts/merge-staging.sh), ונדחף בטוקן של GitHub App (MEH_SYNC_APP_* או בוט ה-VRT). התנגשות בקוד אמיתי: Claude מציע פתרון לפי resolve-conflicts בלי לדחוף. ה-PR יוצא מהתור ומקבל תגובה עם הפתרון, ואדם בודק ודוחף (תווית conflict-proposal, או auto-resolve-failed). עד 2 PRs בכל מיזוג. | push → staging<br>ידני | 3 | לא | לא | ה-thread שפתח את ה-PR (ההתנגשות שנשארה מופיעה בסיכום הריצה) | פעיל |

### ניטור מתוזמן

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `backup-restore-verify.yml` | Backup restore drill | תרגיל שחזור גיבוי שבועי: dump, שחזור למסד ריק, אימות. | תזמון `0 4 * * 1` UTC<br>ידני | 2 | לא | לא | thread תחזוקה | פעיל |
| `codeql.yml` | CodeQL | סריקת אבטחה של הקוד (CodeQL) ב-JavaScript/TypeScript, Python ו-GitHub Actions. רצה על ה-batch של תור המיזוג (לא על כל push ל-PR, מ-MEH-4782), אחרי כל מיזוג ל-staging שנוגע בקוד, ופעם בשבוע (ראשון 03:17 UTC). | push → staging רק כשקבצים מסוימים השתנו<br>PR → staging רק כשקבצים מסוימים השתנו<br>תזמון `17 3 * * 0` UTC<br>ידני | 1 | רק ב-PR | לא | ה-thread שפתח את ה-PR; ממצא פתוח מופיע ב-Security, Code scanning | פעיל |
| `golden-path.yml` | Golden path | שבעת חשבונות ה-golden path עוברים על staging: פעם בשבוע (שני 04:00 UTC) וידנית לפני גרסה. ריצה מתוזמנת שנכשלת פותחת ci-alert שמגיע ל-Linear. | ידני<br>תזמון `0 4 * * 1` UTC | 1 | לא | לא | ה-thread התורן (issue עם תווית ci-alert) | פעיל |
| `placeholder-search-cron.yml` | Placeholder search rot | חיפוש שבועי של טקסטים זמניים שנשכחו באתר. | תזמון `0 5 * * 0` UTC<br>ידני | 1 | — | לא | thread תחזוקה | פעיל |
| `product-shots.yml` | Product pictures | מצלם מחדש כל לילה את התמונות והסרטונים של המסכים שלנו (/join והעמודים שלו), ופותח PR אחד עם מה שהשתנה. את המדריכים ואת /join/orders מצלם recurring-checks.yml. | תזמון `23 0 * * *` UTC<br>ידני | 1 | כן | לא | ה-thread התורן (issue עם תווית ci-alert) | פעיל |
| `recurring-checks.yml` | Recurring checks | שבועי: בקשות אקראיות לשרת וסריקה של האתר החי (קריאה בלבד). שבועי: כל שומרי הריפו והקטלוג מול ה-workflows, ותזכורת לדוח הכניסות. חודשי: גרסה ראשית של MCP ותזכורת לבדיקות עם AI. חודשי (ב-4): בדיקת מוטציות על קוד הכסף וההרשאות. שבועי (א׳): סט הזהב של קוראי ה-AI על staging. רבעוני: תזכורת לפרטיות, תקנון ונגישות. פותח issue ב-GitHub רק כשיש ממצא. | תזמון `40 4 * * 1`, `23 6 1 * *`, `23 7 2 1,4,7,10 *`, `13 8 * * 0`, `17 22 3 * *`, `37 1 * * 6`, `17 5 * * *`, `37 3 * * 2` UTC<br>ידני | 14 | לא | לא | thread תחזוקה | פעיל |
| `scheduled-failure-alert.yml` | Scheduled failure alert | כשריצה מתוזמנת או ריצה על main נכשלת, פותח issue אחד לכל workflow עם תווית ci-alert ומשייך אותו לספיר, ומוסיף תגובה כשהוא כבר פתוח. כשהבדיקה המלאה או הפריסה נכשלות אחרי מיזוג ל-staging נפתח issue שקט לכל אחת, בלי שיוך. | אחרי workflow אחר (completed) אחרי Backup restore drill, Dependency Audit, Deploy, Post-deploy checks, iOS Safari check (simulator), Placeholder search rot, E2E Tests, Golden path, Recurring checks, Product pictures | 3 | לא | לא | ה-thread התורן (issue עם תווית ci-alert) | פעיל |
| `uptime.yml` | Uptime probe | האתר והשרת עונים (חי + מוכן), כל 30 דקות. שני כישלונות ברצף פותחים issue, ותקלה של יותר משעה מתייגת שם את ספיר פעם אחת. | תזמון `*/30 * * * *` UTC<br>ידני | 1 | לא | לא | ה-thread התורן (issue עם תווית uptime) | פעיל |

### תחזוקה

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `cancel-closed-pr-runs.yml` | Cancel runs of a closed PR | כש-PR נסגר או ממוזג, מבטל את הריצות שלו שעדיין ממתינות או רצות (רק אירועי pull_request של הענף שלו). | PR (closed) | 1 | לא | לא | קפטן המיזוג | פעיל |
| `close-train-members.yml` | Close a landed train's members | כשרכבת מיזוג נכנסת ל-staging, סוגר כל PR שהיא לקחה ושלא השתנה מאז. מי שהשתנה נשאר פתוח עם אזהרה (`scripts/pr/close-train-members.py`). | PR → staging (closed) | 1 | לא | לא | קפטן המיזוג | פעיל |
| `pr-reconcile.yml` | PR reconcile (Linear) | השוואה שבועית בין PRs לכרטיסי Linear (dry-run). | תזמון `0 6 * * 0` UTC<br>ידני | 1 | לא | לא | thread תחזוקה | פעיל |
| `stale-pr-runs.yml` | Reclaim stale PR checks | מבטל בדיקות ישנות שממתינות בתור אחרי מיזוג, החלפת גרסה או מעבר לטיוטה. הפעלה ידנית מציגה דוח בלבד. | תזמון `23 * * * *` UTC<br>ידני | 1 | לא | לא | צוות הפיתוח | פעיל |
| `stale.yml` | Stale PR sweep | מסמן PR שלא זז 7 ימים, וסוגר אחרי 7 נוספים. | תזמון `0 6 * * *` UTC<br>ידני | 1 | — | לא | — | פעיל |

### כלי ידני

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `cls-measure.yml` | CLS measurement (manual) | מדידת קפיצות פריסה (CLS) של דף אחד. | ידני | 1 | — | לא | מי שהריצה | פעיל |
| `iphone-real-device.yml` | Real iPhone check (BrowserStack) | Back בהחלקה על iPhone אמיתי ב-BrowserStack, וחיפוש פריים שחור בווידאו. עם `what=order`: הזמנה שלמה על אייפון ועל אנדרואיד, על אתר ומסד של הריצה עצמה, לפני כל גרסה. לא עושה כלום בלי הסודות BROWSERSTACK_USERNAME ו-BROWSERSTACK_ACCESS_KEY. | push → feature/meh-4167-** רק כשקבצים מסוימים השתנו<br>ידני | 2 | לא | לא | ה-thread שהפעיל אותו | פעיל |
| `load-test.yml` | Load test (manual) | בדיקת עומס מול staging. | ידני | 1 | לא | לא | מי שהריצה | פעיל |
| `outside-tool.yml` | Outside tool (manual) | מריץ כלי של אנשים שאנחנו לא מכירות על עותק של הקוד, במכונה של GitHub בלי סיסמאות ובלי אינטרנט בזמן ההרצה (MEH-4821). | ידני | 1 | — | לא | מי שהריצה | פעיל |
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

מספר הקבצים לא נשמר כאן: כל PR עם טסט חדש היה משנה את אותן שורות ומתנגש עם האחרים. ההסבר, ה-glob וה-job נכתבים ביד ב-`docs/ci/test-layers.tsv`.
‏`tests/test_ci_catalog.py` נכשל כש-glob לא מוצא אף קובץ, כש-job ששורה מצביעה
עליו לא קיים באף workflow, או כשהטבלה לא עודכנה.

<!-- BEGIN GENERATED: test-layers (scripts/ci/ci_catalog.py) -->
כמה קבצים בכל רמה: `python scripts/ci/ci_catalog.py --counts`.

| רמה | שכבה | מה היא תופסת | איפה בקוד | איזה job מריץ | מתי |
|---|---|---|---|---|---|
| L0 | שומרי ריפו | כללי עבודה שאפשר לבדוק בקוד: שם ענף, גודל קובץ, מסמך שלא עודכן, שורת ראיה חסרה בתיאור ה-PR | `scripts/checks/*.sh` | `Repo guards` | כל PR, גם מסמכים בלבד |
| L0 | בדיקה סטטית | שגיאות קוד בלי להריץ אותו: סגנון, טיפוסים, קוד מת, שבירת build | — | `Backend lint (ruff)` · `Backend mypy (ratchet)` · `Frontend tsc strict (ratchet)` · `Frontend Knip (dead-code ratchet)` · `Frontend build (Next.js)` | PR שנוגע בקוד (build: רק עם merge-queue / run-e2e ובתור, MEH-4782) |
| L0 | יחידה בצד הלקוח (vitest) | רכיב או פונקציה אחת, בלי שרת ובלי דפדפן אמיתי | `frontend/__tests__/**/*.test.*` | `Frontend unit tests (vitest)` | PR שנוגע ב-frontend, עם merge-queue / run-e2e ובתור (MEH-4782) |
| L1 | שרת ומסד נתונים (pytest) | נתיבי API, הרשאות ולוגיקה, מול מסד נתונים אמיתי של בדיקות | `tests/test_*.py` | `Backend tests (pytest)` | PR שנוגע ב-backend, עם merge-queue / run-e2e ובתור (MEH-4782) |
| L2 | זרימות בדפדפן (Playwright) | מסלול שלם של משתמשת בדפדפן מול תצוגה מקדימה של Vercel: הרשמה, חיפוש, הזמנה | `frontend/e2e/flows/**/*.spec.ts` | `Playwright E2E (Vercel preview)` | PR שנוגע בקוד או עם run-e2e (לא בטיוטה), push ל-staging שנוגע ב-frontend, לילה. במצב פרטי: רק run-e2e ולילה |
| L2 | השוואת מסכים (VRT) | שינוי ויזואלי לא מכוון מול תמונת בסיס | `frontend/e2e/visual/**/*.spec.ts` | `Playwright E2E (Vercel preview)` | יחד עם זרימות הדפדפן |
| L2 | Safari (WebKit core) | באגים שמופיעים רק ב-Safari, ברשימת specs קבועה | `frontend/e2e/webkit-core.txt` | `Playwright E2E (WebKit core — blocking)` | PR עם run-e2e; push ל-staging רק במצב ציבורי |
| L3 | מסלולי זהב על staging | הליכה מלאה של כל סוג משתמשת על staging עם נתונים אמיתיים | `frontend/e2e/golden/*.spec.ts` | — | ידני (--project=golden), לפני גרסה |
| L3 | מוטציות בקוד כסף והרשאות | טסטים שעוברים גם כשהקוד שבור, בקבצי הכסף וההרשאות | `scripts/mutation/run.sh` | — | פעם בחודש (`recurring-checks.yml`, job `mutation`), וידנית ב-PR שנוגע בקבצים האלה (כשעתיים) |
<!-- END GENERATED: test-layers -->

## כל שומרי הקוד

כל סקריפט בדיקה ב-`scripts/checks/`, שורה לכל אחד. ההסבר נלקח מהשורה
`Purpose:` בראש הסקריפט עצמו, ולכן אין רשימה שנייה לתחזק. שומר בלי השורה הזאת,
או טבלה שלא עודכנה, מכשילים את `ci-catalog-guard.sh`. לחידוש:
`python scripts/ci/ci_catalog.py`.

«מי מריץ»: **Repo guards** = ה-job שרץ על כל PR וחוסם מיזוג; שם של workflow =
רץ משם; **ידני** = רץ רק כשמישהי מריצה. איך כותבים שומר חדש, והסבר ארוך על חלק
מהם: [scripts/checks/README.md](../scripts/checks/README.md).

<!-- BEGIN GENERATED: guards (scripts/ci/ci_catalog.py) -->
| סקריפט | מה הוא תופס | מי מריץ |
|---|---|---|
| [`access-register-guard.sh`](../scripts/checks/access-register-guard.sh) | Fail a PR that brings in a secret, a Worker, an Apps Script or a vendor config file that docs/ACCESS.md does not record, so nothing set up outside the code is created twice or forgotten. | Repo guards |
| [`access-staleness.sh`](../scripts/checks/access-staleness.sh) | Warn when a row of docs/ACCESS.md §2 (GitHub Apps) or §5 (outside accounts) was never checked against the live settings page, or was last checked more than MAX_DAYS ago. | Repo guards |
| [`action-words-guard.sh`](../scripts/checks/action-words-guard.sh) | A text in he.json that says a common action («save», «saving», «close», «saving failed») in other words than the rest of the site. | Repo guards |
| [`address-line-owner-guard.sh`](../scripts/checks/address-line-owner-guard.sh) | A printed «street, city» line is built ONLY by backend/app/services/address_line.py (address_line) and frontend/lib/address-line.js (addressLine). | Repo guards |
| [`adr-citation-guard.sh`](../scripts/checks/adr-citation-guard.sh) | An `ADR-NNN (MEH-XXXX)` citation inside a always-loaded rule file must point at the ADR that actually records MEH-XXXX's decision. | Repo guards |
| [`alembic-head-guard.sh`](../scripts/checks/alembic-head-guard.sh) | Fail the build when backend/alembic/versions/ has more than one head revision, and — more importantly — do the counting with a method that cannot be fooled by prose. | Repo guards |
| [`always-loaded-rules-cap-guard.sh`](../scripts/checks/always-loaded-rules-cap-guard.sh) | Keep the working rules from growing back: a size cap in bytes for every rules file, and a total that no PR may raise. | Repo guards |
| [`announced-guard.sh`](../scripts/checks/announced-guard.sh) | FAIL a pull request that adds something a user can meet (a new page, a new component, a new API router, or a change to the /join tool registry) and whose body has no `Announced:` line saying where users hear about it: /join tool list, «מה חדש», the FAQ,… | Repo guards |
| [`api-docs-route-guard.sh`](../scripts/checks/api-docs-route-guard.sh) | fail when a path in backend/openapi.json is not named in docs/DATA.md (workflow rule 12 / backend.md «Docs update rule» was prose only — 25 of 202 paths had drifted out, 14/11/2026). | Repo guards |
| [`backend-error-copy-guard.sh`](../scripts/checks/backend-error-copy-guard.sh) | MEH-1943 — API error copy a person reads lives in frontend/messages/*.json (`error.api.<code>`), not in a Hebrew sentence written in backend/app. | Repo guards |
| [`big-sites-guard.sh`](../scripts/checks/big-sites-guard.sh) | Warn when a pull request changes user-facing code (frontend/app or frontend/components, tests excluded) and its body has neither a «## Big sites» section nor a «Big sites: n/a — <reason>» line. | Repo guards |
| [`brand-colors-guard.sh`](../scripts/checks/brand-colors-guard.sh) | Fail when a colour is written by hand in an email, or when a colour of the emails, a static page, a manifest or a design document is not the design token. | Repo guards |
| [`brand-lexicon-guard.sh`](../scripts/checks/brand-lexicon-guard.sh) | Turn docs/BRAND.md §7 "Anti-patterns (forbidden phrasings)" into a red CI check. | Repo guards |
| [`business-facts-guard.sh`](../scripts/checks/business-facts-guard.sh) | Fail when a file starts to work out a fact about a business from the raw field (price, hours, vacation, stock, …) instead of asking the one owner that knows every rule that changes it (MEH-4821). | Repo guards |
| [`business-types-guard.sh`](../scripts/checks/business-types-guard.sh) | FAIL a pull request that changes business-facing code (what an owner fills or a customer sees on a business page, an email or a card) and whose body has no `Business types:` line saying the change was walked through the ten business types in… | Repo guards |
| [`button-destinations-guard.sh`](../scripts/checks/button-destinations-guard.sh) | Two buttons to the same page with two different labels. The logic and its self-test live in lib/button_destinations.py, the allowed second labels and their reasons in button-destinations.tsv. | Repo guards |
| [`bypass-scope-guard.sh`](../scripts/checks/bypass-scope-guard.sh) | Fail when a Playwright browser context sends the Vercel protection-bypass secret in extraHTTPHeaders, which hands it to every host the page loads (MEH-3607). | Repo guards |
| [`changelog-branch-guard.sh`](../scripts/checks/changelog-branch-guard.sh) | Fail a CODE pull request that also carries docs/CHANGELOG.md or HANDOFF.md, so the MEH-1372 rule ("append-only logs go in their own docs-only PR") is a gate instead of a suggestion. | Repo guards |
| [`checks-tracker-guard.sh`](../scripts/checks/checks-tracker-guard.sh) | Every page, shared part (components/ui) and window has a row in the record of what was checked (docs/checks/rows/), and a row says «passed» only with a date, a commit and evidence. | Repo guards |
| [`ci-catalog-guard.sh`](../scripts/checks/ci-catalog-guard.sh) | Fail when docs/CI_CATALOG.md no longer matches .github/workflows/ plus docs/ci/catalog.tsv: a workflow with no row, a row for a file that is gone, or a stale generated table; and when a script in scripts/checks/ has no `Purpose:` line or is not executable… | Repo guards |
| [`ci-gate-cancelled-selftest.sh`](../scripts/checks/ci-gate-cancelled-selftest.sh) | Prove that the CI gate still treats a cancelled job as the MEH-1907 fix says, against the text of the real workflow file. | Repo guards |
| [`ci-gate-selftest.sh`](../scripts/checks/ci-gate-selftest.sh) | Prove that the CI gate still sorts failed, skipped and passed jobs as the MEH-1582 fix says, against the text of the real workflow file. | Repo guards |
| [`city-compare-guard.sh`](../scripts/checks/city-compare-guard.sh) | Fail when code compares a town or a phone as plain text, so a row saved in another spelling or notation is missed. | Repo guards |
| [`claude-md-line-cap-guard.sh`](../scripts/checks/claude-md-line-cap-guard.sh) | Fail when CLAUDE.md exceeds its own documented 80-line cap, and print the count on every run so the remaining headroom is visible BEFORE it is gone rather than on the commit that breaks it. | Repo guards |
| [`claude-tool-path-rule-guard.sh`](../scripts/checks/claude-tool-path-rule-guard.sh) | Fail when a workflow or action under .github lets Claude Code write a file with a `Write(<path>)` rule. | Repo guards |
| [`clone-ratchet.sh`](../scripts/checks/clone-ratchet.sh) | Fail when a PR copies a block of code (8+ meaningful lines) from one source file into another, beyond the copies frozen in scripts/checks/clone-baseline.txt. | Repo guards |
| [`cloudinary-versioned-url-guard.sh`](../scripts/checks/cloudinary-versioned-url-guard.sh) | Fail when a photo written into frontend code has a Cloudinary URL without its version, so it is served by Cloudinary instead of our own copy (MEH-4190). | Repo guards |
| [`console-sweep.mjs`](../scripts/checks/console-sweep.mjs) | Sweep every route at two viewports and report console errors / warnings / uncaught page errors / failed requests, classified (hydration · react-key · deprecation · network · third-party). | ידני |
| [`copy-length-guard.sh`](../scripts/checks/copy-length-guard.sh) | A button label over 3 words, an SEO title over 60 characters or an SEO description over 160, NEW in frontend/messages/he.json. | Repo guards |
| [`copy-repeat-guard.sh`](../scripts/checks/copy-repeat-guard.sh) | A NEW repeat inside frontend/messages/he.json: a string that says the same word pair twice, or a description that only restates its title. | Repo guards |
| [`coverage-ratchet.mjs`](../scripts/checks/coverage-ratchet.mjs) | Fail when frontend test coverage drops below the frozen numbers; they may only go up (MEH-1980). | `pr-checks.yml` |
| [`dark-surface-ratchet.sh`](../scripts/checks/dark-surface-ratchet.sh) | Fail a PR that adds a dark background (bg-green-700/800/900, bg-primary-dark, bg-text, bg-black, gray-family 600+, or a dark bg-[#hex]) to frontend/app or frontend/components without writing it down. | Repo guards |
| [`dashboard-field-guidance-ratchet.sh`](../scripts/checks/dashboard-field-guidance-ratchet.sh) | Ratchet the dashboard field-guidance contract — every NEW owner-writable producer field must appear in the guidance audit. | Repo guards |
| [`data-readiness.py`](../scripts/checks/data-readiness.py) | Report how many approved businesses have everything a full page needs, read from the public API (MEH-1967). | ידני |
| [`dependabot-major-guard.sh`](../scripts/checks/dependabot-major-guard.sh) | Fail a dependabot PR that crosses a major version with no migration work on the branch and no major-reviewed label (MEH-3726). | Repo guards |
| [`discovery-bar-guard.sh`](../scripts/checks/discovery-bar-guard.sh) | City and «סינון» are drawn once, by the bar in the header (components/DiscoverySearchBar.jsx), on every list page and at every width. | Repo guards |
| [`dnm-matcher-guard.sh`](../scripts/checks/dnm-matcher-guard.sh) | Pin the DO-NOT-MERGE gate's matcher to a fixture corpus, so neither direction of drift can land unnoticed: a WIDENING that swallows ordinary English (the #2637 false positive) or a NARROWING that lets a real marker through (the far more dangerous direction). | Repo guards |
| [`doc-freshness-guard.sh`](../scripts/checks/doc-freshness-guard.sh) | warn when a watched doc's '**Last reviewed:**' date (docs/CONTEXT.md, docs/BRAND.md, docs/PROJECT_INSTRUCTIONS.md) is older than 120 days. | Repo guards |
| [`doc-paths-guard.sh`](../scripts/checks/doc-paths-guard.sh) | Fail when a living doc names a repo file that does not exist (MEH-4260). | Repo guards |
| [`docs-ordering-guard.sh`](../scripts/checks/docs-ordering-guard.sh) | Warn when a pull request declares `Describes-PRs: #N, #M` and any of those PRs is not yet merged into the base branch — i.e. the docs are about to land ahead of the code they describe. | Repo guards |
| [`duplicate-name-guard.sh`](../scripts/checks/duplicate-name-guard.sh) | fail when a function name defined at module level in frontend/{app,components,lib} or backend/app is now in more files than duplicate-name-baseline.txt allows (MEH-3715: Sapir asked that a second copy of a helper cannot come back unseen). | Repo guards |
| [`e2e-fake-token-fixture-guard.sh`](../scripts/checks/e2e-fake-token-fixture-guard.sh) | Fail when an E2E file that writes a fake session token does not import `test` from the shared _cloudinary-stub fixture, which names the unstubbed call instead of losing the login in silence (MEH-4707). | Repo guards |
| [`e2e-gate-selftest.sh`](../scripts/checks/e2e-gate-selftest.sh) | Prove that the two required aggregators still refuse a job that did not run, against the text of the real workflow files (MEH-1742). | Repo guards |
| [`e2e-order-day-guard.sh`](../scripts/checks/e2e-order-day-guard.sh) | Fail when an E2E spec picks a day in the order sheet by its position instead of its calendar date (MEH-4186). | Repo guards |
| [`e2e-playwright-lint-ratchet.mjs`](../scripts/checks/e2e-playwright-lint-ratchet.mjs) | Fail on any finding of eslint-plugin-playwright's recommended rules in frontend/e2e (MEH-4707). | `pr-checks.yml` |
| [`e2e-seeded-id-guard.sh`](../scripts/checks/e2e-seeded-id-guard.sh) | Fail when an E2E spec opens or requests a seeded row by a numeric id, because CI and staging number the same rows differently (MEH-4408). | Repo guards |
| [`e2e-select-specs-selftest.sh`](../scripts/checks/e2e-select-specs-selftest.sh) | Run the unit tests of scripts/ci/e2e-select-specs.mjs, which picks the E2E specs a PR runs, so a wrong pick cannot pass in silence (MEH-4467). | Repo guards |
| [`e2e-self-skip-guard.sh`](../scripts/checks/e2e-self-skip-guard.sh) | Hold the two things about the E2E self-skip ratchet that the frontend lint job cannot: (1) the ratchet's own self-test runs on every PR; (2) a PR does not raise a number in its baseline unless it also changes the ratchet or its lint config. | Repo guards |
| [`e2e-self-skip-ratchet.mjs`](../scripts/checks/e2e-self-skip-ratchet.mjs) | Fail when more E2E specs can skip themselves and pass without checking anything; the count may only go down (MEH-3520). | `pr-checks.yml` |
| [`e2e-unroute-all-guard.sh`](../scripts/checks/e2e-unroute-all-guard.sh) | Fail when an E2E spec calls `unrouteAll`, which also removes the stubs the shared fixture installed (MEH-3880). | Repo guards |
| [`eslint-ratchet.mjs`](../scripts/checks/eslint-ratchet.mjs) | Fail when a gated ESLint rule has more findings than its frozen baseline; the counts may only go down (MEH-3160). | `lint-cache.yml`, `pr-checks.yml` |
| [`exception-lists-guard.sh`](../scripts/checks/exception-lists-guard.sh) | Fail when an exception list (a baseline, an allowlist) is not registered in exception-lists.tsv, or when the guard that reads it passes a line that allows something nobody does any more. | Repo guards |
| [`existing-solution-guard.sh`](../scripts/checks/existing-solution-guard.sh) | FAIL a pull request that changes product code and whose body has no `Existing solution:` line saying what was checked before the code was written: the library's own docs, source and changelog, a web search, a maintained package (workflow rule 45, Sapir 30/11:… | Repo guards |
| [`expiry-register-check.sh`](../scripts/checks/expiry-register-check.sh) | Warn before something in docs/ACCESS.md §9 expires (domains, tokens, yearly figures), so renewing it never depends on memory. | Repo guards |
| [`failed-read-then-save-guard.sh`](../scripts/checks/failed-read-then-save-guard.sh) | Fail when a screen that saves a whole record back swallows a failed read of it: the blank form it then shows erases the record on Save (MEH-3625, five screens on 23/12/2026). | Repo guards |
| [`feature-docs-guard.sh`](../scripts/checks/feature-docs-guard.sh) | Fail when a file under docs/features/ names a path that does not exist, or is missing from docs/features/README.md (MEH-3357). | Repo guards |
| [`features-route-guard.sh`](../scripts/checks/features-route-guard.sh) | Fail when a page under frontend/app/[locale]/ has no row in the route inventory of docs/FEATURES.md, or when the inventory names a route that no longer exists. | Repo guards |
| [`fee-promise-guard.sh`](../scripts/checks/fee-promise-guard.sh) | Keep the retired «בלי עמלות / no commissions» promise out of the texts that agents and outreach read before writing to a business. | Repo guards |
| [`file-size-ratchet.sh`](../scripts/checks/file-size-ratchet.sh) | Keep source files small enough for an AI agent (and a person) to read whole. | Repo guards |
| [`first-image-guard.sh`](../scripts/checks/first-image-guard.sh) | Hold MEH-3894: "which photo stands for this business" is picked ONLY by backend/app/services/producer_images.py first_image(), which skips blank entries. | Repo guards |
| [`fix-proof-guard.sh`](../scripts/checks/fix-proof-guard.sh) | A bug-fix PR (title starts with "fix" or "hotfix") that changes product code says three things in its body: that its test fails without the fix, what stops the same bug from coming back, and where else the same bug was looked for (`Siblings:`, 24/12/2026). | Repo guards |
| [`gallery-fixture-shape-guard.sh`](../scripts/checks/gallery-fixture-shape-guard.sh) | Fail when a test fixture gives a business gallery `images` as objects; the API sends a list of URL strings (MEH-4854). | Repo guards |
| [`gate-wiring-guard.sh`](../scripts/checks/gate-wiring-guard.sh) | fail when a required aggregator (ci-gate, deploy-gate, e2e-gate) drifts from the jobs it votes on: a needs: entry that is not a job, a needs.X read that is not in needs:, a needed job with no R_* vote, or an R_* the script never checks. docs/DEPLOYMENT.md… | Repo guards |
| [`guardrail-shrink-guard.sh`](../scripts/checks/guardrail-shrink-guard.sh) | FAIL a pull request that removes or weakens one of our protections (a deny entry, a hook, a guard, a merge condition, a gate job, a lint rule, a blocking date, a test file, a written rule) unless its body says so in a `Guardrail change:` line. | Repo guards |
| [`guards-self-test.sh`](../scripts/checks/guards-self-test.sh) | Run the `--self-test` of every guard in this folder, and refuse a new guard that has none. | Repo guards |
| [`handoff-retention-guard.sh`](../scripts/checks/handoff-retention-guard.sh) | HANDOFF.md keeps ~7 days (ADR-035, CONTEXT §3); warn when a dated section is older than 14 days or the file passes 1500 lines. | Repo guards |
| [`heavy-media-guard.sh`](../scripts/checks/heavy-media-guard.sh) | Fail when the tree tracks an image or video outside the few folders that ship or test it, so screenshots and recordings stop piling up in git (MEH-3534). | Repo guards |
| [`hebrew-copy-skills-guard.sh`](../scripts/checks/hebrew-copy-skills-guard.sh) | A pull request that adds or changes Hebrew text in frontend/messages/he.json must name both Hebrew-copy skills in its `Skills:` line: hebrew-content-writer and clarify (workflow rule 43). | Repo guards |
| [`help-length-guard.sh`](../scripts/checks/help-length-guard.sh) | A NEW line longer than 14 words printed on a screen instead of behind a «?»: explanations on owner, admin and form screens, and every line on a customer screen, toasts and errors included. | Repo guards |
| [`hooks-wiring-guard.sh`](../scripts/checks/hooks-wiring-guard.sh) | Make a hook's WIRING state visible. Fails when a hook script exists on disk but nothing in .claude/settings.json references it, and when settings.json references a hook path that is not on disk. | Repo guards |
| [`identity-check-guard.sh`](../scripts/checks/identity-check-guard.sh) | Every place in backend/app that builds a new business (`Producer(`) is covered by the one duplicate-business check (services/business_identity.py). | Repo guards |
| [`import-direction.sh`](../scripts/checks/import-direction.sh) | Warn when a PR adds an import that points the wrong way: a service that imports a route, a ui/ part that imports a feature, a component that imports a page. | Repo guards |
| [`israel-clock-guard.sh`](../scripts/checks/israel-clock-guard.sh) | Fail when frontend code works out «what day is it in Israel» on its own instead of using the shared helper (MEH-1988). | Repo guards |
| [`kept-page-motion-guard.sh`](../scripts/checks/kept-page-motion-guard.sh) | FAIL when product code gives a framer-motion element a hidden starting pose (`initial={{…}}`, `initial="name"`) or `whileInView`. | Repo guards |
| [`legacy-expiry-check.sh`](../scripts/checks/legacy-expiry-check.sh) | Give every expand/contract overlap an expiry date that CI enforces, so a "temporary" legacy path cannot quietly become permanent. | Repo guards |
| [`length-cap-sync-guard.sh`](../scripts/checks/length-cap-sync-guard.sh) | Fail when a frontend length-cap constant drifts from the backend schema cap it depends on (MEH-1393) — the "keep in sync" comment class of architectural smell #2, replaced by enforcement. | Repo guards |
| [`lighthouserc.cjs`](../scripts/checks/lighthouserc.cjs) | Fail when a page is slower or heavier than its performance budget, measured by Lighthouse on a phone profile (MEH-2749). | `e2e.yml`, `post-deploy-checks.yml` |
| [`linear-close-line-guard.sh`](../scripts/checks/linear-close-line-guard.sh) | A pull-request body that names a card only with `Refs MEH-N` (no `Closes`) must also carry a `Remaining:` line saying what is still open on that card — workflow rule 36 (Sapir 09/12: «למה linear לא מעודכן עם הקוד»; about two thirds of 40 merged PRs said Refs,… | Repo guards |
| [`link-check-budget-guard.sh`](../scripts/checks/link-check-budget-guard.sh) | Run the self-test of scripts/link-check.mjs, so the crawl after a staging deploy stays a small sample and not the whole site (MEH-2864). | Repo guards |
| [`lint-ratchet.mjs`](../scripts/checks/lint-ratchet.mjs) | Fail when Knip finds more unused files, exports or dependencies than the frozen baseline (MEH-1868). | `lint-cache.yml`, `pr-checks.yml` |
| [`live-site-contract-guard.sh`](../scripts/checks/live-site-contract-guard.sh) | FAIL a pull request whose server takes away something the site that is live now still asks for. | Repo guards |
| [`live_security_headers.py`](../scripts/checks/live_security_headers.py) | After a deploy, confirm the LIVE site still sends the security headers frontend/next.config.js sets (CSP, HSTS, frame, sniff, referrer) on the HTML and that the API answers with the backend set too. tests/test_meh2750_security_headers.py pins the backend in… | `post-deploy-checks.yml` |
| [`long-dash-guard.sh`](../scripts/checks/long-dash-guard.sh) | No long dash (—) in text a person reads: the message files, the Hebrew strings in the frontend code and in the server's emails and errors. | Repo guards |
| [`ltr-placement-guard.sh`](../scripts/checks/ltr-placement-guard.sh) | FAIL when one JSX element carries both dir="ltr" and a class that places it among its RTL neighbours by inline start/end: an offset (start-*, end-*, -start-*, -end-*) or a margin (ms-*, me-*). | Repo guards |
| [`map-attribution-guard.sh`](../scripts/checks/map-attribution-guard.sh) | Fail when a map turns off the control that shows the OpenStreetMap credit (MEH-1633). | Repo guards |
| [`market-hardcode-guard.sh`](../scripts/checks/market-hardcode-guard.sh) | Ratchet: the count of market literals (the Israel time zone, the ILS currency code, the ₪ sign, a place-search country filter, the 972 calling code as a string) per source file may only go down. | Repo guards |
| [`maxlength-literal-ratchet.sh`](../scripts/checks/maxlength-literal-ratchet.sh) | Fail a PR that adds a number typed straight into a form field's maxLength (`maxLength={80}` or `maxLength: 80`) in frontend/app or frontend/components. | Repo guards |
| [`merge-queue-batch-guard.sh`](../scripts/checks/merge-queue-batch-guard.sh) | Self-test of lib/merge-queue-batch.sh, which lets 13 PR-body and PR-shape guards skip the draft PR Mergify opens to test a batch (MEH-4440). | Repo guards |
| [`messages-hygiene-guard.sh`](../scripts/checks/messages-hygiene-guard.sh) | A NEW dead key or a NEW copied Hebrew string in frontend/messages/he.json. | Repo guards |
| [`moved-code-watch-guard.sh`](../scripts/checks/moved-code-watch-guard.sh) | Fail when a PR moves code out of a file that a check names, into a file the check does not name. | Repo guards |
| [`mutation-guard.sh`](../scripts/checks/mutation-guard.sh) | A PR that changes a money-or-permissions file (the [tool.mutmut] only_mutate list in backend/pyproject.toml) must show a mutation run in its body: a «## Mutation» section with the lines that scripts/mutation/run.sh printed, or «Mutation: n/a — <reason>». | Repo guards |
| [`no-emoji-backend-guard.sh`](../scripts/checks/no-emoji-backend-guard.sh) | No new emoji in what the server sends: email subjects and bodies, WhatsApp / notification text, chat and moderation prompts. | Repo guards |
| [`og-site-image-guard.sh`](../scripts/checks/og-site-image-guard.sh) | Fail when a page's link preview has no image, or names the site image by its path instead of the shared constant (MEH-3590). | Repo guards |
| [`one-owner-per-job.sh`](../scripts/checks/one-owner-per-job.sh) | Fail when a second file starts doing a UI job one file already owns (site search, city picker, geolocation, map markers, …), even when the copy is written in other words (MEH-4467, Sapir 15/12: two home search components shipped and no check caught it). | Repo guards |
| [`openapi-codegen-drift-guard.sh`](../scripts/checks/openapi-codegen-drift-guard.sh) | Keep the codegen chain honest — backend Pydantic  →  backend/openapi.json  →  frontend/lib/generated/ backend/openapi.json is the committed, reviewable contract. frontend/lib/generated/ is NOT committed since MEH-4440: it is made at install by… | Repo guards |
| [`optional-chunk-guard.sh`](../scripts/checks/optional-chunk-guard.sh) | Hold MEH-3946: a lazily loaded add-on goes through optionalChunk() (frontend/lib/optional-chunk.js), so a failed download renders nothing instead of the whole-page error screen, or, for a window somebody opened, through windowChunk()… | Repo guards |
| [`outreach-wording-guard.sh`](../scripts/checks/outreach-wording-guard.sh) | Keep wording that confused businesses out of the messages the outreach skills send: conditional or scam-like money words, «וכך יישאר», and promises to delete a page. | Repo guards |
| [`owner-word-guard.sh`](../scripts/checks/owner-word-guard.sh) | An owner reads one word for what she has here, «אתר», never «עמוד» or «דף» (ADR-049). | Repo guards |
| [`owner_word.py`](../scripts/checks/owner_word.py) | keep one name for the shop a business has here, and make changing it one command. | ידני |
| [`page-dates-guard.sh`](../scripts/checks/page-dates-guard.sh) | FAIL when a page's text changed and its «עודכן» date did not (MEH-4459, Sapir 08/12/2026: «כל תאריך עדכון» comes from the code, never a hand-written month). | Repo guards |
| [`page-weight-gate-selftest.sh`](../scripts/checks/page-weight-gate-selftest.sh) | Runs the self-test of scripts/checks/page-weight-gate.mjs in Repo guards, so a change that breaks the gate's comparison goes red on the PR that makes it (MEH-4088). | Repo guards |
| [`page-weight-gate.mjs`](../scripts/checks/page-weight-gate.mjs) | Stop a pull request that makes the home page or /producers heavier than staging by more than a fixed allowance, before it merges. | `e2e.yml` |
| [`patch-register-guard.sh`](../scripts/checks/patch-register-guard.sh) | Keep docs/ci/patch-register.tsv true. Every docs/ci/*.patch.md has a row; a row marked `applied` must have its marker in the target file; a row still `pending` / `decision` must NOT (that means someone applied it and nobody updated the register or the doc). | Repo guards |
| [`permissions-patch-guard.sh`](../scripts/checks/permissions-patch-guard.sh) | Fail when one of the three MEH-1779 guardrails (lint-config edits are blocked, workflow changes are gated at merge, five docs hosts are allowed) is no longer in place. | Repo guards |
| [`plain-quotes-guard.sh`](../scripts/checks/plain-quotes-guard.sh) | No angle quotes («…») in text a person reads: the message files, the server's emails, notifications and errors, and the frontend code. | Repo guards |
| [`post-deploy-trim-guard.sh`](../scripts/checks/post-deploy-trim-guard.sh) | MEH-2864 («ייעול הבדיקות») — keep the two helpers the post-deploy workflow leans on honest: scripts/frontend-touched.sh   — decides "skip the live checks", must fail SAFE (unknown → touched) scripts/checks/vercel_count.py — what «requests to Vercel: N» counts… | Repo guards |
| [`pr-evidence-guard.sh`](../scripts/checks/pr-evidence-guard.sh) | A PR must carry the evidence that four workflow rules ask for, decided by what its diff touches (Danger-style PR checks): rule 23 — UI change → a `Screenshots:` line (or `## Screenshots`) in the body with an https link to the 375 + 1440 captures (MEH-3534:… | Repo guards |
| [`private-docs-guard.sh`](../scripts/checks/private-docs-guard.sh) | Fail when a legal or compliance paper comes back into this public repo, or when docs/ACCESS.md gains an ID, an email address or a sum of money. | Repo guards |
| [`project-instructions-pointers-guard.sh`](../scripts/checks/project-instructions-pointers-guard.sh) | Fail when the project instructions block in docs/PROJECT_INSTRUCTIONS.md grows past 35 lines or repeats a value that has a home elsewhere (a price, a percentage, a colour, a screen width). | Repo guards |
| [`prose-rules-guard.sh`](../scripts/checks/prose-rules-guard.sh) | Hold rules that were written only in words (routers/CLAUDE.md, db.md, backend.md, testing.md) with a machine check. | Repo guards |
| [`raw-color-tokens.sh`](../scripts/checks/raw-color-tokens.sh) | Ratchet raw colours in the product UI. Every colour that bypasses the design tokens (ADR-019, frontend/tailwind.tokens.json) is frozen, occurrence by occurrence, in a committed baseline; a raw colour that is not in the baseline fails, and a baseline line that… | Repo guards |
| [`real-clock-test-guard.sh`](../scripts/checks/real-clock-test-guard.sh) | A NEW unit-test file that reads the real clock (site: Date.now, new Date(); server: the day or the hour of now, see below) must also freeze it (freezegun / time_machine / monkeypatch of the clock; vi.useFakeTimers / setSystemTime / a Date spy), or carry… | Repo guards |
| [`real-data-guard.sh`](../scripts/checks/real-data-guard.sh) | A pull request that changes what a user gets (frontend/app, frontend/components, frontend/lib, backend/app/services or backend/app/routers, tests excluded) carries a «## Real data» section: the feature run on at least 3 real businesses or real texts from the… | Repo guards |
| [`recurring-checks-row-guard.sh`](../scripts/checks/recurring-checks-row-guard.sh) | FAIL when a workflow runs on a schedule and has no row in docs/ops/recurring-checks.md (workflow rule 49: «a check that is not in the list does not exist»). | Repo guards |
| [`render_smoke.mjs`](../scripts/checks/render_smoke.mjs) | After a release, open a few live business pages in a real browser at phone size, scroll through them, and fail when a section that was in view is still invisible (opacity below 1) or the page body is nearly empty. post-deploy-checks.yml rolls production back… | `post-deploy-checks.yml` |
| [`repeated-look-guard.sh`](../scripts/checks/repeated-look-guard.sh) | WARN when a pull request writes by hand a box (same border, corners, ground and padding) that eight files or more already write by hand. | Repo guards |
| [`required-skills-guard.sh`](../scripts/checks/required-skills-guard.sh) | A pull request whose changed files match a row of .claude/required-skills.json must name that row's skill on its `Skills:` line, and not as «<skill> not run» (workflow rule 43). | Repo guards |
| [`retired-wording-guard.sh`](../scripts/checks/retired-wording-guard.sh) | A sentence the owner replaced must not stay in, or return to, any living file: the site, emails, prompts, writing skills, docs. | Repo guards |
| [`reuse-line-guard.sh`](../scripts/checks/reuse-line-guard.sh) | WARN when a pull request ADDS a component, hook or helper module and its body has no `Reuse:` line saying what existing code was checked first (MEH-3612, Sapir 21/11: «תמיד עדיף לבדוק לפני אם משהו קיים לפני שעושים חדש»). | Repo guards |
| [`rtl-logical-props-guard.sh`](../scripts/checks/rtl-logical-props-guard.sh) | Enforce the RTL logical-property rule (.claude/rules/rtl.md) in CI. The rule was mechanised only as a PreToolUse hook (.claude/hooks/check-rtl.sh) and a sub-agent scan. | Repo guards |
| [`rules-inventory-guard.sh`](../scripts/checks/rules-inventory-guard.sh) | Prove that condensing a .claude/rules/ file removed no rule. Every heading and every numbered rule in a frozen archive under docs/rules-history/<name>.md must still exist in the live .claude/rules/<name>.md. | Repo guards |
| [`script-first-guard.sh`](../scripts/checks/script-first-guard.sh) | WARN when a pull request makes the same edit in six files or more and its body does not say which script made it. | Repo guards |
| [`secret-scan-guard.sh`](../scripts/checks/secret-scan-guard.sh) | Fail when a change ADDS a line that has the exact format of a live credential from a known provider (private key, cloud or API token, a database URL with a real password). | Repo guards |
| [`secrets-scan-guard.sh`](../scripts/checks/secrets-scan-guard.sh) | Refuse a diff that types a password, a token or a login into a file as a plain string, or adds a key with a well-known prefix. | Repo guards |
| [`select-unit-tests-selftest.sh`](../scripts/checks/select-unit-tests-selftest.sh) | Run the unit tests of scripts/ci/select-unit-tests.mjs, which picks the vitest and pytest files a PR runs, so a wrong pick cannot pass in silence (MEH-4467). | Repo guards |
| [`server-constants-guard.sh`](../scripts/checks/server-constants-guard.sh) | Fail when frontend/lib/server-constants.json, server-form-constants.json or server-lists.js, or a list of towns (scripts/server_places.py names the files), was edited by hand instead of generated from the backend (MEH-2109). | Repo guards |
| [`shown-failing-guard.sh`](../scripts/checks/shown-failing-guard.sh) | Warn, never block, when a commit which adds a test file does not say in its message how the test was shown failing (MEH-1930). | Repo guards |
| [`silenced-places-ratchet.sh`](../scripts/checks/silenced-places-ratchet.sh) | Places in the site's code that silence a check or an error with no reason written may only become fewer: `type: ignore`, `noqa`, `eslint-disable`, `@ts-ignore`, a broad `except` that neither logs nor re-raises, an empty `catch`, a skipped unit test. | Repo guards |
| [`skill-links-guard.sh`](../scripts/checks/skill-links-guard.sh) | Prove scripts/check-skill-links.mjs tells a broken checkout from a good one, and that this repo's own links are good. | Repo guards |
| [`skills-layout-guard.sh`](../scripts/checks/skills-layout-guard.sh) | Fail when a skill is not hash-locked in skills-lock.json, not mounted at its one canonical path (MEH-1055), or its description is too long for the skill listing (24/12/2026). | Repo guards |
| [`skills-line-guard.sh`](../scripts/checks/skills-line-guard.sh) | A pull-request body with no `Skills:` line — workflow rule 43 (match the task to skills before starting, MEH-3176). | Repo guards |
| [`slo-figures-guard.sh`](../scripts/checks/slo-figures-guard.sh) | Fail when a target or limit written in docs/SLO.md differs from the constant in scripts/release/reliability.py that decides it, so the page Sapir approved and the code that gives the verdict cannot drift apart. | Repo guards |
| [`smoke_production.py`](../scripts/checks/smoke_production.py) | Post-release read-only smoke of the live public surface. Answers "is production actually serving" rather than "does production say it is fine" — every check prints what it measured, not just a verdict. | `post-deploy-checks.yml`, `uptime.yml` |
| [`staging-health-selftest.sh`](../scripts/checks/staging-health-selftest.sh) | Run the self-test of scripts/ci/staging_health.py, which decides the required Staging health status, and check that Mergify uses the same fix label (MEH-4440). | Repo guards |
| [`system-map-hosts-guard.sh`](../scripts/checks/system-map-hosts-guard.sh) | Fail a PR whose code names an outside address (a host the server calls, the browser may load, or a Worker fetches) that docs/SYSTEM_MAP.md «Outside addresses in the code» has no row for, and a row whose address the code no longer names. | Repo guards |
| [`temporary-marker-guard.sh`](../scripts/checks/temporary-marker-guard.sh) | A comment that declares something temporary (TODO, FIXME, HACK, @deprecated, strangler, "DELETE THIS FILE") must carry an expiry: LEGACY(YYYY-MM-DD, MEH-1234) on the same line or either neighbour. legacy-expiry-check.sh then fails the build when that date… | Repo guards |
| [`test-clock-guard.sh`](../scripts/checks/test-clock-guard.sh) | Fail when a backend test takes the date from the runner's clock where the code uses Israel's date (MEH-2382). | Repo guards |
| [`test-honesty-guard.sh`](../scripts/checks/test-honesty-guard.sh) | Fail when a NEW test can pass without checking anything: a pytest test with no assert / pytest.raises / mock assert_* / verifying helper; a skip or xfail whose reason names no MEH card; an xfail without strict=True; a vitest `.only`; a vitest `.skip`/`.todo`… | Repo guards |
| [`test-location-guard.sh`](../scripts/checks/test-location-guard.sh) | A test file sits where a test runner will find it, or the PR fails. | Repo guards |
| [`text-map-guard.sh`](../scripts/checks/text-map-guard.sh) | FAIL a pull request that changes code a user-facing text describes (the privacy policy, the terms, the cookie notice, the owner guides, the outreach facts sheet) and whose body does not say, for each such text, whether it was updated. | Repo guards |
| [`text-numbers-guard.sh`](../scripts/checks/text-numbers-guard.sh) | A number in a text a person reads («עד 4MB», «24 שעות לפני») that no row of text-numbers.tsv ties to the code enforcing it, or that the code no longer says. | Repo guards |
| [`text-wrap-guard.sh`](../scripts/checks/text-wrap-guard.sh) | Fail when frontend code uses `break-all`, which splits an email or a web address after any letter, or when a new page sends people to our mailbox instead of /contact (MEH-2109). | Repo guards |
| [`three-screens-guard.sh`](../scripts/checks/three-screens-guard.sh) | FAIL a pull request that changes how a screen looks and whose body has no `Screens:` line saying what happens on a phone, on a tablet and on a computer. | Repo guards |
| [`time-words-guard.sh`](../scripts/checks/time-words-guard.sh) | A NEW text, on the site or sent by the server, with «השנה», «בקרוב», «לאחרונה» and the like and no date: it turns false by itself. | Repo guards |
| [`tool-copy-sync-guard.sh`](../scripts/checks/tool-copy-sync-guard.sh) | A PR that adds a file to an existing tool's `codeRef` in frontend/lib/business-features.js must change that tool's copy too (business_features.items.<id> in frontend/messages/he.json) — the /join list and the site assistant both read it — or say why not in… | Repo guards |
| [`train-members-guard.sh`](../scripts/checks/train-members-guard.sh) | BLOCKING. A merge train's PR body lists every PR it carries with the commit it took, so close-train-members.yml can close the members when the train lands (MEH-4440, Sapir 26/12/2026: «אז איך תדע לשים את החוק הזה פעם הבאה»). | Repo guards |
| [`typed-new-modules.sh`](../scripts/checks/typed-new-modules.sh) | New code is type-checked from its first commit, so an AI agent gets a red on a wrong type instead of a runtime bug. | Repo guards |
| [`ui-pattern-guard.sh`](../scripts/checks/ui-pattern-guard.sh) | Fail when a business-dashboard page hand-rolls an empty state, a back link or a text arrow that a shared component already owns (MEH-999). | Repo guards |
| [`undo-and-way-guard.sh`](../scripts/checks/undo-and-way-guard.sh) | Fail when a message after an action names a place on the site with no button that goes there, or when a screen removes something at once with no «ביטול» and no question first (MEH-3135: the heart did both, 26/12/2026, with 12 more places like it). | Repo guards |
| [`unfixed-cve-guard.sh`](../scripts/checks/unfixed-cve-guard.sh) | Fail when backend code uses a library part whose vulnerability has no fixed release yet (today: Pillow ImageMath, CVE-2026-137940). pip-audit lets that one CVE through until a date; this keeps the reason for the exception true until then. | Repo guards |
| [`unwired-route-guard.sh`](../scripts/checks/unwired-route-guard.sh) | fail when a backend route has no caller in frontend/ and is not in unwired-route-baseline.txt with a reason — a server feature with no button on the site (MEH-3523). | Repo guards |
| [`utc-owner-guard.sh`](../scripts/checks/utc-owner-guard.sh) | One owner reads a datetime as UTC: app.models.utc_datetime.as_utc (a naive value is UTC, an aware one is converted). | Repo guards |
| [`vercel-ignore-build-guard.sh`](../scripts/checks/vercel-ignore-build-guard.sh) | MEH-3094 — keep the staging build-skip honest. Two checks: 1. frontend/vercel.json's ignoreCommand still builds `main` unconditionally and hands `staging` to scripts/vercel-ignore-build.sh (a removed hand-off silently brings back a paid build per docs push; a… | Repo guards |
| [`vercel_rollback.mjs`](../scripts/checks/vercel_rollback.mjs) | Two jobs for post-deploy-checks.yml on a production release: --wait-live  wait until mehamakor.co.il serves the Vercel deployment built from GITHUB_SHA, so render_smoke.mjs measures the new build and not the old one; --rollback   point production back at the… | `post-deploy-checks.yml` |
| [`viewport-unit-guard.sh`](../scripts/checks/viewport-unit-guard.sh) | Fail when a screen-tall height uses 100vh, which hides content under Safari's toolbar on an iPhone, instead of 100svh (MEH-4059). | Repo guards |
| [`visual-review-selftest.sh`](../scripts/checks/visual-review-selftest.sh) | Run the self-test of scripts/ci/visual-review.py, which decides whether the required `Visual review` status passes. | Repo guards |
| [`vrt-baseline-sync-guard.sh`](../scripts/checks/vrt-baseline-sync-guard.sh) | Warn when a PR changes a rendered value in frontend/messages/he.json without refreshing frontend/e2e/visual/parity.spec.ts-snapshots/ in the SAME PR — Bug Protocol 2b in .claude/rules/workflow.md, which until now was prose with nothing enforcing it (MEH-1928). | Repo guards |
| [`wait_for_deploy.py`](../scripts/checks/wait_for_deploy.py) | Block until a push has actually reached the live site, so the post-deploy checks (MEH-2749) measure the new build and not the old one. | `post-deploy-checks.yml` |
| [`way-back-guard.sh`](../scripts/checks/way-back-guard.sh) | The button beside a red button says «חזרה», never «ביטול» or «לא». The logic and its self-test live in lib/way_back.py. | Repo guards |
| [`whats-new-pending-guard.sh`](../scripts/checks/whats-new-pending-guard.sh) | Changesets for «מה חדש». Into staging: a PR that makes a tool live in frontend/lib/business-features.js adds `- <id>: <draft>` to docs/release/whats-new-pending.md, or its body says `Whats-new: <id> none — <reason>`. | Repo guards |
| [`whats-new-release-guard.sh`](../scripts/checks/whats-new-release-guard.sh) | A release PR (base = main) cannot ship without a «מה חדש» entry for the version it releases: the newest version in frontend/lib/whats-new.js must be NEWER than the newest version in main's own copy of that file (HEAD^1 of the PR merge commit). | Repo guards |
| [`whatsapp-link-owner-guard.sh`](../scripts/checks/whatsapp-link-owner-guard.sh) | Hold frontend.md «Shared helpers»: a WhatsApp link is built ONLY in frontend/lib/utils.js (getWhatsAppHref, getWhatsAppChatHref). | Repo guards |
| [`whole-screen-guard.sh`](../scripts/checks/whole-screen-guard.sh) | A pull request that changes a screen says that the whole screen was checked, and why pages were photographed by hand. | Repo guards |
| [`workflow-identity-guard.sh`](../scripts/checks/workflow-identity-guard.sh) | Fail when a workflow trusts a name that anyone can choose: an issue title with no check of who opened it, or a branch name as the concurrency group (MEH-4900). | Repo guards |
| [`write-deny-parity-guard.sh`](../scripts/checks/write-deny-parity-guard.sh) | Fail when a file is denied to Edit in .claude/settings.json but not to Write and MultiEdit (MEH-1500). | Repo guards |
| [`z-index-tokens.sh`](../scripts/checks/z-index-tokens.sh) | Ratchet the z-index scale. Every LITERAL z-index in frontend/ is frozen, occurrence by occurrence, in a committed baseline; a literal that is not in the baseline fails, and a baseline line that no longer matches anything fails too, so the file can only shrink… | Repo guards |
<!-- END GENERATED: guards -->
