# סוכני AI ועוזרי AI

**מה הוא עושה.** הדרכים שבהן עוזר AI (Claude, ChatGPT ואחרים) מוצא את בתי העסק במהמקור ומפנה אליהם: שרת MCP ציבורי לקריאה בלבד, קובץ `llms.txt`, ו-robots.txt שמתיר את סורקי החיפוש של העוזרים וחוסם סורקי אימון. כל תשובה מפנה לדף בית העסק באתר.

**Routes**
* `POST /mcp` בשרת (‏`https://mehamakor.co.il/api/mcp`) — שרת MCP: `search_businesses`, `get_business`, `list_categories` (MEH-2109). פירוט: `docs/MCP.md`.
* `POST /mcp/owner` בשרת (‏`https://mehamakor.co.il/api/mcp/owner`) — שרת MCP של בעלת העסק, אחרי חיבור OAuth 2.1: הכלי `get_my_business` (שלב A). השרת שמאשר: `/oauth/register`, `/oauth/token`, `/oauth/revoke`, `/.well-known/oauth-*`.
* `frontend/app/[locale]/oauth/authorize/` — ‏`/oauth/authorize`, מסך ההסכמה שבו בעלת העסק מאשרת את החיבור.
* `frontend/app/llms.txt/route.js` — ‏`/llms.txt`, כל בתי העסק המאושרים (MEH-3953).
* `frontend/public/robots.txt` — סורקי חיפוש של AI מותרים, סורקי אימון חסומים (MEH-1045, MEH-2786).

**קבצים מרכזיים**
* `backend/app/routers/mcp.py` — הנתיב וה-rate limit.
* `backend/app/services/mcp_protocol.py` — הפרוטוקול (JSON-RPC) וההגדרות של הכלים.
* `backend/app/services/mcp_directory.py` — שלושת הכלים, מעל אותם קוראים של הקטלוג באתר.
* `frontend/lib/llms-txt.js` — בניית `llms.txt`.
* `backend/app/services/oauth_server.py` — שרת ההרשאות: קוד, PKCE, טוקנים, ובדיקת הבעלים בכל קריאה.
* `backend/app/services/oauth_clients.py` — מי רשאית לבקש חיבור (CIMD, רישום דינמי, רשימת כתובות חזרה).
* `backend/app/services/mcp_owner_tools.py` — הכלים של בעלת העסק.
* `backend/app/models/oauth.py` — הטבלה `oauth_grants`.

**Flags.** אין.

**טסטים**
* `tests/test_meh2109_mcp_server.py` — הפרוטוקול, רק בתי עסק מאושרים, מגבלה של 60 בדקה.
* `tests/test_owner_mcp_oauth.py` — כל החיבור מקצה לקצה: רישום, הסכמה, PKCE, רענון, ניתוק, ומה שמסיים חיבור.
* `frontend/__tests__/OAuthAuthorizePage.test.jsx` — מסך ההסכמה.
