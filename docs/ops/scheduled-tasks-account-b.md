# המשימות המתוזמנות של חשבון ב׳ — מה היה, ומה עובר לחשבון א׳

ספיר, 16/12/2026: «אני רוצה שרק בחשבון אחד ירוצו כל הבדיקות». חשבון ב׳ הוא
החשבון של הפרויקט «מהמקור של ספיר». כל המשימות החוזרות שלו **כובו** ב-16/12
(כיבוי, לא מחיקה: ההיסטוריה נשמרת, ואפשר להדליק בחזרה). אי אפשר להעביר משימה
מתוזמנת בין חשבונות, ולכן ההוראה המלאה של כל משימה שצריכה לרוץ שמורה כאן,
להקמה מחדש בחשבון א׳. הרשימה הכללית של כל הבדיקות: [recurring-checks.md](./recurring-checks.md).

הריפו ציבורי, ולכן מזהים של גיליונות, תיקיות Drive ושיחות הוחלפו כאן בשם
שלהם. את המזהה עצמו לוקחים מהזיכרון של החשבון או מ-`docs/SECRETS.md`.

## מעבר לחשבון הבית

ספיר, 16/12/2026: חשבון א׳ הוא הבית, וחשבון ב׳ משמש רק לשיחות רגילות כשהמכסה של א׳ נגמרת (`docs/STANDING_RULES.md`). מה עובר, בסדר הזה:

1. **הבדיקות.** להקים בא׳ את שתי המשימות שלמטה, עם ההוראות כאן. לעדכן את השורות שלהן ב-[recurring-checks.md](./recurring-checks.md) ל«א׳, פעילה».
2. **התזכורות החד-פעמיות** (הטבלה למטה). כל אחת שעוד רלוונטית נפתחת מחדש בא׳ כמשימה חד-פעמית, או כרטיס ב-Linear עם תאריך יעד. אחרי זה מכבים אותה כאן.
3. **שיחות פתוחות.** «עוברת חשבון» בשיחה כאן כותב את «איפה עצרנו» ב-Drive, והשיחה בא׳ ממשיכה ממנו.
4. **זיכרון הפרויקט.** `scripts/ops/memory_rules_sweep.py` על הזיכרון כאן. כלל עובר לריפו, וגישה לכלי עוברת לזיכרון של א׳.
5. **סביבת הענן.** בא׳ צריכה להיות שורת ה-setup ב-`docs/STANDING_RULES.md` «Token rules held in code», ואותם משתני סביבה (שמות ב-`docs/env-registry.toml`).
6. **קונקטורים.** להוסיף בא׳ כל קונקטור שחסר שם מתוך Linear, ‏Google Drive/Sheets/Docs, ‏Gmail, ‏GitHub, ‏Vercel, ‏Railway, ‏Sentry, ‏Cloudinary, ‏PostHog, ‏Resend, ‏Canva ושרתי ה-MCP של מהמקור.

**איפה רואים מה קיים:** מה רץ לפי לוח זמנים — `recurring-checks.md`. מה צריך לעשות — Linear. איך עובדים — `docs/STANDING_RULES.md`.

## המשימות החוזרות

| משימה | תזמון (שעון ישראל) | מצב בחשבון ב׳ | מה לעשות בחשבון א׳ |
|---|---|---|---|
| בדיקה שבועית על בתי עסק חיים | יום א׳ 10:13 | כובתה 16/12 | **להקים** (ההוראה למטה) |
| בדיקה חודשית: MCP SDK ותקן MCP | ב-1 לחודש 11:23 | כובתה 16/12 | **להקים** (ההוראה למטה) |
| בדיקת בריאות שבועית לריפו (MEH-3143) | יום ה׳ 07:47 | מושהית מ-29/11 | לא להקים: «תחזוקה שבועית» של א׳ מכסה אותה |
| גיבוי כרטיסי Linear לדרייב | ג׳ ושבת 23:37 | מושהית מ-29/11 | לא להקים: «גיבוי Linear ל-Drive» של א׳ מכסה אותו |
| דיווח שבועי — עסקים חיים ולידים | יום א׳ 08:47 | מושהית מ-29/11 | לא להקים: היעד שלו (23/11) עבר, והגיליון מסתנכרן מהאתר לבד |

## תזכורות חד-פעמיות (לא בדיקות)

אלה תזכורות שמעירות שיחה מסוימת בחשבון ב׳ ברגע מסוים. הן קשורות לשיחה, ולכן
אי אפשר להעביר אותן. נשארו דלוקות עד שספיר תחליט.

| תזכורת | מתי |
|---|---|
| חידוש כל המשימות שהושהו | 16/12 17:00 |
| מעבר על חוב הסקילים עם ספיר | 16/12 17:00 |
| חידוש MCP לאדמין, חלק 3b | 16/12 17:00 |
| בדיקה חוזרת: רישום שרת ה-MCP בספריות | 17/12 10:00 |
| שם המשתמש באינסטגרם → mehamakor (3 תזכורות) ועדכון הביו | 18/12 09:00–16:00 |
| עדכון תקרת עוסק פטור 2027 (MEH-3739) | 4/1/2027 10:00 |

<a id="weekly-dogfooding"></a>
## ההוראה: בדיקה שבועית על בתי עסק חיים

תזמון: `CRON_TZ=Asia/Jerusalem 13 10 * * 0`. שיחה חדשה בכל ריצה.

```
Weekly dogfooding pass for Mehamakor (repo levismadar80-ship-it/FoodMamkor, branch staging). Sapir (the founder) asked for this on 10/12/2026: each week, test ONE feature end to end on REAL live businesses, not invented examples, and fix what is wrong at the root. Read CLAUDE.md and .claude/rules/ first and follow them (feature/meh-N-slug branches off origin/staging, PRs to staging, never merge yourself, no CI polling).

1. Always first: run the AI readers' golden set against the real model.
   - If scripts/ai_golden/run.py exists on origin/staging: `python3 scripts/ai_golden/run.py --staging` (needs VERCEL_AUTOMATION_BYPASS_SECRET and DEMO_OWNER_PASSWORD from this environment). If MEH_EVAL_ANTHROPIC_API_KEY is set, also run the local mode: `cd backend && uv sync --frozen` then `env -u ANTHROPIC_BASE_URL ANTHROPIC_API_KEY="$MEH_EVAL_ANTHROPIC_API_KEY" PYTHONPATH=backend backend/.venv/bin/python scripts/ai_golden/run.py`.
   - Every FAIL is a real misread: find the root cause, fix it with a test, open a PR. Never edit a case's text or expected answer to make it pass.

2. Then this week's feature. Pick by ISO week number modulo 7 (`date +%V`):
   0 Prices: every product of every live business (the Mehamakor MCP connector or prod GET /api), a size or pack price that lives only in the description or name and not as a product variant, and what quote_order / get_order_menu charge for it.
   1 Search with real Hebrew typing: plene and defective spelling, typos, word order, city names with and without hyphen, English names. Compare with what a customer should find.
   2 «Open now» and delivery against the real Israel clock: Friday noon, Motzei Shabbat, the next holiday, a served city vs a neighbouring city that is not served.
   3 Emails and WhatsApp messages as a phone renders them: RTL, links, Gmail iOS width (render the templates, read them, compare with the site's facts).
   4 The business-page chat assistant: ask it real customer questions about 3 live businesses; flag any fact it states that the page does not hold.
   5 The owner dashboard with the largest real business (most products, long names, missing photos) at 390 px on staging as the demo owner.
   6 Screen reader: a business page and the order form, with an accessibility tree / axe pass, as VoiceOver would read them.
   Measure first, with the real data, and write what you found with file:line evidence. Fix at the root with a test, one PR per issue; a bug you only suspect is labelled «חשד, לא מאומת».

3. Report: one Linear comment on card MEH-4554 (team Mehamakor) if Linear is available, in short plain Hebrew: the golden-set result (N/M), this week's feature, what was found, the PR links. Customer-facing copy changes are drafted, never merged without Sapir's word-for-word approval. Do not send any email or message to a business.
```

<a id="monthly-mcp"></a>
## ההוראה: בדיקה חודשית של MCP SDK ותקן MCP

תזמון: `CRON_TZ=Asia/Jerusalem 23 11 1 * *`. שיחה חדשה בכל ריצה.

```
Monthly check for the Mehamakor repo (levismadar80-ship-it/FoodMamkor, branch staging). Read-only unless stated.

Our three MCP servers (/mcp public, /mcp/owner, /mcp/customer) run on the official Python MCP SDK (`mcp` 2.x). backend/app/services/mcp_sdk.py is the only file that imports it; docs/MCP.md «Built on the official mcp SDK» explains the setup (low-level Server, one stateless StreamableHTTPSessionManager per request, our own auth and rate limits in the routers). Dependabot already proposes each new `mcp` release weekly, so routine version bumps are NOT this task's job.

Task:
1. Read the version of `mcp` pinned in backend/pyproject.toml / backend/uv.lock on staging, and the newest release on PyPI (https://pypi.org/project/mcp/) with its release notes (https://github.com/modelcontextprotocol/python-sdk/releases).
2. Check whether a new MCP spec version newer than 2026-07-28 was published (https://modelcontextprotocol.io/specification) and what it adds.
3. Look for: a new major SDK version; a deprecation or removal that touches what mcp_sdk.py uses (lowlevel Server, on_list_tools/on_call_tool, StreamableHTTPSessionManager stateless/json_response, mcp_types); a new spec feature worth adopting for a food-ordering directory (e.g. MCP Apps / interactive UI, elicitation, auth changes); an open Dependabot PR for `mcp` that is failing.
4. If nothing in step 3 applies: finish with one line ("MCP: SDK <pinned> / latest <latest>, spec <latest spec>: nothing to do"). Do nothing else.
5. Otherwise finish with a short Hebrew summary for Sapir (what changed, link, what it would touch, recommendation). If a Linear tool is available, search team Mehamakor for an existing card first, and if none exists open one in Backlog titled «MCP: <short description>» with the same content. Do not change any code.
```

## בדיקות שלא תלויות בטוקנים

המחקר מ-16/12, ומה הוא אומר על כל משימה, ב-[recurring-checks.md](./recurring-checks.md#בדיקות-בלי-טוקנים).
