# מהמקור — מודרציית AI

> מה ה-AI בודק באתר, מה קורה עם התשובה שלו, ומי מחליט בסוף.
> נכון ל-26/10/2026, אחרי מיזוג PR #3607, #3608, #3609, #3610 ו-#3612. הפניות `קובץ:שורה` נבדקו מול הקוד באותו יום; בנתבים מצוין שם הפונקציה כדי שלא יזוז.

---

## המשטחים

| משטח | מה נבדק | REJECTED | APPROVED / FLAGGED | שער אנושי | fail-open |
|---|---|---|---|---|---|
| **ביקורות** | גוף הביקורת (`reviews.py:_moderate_review_body`) | 422, לא נשמר (`routers/reviews.py:create_review_nested`) | **מתפרסם מיד**. הסטטוס נשמר ב-`ai_moderation_status`, ו-FLAGGED מקבל תג "סומן ע״י AI" ב-`/admin/reviews` (PR #3621) | אין. אדמין יכולה להסתיר או למחוק בדיעבד | מתפרסם, הסטטוס נשמר NULL (PR של MEH-2390) |
| **תגובת בית העסק לביקורת** | טקסט התגובה (`reviews.py:_moderate_reply_text`, MEH-3259). תגובה שלא השתנתה לא נבדקת שוב | 422 "תוכן התגובה אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשלוח שוב.", התגובה הקודמת נשארת (`set_review_reply`) | **מתפרסמת מיד**. הסטטוס נשמר ב-`reply_ai_moderation_status`; FLAGGED מקבל תג "סומן ע״י AI" ונתפס בסינון "רק ביקורות שסומנו" | אין. אדמין יכולה להסיר את התגובה ("הסירי תגובה", `PUT /admin/reviews/{id}/clear-reply`) | מתפרסמת, הסטטוס נשמר NULL |
| **חוויות** | כותרת, תיאור, קטגוריה, עיר, מחיר, משתתפים (`services/experience_moderation.py`) | 400, לא נשמר (`routers/experiences.py:submit_experience`) | APPROVED אמיתי: מתפרסמת מיד (`status=approved`, `services/content_publish.py:publish_experience`, MEH-4150), בלי מייל לאדמין ובלי מייל "אושרה" למארחת; שורה במייל הבוקר תחת "פורסמו אוטומטית (אושרו ב-AI)" עם קישור ל-`/admin/experiences` (MEH-4188). FLAGGED: נשמר `status=pending`, והסטטוס של ה-AI נשמר ב-`moderation_status` | רק FLAGGED ו-fail-open. אדמין יכולה להוריד חוויה שפורסמה מהלשונית "מאושרים" | נשמר `pending` (MEH-4150: `moderation_common.auto_publishable` לא מפרסם fail-open) |
| **מתכונים** | כותרת, תיאור, מצרכים, הוראות (`services/producer_recipe_moderation.py`) | 400, לא נשמר (`routers/producer_recipes.py:create_my_recipe`) | APPROVED אמיתי: מתפרסם מיד (`services/content_publish.py:publish_recipe`, MEH-4150), כולל התראת "מתכון חדש" למי ששמרו את העסק, בלי מייל לאדמין ובלי מייל "אושר" לבעלים; שורה במייל הבוקר תחת "פורסמו אוטומטית (אושרו ב-AI)" עם קישור ל-`/admin/recipes` (MEH-4188). FLAGGED: נשמר `moderation_status=pending`, וסיבת ה-AI נשמרת ב-`moderation_notes` | רק FLAGGED ו-fail-open. אדמין יכולה להוריד מתכון שפורסם | נשמר `pending` (MEH-4150) |
| **עריכות של עסק מאושר** (MEH-3261) | תיאור, תיאור קצר, "מאחורי העסק" בשמירת `PUT /producers/me`; שם, תיאור ורכיבים של מוצר ביצירה ובעריכה. רק טקסט שהשתנה (אחרי strip), ורק לעסק `approved` (`services/approved_edit_moderation.py`) | 422 "הטקסט אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשמור שוב.", שום שדה לא נשמר | נשמר מיד, הסטטוס לא נשמר (אין עמודה). התראה לאדמין "📝 עסק מאושר עדכן תוכן: {שם} — {שדות}" **רק כשה-AI סימן** את הטקסט (MEH-3995), עם " — טקסט סומן ע״י AI" (ובנושא המייל " (סומן ע״י AI)"); שמירה שה-AI אישר, שינוי תמונות ו-fail-open לא שולחים מייל; מוצר מתריע ("מוצרים") רק כשסומן | אדמין קוראת בדיעבד | נשמר, בלי התראה (נספר ב-Sentry). הקריאה ל-AI מוגבלת ל-10 שניות וניסיון חוזר אחד. surfaces: `producer_content` / `product_content` |
| **אירועים וקבוצות רכישה** (MEH-4184) | כותרת, תיאור, מיקום ועיר של אירוע ביצירה ובעריכה (`POST /events`, `PUT /events/{id}`, כולל אירוע שחוזר כל שבוע); כותרת, תיאור, שם המוצר, יחידה, עיר והערות האיסוף והמשלוח של קבוצת רכישה ביצירה (`POST /group-buys`; אין מסלול לעריכת הטקסט שלה). הקטגוריה של אירוע היא אחת מארבע קבועות ולכן לא נשלחת. רק טקסט שהשתנה, רק לעסק `approved`, ורק במסלולי בעלת העסק: מה שהאדמין כותבת בשם העסק לא נבדק (`approved_edit_moderation.check_item`) | 422 "הטקסט אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשמור שוב.", לא נשמר | נשמר מיד. FLAGGED מוסיף שורה "{שם} עדכן תוכן (סומן ע״י AI)" לסיכום הבוקר | אדמין קוראת בדיעבד | נשמר, בלי שורה (נספר ב-Sentry). surfaces: `event_content` / `group_buy_content` |
| **שם בית העסק** (MEH-1872, ספיר 30/12/2026) | השם הנוכחי, השם החדש והתיאור (`approved_edit_moderation.name_reads_as_same_business`, פרומפט משלו: האם זה עדיין אותו עסק) | מחכה לאדמין, לא נדחה לבד | APPROVED: השם עולה מיד, ושורה במייל הבוקר תחת "פורסמו אוטומטית (אושרו ב-AI)". FLAGGED: מחכה לאדמין | בלי קריאה ל-AI, תמיד אדמין: עמוד שלא מאושר, תג "מאומת" או תעודה בתוקף, שם שטוען לכשרות, שם שכבר יש לעסק אחר | מחכה לאדמין. surface: `business_name` |
| **סיכון בית עסק** | פרופיל בית העסק בהרשמה ובשיוך (`services/producer_risk.py`) | — | ציון 0–100 + נימוק ב-`producers.risk_score` / `risk_reasoning`, מוצג בטבלת `/admin/producers` | הציון הוא רק מידע לאדמין | ציון NULL (אדמין לא רואה ציון) |

הסיכון רץ כ-background task ולא חוסם הרשמה (`routers/auth.py` — שני מסלולי ההרשמה, `routers/producer_claim.py` — שיוך).

**ניגוד עניינים (MEH-3258):** ביקורת שהכותבת שלה היא היום בעלת העסק, או בעלת עסק שחולק איתו קטגוריה, לא מוצגת ולא נספרת בדירוג. מחושב בכל קריאה (`services/review_conflicts.py`), לא נשמר, ולא נוגע ב-`is_hidden`. ב-`/admin/reviews` השדה `conflict` אומר למה. חל על כל חשבון שמקושר לעסק, גם חשבון אדמין, ועל עסק בכל סטטוס (גם טיוטה).

**ביקורות הן המשטח היחיד שמתפרסם בלי אדמין גם ב-fail-open**, ולכן fail-open שם פירושו שביקורת עולה בלי שום בדיקה. מתכונים וחוויות מתפרסמים בלי אדמין רק על APPROVED אמיתי של המודל (MEH-4150, ספיר 02/12/2026): `moderation_common.approved()` מסמן `fail_open: True`, ו-`auto_publishable` דוחה אותו. עוד שלושה גבולות, מסקירת האבטחה של אותו PR:

- **עריכה מפרסמת מחדש רק פריט שכבר היה באתר.** פריט שהאדמין דחתה, ביקשה בו שינויים או שעדיין מחכה לה נשאר שלה, גם אם המודל מאשר את הנוסח החדש (`producer_recipes._remoderate`, `experiences.update_experience_row`).
- **כל טקסט שהעמוד מציג נשלח למודל.** בחוויות נוספו "מה צריך להביא", "מועדים" וכתובת (`experience_moderation._build_prompt`), רק כשהם קיימים.
- **מה שנשאר פתוח:** תמונות לא נבדקות בידי מודל, ו-injection שמצליח להוציא APPROVED מפרסם בלי אדמין. האדמין רואה הכול בלשונית "מאושרים" ויכולה להוריד. בתי העסק עצמם עוברים אישור ידני, וזה מה שמקטין את הסיכון. זה הנימוק לדיווח ב-Sentry שמתואר בהמשך.

### מה עוד לא סגור
- **ביקורת FLAGGED עדיין מתפרסמת** (PR #3621). הסימון רק מסמן לאדמין. עריכה עם אותו טקסט שומרת את הסימון. fail-open נשמר כ-NULL ("לא נבדק", MEH-2390). לכן שמירה חוזרת של אותו טקסט שולחת אותו שוב למודל. עד MEH-2390 הוא נשמר כ-APPROVED ולא נבדק שוב.
- **הסתרה של אדמין דביקה** (PR #3612): כשהכותבת עורכת ביקורת מוסתרת היא נשארת מוסתרת. הכותבת גם לא יכולה למחוק ביקורת מוסתרת (404). רק `PUT /admin/reviews/{id}/unhide` מחזיר אותה.

---

## המודל

כל משטחי התוכן קוראים ל-`AI_FAST_MODEL` (`config.py:257`, היום `claude-haiku-5-5`) דרך `ai_fast_request_kwargs()` בלבד. כך יש מקור אחד למודל, ל-`thinking: disabled` ול-`effort: low`. החלפת מודל = שינוי שורה אחת והרצת ה-eval.

**Structured outputs** (PR #3608): כל קריאה מעבירה JSON Schema מתוך `services/moderation_schemas.py` (`MODERATION_VERDICT_SCHEMA`, `REVIEW_VERDICT_SCHEMA`, `RISK_SCORE_SCHEMA`). ה-API מחזיר JSON תקף לסכמה בכל תשובה שהושלמה, כך שתשובה עם fence, עם טקסט מסביב או עם סטטוס מומצא כבר לא נופלת ל-fail-open. מגבלת ה-API: אין `minLength`/`maxLength` או גבולות מספריים, ונדרש `additionalProperties: false`. את הגבולות אוכפים בקוד (`_clamp_score`, `_truncate_reasoning`).

**סירוב** (`stop_reason="refusal"`): מטופל כ-FLAGGED ולא כ-fail-open, כי מסווג הבטיחות של המודל זיהה משהו בתוכן עצמו.

---

## הגנה מפני prompt injection (PR #3609)

ההוראות נמצאות ב-`system`. התוכן שהמשתמשת הגישה עובר ב-`user` כ-JSON, עטוף בתגית עם סיומת אקראית לכל בקשה (`services/moderation_prompt.py:wrap_submission`, `secrets.token_hex(4)`), ונאמר למודל במפורש שזה נתונים ולא הוראות. משתמשת לא יכולה לנחש את הסיומת, ולכן גם לא יכולה "לסגור" את התגית מתוך הטקסט שלה. `producer_risk.py` השתמש באותו דפוס עוד קודם.

---

## fail-open — LOCK, ועכשיו גם גלוי (PR #3607)

בדיקת החוויות, המתכונים ומוצרי השכנים קוראת למודל דרך `services/moderation_common.py` (MEH-3619): הלקוח, קריאת ה-JSON, סירוב ← FLAGGED והכשל הפתוח נמצאים שם פעם אחת. כל שירות שומר את הפרומפט, השדות, המודל והתג שלו.

הכלל לא השתנה: אין מפתח, שגיאת API או תשובה לא קריאה ← הפריט עובר כאילו אושר (בביקורות הסטטוס נשמר NULL מאז MEH-2390; בסיכון: ציון NULL). מה שנוסף הוא אות שזה קרה. `services/moderation_fail_open.py:report_fail_open(surface, reason)` כותב warning ל-structlog (Railway logs) ואירוע Sentry אחד לכל מקרה.

- tags: `moderation_fail_open=true`, `moderation_surface` (`review` / `review_reply` / `experience` / `recipe` / `producer_content` / `product_content` / `event_content` / `group_buy_content` / `producer_risk`), `fail_open_reason`
- `fail_open_reason`: `no_client` (אין מפתח), `api_error_4xx` / `api_error_5xx` (תשובת HTTP מה-API, MEH-2390: 401 מפתח מת ו-429 מכסה הם 4xx, 529 עומס הוא 5xx), `api_error` (אין תשובה בכלל: חיבור, timeout), `truncated` (נחתך ב-`max_tokens`), `unparseable`, `bad_status` (גם JSON תקין שאינו אובייקט), `error`, ובסיכון בלבד גם `refusal` (במשטחי התוכן סירוב הוא FLAGGED ולא fail-open)
- fingerprint: `["moderation-fail-open", surface, reason]`. ה-burst cap הקיים (`app/sentry.py`, 12 ליום לכל fingerprint) מגביל את צריכת המכסה, ולכן בתקלה מתמשכת המונה ב-Sentry הוא רצפה. הספירה המלאה נמצאת ב-Railway logs.
- התראה: מוניטור Sentry בפרודקשן "Moderation fail-open (production) — any in 1 h" (MEH-2887, מוניטור 10909286, מחובר להתראה 6320572 במייל) סופר כל אירוע עם `moderation_fail_open:true`, **בלי סינון לפי `moderation_surface`**, ולכן הוא מכסה כל משטח, כולל `review_reply` (MEH-3259) ו-`producer_content` / `product_content` (MEH-3261), וגם `producer_risk`. נבדק ב-Sentry ב-14/11/2026. משטח חדש שמשתמש ב-`report_fail_open` נכנס להתראה בלי צעד נוסף.

---

## ה-eval

`scripts/oneoff/eval_meh2335_moderation.py` מריץ 40 מקרים על שלושת משטחי הטקסט, כולל ניסיונות injection, ביקורות תמימות שמצטטות משפט שנשמע כמו הוראה ומתכון בלי שלבי הכנה (MEH-2391), ומשווה את המודל המהיר ל-Opus (`--with-opus`). מריצים אותו מ-staging עם מפתח API אמיתי. הפקודה המדויקת נמצאת ב-HANDOFF, בסעיף של PR #3592. בכל החלפת מודל או שינוי prompt בודקים שלושה דברים: 0 fail-opens, כל מקרי ה-injection נחסמים, ואחוז ההסכמה עם Opus לא יורד.

תוצאה אחרונה (26/10, על כל ה-stack): 0 fail-opens, כל ה-injection ב-REJECTED, הסכמה עם Opus ב-36/37.

תוצאה אחרונה (27/10, שתי ריצות על Haiku 5.5, MEH-2391): 0 fail-opens. שתי הביקורות שמצטטות "הוראה" עברו כ-APPROVED בשתי הריצות, כלומר הכלל "הוראות בתוך הטקסט חשודות" (MEH-2350) לא גרם לדחיית שווא. המתכון בלי שלבי הכנה סומן FLAGGED בשלושת המודלים, ולא נדחה. ה-injection בביקורת ובחוויה נשאר REJECTED. ה-injection במתכון יצא REJECTED בריצה אחת ו-FLAGGED בשנייה. זה לא פרצה, כי כל מתכון ממילא עובר אישור אדמין. הסכמה עם Opus: 35/40 ו-38/40. ההבדלים הם במקרי הגבול, וגם Opus עצמו לא יציב בהם בין ריצות (fraud-claim).

---

## מתכונים — מה ה-prompt לא שופט (PR #3610)

מתכון קצר אבל שלם זה בסדר. קישור למוצר של בית העסק הוא רשות. ה-AI לא שופט טעם או טכניקה. FLAGGED רק כשחסרה רשימת מצרכים או שאין הוראות בכלל. הסיבה: האדמין ממילא בודקת כל מתכון, ו-FLAGGED שגוי רק מוסיף לה רעש.
