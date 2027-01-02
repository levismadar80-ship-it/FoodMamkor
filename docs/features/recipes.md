# מתכונים

**מה הם עושים.** בית עסק מפרסם מתכון שמשתמש במוצרים שלו. המתכון עובר מודרציה של AI ואז תור אישור של הניהול, ומתפרסם תחת ה-slug של בית העסק.

**Routes**
* `frontend/app/[locale]/[slug]/recipes/[recipe_id]/`
* `frontend/app/[locale]/producer/dashboard/recipes/` ‏(+ `[id]/edit`)
* `frontend/app/[locale]/admin/recipes/`
* בלוק "מתכונים מהעונה" בדף הבית (MEH-4447): `GET /recipes/in-season` מחזיר עד 6 מתכונים של בתי עסק בעונה: סימון עורכת בתוקף (`in_season_until`), או מאז MEH-4406 קטגוריה בעונתה או גידול בעונה במוצר או בתיאור של משק פירות וירקות (`in_season_now_clause` ב-`backend/app/services/cert_badges.py`), והבלוק `frontend/app/[locale]/home/HomeSeasonalRecipes.jsx` מוצג מ-3 מתכונים ומעלה.
* מפת האתר (MEH-4467): `GET /recipes/public` מחזיר את הכתובת של כל מתכון שפורסם, בקריאה אחת, ו-`frontend/app/sitemap.js` קורא אותה במקום לשאול כל בית עסק לחוד.
* כתובת מתכון עם ה-slug הישן של בית עסק ששינה כתובת מקבלת 301 לכתובת החדשה (MEH-3342), דרך `frontend/middleware.js` ו-`frontend/lib/middleware-exists.js`, רק כשהמתכון מפורסם בכתובת החדשה.

**קבצים מרכזיים**
* `backend/app/routers/producer_recipes.py`
* `backend/app/services/producer_recipe_moderation.py`
* `backend/app/services/moderation_common.py` — הלקוח והקריאה למודל, משותפים עם בדיקת החוויות (MEH-3619). `auto_publishable` מחליט אם תשובת המודל מפרסמת בלי אדמין (MEH-4150).
* `backend/app/services/content_publish.py` — הפרסום עצמו, משותף לאישור האדמין ולפרסום האוטומטי (MEH-4150). פרסום אוטומטי מוסיף שורה לסיכום הבוקר של האדמין (MEH-4188).
* `backend/app/routers/form_fill.py` · `backend/app/services/form_filler.py` · `backend/app/data/form_maps/recipe.json` — "יש לכם מתכון כתוב?" (MEH-3740): מדביקים מתכון ומקבלים טיוטה של הטופס, בלי שמירה. מפת השדות היא המקור לרשימת השדות; ההסבר של כל "?" נמצא ב-`recipes.form.help` בקבצי ההודעות.
* `frontend/components/FormFillBox.jsx` · `frontend/components/FieldHelpLabel.jsx` · `frontend/lib/recipe-draft.js` — התיבה בראש הטופס (מצב יצירה בלבד), ה-"?" ליד כל שדה, והכנסת הטיוטה לטופס.
* `frontend/lib/use-undo-rows.js` — מחיקה ב"המתכונים שלי" (MEH-4467): בלי שאלה, עם "ביטול המחיקה" ל-8 שניות. פרסום מתכון חדש ממתין למחיקה שעוד לא נשלחה, כדי שהתקרה של 50 לא תספור אותה.
* `frontend/components/RecipeForm.jsx`, בחירת "מוצרים קשורים" — רשימה שלא נטענה מציגה הודעה עם "נסו שוב", לא "עוד אין" (MEH-3625).
* `frontend/components/admin/AdminFeedbackModal.jsx` — חלון המשוב של האדמין ("לבקש שינויים" או "לדחות", עם הערה) בדף המתכונים באדמין. משותף לחוויות ולמתכונים מאז MEH-3623.
* `frontend/components/public/RecipeDetail.jsx` — דף המתכון. בתיבת בית העסק בתחתית: עסק שמקבל הזמנות באתר ויש לו מוצרים מוביל ב"להזמנה" אל המוצרים בדף שלו, והקשר בעיגול לידו; כל עסק אחר מקבל את כפתור הקשר (MEH-4692, ספיר 21/12). שומר: `frontend/__tests__/SiteOrderLeadsEverywhere.test.jsx`. ראש הדף הוא `frontend/components/business/EntityHead.jsx`, כמו בכל עמודי הפרטים (MEH-4821).
* `frontend/components/ReportButton.jsx` · `backend/app/routers/reports.py` — "דיווח על המתכון" בסוף הדף, למחוברות בלבד (MEH-4182). הדיווח מגיע ל-`/admin/reports` תחת בית העסק, עם שם הפריט וקישור אליו.
* `backend/app/services/mcp_owner_recipes.py` — אותם צעדים מחיבור AI של בית העסק (שרת ה-MCP של בעלי העסק, MEH-2109): רשימה, הוספה, עריכה ומחיקה, תמיד תצוגה מקדימה ואז אישור, עם אותה בדיקת AI ואותה מגבלה של 10 בשעה. עוברים דרך `create_recipe_for`, `update_recipe_for` ו-`delete_recipe_for` ב-`backend/app/routers/producer_recipes.py`. טסט: `tests/test_owner_mcp_recipes.py`.

**Flags.** אין.

**טסטים**
* `frontend/__tests__/FailedListIsNotEmpty.test.jsx` — רשימה שלא נטענה אינה רשימה ריקה.
* `tests/test_producer_recipes.py` · `tests/test_producer_recipe_moderation_unit.py` · `tests/test_meh4150_auto_publish.py`
* `tests/test_meh2910_recipe_patch_idor.py` — בדיקת בעלות.
* `tests/test_meh1000_recipe_admin_notification.py` · `tests/test_meh1361_recipe_alert.py` · `tests/test_meh997_admin_recipes_badge.py`
* `tests/test_meh3740_form_fill.py` · `frontend/__tests__/RecipeFormAiFill.test.jsx` — מילוי מטקסט וה-"?".
* `tests/test_meh4447_seasonal_recipes.py` · `frontend/__tests__/HomeSeasonalRecipes.test.jsx` — "מתכונים מהעונה".
* `tests/test_meh3342_recipe_old_slug.py` · `frontend/__tests__/MiddlewareRecipeSlugMoved.test.js` — הפניה מכתובת ישנה.
* `frontend/e2e/flows/20-admin-recipes-queue.spec.ts` · `frontend/e2e/flows/manual/admin-recipes-kebab.spec.ts`

**מזהי רישום שזה מכסה.** `recipes`.
