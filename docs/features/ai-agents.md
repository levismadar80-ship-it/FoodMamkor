# סוכני AI ועוזרי AI

**מה הוא עושה.** הדרכים שבהן עוזר AI (Claude, ChatGPT ואחרים) מוצא את בתי העסק במהמקור ומפנה אליהם: שרת MCP ציבורי לקריאה בלבד, קובץ `llms.txt`, ו-robots.txt שמתיר את סורקי החיפוש של העוזרים וחוסם סורקי אימון. כל תשובה מפנה לדף בית העסק באתר.

**Routes**
* `POST /mcp` בשרת (‏`https://mehamakor.co.il/api/mcp`) — שרת MCP: `search_businesses`, `get_business`, `list_categories`, ומ-03/12 גם `search_events`, `search_experiences`, `search_group_buys`, `search_rescue_bags`, `search_recipes` (MEH-2109). פירוט: `docs/MCP.md`.
* `frontend/app/llms.txt/route.js` — ‏`/llms.txt`, כל בתי העסק המאושרים (MEH-3953).
* `frontend/public/robots.txt` — סורקי חיפוש של AI מותרים, סורקי אימון חסומים (MEH-1045, MEH-2786).

**קבצים מרכזיים**
* `backend/app/routers/mcp.py` — הנתיב וה-rate limit.
* `backend/app/services/mcp_protocol.py` — הפרוטוקול (JSON-RPC) וההגדרות של הכלים.
* `backend/app/services/mcp_directory.py` — שלושת כלי בתי העסק, מעל אותם קוראים של הקטלוג באתר.
* `backend/app/services/mcp_activities.py` — חמשת כלי הפעילות (אירועים, חוויות, רכישות קבוצתיות, שקיות הצלה, מתכונים), כל אחד מעל השאילתה של הרשימה הציבורית שלו באתר.
* `frontend/lib/llms-txt.js` — בניית `llms.txt`.

**Flags.** אין.

**טסטים**
* `tests/test_meh2109_mcp_server.py` — הפרוטוקול, רק בתי עסק מאושרים, מגבלה של 60 בדקה.
* `tests/test_meh2109_mcp_activities.py` — כלי הפעילות: רק מה שהרשימה הציבורית מראה, כתובות הדפים, ארגומנט לא מוכר נדחה.
