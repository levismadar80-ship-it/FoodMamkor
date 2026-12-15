# סוכני AI ועוזרי AI

**מה הוא עושה.** הדרכים שבהן עוזר AI (Claude, ChatGPT ואחרים) מוצא את בתי העסק במהמקור ומפנה אליהם: שרת MCP ציבורי לקריאה בלבד, קובץ `llms.txt`, ו-robots.txt שמתיר את סורקי החיפוש של העוזרים וחוסם סורקי אימון. כל תשובה מפנה לדף בית העסק באתר.

**Routes**
* `POST /mcp` בשרת (‏`https://mehamakor.co.il/api/mcp`) — שרת MCP: `search_businesses`, `get_business`, `list_categories`, ומ-03/12 גם `search_events`, `search_experiences`, `search_group_buys`, `search_rescue_bags`, `search_recipes` (MEH-2109), ומ-04/12 גם `get_order_menu` ו-`quote_order` (תפריט הזמנה והצעת מחיר, קריאה בלבד). פירוט: `docs/MCP.md`.
* מדיניות גרסאות (MEH-4552): מה מותר לשנות ב-API הציבורי ובשרתי ה-MCP, 90 יום הודעה לפני שינוי ששובר, והעזר `backend/app/deprecation.py` שמוסיף `Deprecation` ו-`Sunset` לנתיב שיוצא משימוש: `docs/API_VERSIONING.md`.
* `frontend/app/[locale]/mcp/page.js` — ‏`/mcp`, דף התיעוד הציבורי של השרת: הכתובת, איך מחברים, הכלים, מה השרת מראה, ומ-09/12 גם «ללקוחות» (כתובת `/api/mcp/customer`) ו«לבתי עסק» (כתובת `/api/mcp/owner`), שהקישור «מנהלים את העמוד עם עוזרי AI» בטור «לבתי עסק» של הפוטר, ומ-09/12 גם «חיבור לעוזרי AI» בטור «עלינו», (`frontend/components/Footer.jsx`) מוביל אליו. הקישור בטור «עלינו» הולך ל-`/developers`, ו-`/developers`, `/docs` ו-`/api` (בלי המשך) מפנים ל-`/mcp` ב-`frontend/next.config.js`: אלה הנתיבים שסורקי סוכנים (ora.ai) בודקים כשהם מחפשים תיעוד API מקושר מהעמוד הראשי. זו כתובת התיעוד שמדריכי ה-connectors של Claude ו-ChatGPT מקבלים (MEH-2109).
* `POST /mcp/owner` בשרת (‏`https://mehamakor.co.il/api/mcp/owner`) — שרת MCP של בעלת העסק, אחרי חיבור OAuth 2.1: הכלי `get_my_business`, כלי העמוד `get_my_page`, `list_my_products`, `update_page_details`, `set_availability`, `update_product`, `create_product` (08/12), טקסטי העמוד, פרטי הקשר והסרת מוצר `get_my_profile`, `update_business_profile`, `delete_product` (13/12), שעות הפתיחה `list_my_locations`, `update_opening_hours` (13/12), האירועים `list_my_events`, `create_event`, `update_event` (13/12, כולל ביטול), הסדנאות `list_my_workshops`, `create_workshop`, `update_workshop` (13/12), הגדרות ההזמנות `get_order_settings`, `update_order_settings` (13/12, כולל הדלקה וכיבוי), וכלי ההזמנות `list_orders`, `get_order`, `confirm_order`, `decline_order`, `propose_order_change` (כל שינוי: תצוגה מקדימה ואז אישור). השרת שמאשר: `/oauth/register`, `/oauth/token`, `/oauth/revoke`, `/.well-known/oauth-*`.
* `frontend/app/[locale]/oauth/authorize/` — ‏`/oauth/authorize`, מסך ההסכמה שבו בעלת העסק מאשרת את החיבור לעמוד שלה, או לקוחה מאשרת חיבור להזמנות שלה (‏`audience` מהבדיקה של השרת). השומר: `frontend/__tests__/OAuthAuthorizePage.test.jsx`.
* `GET /oauth/connections`, `DELETE /oauth/connections/{grant_id}` — הכרטיס «עוזרי AI מחוברים» בהגדרות, לשונית «אבטחה» (‏`frontend/components/ConnectedAiAppsCard.jsx`): רשימת העוזרים שחוברו לחשבון, וניתוק של כל אחד מהם באתר עצמו. השומרים: `tests/test_meh2109_connected_apps.py`, `frontend/__tests__/ConnectedAiAppsCard.test.jsx`.
* `frontend/app/llms.txt/route.js` — ‏`/llms.txt`, כל בתי העסק המאושרים (MEH-3953).
* `frontend/app/llms-full.txt/route.js` — ‏`/llms-full.txt` (MEH-4556): כל האתר לסוכן בקובץ אחד: `llms.txt`, תאום ה-Markdown של כל דף תוכן ותאום לכל בית עסק מאושר. הטקסט נבנה ב-`frontend/lib/llms-full.js` (תקרה של 2MB, נעצר בסוף פרק שלם ומפנה ל-`llms.txt`); התאומים מ-`frontend/lib/agent-md-twin.js`, שמשמש גם את `frontend/app/agent-md/[...path]/route.js`. ‏`llms.txt` מפנה אליו תחת `## Optional`. שומר: `frontend/__tests__/LlmsFullTxt.test.js`.
* `frontend/public/.well-known/mcp/server-card.json` — כרטיס השרת (SEP-2127): הכתובת, הגרסאות, שם, תיאור, אייקון, ומ-07/12 גם `tools` (שם, כותרת ותיאור של כל כלי; `tests/test_meh2109_agent_site.py` מחזיק אותו שווה לשרת).
* `backend/app/routers/public_openapi.py` · `frontend/app/openapi.json/route.js` — ‏‎/openapi.json, מפרט OpenAPI של נתיבי הקריאה הציבוריים בלבד (רשימה סגורה), לסוכנים ולכלי API (07/12, שלב 1 של ציון ora). מ-09/12 מכריז גם על סכמת OAuth (‏`mehamakorOAuth`) עם ארבעת ה-scopes מ-`oauth_server.py`, וכל נתיב ציבורי אומר `security: []`. השומר: `tests/test_meh2109_public_openapi.py`.
* `backend/app/problem_details.py` — שגיאות בפורמט RFC 9457 ‏(`application/problem+json`) לסוכן שמבקש אותו בכותרת `Accept`; כל לקוח אחר מקבל את `{"detail": ...}` הרגיל, בלי שינוי (10/12). השומר: `tests/test_meh2109_problem_details.py`.
* `frontend/middleware.js` (`isAgentMcpRequest`) — ‏`/mcp` עונה לסוכן כשרת MCP ולאדם כדף התיעוד (07/12). השומר: `frontend/__tests__/MiddlewareAgentMcp.test.js`.
* `frontend/public/.well-known/ard.json` ו-`frontend/public/.well-known/ai-catalog.json` — קטלוג משאבים לסוכנים (ARD): השרת, `llms.txt`, `llms-full.txt` ודף הבית.
* `frontend/app/pricing.md/route.js` — ‏/pricing.md, המחירון בטקסט Markdown, מאותם טקסטים ומספרים של `/join/pricing`.
* `frontend/app/index.md/route.js` ו-`frontend/app/llms.md/route.js` — אותו טקסט של `llms.txt` כ-Markdown. בטקסט הזה יש פרק «דף הבית» שמתאר מה יש בדף הבית מלמעלה למטה (`home` ב-`frontend/lib/llms-txt.json`, MEH-3080 11/12), כי ‏/index.md הוא התאום של דף הבית.
* `frontend/app/agent-md/[...path]/route.js` — תאום Markdown לדף תוכן: ‏/about.md, ‏/en/about.md, ‏/map.md, ‏/join/pricing.md, ומ-09/12 גם ‏/mcp.md, כל דף ש-`llms.txt` מונה (‏/events.md, ‏/producers.md עם רשימת בתי העסק) ובית עסק לפי ה-slug (‏/honey-farm.md לדוגמה) (כלל rewrite ב-`frontend/next.config.js`). נתיב `.md` אחר עונה 404 עם גוף Markdown. מ-10/12 כל תשובת Markdown (התאומים, ה-404, ‏/llms.md, ‏/index.md ו-‏/pricing.md) נושאת `X-Robots-Tag: noindex`, כדי שדף ה-HTML הוא שיופיע בחיפוש; ‏/llms.txt נשאר בר-אינדוקס.
* `frontend/middleware.js` (`markdownTwin`) — מ-09/12: סוכן שמבקש `Accept: text/markdown`, או עוזר שגולש בשביל אדם (ChatGPT-User, Claude-User, Perplexity-User) בלי לבקש HTML, מקבל את תאום ה-Markdown באותה כתובת, עם `Vary: Accept`. מי מבקש ואיזה דף יש לו תאום: `frontend/lib/md-twins.js`. השומר: `frontend/__tests__/AgentMarkdownNegotiation.test.js`.
* `frontend/public/.well-known/agent-skills/index.json` · `frontend/public/.well-known/agent-skills/mehamakor/SKILL.md` — skill לסוכנים (Agent Skills discovery 0.2.0): איך משתמשים בשרת הציבורי. ה-digest באינדקס הוא sha256 של הקובץ; שינוי ב-SKILL.md דורש לחשב אותו מחדש. השומר: `frontend/__tests__/AgentReadyFiles.test.js`.
* `frontend/app/auth.md/route.js` — ‏/auth.md, איך סוכן מקבל גישה: קריאה בלי התחברות, ו-OAuth 2.1 לשרתי בעלת העסק והלקוחה (09/12).
* `frontend/app/schema-feed.jsonl/route.js` · `frontend/app/schemamap.xml/route.js` — Schema Feed: ‏FoodEstablishment אחד לכל בית עסק מאושר, מאותו `buildJsonLd` של דף העסק, ו-schemamap ששורת `Schemamap:` ב-robots.txt מפנה אליו (09/12). בנייה: `frontend/lib/schema-feed.js`.
* `frontend/public/.well-known/api-catalog` — קטלוג API (‏RFC 9727) שמפנה לכרטיס השרת.
* `frontend/lib/brand-profiles.js` — רשימה אחת של הפרופילים של מהמקור ברשתות. ממנה נבנים ה-`sameAs` של ה-Organization (סוכנים ומנועי חיפוש מזהים בעזרתו שזו אותה ישות) ושורת האייקונים בפוטר. LinkedIn, ‏Threads, ‏Pinterest וכתובת הערוץ הקבועה של YouTube נכנסים ל-`sameAs` בלבד (10/12), וכך גם הארגון ב-GitHub, הפריט בוויקידאטה והחשבון ב-X (11/12). השומר: `frontend/__tests__/FooterSocialLinks.test.jsx`.
* `frontend/public/robots.txt` — סורקי חיפוש של AI מותרים, סורקי אימון חסומים (MEH-1045, MEH-2786). מ-10/12 כל קבוצה שמתירה סריקה נושאת `Content-Signal: search=yes, ai-input=yes, ai-train=no` (חיפוש ותשובות של עוזרים כן, אימון מודלים לא). השומר: `frontend/__tests__/AgentReadyFiles.test.js`.
* `backend/app/etag.py` — מ-10/12: כל קריאת GET ב-API בלי Authorization, שזהה לכולם (בלי עוגייה, לא no-store או private), מקבלת `ETag`, וסוכן ששולח אותו שוב ב-`If-None-Match` מקבל 304 ריק כשלא השתנה כלום. השומר: `tests/test_meh2109_etag.py`.

**קבצים מרכזיים**
* `backend/app/routers/mcp.py` — הנתיב וה-rate limit.
* `backend/app/rate_limit.py` — `apply_rate_limit_headers`: כותרות ה-rate limit וה-`API-Version` בכל תשובה של ה-API (טסט: `tests/test_meh2109_ratelimit_headers.py`).
* `backend/app/services/list_cursor.py` — דפדוף ב-cursor ב-`GET /producers` (`X-Next-Cursor`, `Link`; טסט: `tests/test_meh2109_cursor_paging.py`).
* `backend/app/services/list_changes.py` — מ-10/12: `GET /producers?updated_since=` מחזיר רק בתי עסק שהשתנו או נוספו מאז, לפי אותו אות של `<lastmod>` במפת האתר. השומר: `tests/test_meh2109_updated_since.py`.
* אותו cursor גם בכלי `search_businesses` של שרת ה-MCP (MEH-4548): הארגומנט `cursor` והשדה `next_cursor`, ב-`backend/app/services/mcp_paging.py`; ‏`offset` ממשיך לעבוד. גרסת השרת 1.3.0. טסט: `tests/test_meh4548_mcp_cursor.py`.
* `backend/app/services/mcp_protocol.py` — ההגדרות של הכלים, בדיקת הקלט מול הסכמה ורישום כל קריאה.
* `backend/app/services/mcp_sdk.py` — הקובץ היחיד שמדבר עם ה-SDK הרשמי של MCP, שעונה על הפרוטוקול עצמו.
* `backend/app/services/mcp_apps.py` — תצוגת MCP Apps: כרטיסי בתי עסק שמוצגים בצ'אט של Claude/ChatGPT במקום JSON, ובמסך מלא רשימה ליד מפה (Leaflet ואריחי OpenStreetMap, 13/12; גם לאירועים ולסלי הצלה). הדף עצמו: `backend/app/services/mcp_apps_view.html`. טסט: `tests/test_meh2109_mcp_apps.py`. מ-11/12 (MEH-4607) כרטיס העסק מראה את התיאור הקצר (`short_description` ב-`get_business`), מחיר עם יחידה כמו באתר («229.9₪ לק״ג»), שורת תיאור מתחת לכל מוצר, «ועוד N», וכפתור לבן גם במצב כהה; ‏`price_range` שהוא מספר בלבד חוזר עם ₪ («28₪»), וריק חוזר null. טסט: `tests/test_meh4607_mcp_card.py`. בחלק השני של MEH-4607 גם `search_events`, `search_experiences`, `search_group_buys`, `search_rescue_bags` ו-`get_order_menu` מוצגים ככרטיסים (באותה תצוגה), וכרטיס העסק מראה כפתור הזמנה, קטגוריה, אזורי משלוח (‏`delivery.areas_total`) ותגיות כשרות, מרעה ומשלוח חינם. מטבע, אזור זמן ושפה מגיעים מ-`backend/app/market.py`. טסט: `tests/test_meh4607_mcp_cards_part2.py`.
* `backend/app/services/mcp_transport.py` — מה ששני השרתים בודקים ב-HTTP: ‏Origin, גרסת הפרוטוקול, טוקן Bearer, מפתח הגבלת קצב לחיבור. את הגוף קורא הנתיב (`request.body()`), ו-`backend/app/services/mcp_sdk.py` מעביר אותו ל-SDK, כי Sentry כבר קרא אותו לפני הנתיב (תקלה 07/12/2026).
* `backend/app/services/mcp_directory.py` — שלושת כלי בתי העסק, מעל אותם קוראים של הקטלוג באתר.
* `backend/app/services/mcp_orders.py` — שני כלי ההזמנה (תפריט והצעת מחיר), מעל `backend/app/services/product_order_menu_view.py` (התפריט שגיליון ההזמנה בדף העסק קורא) ו-`backend/app/services/product_order_quote.py`.
* `backend/app/services/mcp_activities.py` — חמשת כלי הפעילות (אירועים, חוויות, רכישות קבוצתיות, שקיות הצלה, מתכונים), כל אחד מעל השאילתה של הרשימה הציבורית שלו באתר.
* `backend/app/services/oauth_server.py` — שרת ההרשאות: קוד, PKCE, טוקנים, ובדיקת הבעלים בכל קריאה.
* `backend/app/services/oauth_clients.py` — מי רשאית לבקש חיבור (CIMD, רישום דינמי, רשימת כתובות חזרה: Claude, ‏ChatGPT, ‏Perplexity, ‏Gemini).
* `backend/app/services/oauth_refusals.py` — עוזר שלא ברשימה ניסה להתחבר: שורה בלוג ובסיכום של 08:00.
* `backend/app/services/mcp_owner_tools.py` — הכלים של בעלת העסק.
* `backend/app/routers/mcp_customer.py` · `backend/app/services/mcp_customer_tools.py` — השרת של הלקוחה (`/api/mcp/customer`, MEH-2109): הזמנה מתוך הצ'אט, כבוי עד `MCP_CUSTOMER_ENABLED`. השומר: `tests/test_meh2109_customer_server.py`.
* `backend/app/routers/mcp_admin.py` · `backend/app/services/mcp_admin_tools.py` — השרת של המנהלת (`/api/mcp/admin`, 10/12/2026): Claude מחובר לחשבון הניהול וקורא את תור האישורים, בתי העסק, הלידים ויומן הפעולות. רק חשבון מנהלת עם passkey, כבוי עד `MCP_ADMIN_ENABLED`. השומר: `tests/test_admin_mcp.py`.
* `backend/app/services/mcp_admin_writes.py` — כלי הכתיבה של שרת המנהלת (11/12/2026): הוספה ועדכון של לידים, קישור מילוי מראש, יצירה ועריכה של דפי טיוטה בלבד. כל שינוי: תצוגה מקדימה ואז אישור עם הטוקן שלה, ושורה ביומן הפעולות. השומר: `tests/test_admin_mcp_writes.py`.
* `backend/app/services/mcp_admin_scan.py` — הכלי `admin_scan_website` של שרת המנהלת (14/12/2026, MEH-297): קורא עמוד אחד מהאתר של בית העסק דרך השומר `backend/app/services/outside_fetch.py` ומחזיר את מה שכתוב בו בצורת הארגומנטים של כלי הטיוטה, עם אזהרה כשאין באתר טלפון או שהטלפון אינו נייד ישראלי (קוד החיבור לבעלים נשלח בוואטסאפ), ובלי לקרוא את האינסטגרם או הפייסבוק של מהמקור עצמו כאילו הם של בית העסק. קריאה בלבד, לא שומר כלום. השומר: `tests/test_meh297_admin_scan.py`.
* `backend/app/services/mcp_customer_orders.py` — כלי ההזמנות של הלקוחה (MEH-2109 שלב 3): ההזמנות שלה, שליחת הזמנה, ביטול ואישור שינוי. כל פעולה היא תצוגה ואז אישור עם טוקן. השומר: `tests/test_meh2109_customer_order_tools.py`.
* `backend/app/services/mcp_owner_orders.py` — כלי ההזמנות של בעלת העסק.
* `backend/app/services/mcp_owner_page.py` · `backend/app/services/mcp_owner_page_writes.py` — כלי העמוד של בעלת העסק: קריאה, ושינוי שעות, תשלום, משלוח, הפסקה ומוצרים דרך השמירה של לוח הבקרה (`backend/app/services/owner_page_writes.py`).
* `backend/app/services/mcp_owner_order_settings.py` — הגדרות ההזמנות של בעלת העסק: קריאה (כולל למה לקוחות לא יכולים להזמין עכשיו), ושינוי, כולל הדלקה וכיבוי, דרך אותה שמירה ואותן בדיקות של לוח הבקרה. השומר: `tests/test_owner_mcp_order_settings.py`.
* `backend/app/services/mcp_owner_profile.py` — טקסטי העמוד (תיאור, שורה קצרה, על בעלת העסק) והסרת מוצר, דרך השמירה והמחיקה של לוח הבקרה (`backend/app/services/owner_page_writes.py`). השומר: `tests/test_owner_mcp_profile.py`.
* `backend/app/services/mcp_owner_hours.py` — שעות הפתיחה של כל מקום של העסק, דרך שמירת המקום של לוח הבקרה (`update_owner_location` ב-`backend/app/routers/producer_me_locations.py`). השומר: `tests/test_owner_mcp_hours.py`.
* `backend/app/services/mcp_owner_events.py` — האירועים של העסק: רשימה, הוספה, שינוי וביטול, דרך מסלולי לוח הבקרה (`create_event_for`, `update_event_row` ב-`backend/app/routers/events.py`). בלי תמונה ובלי מחיקה. השומר: `tests/test_owner_mcp_events.py`.
* `backend/app/services/mcp_owner_workshops.py` — הסדנאות של העסק: רשימה עם סטטוס הבדיקה, הוספה, שינוי, תאריכים וביטול, דרך מסלולי לוח הבקרה (`submit_experience_for`, `update_experience_row` ב-`backend/app/routers/experiences.py`). בלי תמונה, בלי כתובת הבית ובלי מחיקה. השומר: `tests/test_owner_mcp_workshops.py`.
* `backend/app/models/oauth.py` — הטבלה `oauth_grants`.
* `frontend/lib/llms-txt.js` — בניית `llms.txt`; ‏`frontend/lib/llms-text.js` — הגרסה השמורה במטמון, ל-`llms.txt` ולתאומי ה-Markdown.
* `frontend/lib/pricing-md.js` — בניית ‏/pricing.md.
* `frontend/lib/page-md.js` — בניית תאומי הדפים ודף ה-404 ב-Markdown, מאותן הודעות שהדפים מציגים.
* `frontend/lib/agent-twins.js` — תאומי ‏/mcp, הדפים ש-`llms.txt` מונה ובתי העסק (09/12).
* `frontend/components/mcp/ServerUrl.jsx` — תיבת כתובת שרת בדף ‏/mcp: בנייד שוברת שורה רק לפני «/», לא באמצע מילה, ומתחתיה כפתור «העתקה» (`frontend/components/ui/CopyButton.jsx`) (11/12). ב-11/12 גם «שאלות ותקלות» בדף וב-‏/mcp.md עברה ממייל לדף ‏/contact. השומר: `frontend/__tests__/McpServerUrl.test.jsx`, והבדיקה ברוחב 390 ב-`frontend/e2e/flows/manual/mcp-docs.spec.ts`.
* `frontend/components/mcp/InstallLinks.jsx` — בדף ‏/mcp, תחת הכתובת ב«איך מחברים»: «הוספה ל-Cursor» ו«הוספה ל-VS Code» בלחיצה אחת, לפי פורמט הקישור שכל עורך מפרסם בתיעוד שלו (MEH-3200, 12/12). השומר: `frontend/__tests__/McpInstallLinks.test.jsx`.
* `frontend/lib/md-twins.js` — מי מבקש Markdown ואיזה דף יש לו תאום, משותף ל-middleware ולנתיב.
* `frontend/lib/agent-links.cjs` — כותרת ה-Link של דף הבית.
* `frontend/components/WebMcpTools.jsx` — WebMCP: אותו `search_businesses` לסוכן שרץ בדפדפן של המבקרת.
* `backend/app/services/agent_usage.py` — סופר כמה פעמים עוזרי AI פונים לשרתי ה-MCP (לפי עוזר ולפי כלי, ביום) לטבלה `agent_usage_daily`; נקרא בכרטיס «סוכני AI באתר» ב-`/admin/analytics` (‏`frontend/components/admin/AdminAgentUsage.jsx`, 07/12, MEH-2109). מאז 11/12 (MEH-4610) גם לכל בית עסק: כמה פעמים עוזר הציג אותו ב-`search_businesses` או פתח אותו ב-`get_business`, לטבלה `producer_agent_daily`, לכרטיס של בעל העסק «עוזרי AI הציגו אתכם».

**Flags.** אין.

**טסטים**
* `tests/test_meh2109_agent_site.py` — הכרטיס מצביע על השרת שעונה, הכלי בדפדפן תת-קבוצה של כלי השרת, ‏`pricing` שמור, הכרטיס ממותג, כל רשומה בקטלוגים תקינה ומצביעה על קובץ קיים.
* `frontend/__tests__/AgentDiscovery.test.js` — תאומי ה-Markdown, כותרת ה-Link, קטלוג ה-API ו-Agentmap מפנים לדברים שקיימים.
* `frontend/__tests__/PricingMd.test.js` — כל המספרים של המחירון, בלי שקיות כשהן כבויות.
* `frontend/__tests__/PageMdTwins.test.js` — כל תאום הוא הדף שלו ובשפה שלו, ונתיב לא מוכר עונה 404 ב-Markdown.
* `frontend/__tests__/AgentMarkdownNegotiation.test.js` — מי מקבל Markdown ומי HTML, והתאומים החדשים.
* `frontend/__tests__/AgentReadyFiles.test.js` — ה-digest של ה-skill, ‏/auth.md, ה-Schema Feed ושורת robots.txt.
* `frontend/__tests__/WebMcpTools.test.jsx` — רישום, ביטול ברישום, קריאה לשרת.
* `tests/test_meh2109_agent_usage.py` · `frontend/__tests__/AdminAgentUsage.test.jsx` — הספירה: כל פנייה לפי עוזר, כל כלי, כלי לא מוכר לא נשמר, ספירה שנכשלת לא מפילה את הפנייה, 30 ימים בלבד, והכרטיס במצבי 0 / 1 / רבים.
* `tests/test_meh2109_mcp_server.py` — הפרוטוקול, רק בתי עסק מאושרים, מגבלה של 60 בדקה.
* `tests/test_bulkhead_mcp_cap.py` — קריאות MCP תקועות לא חוסמות את שאר האתר: עד 3 בבת אחת, ניתוק אחרי 20 שניות; קריאה רביעית מחכה עד 3 שניות למקום (עד 16 ממתינות), כך שכמה קריאות במקביל מאותו עוזר עוברות (MEH-4560).
* `tests/test_meh2109_mcp_core.py` — מה ששני השרתים עושים אותו דבר: ‏Origin, גרסה, בדיקת קלט, קריסה, שורת לוג.
* `tests/test_owner_mcp_oauth.py` — כל החיבור מקצה לקצה: רישום, הסכמה, PKCE, רענון, ניתוק, ומה שמסיים חיבור.
* `tests/test_meh2109_more_assistants.py` — ‏Perplexity ו-Gemini מתחברים, השם בא מכתובת החזרה, ועוזר שלא ברשימה מגיע לסיכום היומי.
* `tests/test_owner_mcp_orders.py` — כלי ההזמנות: רק הזמנות של העסק, אסימון האישור, בלי טלפון וכתובת.
* `tests/test_owner_mcp_page.py` · `tests/test_owner_mcp_page_writes.py` — כלי העמוד: רק העמוד והמוצרים שלה, תצוגה ואז אישור, אסימון שמת כשהערך השתנה, בלי שדה מחוץ לרשימה.
* `tests/test_meh2109_owner_mcp_write_parity.py` — כל שדה שלוח הבקרה שומר (`ProducerUpdate`, `ProductUpdate`) ניתן לעריכה בכלי העוזר, מופיע ב-`NOT_WRITABLE` עם סיבה, או ברשימת 14/12 הקפואה שרק מתקצרת.
* `frontend/__tests__/OAuthAuthorizePage.test.jsx` — מסך ההסכמה.
* `tests/test_meh2109_mcp_orders.py` — כלי ההזמנה: עסק שלא מקבל הזמנות עונה רק `takes_orders: false`, מחירים בשקלים, הצעת מחיר זהה ל-route, סירוב בעברית.
* `tests/test_meh2109_mcp_output_docs.py` + הבדיקה ב-`tests/conftest.py` — לכל שדה שכלי MCP מחזיר יש תיאור ב-`backend/app/services/mcp_output_docs.py` (ה-outputSchema), ושדה חדש בלי תיאור מפיל את הטסט שקרא לו. ‏`can_order_now` / `why_not` בתפריט. כל כלי רשימה מדפדף (`offset` / `next_offset`, `backend/app/services/mcp_paging.py`), וכל שדה כן/לא חדש צריך שאלה ב-`scripts/mcp/agent_questions.py`.
* `tests/test_meh2109_mcp_parity.py` — כל סינון של דף החיפוש (`SearchFilters`) הוא ארגומנט של `search_businesses` או מופיע ב-`NOT_EXPOSED` עם סיבה (`backend/app/services/mcp_search_args.py`), וכל שדה של דף העסק ושל מוצר מוצג לסוכן או מופיע עם סיבה (`backend/app/services/mcp_business_out.py`).
* `tests/test_meh2109_mcp_activities.py` — כלי הפעילות: רק מה שהרשימה הציבורית מראה, כתובות הדפים, ארגומנט לא מוכר נדחה.
* `tests/test_meh2109_mcp_contract.py` — חוזה אחד על כל כלי בכל שרת MCP באתר (השרתים נמצאים לבד, כך ששרת חדש נכנס בלי שורה כאן): שם snake_case, כלי ↔ handler, כותרת ותיאור, ארבעת רמזי ה-annotations, סכמה שדוחה מפתח לא מוכר ומגבילה כל מחרוזת ורשימה; ובשרת הציבורי, ארגומנט לא מוכר מחזיר שגיאת כלי ולא קריסה.
