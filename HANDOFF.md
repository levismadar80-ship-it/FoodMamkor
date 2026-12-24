# Session Handoff
> Updated at the end of every session — **where we are now**, not a history. Read the top sections before starting any work.
> **Keeps the last ~7 days only** (ADR-035). Older sections move to [`docs/archive/handoff/`](./docs/archive/handoff/README.md); the full history is there and in `docs/CHANGELOG.md`. Task state lives in Linear, not here.
> Standing procedures live in [`docs/runbooks/`](./docs/runbooks/) — e.g. the [uptime alert runbook](./docs/runbooks/UPTIME.md).
> Decision capture is proactive — see [ADR-009](./docs/decisions/ADR-009-decision-capture-proactive.md) (MEH-678): Claude offers to write an ADR when a conversation produces an architectural decision.

## 2026-12-24 — רכבות 34, 36, 37 (#7432) ורכבת 38

**שורה אחת:** ‏כ-170 PRs נכנסו ל-staging ב-24/12 בשני PRs גדולים (‏#7489 ב-07:49 UTC); שום דבר מזה עוד לא באתר החי.

**מה צריך לדעת לפני עבודה:** ‏בדיקות הדפדפן בוחרות בית עסק אקראי, ולכן בדיקה יכולה ליפול על בית עסק עם נתון חריג. בודקים את כל בתי העסק של ההדגמה לפני שקוראים לזה תקלה חולפת. ‏/producers נמצא 3KB מתחת לתקרת המשקל: רכיב חדש שנפתח בלחיצה נטען ב-`dynamic(optionalChunk(…))`. הפעלה ידנית של E2E על ענף מדברת עם השרת של staging, ולא עם שרת מקומי.

PR ש«נכנס» לרכבת יכול להיעלם אם קומיט ביטול ישן נמצא בהיסטוריה: בודקים את התוכן, לא את ההיסטוריה (כך נעלמו #7251 ו-#7253). תאריך במיגרציה חדשה הוא `sa.DateTime(timezone=True)`.

**הצעד הבא:** ‏גרסה לאתר החי כשספיר מאשרת. אחריה להסיר את הגיבוי הזמני של מתג הכשרות.

## 2026-12-23 — פחות טקסט על המסכים, וקישור לטיקטוק (PR #7322, #7335, #7345, #7390, #7434)

**שורה אחת:** ‏ארבעה PRs ב-staging מאז 24/12 (הגיעו יחד ב-#7432); ‏#7434 (114 הסברים קצרים יותר) נכנס ב-#7489.

**מה צריך לדעת לפני עבודה:** ‏הסבר מודפס של יותר מ-14 מילים נכשל ב-`help-length-guard.sh`; מאחורי `FieldHelpLabel` אין הגבלה. חמש השאלות לפני שמדפיסים הסבר, וארבע השאלות לקורא שלא כתב, ב-`docs/COPY_STYLE.md` §9. הודעות שגיאה בבקאנד שמופיעות גם במסך משתנות יחד איתו.

**הצעד הבא:** ‏התיקון האחרון של #7434 (‏`df2e48cffba`, חודשי העונה) נכנס ברכבת 39.
## 2026-12-24 — מסך הבית לבתי עסק (PR #7355, #7444, #7445)

**שורה אחת:** ‏הכול ב-staging דרך #7432 ו-#7489, ומחכה לגרסה הבאה.

**מה צריך לדעת לפני עבודה:** ‏כרטיס שמתקפל לשורה משתמש ב-`frontend/components/ui/FoldCard.jsx`, וטסט שצריך את התוכן שלו פותח אותו קודם. מספרים גדולים זה ליד זה יושבים על קו אחד: `numberRowChecks` ב-`frontend/e2e/_screen-checks.mjs`. מפתח הסתרה חדש נכנס ל-`backend/app/services/dismissed_hints.py` (עד 40).

**הצעד הבא:** ‏אין. סריקה של שאר מסכי האתר עם הבדיקה החדשה שייכת לשרשור העיצוב.
## 2026-12-24 — סלי הפתעה: היום קודם, ולוח קבוע אחד לכמה נקודות (PR #7384, #7395)

**שורה אחת:** ‏שני המסכים ב-staging דרך #7489; ‏`frontend/lib/rescue-day.js` מחשב פעם אחת מה מוצג ומתי.

**מה צריך לדעת לפני עבודה:** ‏תכולת הסל והאלרגנים נשמרים כרשימה שלמה. ב-`RescueTab.jsx` הטופס וההגדרות מצוירים רק אחרי שכל הקריאות הסתיימו (`settled`), וזה מה שמונע שמירה של רשימה ריקה על מה ששמור. מי שמציג אותם מוקדם יותר מתחיל את `savedContents` ב-`null`.

**הצעד הבא:** ‏אין המשך פתוח. ה-PRs עצמם מחכים לסגירה בלי מיזוג.

## 2026-12-23 — ניקיונות קוד (PR #7227, #7232, #7242, #7243)

**שורה אחת:** ‏הרוב ב-staging דרך #7245; ארבעת ה-PRs שבכותרת מחזיקים רק את מה שבא אחרי הרכבת.

**מה צריך לדעת לפני עבודה:** ‏דף שקורא את ה-API בזמן ה-build משאיר `export const instant = false`: ‏Next שומר רק תשובה מוצלחת, ובלי הסימון תקלה אחת בשרת מפילה את כל ה-build. לפני מחיקת עמודה מוציאים אותה מהמודל עם `exclude_properties` גרסה אחת קודם (`docs/MIGRATIONS.md`); ‏`deferred()` לא מספיק, כי INSERT עדיין כותב אותה.

**הצעד הבא:** ‏בבוקר שאחרי הגרסה הבאה, לוודא שיש ב-`admin_settings` שורה `job_ok:production-db-backup` (#7230). אחרי ש-#7242 באוויר גרסה אחת, שתי מיגרציות המחיקה.

## 2026-12-22 — משקל דף הבית ו-/producers (PR #7145, #7146, #7154, #7212)

**שורה אחת:** ‏שלושת הקיצוצים ב-staging דרך #7171; ‏#7212 מוריד את התקרות ב-`PAGE_BYTE_BUDGETS` (`scripts/checks/lighthouserc.cjs`).

**מה צריך לדעת לפני עבודה:** ‏דף שקורא טקסטים של `producer` מעבר למה שב-`CORE_SUBTREES` (`frontend/lib/client-messages.js`) מוסיף את ה-namespace ל-`ROUTE_NAMESPACES`. בדיקת המשקל על האתר החי אדומה מאז 16/12, ותישאר כך עד גרסה שכוללת את staging.

**הצעד הבא:** ‏אחרי הגרסה הבאה, לוודא ש-`Post-deploy checks` על main ירוק, ואז לסגור את הכרטיס.
