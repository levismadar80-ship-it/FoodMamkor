# Session Handoff
> Updated at the end of every session — **where we are now**, not a history. Read the top sections before starting any work.
> **Keeps the last ~7 days only** (ADR-035). Older sections move to [`docs/archive/handoff/`](./docs/archive/handoff/README.md); the full history is there and in `docs/CHANGELOG.md`. Task state lives in Linear, not here.
> Standing procedures live in [`docs/runbooks/`](./docs/runbooks/) — e.g. the [uptime alert runbook](./docs/runbooks/UPTIME.md).
> Decision capture is proactive — see [ADR-009](./docs/decisions/ADR-009-decision-capture-proactive.md) (MEH-678): Claude offers to write an ADR when a conversation produces an architectural decision.

## 2026-12-24 — רכבות 34, 36, 37 (#7432) ורכבת 38

**שורה אחת:** ‏רוב ה-PRs הפתוחים נכנסים ל-staging בשני PRs גדולים, דרך התור של Mergify; שום דבר מזה עוד לא באתר החי.

**מה צריך לדעת לפני עבודה:** ‏בדיקות הדפדפן בוחרות בית עסק אקראי, ולכן בדיקה יכולה ליפול על בית עסק עם נתון חריג. בודקים את כל בתי העסק של ההדגמה לפני שקוראים לזה תקלה חולפת. ‏/producers נמצא 3KB מתחת לתקרת המשקל: רכיב חדש שנפתח בלחיצה נטען ב-`dynamic(optionalChunk(…))`. הפעלה ידנית של E2E על ענף מדברת עם השרת של staging, ולא עם שרת מקומי.

PR ש«נכנס» לרכבת יכול להיעלם אם קומיט ביטול ישן נמצא בהיסטוריה: בודקים את התוכן, לא את ההיסטוריה (כך נעלמו #7251 ו-#7253). תאריך במיגרציה חדשה הוא `sa.DateTime(timezone=True)`.

**הצעד הבא:** ‏גרסה לאתר החי כשספיר מאשרת. אחריה להסיר את הגיבוי הזמני של מתג הכשרות.

## 2026-12-23 — פחות טקסט על המסכים, וקישור לטיקטוק (PR #7322, #7335, #7345, #7390, #7434)

**שורה אחת:** ‏ארבעה PRs נכנסו ב-#7432; ‏#7434 (110 הסברים קצרים יותר) ברכבת 38.
**שורה אחת:** ‏ארבעה PRs ב-staging מאז 24/12 (הגיעו יחד ב-#7432); ‏#7434 (114 הסברים קצרים יותר) מוכן ומחכה למיזוג.

**מה צריך לדעת לפני עבודה:** ‏הסבר מודפס של יותר מ-14 מילים נכשל ב-`help-length-guard.sh`; מאחורי `FieldHelpLabel` אין הגבלה. חמש השאלות לפני שמדפיסים הסבר, וארבע השאלות לקורא שלא כתב, ב-`docs/COPY_STYLE.md` §9. הודעות שגיאה בבקאנד שמופיעות גם במסך משתנות יחד איתו.

**הצעד הבא:** ‏אין; הסריקה החודשית של `scripts/qa/text-sweep.mjs` ממשיכה לבד.
**הצעד הבא:** ‏למזג את #7434. אם staging שינה בינתיים שורה שקוצרה, העובדות נלקחות מ-staging והניסוח מה-PR.

## 2026-12-23 — ניקיונות קוד (PR #7227, #7232, #7242, #7243)

**שורה אחת:** ‏הרוב ב-staging דרך #7245; ארבעת ה-PRs שבכותרת מחזיקים רק את מה שבא אחרי הרכבת.

**מה צריך לדעת לפני עבודה:** ‏דף שקורא את ה-API בזמן ה-build משאיר `export const instant = false`: ‏Next שומר רק תשובה מוצלחת, ובלי הסימון תקלה אחת בשרת מפילה את כל ה-build. לפני מחיקת עמודה מוציאים אותה מהמודל עם `exclude_properties` גרסה אחת קודם (`docs/MIGRATIONS.md`); ‏`deferred()` לא מספיק, כי INSERT עדיין כותב אותה.

**הצעד הבא:** ‏בבוקר שאחרי הגרסה הבאה, לוודא שיש ב-`admin_settings` שורה `job_ok:production-db-backup` (#7230). אחרי ש-#7242 באוויר גרסה אחת, שתי מיגרציות המחיקה.

## 2026-12-22 — משקל דף הבית ו-/producers (PR #7145, #7146, #7154, #7212)

**שורה אחת:** ‏שלושת הקיצוצים ב-staging דרך #7171; ‏#7212 מוריד את התקרות ב-`PAGE_BYTE_BUDGETS` (`scripts/checks/lighthouserc.cjs`).

**מה צריך לדעת לפני עבודה:** ‏דף שקורא טקסטים של `producer` מעבר למה שב-`CORE_SUBTREES` (`frontend/lib/client-messages.js`) מוסיף את ה-namespace ל-`ROUTE_NAMESPACES`. בדיקת המשקל על האתר החי אדומה מאז 16/12, ותישאר כך עד גרסה שכוללת את staging.

**הצעד הבא:** ‏אחרי הגרסה הבאה, לוודא ש-`Post-deploy checks` על main ירוק, ואז לסגור את הכרטיס.
