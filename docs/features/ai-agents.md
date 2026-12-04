# סוכני AI ועוזרי AI

**מה הוא עושה.** הדרכים שבהן עוזר AI (Claude, ChatGPT ואחרים) מוצא את בתי העסק במהמקור ומפנה אליהם: שרת MCP ציבורי לקריאה בלבד, קובץ `llms.txt`, ו-robots.txt שמתיר את סורקי החיפוש של העוזרים וחוסם סורקי אימון. כל תשובה מפנה לדף בית העסק באתר.

**Routes**
* `POST /mcp` בשרת (‏`https://mehamakor.co.il/api/mcp`) — שרת MCP: `search_businesses`, `get_business`, `list_categories`, ומ-03/12 גם `search_events`, `search_experiences`, `search_group_buys`, `search_rescue_bags`, `search_recipes` (MEH-2109). פירוט: `docs/MCP.md`.
* `frontend/app/[locale]/mcp/page.js` — ‏`/mcp`, דף התיעוד הציבורי של השרת: הכתובת, איך מחברים, הכלים, מה השרת מראה. זו כתובת התיעוד שמדריכי ה-connectors של Claude ו-ChatGPT מקבלים (MEH-2109).
* `frontend/app/llms.txt/route.js` — ‏`/llms.txt`, כל בתי העסק המאושרים (MEH-3953).
* `frontend/public/.well-known/mcp/server-card.json` — כרטיס השרת (SEP-2127): הכתובת, הגרסאות, שם, תיאור ואייקון.
* `frontend/public/.well-known/ard.json` ו-`frontend/public/.well-known/ai-catalog.json` — קטלוג משאבים לסוכנים (ARD): השרת, `llms.txt` ודף הבית.
* `frontend/app/pricing.md/route.js` — ‏/pricing.md, המחירון בטקסט Markdown, מאותם טקסטים ומספרים של `/join/pricing`.
* `frontend/app/index.md/route.js` ו-`frontend/app/llms.md/route.js` — אותו טקסט של `llms.txt` כ-Markdown.
* `frontend/public/.well-known/api-catalog` — קטלוג API (‏RFC 9727) שמפנה לכרטיס השרת.
* `frontend/public/robots.txt` — סורקי חיפוש של AI מותרים, סורקי אימון חסומים (MEH-1045, MEH-2786).

**קבצים מרכזיים**
* `backend/app/routers/mcp.py` — הנתיב וה-rate limit.
* `backend/app/services/mcp_protocol.py` — הפרוטוקול (JSON-RPC) וההגדרות של הכלים.
* `backend/app/services/mcp_directory.py` — שלושת כלי בתי העסק, מעל אותם קוראים של הקטלוג באתר.
* `backend/app/services/mcp_activities.py` — חמשת כלי הפעילות (אירועים, חוויות, רכישות קבוצתיות, שקיות הצלה, מתכונים), כל אחד מעל השאילתה של הרשימה הציבורית שלו באתר.
* `frontend/lib/llms-txt.js` — בניית `llms.txt`; ‏`frontend/lib/llms-text.js` — הגרסה השמורה במטמון, ל-`llms.txt` ולתאומי ה-Markdown.
* `frontend/lib/pricing-md.js` — בניית ‏/pricing.md.
* `frontend/lib/agent-links.cjs` — כותרת ה-Link של דף הבית.
* `frontend/components/WebMcpTools.jsx` — WebMCP: אותו `search_businesses` לסוכן שרץ בדפדפן של המבקרת.

**Flags.** אין.

**טסטים**
* `tests/test_meh2109_agent_site.py` — הכרטיס מצביע על השרת שעונה, הכלי בדפדפן תת-קבוצה של כלי השרת, ‏`pricing` שמור, הכרטיס ממותג, כל רשומה בקטלוגים תקינה ומצביעה על קובץ קיים.
* `frontend/__tests__/AgentDiscovery.test.js` — תאומי ה-Markdown, כותרת ה-Link, קטלוג ה-API ו-Agentmap מפנים לדברים שקיימים.
* `frontend/__tests__/PricingMd.test.js` — כל המספרים של המחירון, בלי שקיות כשהן כבויות.
* `frontend/__tests__/WebMcpTools.test.jsx` — רישום, ביטול ברישום, קריאה לשרת.
* `tests/test_meh2109_mcp_server.py` — הפרוטוקול, רק בתי עסק מאושרים, מגבלה של 60 בדקה.
* `tests/test_meh2109_mcp_activities.py` — כלי הפעילות: רק מה שהרשימה הציבורית מראה, כתובות הדפים, ארגומנט לא מוכר נדחה.
