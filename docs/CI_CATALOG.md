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

«ריצה חדשה מבטלת ישנה»: **כן** = push חדש (או אירוע מאותו סוג) עוצר את הריצה
הקודמת של אותו PR; **רק ריצת קוד** = רק ריצה של push או «מוכן לסקירה» עוצרת
ריצה קודמת, ותווית או עריכת תיאור מחכות בתור; **ברמת job** = התור מוגדר לכל
job בנפרד; **לא** = ריצה חדשה מחכה שהקודמת תסתיים.

השכבות, מהמוקדם למאוחר: **שער מיזוג** (חובה לפני מיזוג) · **בדיקה ב-PR**
(רצה על PR, לא חוסמת לבד) · **אחרי מיזוג** · **ניטור מתוזמן** · **תחזוקה** ·
**כלי ידני** (רץ רק כשמישהי לוחצת).

<!-- BEGIN GENERATED: ci-catalog (scripts/ci/ci_catalog.py) -->
24 workflows · 22 פעילים · 2 כבויים ב-GitHub · 9 רצים על PR · 9 מתוזמנים · 3 ידניים בלבד.

### שער מיזוג

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `deploy.yml` | Deploy | ב-PR: בדיקת חוזה ה-API ומוכנות הפריסה, מסוכמת ב-«Deploy gate». אחרי מיזוג: פריסה מחדש של ה-backend ב-Railway. | push → main/staging<br>PR → main/staging (opened, synchronize, reopened, ready_for_review)<br>ידני | 7 | ברמת job | כן (Deploy gate, ב-staging וב-main) | ה-thread שפתח את ה-PR; אחרי מיזוג, קפטן המיזוג | פעיל |
| `ios-safari-check.yml` | iOS Safari check (simulator) | שער האייפון ב-PR לשחרור (base main): החלקת Back ב-staging באפליקציית WKWebView קטנה בסימולטור, ותזמון מהלוג של WebKit. ידנית מריץ גם את סבבי ה-Safari. | PR → main (opened, synchronize, reopened, ready_for_review)<br>ידני | 1 | רק ב-PR | לא עדיין (יהיה חובה ב-main אחרי ש-#6256 על staging) | ה-thread שפתח את ה-PR לשחרור; קפטן המיזוג | פעיל |
| `pr-checks.yml` | PR Checks | כל הבדיקות של הקוד ב-PR: build, pytest, vitest, ruff, mypy, knip, tsc, guards של הריפו, pip-audit. מסוכמות ב-«CI gate». | ידני<br>PR → staging/main (opened, synchronize, reopened, ready_for_review, labeled, unlabeled, edited) | 20 | רק ריצת קוד | כן (CI gate, ב-staging וב-main) | ה-thread שפתח את ה-PR | פעיל |
| `staging-health.yml` | Staging health | האם staging אדום לפי ריצת ה-E2E האחרונה שבאמת רצה (כלל 41). מפרסם status על כל PR. | PR → staging (opened, synchronize, reopened, labeled, unlabeled)<br>אחרי workflow אחר → staging (completed) אחרי E2E Tests | 1 | כן | כן (Staging health, ב-staging) | קפטן המיזוג | פעיל |

### בדיקה ב-PR

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `claude-review.yml` | Claude PR Review | סקירת קוד אוטומטית של Claude על PR. כבויה מ-08/11 עד MEH-569; הסוקר הוא subagent טרי (כלל 5a). | PR (opened, synchronize, ready_for_review) רק כשקבצים מסוימים השתנו | 1 | כן | לא | — | כבוי ב-GitHub |
| `dependency-audit.yml` | Dependency Audit | חולשות ידועות (CVE) בחבילות Python ו-npm, כשקבצי התלויות משתנים ופעם בשבוע. | PR → staging/main רק כשקבצים מסוימים השתנו<br>תזמון `0 3 * * 1` UTC<br>ידני | 2 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR; ריצה שבועית, thread תחזוקה | פעיל |
| `e2e.yml` | E2E Tests | כל בדיקות Playwright בדפדפן: ב-PR עם תווית run-e2e או שינוי בקוד, בכל push ל-staging, ובלילה (Chromium + WebKit). | PR → staging/main (opened, synchronize, reopened, labeled, ready_for_review)<br>push → staging<br>ידני<br>תזמון `30 1 * * *`, `30 2 * * 0` UTC | 7 | רק ב-PR | לא ישירות: «E2E gate» לא ב-ruleset, נאכף ע״י כללים 39–41 וע״י Staging health | ה-thread שפתח את ה-PR; ריצת לילה אדומה, ה-thread של בדיקות לא יציבות | פעיל |
| `i18n-icu-parity.yml` | ICU plural parity (he ↔ en) | צורות רבים זהות בעברית ובאנגלית בקבצי התרגום. | PR → staging/main רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR | פעיל |
| `skills-audit.yml` | Skills Supply Chain Audit | שרשרת האספקה של ה-skills: כל skill מאושר וה-hash שלו תואם. | PR → staging/main רק כשקבצים מסוימים השתנו<br>ידני | 1 | כן | לא (לא ב-ruleset) | ה-thread שפתח את ה-PR | פעיל |
| `vrt-update.yml` | VRT baseline update | מייצר מחדש צילומי בסיס של בדיקות ויזואליות, כשמוסיפים ל-PR תווית vrt-regen:home (או דף אחר) או ידנית. | ידני<br>PR (labeled) | 1 | כן | לא | ה-thread שביקש | פעיל |

### אחרי מיזוג

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `changelog.yml` | Update CHANGELOG | עדכון CHANGELOG אוטומטי. כבוי; CHANGELOG נכתב ב-PR docs נפרד (כלל 31). | push → staging רק כשקבצים מסוימים השתנו | 1 | — | לא | — | כבוי ב-GitHub |
| `post-deploy-checks.yml` | Post-deploy checks | אחרי כל פריסה: smoke לפרודקשן, קישורים שבורים, כותרות אבטחה, Lighthouse, בדיקת רינדור עם rollback אוטומטי. | push → staging/main<br>תזמון `17 3 * * 0` UTC<br>ידני | 1 | כן | לא (אחרי מיזוג) | קפטן המיזוג | פעיל |
| `post-merge-lock-check.yml` | Post-merge lock check | uv.lock תואם ל-pyproject.toml אחרי כל מיזוג ל-staging. | push → staging | 1 | — | לא (אחרי מיזוג) | קפטן המיזוג | פעיל |

### ניטור מתוזמן

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `backup-restore-verify.yml` | Backup restore drill | תרגיל שחזור גיבוי שבועי: dump, שחזור למסד ריק, אימות. | תזמון `0 4 * * 1` UTC<br>ידני | 2 | לא | לא | thread תחזוקה | פעיל |
| `golden-path.yml` | Golden path | שבעת חשבונות ה-golden path עוברים על staging: פעם בשבוע (שני 04:00 UTC) וידנית לפני גרסה. ריצה מתוזמנת שנכשלת פותחת ci-alert שמגיע ל-Linear. | ידני<br>תזמון `0 4 * * 1` UTC | 1 | לא | לא | ה-thread התורן (issue עם תווית ci-alert) | פעיל |
| `placeholder-search-cron.yml` | Placeholder search rot | חיפוש שבועי של טקסטים זמניים שנשכחו באתר. | תזמון `0 5 * * 0` UTC<br>ידני | 1 | — | לא | thread תחזוקה | פעיל |
| `scheduled-failure-alert.yml` | Scheduled failure alert | כשריצה מתוזמנת או ריצה על main נכשלת, פותח issue אחד לכל workflow עם תווית ci-alert ומשייך אותו לספיר, ומוסיף תגובה כשהוא כבר פתוח. | אחרי workflow אחר (completed) אחרי Backup restore drill, Dependency Audit, Deploy, Post-deploy checks, iOS Safari check (simulator), Placeholder search rot, E2E Tests, Golden path | 1 | לא | לא | ה-thread התורן (issue עם תווית ci-alert) | פעיל |
| `uptime.yml` | Uptime probe | האתר והשרת עונים (חי + מוכן), כל 30 דקות. שני כישלונות ברצף פותחים issue. | תזמון `*/30 * * * *` UTC<br>ידני | 1 | לא | לא | ה-thread התורן (issue עם תווית uptime) | פעיל |

### תחזוקה

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `pr-reconcile.yml` | PR reconcile (Linear) | השוואה שבועית בין PRs לכרטיסי Linear (dry-run). | תזמון `0 6 * * 0` UTC<br>ידני | 1 | לא | לא | thread תחזוקה | פעיל |
| `stale.yml` | Stale PR sweep | מסמן PR שלא זז 7 ימים, וסוגר אחרי 7 נוספים. | תזמון `0 6 * * *` UTC<br>ידני | 1 | — | לא | — | פעיל |

### כלי ידני

| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |
|---|---|---|---|---|---|---|---|---|
| `cls-measure.yml` | CLS measurement (manual) | מדידת קפיצות פריסה (CLS) של דף אחד. | ידני | 1 | — | לא | מי שהריצה | פעיל |
| `iphone-real-device.yml` | Real iPhone check (BrowserStack) | Back בהחלקה על iPhone אמיתי ב-BrowserStack, וחיפוש פריים שחור בווידאו. לא עושה כלום בלי הסודות BROWSERSTACK_USERNAME ו-BROWSERSTACK_ACCESS_KEY. | push → feature/meh-4167-** רק כשקבצים מסוימים השתנו<br>ידני | 1 | לא | לא | ה-thread שהפעיל אותו | פעיל |
| `load-test.yml` | Load test (manual) | בדיקת עומס מול staging. | ידני | 1 | לא | לא | מי שהריצה | פעיל |
| `staging-smoke.yml` | Staging smoke | הרשמת בית עסק מקצה לקצה מול staging. ידני בלבד. | ידני | 1 | לא | לא | מי שהריצה | פעיל |
<!-- END GENERATED -->
