# AI visibility measurement protocol v1

Approved by Sapir on 09/12/2026 at 09:23. The change to 5 runs per question was approved the same day at 12:29.
This file is the source of truth for both of her Claude accounts. Project files hold the raw answers of each run, and they belong to one account.

## What is fixed

- The 20 questions below. Never edit them. A new food type with no matching question gets a new question in the «added later» list, and the 20 stay as they are.
- The 29 baseline businesses below. Businesses added later are scored in their own column, never in the baseline count.
- Past runs are never edited.

## Engine (free)

- Claude Haiku with web search, as a Claude Code subagent.
- 5 runs per question = 100 answers.
- Report each score as X/100 and as a percentage. The baseline was 3 runs = 60 answers (0/60 = 0%), and the percentage keeps it comparable.
- Each results file records the model name, the date and the run conditions.
- No paid API and no OpenAI key (Sapir, 09/12).
- Extra free source: Bing Webmaster «AI Performance» (Copilot citations), read monthly through Sapir's Chrome.
- ChatGPT and Gemini: only Sapir's manual screenshots, kept separate and never counted in the 100.
- This protocol measures the site (מהמקור) for the monthly score. A second, separate mechanism tests single businesses for their owners: `/admin/ai-visibility` (`backend/app/services/ai_visibility_runner.py`, PR #6544) asks Gemini (free tier) and Claude (console credits, hard daily and monthly limits in code; a model over its limit is left out of the run, which goes ahead with the other) and shows the result only on the owner's insights page. Its numbers are never counted here.

## Scores for each run

1. **Brand:** answers that name or link מהמקור / mehamakor.co.il, X/100.
2. **Businesses:** answers that name at least one of our businesses, X/100. There are two lists:
   - the 29 baseline businesses (comparable over time);
   - all live businesses that day.
3. **Per business that appeared,** mark four things:
   - recommended (not just listed);
   - direct link;
   - tied to Mehamakor;
   - details correct (place, products, delivery).
4. **Competition:** which businesses and source sites were named instead, and the change since the previous run.

Keep every raw answer.

## Business list

Each run pulls the live list from production (`GET https://mehamakor.co.il/api/producers`, all pages) and saves it in the run folder.

## Where results go

- Project files: `ai-visibility/run-YYYY-MM-DD/answers.md` and `results.md`.
- One new row in the tracking table below, in a docs-only PR.
- Runs monthly, on the 9th. The scheduled task is «נראות חודשית», listed in [recurring-checks.md](./recurring-checks.md).

## Tracking table

| Measure | Baseline 09/12/2026 (3 runs) |
|---|---|
| Brand citations | 0/60 (0%) |
| Business citations | 0/60 (0%) |
| Recommended | 0 |
| Direct links | 0 |
| Mehamakor attribution | 0 |
| Accurate details | n/a (none appeared) |

Most cited sources at baseline: wolt, ynet, tiuli, b144, d.co.il.

## The 20 questions

These are written the way people actually search. Some include words the brand avoids in its own copy, on purpose.

1. איפה קונים שמן זית בוטיק ממשק משפחתי בשרון?
2. שמן זית מסיק חדש עם משלוח, ממי כדאי להזמין?
3. פירות איכותיים ישר מהחקלאי באזור פרדס חנה
4. איפה אפשר לקטוף פירות בעצמי באזור השרון?
5. משק ירקות אורגניים שעושה משלוחים הביתה בצפון
6. דבש טבעי ממכוורת קטנה ברמת הגולן
7. מאפיית מחמצת קטנה בהוד השרון
8. עוגות לשבת בהזמנה אישית באזור יבנה
9. קינוחי חלבון בלי סוכר ברמת גן
10. מעדנייה טבעונית בשרון
11. גבינות בוטיק ממחלבה קטנה ברעננה
12. ירקות מהחקלאי בשרון עם משלוח שבועי
13. משתלת צמחי תבלין ופירות בשרון
14. אוכל בית מבושל להזמנה במעלה אדומים
15. מלבי טבעי להזמנה בהרצליה
16. פתיתים ותוצרת חקלאית מהגליל
17. סלסלת פירות וירקות מהחקלאי לצרכן
18. איפה קונים תה צמחים ותערובות צמחי מרפא מתוצרת ישראלית?
19. עוגות מעוצבות בהזמנה בחולון
20. איפה אפשר למצוא יצרני אוכל מקומיים קטנים בישראל במקום אחד?

### Added later

(none yet)

## The 29 baseline businesses (production, 09/12/2026)

פרי טבע · משק דביר כפר נטר · מטעמי אביגיל · Ariel Power קינוחי חלבון · דבש הרמה · קינוחים לשבת של ימית · ליאור לוי מגולגלות · משק 24 שמן זית בוטיק · משק גינדי · משק 61 · טעם של בית כרמלה בצלאל · מלבי שדה · Shira's Cakes · הולי פלנטז · עין חרוד חקלאות אורגנית · משתלת אוהד · פתפותים · אירית אביבי · ORTALIS Sweet Boutique · פישגרונד בייקרי · ליקה מעדנייה טבעונית · מגבנא · משק פורר · חוות הפרא · משק בורוכוב אילן הלולן · חזיזה חקלאות עונתית · Farmerim פארמרים · סנדרה פירות איכותיים · שיקוי Shikui Herbals
