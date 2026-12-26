# 📋 Template 06 — Linear Issue (v2.3)

למשימה מלאה ב-Linear (1-10 שעות). גרסה 2.3 — 3 באוגוסט 2026 (MEH-1882: שני standing rules — absence assertions רצות על `git grep`, וממצא של ה-CI reviewer מאומת מול הקוד ולא מול מספר השורה). גרסה 2.2 — 31 ביולי 2026 (MEH-1782: ה-DoD פוצל לפי סוג ה-diff כך שלא יורה על צירוף ש-rule 31 חוסם, + anti-pattern מתאים). גרסה 2.1 — יולי 2026 (מיגרציית 3 anti-pattern deltas מה-project instructions, MEH-1248; בסיס גרסה 2.0 — אפריל 2026).

---

## 📋 מתי להשתמש

✅ פיצ'ר שדורש 2+ שעות
✅ Bug שצריך investigation + fix + test
✅ Design work עם sessions
✅ כל משימה שתיכנס ל-Cycle

❌ משימה קטנה (<1 שעה) → 07-linear-quick.md
❌ Meta-task → comment ב-HANDOFF

---

## 🎯 איזה מודל מתאים — מציינים בתיאור

**חדש בגרסה 2:** כל issue ב-Linear מציין **explicit model recommendation**:

```
**Model:** 🟢 Sonnet 5.5 [או] 🟣 Opus 5.5
**Effort:** medium / high / xhigh / max
```

זה לא "ניחוש" — Claude Code (Sapir) רואה את ההמלצה לפני שמתחילה את המשימה.
ראי `00-model-selection-guide.md` ל-decision flow.

---

## 🧱 מבנה Linear Issue

### כותרת (Title)

`[emoji] [פעולה] — [subject ספציפי]`

טוב:
- ✅ 🗺️ Map page redesign — split view + bottom sheet
- ✅ 🐛 Verify-email fix — base64 Content-Transfer-Encoding for Resend
- ✅ ✨ Smart Search — Hebrew morphology across name + category + city

רע:
- ❌ Map improvements (כללי)
- ❌ Fix the bug (איזה?)
- ❌ עדכונים (לא מוצא אחרי חודש)

### עדיפות (Priority)

```
1 = Urgent   — אתר שבור, השקה חסומה
2 = High     — גדל המרה/אמון, חוסם עבודה אחרת
3 = Medium   — שיפור רצוי, לא חוסם
4 = Low      — nice to have, v2+
```

### Description Structure

```markdown
## מטרה
[1-2 משפטים — למה זה חשוב, למי זה עוזר]

---

## הקשר / הבעיה (אם רלוונטי)
[מה לא עובד היום, עם דוגמאות ספציפיות]

**Anchor חובה:** כרטיס שמזכיר קומפוננטה / קובץ / קבוע / מחרוזת קיימים —
חייב anchor אחד לפחות בפורמט `path/to/file.jsx:NN`, מאומת מול staging ולא
משוחזר מהזיכרון. אם לא נמצא anchor: זה סימן שהכרטיס מתאר משהו שלא קיים —
לעצור ולברר לפני יצירה.

---

## Model + Effort + Thinking
- **Model:** 🟢 Sonnet 5.5 [או] 🟣 Opus 5.5
- **Effort:** medium / high / xhigh / max
- **Adaptive Thinking:** ON / OFF (ראי 00-model-selection-guide.md)
- **Reasoning:** [1-line — למה הבחירה הזאת]

---

## Prompt לClaude [Code/Design]

\```xml
[ה-prompt המלא מ-template 01/02/03/04 — מותאם למודל הנבחר]
\```

---

## Definition of Done
- [ ] [בדיקה 1 מדידה — observable outcome]
- [ ] [בדיקה 2 מדידה]
- [ ] build ירוק (npm run build + pytest)
- [ ] preview URL נשלח
- [ ] נבדק ב-375 וב-1440 — צילומי מסך בתיקיית הראיות ב-Drive עם קישור `Screenshots:` ב-PR, נקראו על ידי CC (workflow rule 23, MEH-3534)
- [ ] CHANGELOG + HANDOFF.md עודכנו — **ב-PR הנכון לפי סוג ה-diff (rule 31):**
  - **PR שנוגע בקוד → ב-PR docs-only נפרד.** `scripts/checks/changelog-branch-guard.sh`
    (תחת ה-job הנדרש *Repo guards*) מאדים כל diff שנוגע גם בקוד וגם ב-`docs/CHANGELOG.md`
    או `HANDOFF.md`. הכרטיס חייב לומר זאת מפורשות, אחרת ה-DoD שלו חוסם את המיזוג שהוא מאשר.
  - **PR docs-only → מותר באותו PR.** ה-guard מאדים רק את הערבוב; backfill של docs
    בלבד הוא בדיוק המסלול שהוא קיים כדי לאפשר.

---

## הפריים הראשון (חובה כשהכרטיס מוסיף או משנה משהו שעמוד ציבורי מציג, MEH-4064)

שלוש שאלות, שורה לכל חלק במסך שהכרטיס מוסיף או משנה (קישור, צ'יפ, שורה, מספר, כרטיס). כרטיס שלא עונה עליהן מתגלה אחרי ההשקה כ«העמוד מרצד בטעינה».

| חלק במסך | מה רואים בשנייה הראשונה, לפני שהנתונים הגיעו | מה רואים כשחוזרים אחורה לעמוד | מאיפה הנתון מגיע |
| -- | -- | -- | -- |
| [שם החלק] | התוכן עצמו מהשרת / מקום שמור בגודל הסופי / כלום, ואז למה מותר | אותו מצב שעזבו (גלילה, סינון, מה שנטען) / נטען מחדש, ואז למה | השרת, עם הדף / הדפדפן אחרי הטעינה / האחסון של הדפדפן |

* **השנייה הראשונה.** מה שהשרת יודע נשלח עם הדף. מה שרק הדפדפן יודע (מי מחוברת, מה שמרה) מקבל מקום שמור בגודל הסופי. «מופיע כשהבקשה חוזרת» בלי מקום שמור הוא ריצוד.
* **חזרה אחורה.** רשימה שחוזרים אליה מראה את הכרטיסים ואת המיקום שעזבו כבר בפריים הראשון.
* **מקור הנתון.** נתון שהדפדפן מביא אחרי הטעינה צריך סיבה כתובה למה השרת לא יכול לשלוח אותו.

הטסט `frontend/e2e/flows/57-first-frame-controls.spec.ts` אוכף את החלק שמכונה יכולה לבדוק: בעמודים שברשימת `PAGES` שלו ובעמוד בית עסק אחד, קישור בכותרת, בניווט או בפוטר, או צ'יפ סינון, שמגיע או נעלם אחרי הפריים הראשון מאדים אותו. טקסט ומספרים שמתחלפים במקום, חזרה אחורה (עד שהטסט שלה ייכנס עם MEH-3987) והשאלה השלישית נבדקים על ידי הסוקרת (כלל 5a).

---

## סוגי בתי עסק (חובה בכל כרטיס שבעל עסק ממלא או לקוח רואה, MEH-4423)

עוברים על הפיצ'ר עם כל אחד מעשרת הסוגים ב-`docs/business-types.md` (סקיל `business-type-check`), עם הערכים האמיתיים שלו: תבנית ביצים, עוגה «החל מ-250 ₪», איסוף מהבית בשישי, סדנה למשתתפת, דוכן בשוק. שורה רק לכל פער:

| סוג | הפער | איפה | התיקון |
| -- | -- | -- | -- |
| [T4 קונדיטוריה] | [מחיר «החל מ-» נקרא כמחיר קבוע] | [שדה / file:line] | [בפיצ'ר הזה / מחוץ לתחום, ואז הממשק לא מציע לה / כרטיס] |

סוג שהפיצ'ר לא מיועד לו נכתב כ«מחוץ לתחום», והממשק לא מציע לו את הפיצ'ר. ה-PR נושא שורת `Business types:` (‏`scripts/checks/business-types-guard.sh`).

## נתונים אמיתיים (חובה בכל כרטיס שמשנה מה שמשתמשת מקבלת, כלל 47)

הכרטיס קובע מראש על מה בודקים, לפני הקוד: לפחות 3 בתי עסק אמיתיים מהאתר, או טקסטים אמיתיים שבעל עסק כתב (פוסט, תפריט, הודעה), ומה המציאות שמשווים אליה:

| מקור אמיתי | מה מכניסים | מה צריך לצאת (המציאות) |
| -- | -- | -- |
| [ימית, מארז מאפינס] | [«מארז 6 מאפינס, 50 ₪»] | [מחיר קרוב ל-50 ₪ למארז] |

קלט שהכותבת המציאה לא נחשב. טסט שנכשל על קלט אמיתי מתקן את הקוד, לא את הקלט (testing.md). פיצ'ר של AI שקורא טקסט חופשי מקבל גם סט קבוע של טקסטים אמיתיים שרץ מול המודל האמיתי. ה-PR נושא `## Real data` (‏`scripts/checks/real-data-guard.sh`).

---

## מיקום בלוח הבקרה (חובה כשה-PR נוגע ב-`/producer/dashboard`, MEH-2885)

שורה לכל כלי שהכרטיס מוסיף, מזיז או משנה. הסוקר הטרי בודק את הטבלה מול מה שנבנה, ו-`DashboardPlacementGuard.test.js` אוכף את הדפים (מקום ב-registry, קישור נכנס, עד 2 לחיצות).

| כלי | תדירות | מקום אחרי השינוי | כניסה (href) | לחיצות מהבית ב-390 | קישורים נכנסים | מצב ריק |
| -- | -- | -- | -- | -- | -- | -- |
| [שם הכלי] | יומי / שבועי / חד-פעמי | בית / טאב [שם] / «כלים» / «עריכה» | `/producer/dashboard/...` | 0 / 1 / 2 | [file:line] | [מה רואים כשאין נתונים] |

כלל התדירות: יומי → בית, שבועי → טאב, חד-פעמי → «כלים» או «עריכה». דף חדש תחת `/producer/dashboard` נרשם ב-`frontend/lib/business-features.js` באותו PR, באחד משלושה מקומות:

* דף הנחיתה של כלי: `dashboard: { home, href }` על הרשומה של הכלי.
* טופס או תצוגת הדפסה בתוך כלי: `DASHBOARD_SUBPAGES`.
* דף של כלי שעדיין אין לו רשומה: `DASHBOARD_PAGES_WITHOUT_ENTRY`, עם הסיבה. רשומה חדשה צריכה נוסח he/en מאושר (Launch tier א׳).

«לחיצות מהבית» נספרות מקישורים בקוד, לא מהמסך: טאב = 1, קישור בדף של טאב או בקובץ שהוא מייבא = 2.

---

## Branch
`feature/meh-XX-[short-description]` off staging
- **עבודה ב-chunks (כלל 36 ב-workflow.md, MEH-2244):** כל chunk הוא sub-issue משלו, וענף ה-chunk נושא את מזהה ה-**sub-issue**, לא של ההורה — `feature/meh-<sub-issue>-[short-description]`. ה-sub-issue נפתח רק כשמתחילים לעבוד על ה-chunk, ממש לפני הענף, ולא מראש לכל ה-chunks (MEH-4048). עד אז, בכרטיס ההורה, סעיף Branch מפרט את ה-chunks כרשימה (A/B/C) במקום ענף; ה-PR של כל chunk סוגר (`Closes`) את ה-sub-issue שלו בלבד.

---

## תלויות
- MEH-XX ([title]) — [Done ✅ / In Progress / Blocked]
- MEH-YY ([title]) — [...]

---

## קשורים (Related, not blocking)
- MEH-ZZ — [one-liner why related]

---

## הקשר נוסף (אופציונלי)
[screenshots, links to design files, related conversations]
```

---

## 🎯 כללים ברזל (מ-CLAUDE.md)

### Rule 14 — Linear Issue Structure

כל issue חייב לכלול:
1. **Title** — emoji + action verb + subject
2. **Description** — מטרה + Model/Effort + prompt + DoD + branch
3. **Priority** — 1-4 מוגדר
4. **Branch** — `feature/meh-XX-*` format

### Rule — Description = Source of Truth

**אסור comments אחרי שמשהו השתנה. תמיד לעדכן את ה-description.**

- ❌ comment: "דרך אגב, תוסיף גם X"
- ✅ edit description → הוסיפי X ב-spec

### Rule — Pre-go scope-match check (חדש, מ-MEH-342)

לפני אישור "go" על plan שמתייחס ל-Linear issue:
1. Scope-match plan against live Linear description
2. Surface gaps explicitly
3. Never assume scope reduction is implicit

### Rule — Every new AdminSetting key / feature flag names its reader (מ-MEH-1555)

**כל מפתח `AdminSetting` חדש או feature flag חדש — ה-acceptance_criteria
חייב לנקוב ב-(א) ה-reader שלו (נתיב קובץ) ו-(ב) תנאי המחיקה שלו.**

Writer-only key = surface מת מהיום הראשון. הוא נראה חי (אדמינית מקלידה ערך,
הוא נשמר, הוא חוזר בטעינה הבאה) ולכן אף מסך לא מראה שגיאה — בדיוק אותו
smell של "שני מנגנונים לאותה עבודה" מ-MEH-271, רק בכיוון ההפוך: **אפס**
מנגנונים צורכים את הערך.

- ❌ `- AdminSetting חדש: freemium_premium_price`
- ✅ `- AdminSetting חדש: freemium_premium_price — reader: backend/app/routers/upload.py (מחליף את התקרה הקשיחה >= 3); removal condition: אם מודל התמחור לא נסגר עד ההשקה, למחוק את המפתח + הסקשן`

אין reader ידוע עדיין? זה לא פוטר — כותבים `reader: NONE YET` + תאריך/תנאי
מפורש, וזה הופך לפריט שניתן לגריעה במקום לחוב סמוי.

_מקור: MEH-1555 — `freemium_premium_price` ו-`freemium_free_image_limit`
נוספו ל-`DEFAULT_SETTINGS` עם UI מלא ואפס קוראים, ושרדו עד ש-sweep ייעודי
מצא אותם. באותו סבב: `admin_email` / `admin_whatsapp` ב-`admin_settings`
מוצללים ע"י env vars באותם שמות — אותה משפחה בדיוק._

### Rule — כל absence assertion ב-`<verification_step>` רצה על `git grep` (מ-MEH-1877)

**כל טענת היעדר — "הסימבול נמחק", "אפס מופעים", "בדיוק N ולא N+1" — נכתבת עם
`git grep`, כך שהיא נמדדת על קבצים מעוקבים בלבד.**

`grep -r` על ספריית פרויקט סורק גם את מה שאינו בריפו: `node_modules/`,
`.next/`, `dist/`, `coverage/`. תוצאה אחת משתיים: או שהקריטריון נכשל לנצח על
build output שאיש לא committed, או — הגרוע יותר — שהוא מייצר לחץ "לנקות" קבצים
שאינם בגרסה בכלל.

- ❌ `grep -rn "LAST_MINUTE_OF_DAY" frontend/ → 0`
- ✅ `git grep -n "LAST_MINUTE_OF_DAY" -- frontend/ → 0`

**והנקודה החדה, שהיא הסיבה שזה כלל ולא טיפ: absence assertion שאי אפשר לספק
גרועה מאין.** קריטריון שאין דרך לצבוע אותו ירוק מלמד את מי שמבצעת להתעלם
מקריטריונים — ואת זה היא לוקחת אִתה לכרטיס הבא, שבו הקריטריון כן היה חשוב.
הכלל הקיים — כל removal spec דורשת absence assertion **מספרית** — נשאר בתוקף;
מה שנוסף עליו הוא ש**ה-assertion עצמה חייבת להיות ניתנת לסיפוק**.

_מקור: MEH-1877 (03/08) — הכרטיס דרש `grep -rn … frontend/ → 0`. הפקודה החזירה
מאות תוצאות, כולן ב-`frontend/.next/`: source maps מ-build לוקאלי קודם. הסימבול
אכן נמחק, ו-`git grep` הראה 0. CC דיווחה את הפער במקום את המספר שהכרטיס ביקש._

### Rule — ממצא של ה-CI reviewer מאומת מול הקוד, לא מול מספר השורה (מ-MEH-1869/1870/1877)

**קוראים את הממצא, מחפשים את הסימבול, ועורכים במקום שבו הוא באמת יושב.**

הדוח של ה-CI adversarial reviewer אמין בתוכן ולא במיקום. שלושה מופעים ברצף
ביום אחד (03/08): `hours-serialize.js:31` כשהקבוע יושב ב-`:45`;
`HoursEditorRanges.test.jsx:155` בקובץ בן **134 שורות**. **בשלושת המקרים הממצא
עצמו היה נכון** — רק המיקום שגוי.

זה מסוכן דווקא **משום** שהדוח אמין: מי שעורכת לפי מספר השורה משנה שורה לא
קשורה, רואה diff סביר, ומדווחת שטיפלה בממצא. הממצא נשאר, ונוספה לו רגרסיה.

- ❌ "הסוקר אמר `:31` — עורכת את שורה 31"
- ✅ `git grep -n "<symbol>" -- <path>` → עורכת את מה שחוזר

ציטוט שורה שגוי **אינו** עילה לפסול את הממצא, ו**אינו** עילה לסמוך עליו. שתי
הקביעות נפרדות: המיקום נבדק ב-grep, התוכן נבדק מול הקוד.

---

## 📝 דוגמה מלאה — MEH-103 Reviews System

```markdown
## מטרה
לאפשר לקוחות שיצרו קשר דרך WhatsApp להשאיר ביקורות.
מחזק trust signal לפני שהlead הופך ללקוחה.

---

## הבעיה
כיום אין trust signal חברתי. לקוחה חדשה רואה רק תיאור של בית עסק וצריכה לסמוך עיוור.
תחרות (Wolt) מציגה דירוגים → אנחנו נראים פחות אמינים.

**ברירת מחדל של רע:**
- Conversion ל-WhatsApp נמוכה (~3.5% מתוך מבקרים בעמוד producer)
- אין דרך לבית עסק להציג social proof
- Reviews מזויפים (Google) פוגעים בטראסט הכללי לתחום

---

## Model + Effort + Thinking
- **Model:** 🟣 Opus 5.5
- **Effort:** xhigh
- **Adaptive Thinking:** ON
- **Reasoning:** Multi-layer feature (DB schema + JWT click_token + 2 endpoints + 2 components + integration). Security-sensitive (verification logic). Worth Opus + thinking for trade-off reasoning.

---

## Prompt לClaude Code

\```xml
Read .claude/rules/. Read HANDOFF.md. Read docs/DATA.md.

<role>Engineer building MEH-103 (Reviews) on mehamakor.online.</role>

<intent>
לקוחה שלחצה על WhatsApp של בית עסק יכולה אחר כך להשאיר ביקורת.
הביקורת מוצגת רק אם היא verified (יש לה click_token תקף).
</intent>

<acceptance_criteria>
- POST /reviews — auth, body: {producer_id, rating 1-5, comment?, click_token}
- click_token issued on WhatsApp open (signed JWT, 24h TTL, single-use)
- GET /producers/{id}/reviews — public, only verified=true
- ReviewCard component (rating, comment, date, badge)
- ProducerDetail integration (after description, before similar_producers)
- pytest: happy path + invalid token + duplicate + expired token
- Conditional UI? declare 0/1/many + open/closed states.
- Public page changes? answer the three first-frame questions per part: first second before data / after Back / where the datum comes from (MEH-4064).
- New AdminSetting key / feature flag? name its reader (file path) + removal condition.
- npm run build + 375/1440 screenshots read by CC (workflow rule 23)
</acceptance_criteria>

<file_locations>
Backend NEW: backend/app/routers/reviews.py
Backend UPDATE: backend/app/main.py (add router only)
Migration NEW: backend/alembic/versions/[timestamp]_add_reviews_and_click_tokens.py (Alembic revision per ADR-003 + ADR-007; see docs/MIGRATIONS.md for generation steps)
Frontend NEW: frontend/components/ReviewCard.jsx, ReviewForm.jsx
Frontend UPDATE: frontend/app/producers/[slug]/page.js
Tests NEW: backend/tests/test_reviews.py
</file_locations>

<scope>
Touch only files above. DB schema: Alembic revision (show SQL in the PR); deleting or changing existing data waits for Sapir (db.md).
</scope>

<constraints>
- Branch: feature/meh-103-reviews-system off staging
- click_token: HS256, secret = JWT_SECRET (existing)
- Rate limit: 5 reviews per user per day (slowapi)
- RTL: start-/end- only
- Hebrew copy: provided below
</constraints>

<hebrew_copy>
Empty: "עדיין אין ביקורות. תהיי הראשונה."
Form rating: "כמה כוכבים?"
Form comment: "ספרי לנו על החוויה (אופציונלי)"
Submit: "שלחי ביקורת"
Verified badge: "✓ מאומת"
</hebrew_copy>

<examples>
Auth pattern: backend/app/routers/auth.py:45-72
Rate limit: backend/app/routers/producers.py:101
Migration pattern: backend/alembic/versions/ — examples of revision files (Alembic upgrade/downgrade pattern per docs/MIGRATIONS.md).
RTL: frontend/components/ProducerCard.jsx
</examples>

<confidence_calibration>
- File:line evidence required
- click_token verify logic — show me before tests
- Stuck after 2 attempts → STOP, ask
</confidence_calibration>

<over_engineering_guard>
v1: no moderation, no replies, no upvotes. Use existing patterns.
</over_engineering_guard>

<verification_step>
1. pytest backend/tests/test_reviews.py (paste output)
2. npm run build (confirm)
3. Manual: WhatsApp click → submit review → see verified badge
4. Edge case: submit without click_token → 403
</verification_step>
\```

---

## Definition of Done
- [ ] Backend: 2 endpoints + JWT click_token + migration tested
- [ ] Frontend: ReviewCard + ReviewForm + integration in /producers/[slug]
- [ ] Tests: 4 scenarios green
- [ ] click_token security review (24h TTL + single-use enforced)
- [ ] Hebrew copy matches brand voice
- [ ] Mobile preview: full flow tested on iOS Safari
- [ ] preview URL sent
- [ ] CHANGELOG + HANDOFF.md updated **in a separate docs-only PR** — this ticket
      ships code, so rule 31 / `changelog-branch-guard.sh` reds them here
- [ ] PR description includes acceptance_criteria checklist

---

## Branch
`feature/meh-103-reviews-system` off staging

---

## תלויות
- MEH-XX (WhatsApp click tracking) — Done ✅ (must be — issues click_token)

---

## קשורים
- MEH-296 (multi-channel contact) — when shipped, click_tokens for other channels too
- MEH-329 (XSS) — review comments need sanitization (bleach)
```

---

## 🚨 Anti-patterns

❌ **Issue בלי model/effort** — Claude Code לא יודעת לבחור אוטומטית.

❌ **Prompt בלי file_locations** — Opus 5.5 literal interpretation, ה-context הזה קריטי.

❌ **כרטיס על קומפוננטה קיימת בלי anchor `file:line` מאומת** — ב-batch של 03/08
שלושה מארבעה כרטיסים עצרו ב-Phase 0 כי תיארו עולם שאינו הקוד: `SocialProofBar`
שלא קיים, צ'יפ «מגיע עד הבית» שכבר קיים כ-`CHIPS_CONFIG[5]`, ו-`/events` שהוא
שתי טאבים ולא אחת. כולם נכתבו מ-screenshot בלי anchor אחד.

❌ **DoD ללא observable outcomes** — "feature works" ≠ DoD. צריך bullet points מדידים.

❌ **תלויות שלא מצוינות** — Claude Code יתחיל בלי ההקשר הקריטי.

❌ **Comments במקום description edits** — נשבר ה-source-of-truth principle.

❌ **Hebrew copy ב-comments** — שמרי ב-description הראשי.

❌ **`<forbidden>` block** — הוחלף ב-V2 ב-positive framing דרך `<scope>` + `<constraints>`.

❌ **Heavy persona embellishment ב-`<role>`** — Wharton 2025: לא משפר accuracy.

❌ **Pre-fill** — דורות אחרונים הסירו תמיכה.

❌ **"עדכן CHANGELOG באותו PR" בתוך prompt או DoD של כרטיס קוד** — מתנגש ב-rule 31.
`changelog-branch-guard.sh` (job נדרש *Repo guards*) מאדים כל diff שנוגע גם בקוד וגם
ב-`docs/CHANGELOG.md`/`HANDOFF.md`, כך שהכרטיס מורה על הצירוף שחוסם את המיזוג שהוא
עצמו מאשר. **הוכח ב-MEH-1771:** ה-`verification_step` שם דרש "אותו PR", CC נאלצה לפצל
לפי Truth Hierarchy (`.claude/rules/` גובר על תיאור כרטיס), והלוגים ירדו ל-PR #2435.
בכרטיס קוד כתבי **"CHANGELOG + HANDOFF ב-PR docs-only נפרד"**; בכרטיס docs-only, אותו
PR מותר.

---

## ✅ Issue Quality Checklist

- [ ] Title: emoji + verb + subject (ספציפי)
- [ ] Priority: 1-4 מוגדר
- [ ] Model + Effort + reasoning
- [ ] Prompt: complete, ready to paste
- [ ] DoD: 5+ observable outcomes
- [ ] Branch name: feature/meh-XX-*
- [ ] Dependencies listed (Done/In Progress/Blocked)
- [ ] Hebrew copy in description, not comments

---

## 📚 מקורות

- Anthropic 2026: "intent, constraints, acceptance criteria, and relevant file locations" (Opus 5.5 docs)
- MEH-342 retrospective — pre-go scope-match rule
- Mehamakor Linear conventions (this template)
