# סוכני AI ועוזרי AI

**מה הוא עושה.** הדרכים שבהן עוזר AI (Claude, ChatGPT ואחרים) מוצא את בתי העסק במהמקור ומפנה אליהם: שרת MCP ציבורי לקריאה בלבד, קובץ `llms.txt`, ו-robots.txt שמתיר את סורקי החיפוש של העוזרים וחוסם סורקי אימון. כל תשובה מפנה לדף בית העסק באתר.

**Routes**
* `POST /mcp` בשרת (‏`https://mehamakor.co.il/api/mcp`) — שרת MCP: `search_businesses`, `get_business`, `list_categories` (MEH-2109). פירוט: `docs/MCP.md`.
* `frontend/app/llms.txt/route.js` — ‏`/llms.txt`, כל בתי העסק המאושרים (MEH-3953).
* `frontend/public/.well-known/mcp/server-card.json` — כרטיס השרת (SEP-2127): הכתובת, הגרסאות, שם, תיאור ואייקון.
* `frontend/public/.well-known/ard.json` ו-`frontend/public/.well-known/ai-catalog.json` — קטלוג משאבים לסוכנים (ARD): השרת, `llms.txt` ודף הבית.
* `frontend/public/robots.txt` — סורקי חיפוש של AI מותרים, סורקי אימון חסומים (MEH-1045, MEH-2786).

**קבצים מרכזיים**
* `backend/app/routers/mcp.py` — הנתיב וה-rate limit.
* `backend/app/services/mcp_protocol.py` — הפרוטוקול (JSON-RPC) וההגדרות של הכלים.
* `backend/app/services/mcp_directory.py` — שלושת הכלים, מעל אותם קוראים של הקטלוג באתר.
* `frontend/lib/llms-txt.js` — בניית `llms.txt`.
* `frontend/components/WebMcpTools.jsx` — WebMCP: אותו `search_businesses` לסוכן שרץ בדפדפן של המבקרת.

**Flags.** אין.

**טסטים**
* `tests/test_meh2109_agent_site.py` — הכרטיס מצביע על השרת שעונה, הכלי בדפדפן תת-קבוצה של כלי השרת, ‏`pricing` שמור, הכרטיס ממותג, כל רשומה בקטלוגים תקינה ומצביעה על קובץ קיים.
* `frontend/__tests__/WebMcpTools.test.jsx` — רישום, ביטול ברישום, קריאה לשרת.
* `tests/test_meh2109_mcp_server.py` — הפרוטוקול, רק בתי עסק מאושרים, מגבלה של 60 בדקה.
