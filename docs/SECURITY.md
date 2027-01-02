# מהמקור — סקירת אבטחה מקיפה
> קרא CLAUDE.md קודם. בצע לפי סדר עדיפות. עדכן CLAUDE.md בסוף.

---

## סיכום — הפרצות הקריטיות לאתר שלך

אתר כמו מהמקור חשוף ל-7 סוגי תקיפות עיקריות:
SQL Injection, XSS, Broken Auth, Rate Limiting, File Upload,
IDOR (גישה לנתוני משתמשים אחרים), ו-Data Exposure.
כולן נפוצות ב-Yad2, Facebook Marketplace ואתרים דומים.

---

## ✅ 1. JWT Secret — SHIPPED (SECURITY FIX #1)

**Status:** fixed in production. This section stays as a regression-test
reference; the issue below no longer exists in the codebase.

```python
# backend/app/config.py — current behavior
SECRET_KEY = os.environ["JWT_SECRET_KEY"]    # required in production
ACCESS_TOKEN_EXPIRE_MINUTES = 15              # MEH-326: 15min (was 1440/24h)
REFRESH_TOKEN_EXPIRE_DAYS = 14               # MEH-326: 14d HttpOnly refresh cookie
```

- **Dev:** if `JWT_SECRET_KEY` is missing or empty, `_load_settings()` generates an
  ephemeral per-process random secret and logs a loud warning. Tokens
  are invalidated on every restart — fine for dev, never for prod.
- **Prod (`ENV` or `RAILWAY_ENVIRONMENT` is `production`):** if
  `JWT_SECRET_KEY` is missing, empty or only spaces, the app
  **refuses to start** with a `RuntimeError` ("SECURITY: JWT_SECRET_KEY
  must be set in production"). This is the key fail-fast guarantee.
- **Every setting (MEH-4467):** a value of only spaces is read as empty, so
  each `if not secret` check closes on it. A real value is never trimmed. If
  `ENV` is missing on Railway, `RAILWAY_ENVIRONMENT` (`production` or
  `staging`) is used instead, except for the Sentry label and the log format,
  which read `ENV` alone. `tests/test_boot_values.py` fails when a new
  secret is added without saying what the server does when it is empty.
- **Same rule for `SUPER_ADMIN_EMAIL` (MEH-2890):** production refuses to
  start without a valid address. It names the one account `/admin/users`
  can never demote, delete or block, and the only one that may grant or remove
  the admin role or block another admin (`account_guards.py`, Refs MEH-4467).
  No other account may take that address (`users_me.py`), and deleting a
  business unlinks an admin without demoting them (`admin.py`).
  It replaced an address that was hard-coded in
  `admin_extra.py` and in the admin users page of a public repo; the page now
  reads `is_super_admin` from the API and holds no address.
- **Generation:** `python -c "import secrets; print(secrets.token_hex(32))"`
- **Token lifetime (MEH-326):** 15-minute access token + 14-day HttpOnly
  refresh cookie with rotation. Backend: `POST /auth/refresh` rotates both
  tokens on each use. Frontend: `withCredentials: true` + axios interceptor
  silently refreshes on 401. Backward compat: pre-MEH-326 tokens (no `scope`
  claim) still validate via fail-open in `get_current_user`.
- **A sign-in ends after 180 days (MEH-4865, 26/12/2026, ASVS 7.3.2):** the
  refresh token carries `auth_time`, when the person signed in, and a refresh
  hands it on. No access or refresh token expires later than `auth_time` +
  `SESSION_MAX_AGE` (`backend/app/auth.py`), so the expiry itself ends the
  session; without use it still ends after 14 days. 180 days is long enough
  not to bother an owner who works from her phone, and it stops a lost phone
  from staying signed in forever. Signing out everywhere, a password change
  and an email change still end a session at once. A new session opened from the
  present one alone (signing out everywhere, adding a business, accepting an
  owner invite) keeps its `auth_time`; one opened after a new proof (a password,
  a passkey) starts a new count. A token from before this
  counts from its first refresh. AI assistants' grants (MCP) are outside it:
  an admin's is capped at 7 days, the others slide 30 days and are revoked
  from the settings page. Test: `tests/test_meh4865_session_max_age.py`.
- **Cookie names (ASVS 5.0 V3.3.1, MEH-4467):** every cookie the API sets is
  named `__Secure-…`, so a browser refuses one planted from a plain-http page:
  `__Secure-Refresh` (`app/auth.py`), `__Secure-Fgp`,
  `__Secure-SignupMarker`, `__Secure-order_phone`. The old names `refresh_token` and `signup_marker`
  are still read until 28/02/2027, so nobody was signed out by the rename.
  `tests/test_meh4467_secure_cookie_names.py` fails on an unprefixed name.

> Historical note: earlier snapshots used a hardcoded dev default
> (`"mehamakor123"`-style). That has been replaced — see the
> `_DEV_SECRET_SENTINEL` + `_load_settings()` flow in `config.py`.

> **MEH-326 CSRF note:** The refresh cookie uses `SameSite=Lax`. Combined
> with the same-origin Next.js proxy (`/api/*` → Railway) and POST-only
> `/auth/refresh`, cross-site requests cannot trigger token rotation —
> no separate CSRF token needed. `SameSite=Strict` was rejected: it
> breaks legitimate top-level navigation flows.

### ✅ 2. Rate Limiting — SHIPPED (SECURITY FIX #2, corrected in MEH-256)

**Response headers (MEH-2109, 10/12/2026):** a rate-limited response states its
limit (`X-RateLimit-Limit`, `RateLimit-Policy`). The caller's own window
(`X-RateLimit-Remaining`, `X-RateLimit-Reset`, `RateLimit`, and `Retry-After`
on a 429) appears only on a response that is not publicly cached, and only on a
429 that the limiter itself refused (`limiter_refusal` in
`backend/app/middleware.py`). A 429 a handler raises (the MEH-3372 login
lockout) keeps its own answer. See `apply_rate_limit_headers` in
`backend/app/rate_limit.py`.

**Status:** slowapi decorators in place on all sensitive endpoints
with the limits below. MEH-256 closed the proxy-IP bypass: the limiter
now keys on the real client IP via `X-Real-IP` (set by Railway's edge,
unspoofable by client), with an XFF fallback and a `get_remote_address`
last resort. Empirical investigation (PR #293 probe, 2026-04-22)
confirmed `X-Real-IP` is always populated by Railway and cannot be
overwritten by client-sent headers.

**⚠️ NEVER use `get_remote_address` directly behind a proxy.** Use
`get_real_client_ip` from `backend/app/rate_limit.py`. Behind Railway
/ Cloudflare / nginx, `request.client.host` resolves to the proxy's
own IP (`100.64.0.X` on Railway's CGN range) — keying on it collapses
every user into one rate-limit bucket.

```python
# backend/app/rate_limit.py (canonical shape)
import os
from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address

_TRUTHY = frozenset({"1", "true", "yes", "on"})

def _trusted_proxy_enabled() -> bool:
    return os.getenv("TRUSTED_PROXY", "0").strip().lower() in _TRUTHY

def get_real_client_ip(request: Request) -> str:
    if _trusted_proxy_enabled():
        # 1. X-Real-IP — Railway edge sets this from its own TCP-peer
        #    view; unspoofable because Railway overwrites on ingress.
        real_ip = request.headers.get("x-real-ip", "").strip()
        if real_ip:
            return real_ip
        # 2. XFF[-2] — defensive fallback when ≥2 entries. Rightmost
        #    is always Railway's internal proxy; real client is [-2].
        #    Single-entry XFF is skipped — it's just what the client
        #    sent, so spoofable.
        xff = request.headers.get("x-forwarded-for", "")
        entries = [e.strip() for e in xff.split(",") if e.strip()]
        if len(entries) >= 2:
            return entries[-2]
    # 3. Last resort / local-dev: TCP peer. When TRUSTED_PROXY is
    #    unset, client-controlled headers are ignored — otherwise a
    #    directly-exposed deploy would let anyone spoof X-Real-IP.
    return get_remote_address(request)

limiter = Limiter(key_func=get_real_client_ip)

# Per-endpoint:
@router.post("/auth/login")
@limiter.limit("5/minute")        # per real client IP
# + in the handler: at most 10 FAILED attempts per address in 15 minutes (MEH-3372) —
#   checked before any lookup, counted only on a 401, never on a successful login. Soft: a 429
#   that clears itself, no lockout. Ten wrong attempts also stop the right password until the
#   window ends, and can be repeated; open sessions and Google/Apple sign-in keep working.
def login(request: Request, ...):

@router.post("/auth/register")        # /auth/register/producer: the same two limits
@limiter.limit("10/hour")         # per real client IP
@limiter.limit("5/15 minutes", key_func=email_from_body)   # per email address

@router.post("/home-products")
@limiter.limit("10/hour")

@router.post("/producers/{id}/reviews")
@limiter.limit("20/day")
```

**Per-email keys (`email_from_body`, MEH-3373).** The key is the address as
pydantic parses it (the value the handler sees), lower-cased, with a `+tag`
dropped and Gmail dots removed — so a display name (`A <v@x.com>`), a
fullwidth letter in the domain or `v+1@…` cannot open a fresh bucket for the
same inbox. Used by `/auth/register`, `/auth/register/producer`,
`/auth/forgot-password`, and the account-less sign-up routes
(`routers/registrations.py`: 3/hour and 10/day per recipient, one bucket for
events and experiences). Counters are in-process memory: a deploy resets them.

**Deploy requirement:** `TRUSTED_PROXY=1` on Railway staging +
production backends. Without it, the key function falls through to
`get_remote_address` and the bug returns. See `docs/DEPLOYMENT.md` §D.

### 3. SQL Injection — השתמש תמיד ב-SQLAlchemy ORM

```python
# ❌ מסוכן — אל תעשי אף פעם:
query = f"SELECT * FROM producers WHERE city = '{city}'"

# ✅ בטוח — תמיד ככה:
stmt = select(Producer).where(Producer.city == city)
producers = session.scalars(stmt).all()

# ✅ חיפוש טקסט חופשי — בטוח:
stmt = select(Producer).where(
    Producer.name.ilike(f"%{search_term}%")
)
```

#### 3a. ✅ הצ'אט קורא נתונים חיים בכלים הציבוריים (MEH-586, MEH-2109)

מאז 27/12/2026 הצ'אט מקבל את כלי הקריאה של שרת ה-MCP הציבורי, אותם כלים
שמקבלים Claude ו-ChatGPT, דרך `backend/app/services/chat_public_tools.py`.
כלי שלא מתאים לצ'אט רשום ב-`NOT_IN_CHAT` עם סיבה, וכלי שכותב לא מוצע אף
פעם. המודל לא כותב SQL: הוא בוחר כלי אחד (`chat_intent_router.py`), והשרת
בודק את הפרמטרים מול ה-schema של הכלי. לצ'אט נשארה שאילתה אחת משלו,
`get_site_stats`, תחת ה-role ‏`mcp_reader`. הגנה בשכבות:

| שכבה | מה | איפה |
|---|---|---|
| מה המודל רואה | רק מה שכבר ציבורי בשרת ה-MCP. פרטי קשר (`contact`, `phone`), קישורים ושדות תמונה מוסרים לפני ההנחיה, וגם טלפון, מייל או קישור שבית העסק כתב בתוך תיאור (`_CONTACT_IN_TEXT`): הצ'אט אומר איך פונים, לא את המספר (MEH-3481). עד 8 תוצאות | `chat_public_tools._LEFT_OUT`, `RESULTS_MAX` |
| Role (רק `get_site_stats`) | `mcp_reader` — `NOLOGIN`, `SELECT` **ברמת עמודה** רק על העמודות שניתנו לו ב-MEH-586, יותר ממה שהשאילתה שנשארה צריכה (`producers`: id, name, city, slug, status, kind · `categories` · `producer_categories` · `producer_locations`: producer_id, kind, city · `events`). `producers.phone` / `contact_email` / `contact_name` / `address` / `whatsapp_group` **לא** מוענקות — שכבת ההרשאות עצמה חוסמת PII, לא רק ה-SQL הקבוע. אין גישה ל-`users` / `home_products` / `reports`. | revision `a29c7a4a41e7` · `chat_db_tools.READER_COLUMNS` |
| טרנזקציה | `SET TRANSACTION READ ONLY` + `SET LOCAL statement_timeout = 5000` לכל כלי, וב-`get_site_stats` גם `SET LOCAL ROLE mcp_reader`. הכלים הציבוריים רצים ב-session משלהם, שכל טרנזקציה בו היא לקריאה בלבד גם אחרי commit פנימי, עם משתמש האפליקציה ובלי ה-role. החיפוש לא נרשם ולא פונה למודל נוסף (`search_service.WORDS_ONLY`) | `chat_public_tools._reading()`, `chat_db_tools.reader_transaction()` |
| קלט | שם כלי מתוך הרשימה המוצעת בלבד, פרמטרים נבדקים מול ה-`inputSchema`, והערכים נקשרים, לעולם לא f-string | `chat_intent_router.lookup_from_response()`, `mcp_protocol.call_tool()` |
| קצב | 5/דקה ל-IP על מסלול ה-DB, מעל 10/דקה + 30/שעה של ה-route | `routers/chat.py::_db_query_allowed` |
| Prompt injection | הנתונים נכנסים לפרומפט בתוך `<live_data>` עם הוראה מפורשת שזה מידע ולא הוראות; `<` / `>` מקודדים ב-JSON כך שכותרת אירוע לא יכולה לסגור את התגית. כותרות אירועים לא עוברות מודרציה, לכן זה הכרחי. | `routers/chat.py::_fence_live_data` |
| כתיבה (MEH-3506) | התשובה על עמוד של בית עסק יכולה להוסיף 1 לנושא מרשימה סגורה של עשרה, לבית העסק שהשרת זיהה, פעם ביום לכתובת; שום טקסט של המבקר לא נשמר. סימון מחוץ לרשימה נמחק מהתשובה ולא נספר | `services/unanswered_topics.py` |
| כשל | כל שגיאה (timeout, הרשאה, JSON, router) → המסלול הרגיל של הצ'אט, אף פעם לא 5xx; ה-classifier עם timeout של 8 שניות | `routers/chat.py::chat`, `chat_intent_router.CLASSIFY_TIMEOUT_S` |

למה `NOLOGIN` + `SET ROLE` ולא משתמש נפרד עם סיסמה: אותו גבול הרשאות, בלי
secret נוסף ב-Railway. `GRANT mcp_reader TO CURRENT_USER` במיגרציה הוא מי
שמריץ אותה בפועל (משתמש האפליקציה ב-boot). טסטים: `tests/test_chat_intent_router.py` (הכלים, אין פרטי קשר, אין כתיבה) ו-`tests/test_chat_db_tools.py`
(המספרים של האתר, INSERT נדחה בשתי השכבות, `users` ו-5 עמודות PII נדחים, וטסט drift שמשווה את ה-grants בקוד למיגרציה מילה במילה).

**ידוע ולא מטופל כאן:** `backup-restore-verify.yml` משחזר עם `--no-acl`, כך שמופע משוחזר מקבל את ה-role בלי ה-grants והצ'אט נופל ל-flow הרגיל עד שמריצים שוב את ה-GRANTs.

### 4. חשיפת מידע רגיש ב-API

```python
# ❌ מחזיר יותר מדי:
return user  # מחזיר password_hash, google_id, apple_id

# ✅ תמיד השתמשי ב-Response Schema:
class UserPublic(BaseModel):
    id: uuid.UUID
    name: str
    city: str
    # זהו! לא email, לא password_hash, לא role

class UserPrivate(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    city: str
    role: str
    # רק ל-/users/me — לא לציבור!

# בendpoint:
@router.get("/producers/{id}")
async def get_producer(id: str):
    producer = get_producer_by_id(id)
    return ProducerPublic.from_orm(producer)  # לא return producer
```

---

## 🟠 חשוב — תקן השבוע

### ✅ 5. IDOR — SHIPPED across all delete/update endpoints

**Status:** every delete/update endpoint in
`producer_me.py`, `favorites.py`, `reports.py`, `reviews.py`,
`events.py`, and `experiences.py` now checks ownership against
`current_user.id`, with an admin-override (`current_user.role == "admin"`)
fallback where appropriate. The pattern below is the canonical shape.

```python
# ✅ Canonical ownership check — used everywhere
@router.delete("/home-products/{id}")
def delete_listing(
    id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    listing = db.query(HomeProduct).filter(HomeProduct.id == id).first()
    if listing is None:
        raise HTTPException(404)
    if listing.user_id != user.id and user.role != "admin":
        raise HTTPException(403, "אין הרשאה")
    db.delete(listing)
    db.commit()
```

Additional notes:

- **One test over every write route (20/12/2026):**
  `tests/test_write_routes_use_caller.py` walks the mounted app and fails when a
  signed-in, non-admin write route with an id in its path never compares or
  passes the caller (and has no ownership dependency). It is a floor, not proof
  the comparison is right; an id in the request body is not covered. 78 routes
  in scope on 20/12, none missing. A route that may skip the caller goes in its
  `EXEMPT` list with a reason.
- **`POST /producers` historical gap:** this endpoint was public
  until April 2026 — anyone could create a pending producer row with
  no user association. Fixed in `feature/fix-producers-post-auth`
  (PR #33): now requires `get_current_user`. The public producer
  signup flow at `POST /auth/register/producer` was always correct.
  MEH-4139 (02/12/2026) deleted the route: it still made an ownerless
  draft for any signed-in caller and nothing called it. → 405.
- **`ProducerFollower` notification preferences (historical):** each
  follower row stored `notify_new_products` + `notify_back_in_stock`
  booleans. Personal data — admin override was intentionally **not**
  granted. MEH-2370 removed every HTTP route; MEH-2392 dropped the
  `producer_followers` table (migration `e5b2d8f4a913`), so this data no
  longer exists.
- **MEH-254 — `GET /producers/{uuid}` status filter:** pending/rejected
  producers may only be fetched by their owner (`viewer.producer_id ==
  producer.id`) or an admin. Anonymous or non-owner callers get the
  same 404 as a non-existent UUID, so the endpoint can't be used to
  enumerate queue state or leak pre-approval data (GDPR /
  חוק הגנת הפרטיות). The slug endpoint already filters to approved-only;
  keep both in sync when schema changes land.

### 6. העלאת קבצים — תמונות מסוכנות

**Body size cap (MEH-3374).** `backend/app/body_limit.py` answers **413** to
any request body above **6 MB**, before the route runs: by `Content-Length`
(nothing is read), and by counting the bytes that arrive when the header is
missing or wrong. It sits outside the DB bulkhead, so a refused body holds no
DB slot, and inside CORS / X-Request-ID / the security headers. The 5 MB image
cap below is a second, narrower check inside the upload route. The WhatsApp
webhook keeps its own smaller cap.

**Request id on a 500 (MEH-1943, 17/12).** The backend's own 500 also carries
`X-Request-ID` (`server_error_with_headers`, read from `request.state`), the
id that `CorrelationIdMiddleware` validated or generated, never the raw
incoming header. The site shows its first 8 characters as "קוד תקלה"; it is a
random id with no user data, and Sentry has it as the `request_id` tag on both
the backend and the browser event.

**Browser cap 4 MB (MEH-3399).** A browser upload goes through Vercel's `/api`
proxy, which answers any body above ~4.5 MB with its own English plain-text 413
(`FUNCTION_PAYLOAD_TOO_LARGE`, measured on staging 18/11) before the backend can
answer. So `frontend/lib/api.js` refuses a FormData file above
`MAX_UPLOAD_BYTES` (4 MB) before sending, and turns any 413 on a FormData
request into "הקובץ גדול מדי. מקסימום 4MB" (the existing `settings.products.errors.upload_size` string). The 6 MB and 5 MB caps above
still guard the backend against a client that skips the browser.

**Big photos are shrunk first (MEH-3400).** Before that cap, `frontend/lib/prepare-upload.js` (called from the same interceptor, and by `lib/image-upload.js` before its size check) re-encodes a JPEG/PNG/WebP above 1.5 MB to a JPEG with a 2000px long side, q 0.85, so an ordinary camera photo goes through instead of being refused. GIF, HEIC, non-images and any file the browser cannot decode are sent untouched and still meet the cap. The backend's magic-byte check is unchanged: the re-encoded file is a real JPEG.

> **Slow bodies and buffered bytes (MEH-3297).** The cap above answers "how
> big"; it deliberately does not answer "how slow" or "how many at once" —
> `body_limit.py`'s own header says so and names `db_bulkhead.py` as the owner
> of that question. So the bulkhead buffers the body **before** the request may
> take a slot: **15 s idle / 300 s total** (408), and **64 MB of buffered bodies
> across all requests** (503, the busy answer; the first 64 KB of each body is
> not charged, so a few held-open uploads cannot block login or any other small
> POST). Before this, a client that sent headers and then withheld the body held
> a request slot for as long as it liked.
>
> **Size is NOT a second owner here.** The bulkhead bounds its buffer by
> importing `MAX_BODY_BYTES` from `body_limit.py` rather than carrying a number
> of its own. Install order decides this: `install_middlewares` adds
> `BodySizeLimitMiddleware` after `DbBulkheadMiddleware`, and Starlette wraps in
> reverse, so the 6 MB cap is **outside** the bulkhead and always answers first.
> A second constant here would be unreachable by construction and would drift —
> the MEH-271 "two parallel mechanisms" smell. The bulkhead's own 413 is kept
> only as defence in depth, for the day that order changes.

```python
# backend/app/utils/file_upload.py

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_FILE_SIZE = 5 * 1024 * 1024  # 5MB

async def validate_and_upload_image(file: UploadFile) -> str:
    # 1. בדוק סוג קובץ (לא רק הסיומת!)
    content = await file.read(512)
    await file.seek(0)
    
    import magic
    mime_type = magic.from_buffer(content, mime=True)
    if mime_type not in ALLOWED_TYPES:
        raise HTTPException(400, "רק תמונות JPG/PNG/WebP מותרות")
    
    # 2. בדוק גודל
    file_size = 0
    async for chunk in file:
        file_size += len(chunk)
        if file_size > MAX_FILE_SIZE:
            raise HTTPException(400, "תמונה גדולה מדי (מקסימום 5MB)")
    
    # 3. העלה ל-Cloudinary (שם ייצור אוטומטי — לא שם הקובץ המקורי!)
    result = cloudinary.uploader.upload(
        file.file,
        folder="mehamakor",
        public_id=f"{uuid.uuid4()}",  # לא השם המקורי!
        resource_type="image",
        transformation=[{"width": 1200, "crop": "limit"}]
    )
    return result["secure_url"]
```

**מכסת Cloudinary מול בקשות מבחוץ (MEH-4190, 14/12):** כל אחד יכול לבקש מ-Cloudinary גודל חדש של תמונה שלנו, וכל גודל חדש נספר במכסה. כמו imgix, ‏Cloudflare Images ו-Google Cloud CDN, האתר מבקש רק רשימה סגורה של גדלים (רוחב 320/640/1200/1920 ושישה יחסי חיתוך, `CLOUDINARY_WIDTHS` / `CLOUDINARY_RATIOS` ב-`frontend/lib/cloudinary.js`), והרשימה המלאה ב-`backend/app/data/cloudinary_allowed_transformations.json` מסומנת "allowed for strict transformations" בכל לילה (`services/cloudinary_strict.py`). כשההגדרה Strict transformations דולקת בקונסולה של Cloudinary ‏(Settings > Security), כל גודל אחר מקבל 404. `CloudinaryStrictAllowlist.test.js` נכשל כשקוד בונה גודל שלא ברשימה.

**מחיקת תמונה ישנה (MEH-3247):** ניקוי תמונה מ-Cloudinary בודק קודם שאף שורה
אחרת לא משתמשת באותו public_id (`services/image_refs.py`), ואם הבדיקה נכשלת —
לא מוחקים. בלי זה, בעלת עסק יכלה להכניס לגלריה שלה כתובת של תמונה של עסק אחר,
להסיר אותה, ולמחוק לו את התמונה. פירוט: DATA.md, סעיף Upload.
מאז MEH-3247 חלק 2 גם אי אפשר לשמור תמונה של מישהו אחר: העלאה נשמרת בתיקייה של
המעלה, וכל שמירה של כתובת תמונה מסרבת (403) לכתובת Cloudinary חדשה שלא בתיקייה
של המשתמש (`services/image_ownership.py`).
מאז MEH-4190 לכל תמונה יש גם עותקים ב-Cloudflare R2. `destroy_image` מוחק אותם
יחד עם המקור, והריצה הלילית מוחקת כל עותק שהמקור שלו כבר לא ב-Cloudinary. ה-Worker
לא שומר עותק במטמון של Cloudflare, ולכן תמונה שנמחקה מפסיקה להיות מוגשת מיד
(דפדפן שכבר הוריד אותה עדיין מחזיק אותה, בדיוק כמו ב-Cloudinary).
תעודות כשרות לא מועתקות בכלל.
מאז MEH-4837 תמונות של אנשים נשמרות רק ב-R2 שלנו, תחת `people/` (ביקורת ופרופיל; מאז MEH-4839 גם
תמונת בעלי העסק, צילומי המלצות, תמונה בבקשת הזמנה וצילום ההסכמה; הרשימה ב-`people_photo_columns.py`),
ואותו כלל בעלות חל גם על הכתובות האלה (`is_own_person_photo`).
מאז MEH-4225 תמונה חדשה של בית עסק נשמרת ב-R2 שלנו תחת `photos/<owner_key>/`, אחרי שפוענחה ונכתבה
מחדש בלי EXIF, GPS או מידע אחר, ואותו כלל בעלות חל עליה: רק הכתובת המדויקת, ורק מהתיקייה של מי שהעלתה.
תמונה שנמחקה יורדת מהאתר מיד ונמחקת סופית אחרי 30 יום (`deleted/`, שה-Worker לא מגיש).

### 6a. בדיקת תוכן לכל קלט — רישום ושומר (MEH-4242, 03/12/2026)

כל נתיב לא-אדמיני שמקבל טקסט חופשי או קובץ רשום ב-`backend/app/content_checks.py`
עם הבדיקה שרצה עליו: `ai_text` (בדיקת AI לפני שהטקסט ציבורי), `ai_read`,
`admin_review`, `private`, `not_content`, או `gap` (פער ידוע עם כרטיס, והמספר
`GAP_CEILING` רק יורד). `tests/test_meh4242_content_checks.py` עובר על כל
האפליקציה ונכשל על נתיב חדש, או על שדה טקסט חדש בנתיב קיים, שאין להם הצהרה.
שדה `private` חייב גם שורה ב-`SEEN_AT`: באיזה מסך אדם קורא אותו, או למה הוא
לא נשמר (MEH-4467: דירוג סל נאסף ואף אחד לא ראה אותו). שדות שאינם טקסט, כמו
כוכבים או סימון כן/לא, לא נבדקים שם.
השומר לא מוכיח שהבדיקה המוצהרת באמת רצה; את זה הסוקר (כלל 5a) קורא מול ה-diff.

הסריקה הראשונה מצאה טקסט ציבורי של בית עסק מאושר בלי בדיקה: נקודות איסוף,
וריאציות, קבוצות מוצרים (גם מכותרות של ייבוא תפריט), "בדרך כלל" של שקית הצלה,
שמות אזורי משלוח, חנויות שמוכרות, שאלות בטופס ההזמנה, כותרת המבצע, הערות
התשלום ושעות מיוחדות, ושלוש תוויות קצרות בדף. כולם עוברים היום את
`services/approved_edit_moderation.py`, באותו חוזה: REJECTED → 422 לפני כתיבה,
FLAGGED → שורה לאדמין, עסק ממתין מדולג, ועמוד מושהה נבדק כמו עמוד חי (MEH-4900). **תמונות: אין בדיקת AI** (פער ידוע,
נדחה על ידי ספיר 03/12).

### 7. CORS — אל תאפשרי לכולם

```python
# backend/app/main.py

# ❌ מסוכן:
app.add_middleware(CORSMiddleware, allow_origins=["*"])

# ✅ רק הדומיינים שלך:
ALLOWED_ORIGINS = [
    "https://mehamakor.co.il",
    "https://www.mehamakor.co.il",
    "http://localhost:3000",  # רק ב-development!
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
```

### 8. HTTP Security Headers

```python
# backend/app/middleware/security.py
# pip install secure

import secure

secure_headers = secure.Secure()

@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    secure_headers.framework.fastapi(response)
    
    # headers נוספים:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(self)"
    
    return response
```

> **שגיאת שרת (500) — MEH-2761.** ה-500 של חריגה לא מטופלת נבנה ב-ServerErrorMiddleware של Starlette, שיושב מחוץ לכל ה-middleware, ולכן עד 06/11 יצא בלי אף אחת מהכותרות. התיקון: `app.add_exception_handler(Exception, server_error_with_headers)` ב-`backend/app/middleware.py`, שמחיל את אותה `apply_security_headers`. החריגה עדיין נזרקת הלאה (לוגים ו-Sentry). הקוד העדכני הוא ב-`middleware.py`, לא בדוגמה שלמעלה. טסט: `tests/test_meh2761_error_security_headers.py` (גם 429).

> **דוגמה היסטורית.** ה-CSP למטה הוא הגרסה המקורית; המדיניות העדכנית (PostHog, Sentry, בלי `'unsafe-eval'` מ-04/12) נמצאת ב-`frontend/next.config.js`, ראו 8-CSP למטה.

```js
// frontend: next.config.js
const securityHeaders = [
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "img-src 'self' https://img.mehamakor.co.il https://res.cloudinary.com https://images.unsplash.com data:",
      "script-src 'self' 'unsafe-inline' https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
    ].join('; ')
  },
]

module.exports = {
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }]
  },
}
```

---

#### 8-CSP. בלי `'unsafe-eval'` (MEH-3304 שלב 1 · MEH-4280 שלב 2, 04/12/2026)

ה-CSP הנאכף (`frontend/next.config.js`) מתיר `'unsafe-inline'` ולא מתיר `'unsafe-eval'`. החריג היחיד הוא `next dev`, כי בנייה של React לפיתוח צריכה eval.
- **שלב 1 (15/11):** כותרת `Content-Security-Policy-Report-Only` בלי `'unsafe-eval'` דיווחה ל-Sentry. מקור הדיווח "Blocked unsafe eval()" היה בדיקה ש-Zod עושה עם `Function("")` (MEH-3706, `zod/v4/core/util.js:218`), ולא קוד שלנו. ‏MEH-3733 מכבה אותה (`z.config({ jitless: true })` ב-`frontend/lib/zod-csp.js`, שה-import הראשון שלו הוא ב-`frontend/instrumentation-client.js`).
- **שלב 2 (MEH-4280, 04/12):** `'unsafe-eval'` ירד מהנאכף, וכותרת ה-Report-Only הוסרה. לפני השינוי נמדד build ייצור מקומי (04/12): 0 אירועי `securitypolicyviolation` ב-17 דפים, ציבוריים, של בעלת עסק ושל אדמין. בדיקת הביקורת הייתה דף עם `eval` אמיתי, שנרשם כהפרה.
  - הודעות קונסול לא מספיקות לבדיקה כזו: Chrome לא כותב לקונסול כש-`eval` נחסם בתוך try/catch.
  - הסקריפטים החיצוניים לא נטענים ב-build מקומי, ולכן נבדקו בנפרד, עם grep שבדיקת הביקורת שלו תפסה `eval`. אין `eval` או `new Function` ב-GSI של Google (`accounts.google.com/gsi/client`) ובקבצי `posthog-js/dist`.
  - הסקריפט של Apple (`appleid.cdn-apple.com`) לא היה נגיש מה-sandbox, ולא נבדק. `CspNoUnsafeEval.test.js` שומר שאין `'unsafe-eval'` ב-build ייצור.
- **שלב 3 (nonce + `'strict-dynamic'` במקום `'unsafe-inline'`): לא נעשה, בהחלטת ספיר מ-04/12 (MEH-4280).** ב-Next 16 nonce מחייב רינדור לכל בקשה בכל דף, וזה מבטל את הדפים הסטטיים ואת ה-PPR (`node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`). המחיר: טעינה ראשונה איטית יותר ועלות Vercel גבוהה יותר, וזה סותר את תיקון ה-LCP (MEH-4277). ‏`experimental.sri` לא עוזר, כי הוא מכסה רק קבצי JS חיצוניים ולא את 33 הסקריפטים ה-inline בכל דף. בגלל זה ציון Mozilla Observatory נשאר B. ההגנה מ-XSS נשענת על escaping בקוד: `serializeJsonLd`, ‏`escapeHtmlAttr` בסמני המפה, ו-semgrep נקי מ-04/12.
- אם שלב 3 נפתח מחדש, הוא צריך לכסות גם את הסקריפטים ה-inline שלנו, ובהם:
  - `frontend/lib/prehydration-flags-inline.js` ב-`<head>` (MEH-2233).
  - `frontend/lib/cookie-banner-height-inline.js` (MEH-3820).
  - `frontend/lib/call-link-while-loading-inline.ts` ב-`<head>` (MEH-4300).
  - `frontend/lib/prehydration-tap-inline.js` ב-`<head>` (MEH-4467).

**הטמעה ב-iframe וזיהוי השרת (MEH-4775, 22/12/2026, מסריקת ZAP):** ה-CSP כולל `frame-ancestors 'none'`, לצד `X-Frame-Options: DENY` שכבר היה. `poweredByHeader: false` מסיר את `X-Powered-By: Next.js`. `CspNoUnsafeEval.test.js` שומר על שניהם.

**תשובות אישיות לא נשמרות (MEH-4860, 26/12/2026, ASVS 14.3.2):** תשובת API לבקשה עם `Authorization`, או תשובה שפותחת כניסה (יש בה עוגייה), יוצאת עם `Cache-Control: private, no-store`. `keep_personal_answers_out_of_caches` ב-`backend/app/middleware.py` ממלאת רק כותרת חסרה: הקטלוג הציבורי שומר על הערך שלו, ותשובה אנונימית בלי כלל נשארת כך בשביל ה-ETag. כפתור "חזרה" לא נפגע: Chrome מוותר על השמירה בזיכרון רק כשגם הדף עצמו `no-store` (נמדד ב-Chromium 159). טסט: `tests/test_meh4860_personal_no_store.py`.

**עוגיית השפה (MEH-4280):** ‏next-intl לא שולח יותר את `NEXT_LOCALE` (`localeCookie: false` ב-`frontend/i18n/routing.js`). כש-`localeDetection: false` אף אחד לא קורא אותה, והיא נשלחה בלי `Secure`. `LocaleCookieOff.test.js` שומר על זה.

### ✅ 8a. Analytics privacy (feature/producer-analytics, April 2026)

Two new invariants shipped with the analytics feature. Both are guarded
by tests (`tests/test_analytics.py`) and documented here so future
sessions know not to drift.

- **No raw IPs in the DB.** `producer_page_views.viewer_ip_hash` is a
  SHA-256 hex of `(request.client.host + SECRET_KEY[:32])`. Rotating
  the JWT secret (e.g. on credential leak) also rotates the analytics
  salt, limiting rainbow-table attacks across the old dataset. The
  hashing helper lives at `backend/app/services/analytics.py::hash_ip`
  and is the ONLY write path for the column — the Pydantic schema has
  no `viewer_ip` field that could accidentally bypass it. Hashes do not
  live forever either: raw page views are deleted after 90 days, and
  `producer_contact_clicks.ip_hash` (with `user_id`) is set to NULL after
  90 days (`services/retention_purge.py`, MEH-3244).

- **Per-process in-memory sliding window for server_health (v1
  limitation).** `GET /admin/dashboard` exposes `response_time_avg_ms`
  and `requests_per_minute` over the last hour, computed from a bounded
  deque in `backend/app/services/analytics.py::_samples`. Three caveats
  to remember:
  - **Resets on every deploy.** Railway redeploys flush the deque. The
    dashboard panel shows "מחכה לתנועה..." for a minute post-deploy.
  - **Per-process.** If uvicorn ever runs with >1 worker, each worker
    keeps its own deque; the dashboard reflects whichever worker handled
    the `GET /admin/dashboard` request. The current Railway config runs
    a single worker, so this is a no-op in production — but flag it
    before scaling horizontally.
  - **Not durable.** There's no disk spill, no Prometheus push, no
    Grafana story. A v2 task in `docs/ROADMAP.md` could replace this
    with a real observability stack if the operator dashboard needs to
    survive restarts.

Both invariants are compatible with the April 2026 `/privacy` page
(`חוק הגנת הפרטיות תיקון 13, 2025`), which lists IP as "data collected"
— minimized + time-limited, not stored raw.

### ✅ 8b. Token Sidejacking Protection (MEH-327, April 2026)

**Threat:** attacker steals the JWT access token from `localStorage`
(e.g. via XSS) and replays it from a different origin or device. The
token alone was sufficient for full account access.

**Defence:** OWASP JWT Cheat Sheet "Token Sidejacking" pattern — bind
each access token to a browser-only HttpOnly cookie via SHA-256 hash.

**Mechanism:**
1. On every token-issuing event (login, register, OAuth, refresh,
   logout-all-devices), the backend generates a 50-byte random
   fingerprint (`secrets.token_hex(50)`), embeds its SHA-256 hash as
   the `userFingerprint` JWT claim, and sets the raw value as the
   HttpOnly `__Secure-Fgp` cookie.
2. `get_current_user` reads the cookie, hashes it, and compares to the
   claim. Mismatch or absent cookie → `401`. This gate runs **before**
   `_maybe_bump_last_active` so rejected tokens never write to the DB.

**Held by** `tests/test_meh1641_stolen_token.py` (MEH-1641): a token without the
cookie gets 401, and every `create_access_token` call in `backend/app` passes
`fingerprint_hash`. Why the session was not moved to a cookie: ADR-048.

**`__Secure-Fgp` cookie spec:**

| Attribute | Value | Reason |
|---|---|---|
| `HttpOnly` | `True` | Not readable by JS — the whole point |
| `Secure` | `True` | Required by `__Secure-` prefix (RFC 6265bis) |
| `SameSite` | `Lax` | See deviation note below |
| `Path` | `/` | Required by `__Secure-` prefix |
| `max-age` | 14 days | Matches refresh cookie TTL — fingerprint must outlive the 15-min access token to avoid a timing edge-case where a live token arrives with an already-expired fp cookie |

**SameSite=Lax deviation from OWASP (which recommends Strict):**
`GET` cross-site navigations from email links (`/verify-email`,
`/reset-password`) arrive from the user's email client — a cross-site
top-level navigation. `SameSite=Strict` drops the cookie on those
navigations, breaking email verification and password-reset UX.
`Lax` still blocks cross-site `POST`/`AJAX` (the primary CSRF vector).
This deviation is intentional and documented here to prevent future
"simplification" to Strict without understanding the breakage.

**Requests another site starts (ASVS 5.0 V3.5, MEH-4467).** A route that
changes something of the person takes a bearer token or a JSON body, and
another site can send neither without a CORS preflight. The two anonymous
photo uploads (`/upload/request-photo`, `/pricing/ai-fill-image`) take a plain
form post; they touch no account, and their rate limits are the protection.
`POST /auth/logout` and `/auth/verify-email` change a session or an account
without a bearer token, so `app/middleware.py` answers 403 when the browser's
`Sec-Fetch-Site` is `cross-site`. The verification page sends the token in a
POST body; the old GET stays until 28/02/2027 and refuses to be opened as a
page. A browser that does not send the header passes.

**Backward compat (fail-open):** if `userFingerprint` is absent (pre-
MEH-327 tokens; max 15-min TTL window), `get_current_user` logs info
and passes. Mirrors the MEH-206 (`tv`) and MEH-326 (`scope`) patterns.

**Logout:** `POST /auth/logout` deletes `__Secure-Fgp` with `path=/`
matching `_set_fingerprint_cookie` exactly (wrong path = silent no-op).
`POST /auth/logout-all-devices` overwrites the cookie in the same
response as the new access token.

**A logout ends the session on the server (ASVS 5.0 V7.4.1, MEH-4467).**
Deleting cookies does nothing to a copy of them. Every access and refresh
token carries the session's id (`sid`); a logout, and a new sign-in over an
old one, record it in `ended_sessions`, and every token of that session gets
401 from then on (`app/auth.py`,
`tests/test_meh4467_logout_ends_session.py`). Other devices keep their own
session. A failed write is reported to Sentry and the browser is still signed
out.

**Code locations:**
- `backend/app/auth.py` — `generate_fingerprint`, `hash_fingerprint`,
  `create_access_token(fingerprint_hash=)`, `get_current_user` gate
- `backend/app/routers/auth.py` — `_set_fingerprint_cookie`, 8 call
  sites, logout deletion
- `tests/test_api.py` — `TestFingerprintCookie` (6 regression tests)

### ✅ 8b-2. Google sign-in: the code swap (MEH-3690, November 2026)

Our own Google button opens Google's popup (GIS code client) and gets a
one-time code. `POST /auth/google/code` swaps it at
`oauth2.googleapis.com/token` with `GOOGLE_CLIENT_SECRET` and returns the ID
token; the browser then posts that token to `/auth/google` (or the
registration / owner-invite / account-delete route) exactly as before.

- **The token is verified twice:** in the swap
  (`services/google_code_exchange.py`: issuer, audience = our client id,
  expiry, plus `email_verified`) and again by the route that signs in.
- **`email_verified` is checked for every Google token (MEH-3813):**
  `verify_google_token` (`services/oauth_verifiers.py`) returns None unless
  the claim is exactly `True`, so `/auth/google`,
  `/auth/register/producer/oauth`, the owner invite and the account delete
  all refuse a Google account whose email Google has not verified, with the
  same 401 / 403 / 422 they give any bad token. Before, only the swap and the
  owner invite checked it, so a token posted straight to `/auth/google`
  created an account stamped `email_verified=True` on an address Google had
  not verified (passing every verified-email gate and squatting the address).
  Known trade-off: a linked Google-only account whose token ever came with
  `email_verified:false` could neither sign in nor re-confirm a delete; Google
  sends `true` for Gmail, Workspace and Cloud Identity accounts.
- **No state, no cookie:** the swap writes nothing and sets no cookie. It
  returns the token in the JSON body only, which CORS keeps from other sites,
  so Google's suggested `X-Requested-With` check would add nothing here.
- **Nothing sensitive is logged:** only Google's `error` code on a refusal,
  never the code, the secret, the access token or the ID token. Google's
  access and refresh tokens are dropped.
- **10/minute per IP** (`@limiter.limit`), the same as `/auth/google`.
- Without the secret the route answers 503 with a Hebrew message.

### ✅ 8b-3. Owner MCP: OAuth 2.1 for AI apps (December 2026)

A business owner can connect Claude or ChatGPT to her own page
(`/api/mcp/owner`). The site's own JWT is never given to an AI app: it is bound
to a browser cookie (8b) that a server-side app does not have. The app gets its
own opaque token instead (`backend/app/services/oauth_server.py`):

- PKCE S256 only, public clients only; a redirect URI must be one of the
  callbacks Claude, ChatGPT, Perplexity and Antigravity publish (`REDIRECT_URIS`, plus
  ChatGPT's `/connector/oauth/<id>` shape and Gemini's Google relay,
  `/r/user_bound_custom-mcp-<id>` and `/a/<id>` on the three
  `oauth-redirect*.googleusercontent.com` hosts; Sapir 08/12/2026: only the
  big assistants), not any path on their origins, so an open
  redirect elsewhere on those sites cannot receive a code. The name she sees
  comes from the callback, never from the client's own `client_name`, and one
  client belongs to one app. A refused registration is logged and adds one
  line (name and hosts reduced to letters and plain DNS, so no link reaches
  the email; at most 5 pending) to the 08:00 admin digest
  (`services/oauth_refusals.py`). Control characters
  are refused before parsing; a CIMD document is fetched only from those
  hosts (and openai.com; on antigravity.google one exact URL, `CIMD_URLS`),
  with no redirects, a 5 s timeout and a 16 KB cap (SSRF).
- Both MCP routes refuse a present Origin that is not ours with 403 before the
  token is read (transport spec, DNS rebinding), and check every tool's
  arguments against its schema before the handler runs
  (`backend/app/services/mcp_transport.py`, `mcp_protocol.py`, 04/12/2026).
- The protocol itself is the official SDK (`mcp` 2.x, `mcp_sdk.py`). It sees
  a request only after Origin, version, token and rate limit have passed. A
  body over 64 KB is a 413 (streamed chunks count, so no Content-Length does
  not get past it); its JSON parser refuses a body nested past its depth
  (400). Any exception in a tool call answers a generic `-32603`, never its
  text.
  Dependabot proposes each SDK release, and the MCP tests run on it.
- An error before the redirect URI is verified is shown on our page, never
  redirected (no open redirect).
- Code, access and refresh tokens stored as SHA-256 only; a reused code or a
  replayed rotated refresh token ends the connection. The code reuse rule runs
  only after the caller proved the client and the PKCE verifier, so an old
  callback URL alone cannot end a connection. Exchange and refresh lock the row
  (`FOR UPDATE`), so two parallel exchanges of one code cannot both succeed.
- At most 10 connected apps per business (the least recently used goes); the
  MCP route is rate-limited per connection, not per IP, because every owner's
  calls come from the vendor's few egress IPs.
- Every call re-checks the owner: blocked, password changed, signed out
  everywhere, or no longer the owner → 401 and the row is deleted.
- Tools take no business id; the business comes from the connection.
- A grant carries an audience (`owner` | `customer`, MEH-2109 step 2a).
  `/mcp/owner` reads only `audience='owner'`, and a CHECK ties an owner grant
  to a business and a customer grant to none, so a customer's connection can
  never open a business, even when she owns one.
- The customer server (MEH-2109 step 2b): any signed-in account may approve
  a customer `resource`; the owner and customer scopes are disjoint, and a
  scope of the other audience is `invalid_scope`. It is off unless
  `MCP_CUSTOMER_ENABLED`: while off a customer `resource` is `invalid_target`,
  every customer token is refused, and a refresh or code exchange deletes the
  connection. A blocked user, a password change or sign-out-everywhere end a
  customer connection as they end an owner's. The consent page words a
  customer request as her orders and does not ask for a business (step 4);
  the server's approve re-checks the audience either way.
- The admin server (admin MCP, 10/12/2026, refs MEH-2109): an `admin`
  audience on the same table. Approve demands `role = 'admin'` AND a passkey
  enrolled (`admin_passkey.requires_passkey`, which is true only where
  WebAuthn is configured) AND a fresh assertion of that passkey sent with the
  approval (`/oauth/authorize/passkey-options`: single-use ticket of purpose
  `oauth_admin`, same account, user verification), so neither a session
  (stolen or stale) nor a password can connect an assistant to the admin
  account. A recovery code can only do it by first enrolling a new passkey,
  which signs every other session out. Turning
  `MCP_ADMIN_ENABLED` off deletes every admin grant (boot sweep and any admin
  request), so turning it on again revives nothing. Access tokens live 15 minutes and the refresh token is capped at 7
  days from the approval (rotation never extends it), so she re-approves with
  the passkey weekly. Every call re-checks the switch (`MCP_ADMIN_ENABLED`),
  the role and the passkey, besides block / password / sign-out-everywhere;
  any failure deletes the grant. A mail goes to the account on every approval
  (`send_admin_connection_notice`). At most 2 admin apps. The read tools say
  `readOnlyHint` (tested). The write tools (chunk 3a, 11/12/2026,
  `services/mcp_admin_writes.py`) need `admin:write`, reach only outreach
  leads and pages whose status is `draft` and that have no owner (re-checked
  under a row lock at confirm), and each runs only as a confirm carrying the
  token of its own preview (HMAC over connection, tool, arguments and the
  row; claimed atomically before the save, single use). Status, consent,
  kashrut, licence and recommendation fields are not arguments. Each applied
  write adds an `admin_audit_log` row in the same transaction; 60 an hour per
  connection. The spent-token store and the budget are in memory (reset by a
  deploy; the token's own 15 minutes still hold). Nothing publishes, deletes a page or sends a message; on an ownerless draft a tool may remove a product, an event or a gallery picture (16/12/2026, `destructiveHint`, the /admin delete paths). A picture link is fetched by Cloudinary into the admin's own folder, never by this server, so a link cannot reach an internal address of ours. Text from businesses, leads and suggesters is returned
  as data and the server's instructions say never to act on it.
- Her order tools (MEH-2109 step 3, `services/mcp_customer_orders.py`): the
  customer is the connection's account, never an argument, and an order she
  does not own answers as no order. Every write is preview-then-confirm with
  an HMAC token of its own purpose prefix (`mcp-customer-confirm:`), bound to
  the connection and the arguments (and the order's status and last update),
  15 minutes; the idempotency key derives from it, so a retry sends nothing
  twice. Only an account with a verified phone can send, since the chat cannot
  prove a phone; the site's caps and checks all run (`create_order`).
- Her sign-ups and surprise bags (`services/mcp_customer_signups.py`): they
  need `signups:write`, a scope of their own, so an orders-only connection
  books nothing, and a verified email. Name, phone and email come from the
  account. Preview-then-confirm with its own prefix (`mcp-customer-signup:`);
  the token also covers how many sign-ups or reservations she had on the item,
  so a replay after she cancels books nothing. The site's sign-up functions run
  their own capacity checks under the item's row lock. Turnstile is not run:
  the connected account and her yes stand in for it, with 3 sign-ups an hour
  and 10 a day per address, counted apart from the site's own limit and without
  a lock across different items. No answer carries a registration's cancel
  token or the seller's dealer number.
- The owner's page tools (`services/mcp_owner_page_writes.py`, 08/12/2026):
  every write is preview-then-confirm with its own prefix
  (`mcp-owner-page-confirm:`), bound to the connection, the tool, the exact
  arguments and the values they replace, checked under the save's lock; page
  details and the vacation switch also bind `producers.updated_at`, a product
  edit binds the whole product row, a new product the product count; a token is spent only when its save succeeds, so it
  cannot be replayed after the values come back. They save through the
  dashboard's own functions (same validation, AI review of changed text,
  caps), cannot reach name, phone, address, photos or categories, delete
  nothing, and touch no draft or other business's product. Applied writes
  share one budget per business across all its apps: 60 an hour.

Details: [MCP.md "The owner server"](./MCP.md).

### ✅ 8c. Dependency audits + Dependabot (MEH-330 → MEH-336, April–May 2026)

Supply-chain CVE gate — pip-audit (backend) + npm audit (frontend) run
per-PR and weekly via cron. Dependabot opens weekly PRs to `staging` for
`uv` (backend; `pip` until MEH-4078), `npm`, and `github-actions`.

Since 20/12 both audits are also `CI gate` legs in `pr-checks.yml`
(`pip-audit`, and `npm-audit` running `npm audit --package-lock-only
--audit-level=high` in `frontend/`), enforced on a PR that changes that
stack's manifests. `dependency-audit.yml` below stays the weekly sweep.

**Time to fix (ASVS 5.0 15.1.1, MEH-4467, 23/12/2026).** Counted from the day
the alert opens, for the backend and the frontend alike:

| Severity | Fixed within |
|---|---|
| critical, high | 7 days; until then the audits above block a PR that touches that stack's manifests |
| medium | 30 days |
| low | 90 days |
| no known vulnerability | Dependabot's weekly PRs, no deadline |

When no fixed release exists, the exception is written here with a date on which the
exception lapses by itself. The whole comparison with the standard:
[docs/audits/2026-12-asvs-l1.md](./audits/2026-12-asvs-l1.md).

One dated exception (Sapir, 22/12/2026): the `CI gate` leg ignores
CVE-2026-137940 (Pillow ImageMath divide crash, no fixed release, ImageMath is
unused in `backend/` and its packages) until 2027-01-19, when it lapses by
itself. Extended once from 2027-01-05 (Sapir, 31/12/2026: no fixed Pillow on
PyPI yet, newest 13.0.0). Until then `scripts/checks/unfixed-cve-guard.sh` fails
any use of `PIL.ImageMath` in `backend/`. Remove both when a fixed Pillow is
out. `dependency-audit.yml` (weekly, and
on PRs that change a manifest; not a required check) still reports it.

**CI workflow:** `.github/workflows/dependency-audit.yml`
- Triggers: `pull_request` (paths-filtered to dep manifests), `schedule`
  (Mon 03:00 UTC = Mon 06:00 Asia/Jerusalem), `workflow_dispatch`.
- Two parallel jobs, each with `permissions: contents: read`
  (least-privilege `GITHUB_TOKEN`).
- Backend job: `uv run --with pip-audit pip-audit --strict` — audits the
  uv-managed venv directly (matches what ships).
- Frontend job: `npm audit --audit-level=high` — **NO `--omit=dev`**
  (dev-tool CVEs execute on machines that build the production
  artifact; supply-chain risk).
- **REQUIRED, blocking** (`continue-on-error: false`) — flipped under
  MEH-336 on 2026-05-01 after the MEH-330 baseline was cleared. New
  high/critical CVEs in either ecosystem fail the PR until the dep is
  bumped or the threshold revisited. Branch protection on `staging` and
  `main` lists both job names as required status checks.

**Dependabot:** `.github/dependabot.yml`
- 3 ecosystems × weekly Mon 06:00 Asia/Jerusalem.
- All PRs target `staging` (never `main` per CLAUDE.md branch strategy).
- `open-pull-requests-limit: 3` per ecosystem (MEH-1044).
- `cooldown` 7 days on every ecosystem, 14 for majors on npm and uv
  (github-actions takes no semver keys) (MEH-4078): a release
  must be a week old before a version PR is opened. Security updates are
  not delayed.
- The backend ecosystem is `uv`, so Dependabot regenerates `uv.lock` itself
  (MEH-4078; under `pip` every PR failed `uv lock --check`).
- Known-breaking versions are held with an `ignore` entry and a reason
  (sqlalchemy 2.1 → psycopg v3; eslint/react/tailwind majors).
- Labels: `dependencies` + `meh-330` (+ `ci` for actions).

**Baseline at MEH-330 ship (2026-04-26) → MEH-336 flip (2026-05-01):**
- Frontend: 13 high / 6 moderate → **0 high / 0 critical** at the
  configured `--audit-level=high` threshold. 4 moderate findings (postcss
  `< 8.5.10` pulled in transitively by `next`, effects on `@sentry/nextjs`
  and `@vercel/speed-insights`) remain below the gate; resolution
  requires a `next` minor/major bump and is tracked separately.
- Backend: 8 vulns across 5 packages (`pip`, `pyjwt`, `python-multipart`,
  `requests`, `starlette`) → **0 vulns** (cleared via MEH-337 + transitive
  bumps; pip-audit reports `No known vulnerabilities found`).

**npm `overrides` for transitive CVEs (MEH-3574, 2026-11-21):** the
`overrides` block in `frontend/package.json` forces patched versions that
`npm update` / `npm audit fix` could not reach (both crash on an npm 10
arborist bug, `reading 'edgesOut'`): `vite` ^8.3.8 (bundled launch-editor
command injection), `brace-expansion` 1.x ≥ 1.1.22 and 5.x ≥ 5.0.13 (ReDoS /
stack exhaustion), and `zod` → the app's own zod 4 inside
`@google/design.md` (zod 3 has no fixed release; design.md 0.4.0 still
declares `zod ^3`). Verified: `npm run design:export` output byte-identical,
`design:lint` 0 errors. Drop an entry once the parent package ships the fix
on its own.

**Second batch (MEH-3575, same day):** `dompurify` ^3.4.18 (the only one in
the shipped bundle; IN_PLACE XSS advisories), `fflate@0.4` ^0.4.9,
`postcss-selector-parser@6` ^6.1.6, `typescript-eslint` ^8.73.0, and
`minimatch` ^11.0.9 inside `eslint-plugin-sonarjs` (`npm audit fix` proposed a
sonarjs downgrade instead). `vitest` / `@vitest/coverage-v8` bumped to ^4.1.12
directly. The vitest bump only resolves under npm 11 (`npx -y npm@11
install`); the lockfile it writes installs cleanly with npm 10 `npm ci`.
Result: `npm audit` 0 vulnerabilities.

**Accepted-risk CVEs (post-baseline):**

- **GHSA-w5r5-m38g-f9f9** — joserfc PBES2 unbounded `p2c` iteration DoS
  (advisory disclosed 2026-02-28). Affected range: `joserfc <= 1.6.2`;
  advisory does not yet list a fixed version. Mehamakor pin:
  `joserfc==1.6.4` (post-disclosure, no upstream fix confirmed). **Marked
  non-exploitable in this codebase** because the auth layer uses HS256
  JWS exclusively — no JWE encryption surface, so PBES2 (a JWE
  algorithm) is never invoked. Verification:

  ```bash
  # Zero matches across the backend:
  git grep -nE "jwe\.decrypt|PBES2|encrypt_compact|JsonWebEncryption" backend/

  # All joserfc imports are JWS-only surface:
  git grep -nE "from joserfc|import joserfc" backend/
  # backend/app/auth.py:9:  from joserfc import jwt as jose_jwt
  # backend/app/auth.py:10: from joserfc.errors import JoseError
  # backend/app/auth.py:11: from joserfc.jwk import OctKey
  # backend/app/auth.py:12: from joserfc.jwt import JWTClaimsRegistry
  ```

  No `joserfc.jwe` import anywhere; `OctKey` is the symmetric-key class
  for HS256 JWS, consistent with the JWT-secret invariant in section 1.
  **Re-evaluate** when joserfc publishes a fixed version (then bump and
  remove this note) or if the codebase ever introduces JWE decryption
  (then the CVE becomes live and must be remediated before merge).
  Source: MEH-375 PR #537 R4 adversarial review (2026-05-07).

## 🟡 בינוני — תקן החודש

### 9. XSS — ניקוי input מהמשתמש

**SHIPPED — MEH-329 (April 2026).** Defense-in-depth per ASVS V13.
React's automatic encoding remains the primary defense; this strips
HTML tags at the input layer. Since MEH-3317 the stored value is **plain
text** (a bare `<` or `&` is kept as typed), so it is NOT safe to render via
`dangerouslySetInnerHTML` or to interpolate into HTML unescaped — every
sink encodes on output.

- **Helper:** `backend/app/services/sanitization.py` →
  `sanitize_text(value, max_length)`. Strips all HTML tags and
  control characters, decodes entities, and repeats
  until stable (≤5 passes; otherwise, or if a tag opener like `<img` remains,
  it keeps the encoded form), then caps length (MEH-3317).
- **Applied to** 30 fields across 11 schemas covering producers,
  home-products, experiences, events, reviews, ratings, and the
  contact form. See `CHANGELOG.md` MEH-329 entry for the full list,
  or `grep -rn "sanitize_text" backend/` for current coverage.
- **NOT applied to** email, phone, instagram, website, image URLs,
  slug, city, or user/producer name fields — see `<forbidden>` in
  the MEH-329 task spec for rationale.
- **Existing rows are NOT backfilled.** Sanitization runs on write
  only. There is no exploit vector today (React encodes everything);
  this is monitored if `dangerouslySetInnerHTML` is ever added to a
  user-supplied field. Two existing dSIH usages render `ld+json`
  schema only — see the eslint-disable comments in
  `frontend/app/[locale]/[slug]/page.js` and `frontend/app/[locale]/producer/[id]/page.js`.

```python
# Pattern used across the codebase (Pydantic v2):
from pydantic import field_validator
from app.services.sanitization import sanitize_text

class HomeProductCreate(BaseModel):
    description: str | None = None

    @field_validator("description")
    @classmethod
    def _sanitize_description(cls, v):
        return sanitize_text(v, max_length=1000)
```

### 10. Environment Variables — אל תדליפי secrets

```bash
# .gitignore — ודאי שיש:
.env
.env.local
.env.production
*.pem
*.key

# .env.example — תעלי לגיט (בלי ערכים אמיתיים):
JWT_SECRET_KEY=change_me_to_random_64_chars
DATABASE_URL=postgresql://user:password@localhost/mehamakor
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
TWILIO_ACCOUNT_SID=your_sid
TWILIO_AUTH_TOKEN=your_token
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_secret
APPLE_CLIENT_ID=com.mehamakor.app
```

**Secret scanning (20/12/2026).** `scripts/checks/secret-scan-guard.sh` runs in
Repo guards on every PR and staging push. It reads the lines the change adds and
fails on a private key, a cloud or API token (AWS, GitHub, Anthropic, OpenAI,
Google, Stripe, Slack, Resend, Linear, Sentry, Cloudinary) or a database URL with
a real password. It does not read history or the whole tree; GitHub's own secret
scanning and push protection do that, from the repo's settings (Code
security); their state is not visible from a Claude session, so check it there. A flagged key is treated as leaked: rotate it first.
`--tree` scans every tracked file (0 findings in 7,058 files on 20/12).

### 11. Admin endpoint — הגנה כפולה

```python
# כרגע יש בדיקת role — טוב!
# הוסף גם IP whitelist לאדמין:

ADMIN_IPS = os.environ.get("ADMIN_IPS", "").split(",")

async def admin_only(
    current_user=Depends(get_current_user),
    request: Request = None
):
    if current_user.role != "admin":
        raise HTTPException(403)
    
    # אופציונלי — הגבל לIP שלך:
    # client_ip = request.client.host
    # if ADMIN_IPS and client_ip not in ADMIN_IPS:
    #     raise HTTPException(403)
    
    return current_user
```

### 12. Password Hashing — bcrypt בלבד

```python
# backend/app/auth.py — bcrypt called directly (passlib removed, MEH-2220)
import bcrypt

BCRYPT_ROUNDS = 12      # MEH-648 — see SENTINEL_HASH, §13
BCRYPT_MAX_BYTES = 72   # MEH-2220 — truncate in BOTH hash and verify

# שמירה:
hashed = hash_password(plain_password)   # gensalt(rounds=12) + hashpw

# בדיקה:
is_valid = verify_password(plain_password, hashed_password)  # checkpw

# ❌ אל תשתמשי ב: MD5, SHA1, SHA256 (מהירים מדי = ניתן לפצח)
# ✅ רק: bcrypt, argon2, scrypt
```

**Why explicit rounds=12?** A library default can change between
versions. Without an explicit pin, an upgrade that bumps the default
would re-generate `SENTINEL_HASH` (§13) at a higher cost than the
existing `user.password_hash` rows still on the older cost — breaking
the timing-equalization invariant. Any future rounds bump must be a
deliberate decision with a migration plan to re-hash existing rows.

**Why truncate to 72 bytes (MEH-2220)?** bcrypt only reads the first 72
bytes. passlib + bcrypt 4 dropped the rest silently, so every stored hash
of a longer password (≈ 36+ Hebrew letters) is a hash of its first 72
bytes. bcrypt 5 raises `ValueError` for >72 bytes instead. Truncating
explicitly in both `hash_password` and `verify_password` keeps those rows
verifying. Rejecting >72-byte passwords was considered and declined (it needs
new user-facing copy).

**A new long password counts whole (ASVS 5.0 V6.2.8, MEH-4467).** A hash
written since then for a password over 72 bytes is bcrypt over a base64
SHA-256 of all of it, stored with the prefix `long-v1:`. Stored rows without
the prefix keep the rule above and are never rehashed at login: only their
first 72 bytes were checked, so a mistyped ending would become the password.
The password is also stored exactly as typed, spaces around it included; those
spaces do not count toward the 12 characters
(`tests/test_meh4467_password_as_typed.py`).

NUL bytes are
still refused: `hash_password` raises `ValueError`, as passlib did, and
`PasswordField` rejects one with a 422 before it gets there. `verify_password`
answers "no match" for a candidate that has one, so a NUL in a login password
is an ordinary 401 (MEH-3271; it was a 500).

### 13. Timing equalization (anti-enumeration)

**Threat:** even with uniform status codes and bodies (per OWASP),
an auth endpoint can leak which emails exist via response-time
variance between branches that DO run bcrypt and branches that
DON'T. ~50-200ms vs ~5-10ms is enough signal on most networks.

**Rule:** every failure branch of an auth endpoint that could have
run bcrypt MUST run an equivalent bcrypt operation before
responding. No `time.sleep()` substitutes — CPU vs IO profile
differs and the timing distribution shape gives the substitution
away on enough samples.

**Patterns in use:**

- **Timing reorder** (MEH-328) — `/auth/register` and
  `/auth/register/producer`. The handlers' branch order was rewritten
  so HIBP + `hash_password` both run on the collision branches before
  the response shape diverges. See the `/register` and
  `/register/producer` handlers in `backend/app/routers/auth.py` and
  `backend/app/routers/auth_register_producer.py` (split out in MEH-3293).
- **Sentinel hash** (MEH-626) — `/auth/login`. A pre-computed
  `SENTINEL_HASH` module constant (created at import via
  `hash_password("sentinel-password-do-not-use")`) gives the
  wrong-email and OAuth-only branches a bcrypt-cost-parity verify
  call before the 401. See the `SENTINEL_HASH` constant and the
  three `/login` failure branches in `backend/app/routers/auth.py`.

**Test invariant:**
`tests/test_api.py::TestLoginTimingEqualization::test_login_timing_equivalence_across_failure_modes`
asserts `max(median) − min(median) < 20ms` across the 3 `/login` failure
branches. 5 warmup + 50 measured iterations per branch, interleaved one
request per branch per round with the order rotated (MEH-3031; it compared
p95s of back-to-back blocks before, which read runner noise as a spread). Decorated with `@pytest.mark.flaky(reruns=2,
reruns_delay=1)` (MEH-647) so bcrypt timing variance on contended CI
runners doesn't cause spurious failures — 2 reruns absorb noise; a
third failure is a real signal worth investigating.

**Cross-refs:** MEH-328 (PR #696), MEH-626 (this PR).

### 14. Logging — אל תרשמי מידע רגיש

```python
import logging

# ❌ מסוכן:
logger.info(f"User login: {email} password: {password}")
logger.error(f"DB error: {str(e)}")  # עלול לחשוף נתונים

# ✅ בטוח:
logger.info(f"User login attempt: {email[:3]}***")
logger.error("Authentication failed", extra={"user_id": user_id})
logger.warning(f"Rate limit exceeded for IP: {ip}")
```

---

## 🟢 כדאי — תוסיפי בהדרגה

### ✅ 15. 2FA / אימות דו-שלבי לאדמין — SHIPPED as a passkey (MEH-3305)

**What runs:** a passkey (WebAuthn, `py_webauthn`), not TOTP — phishing-resistant, nothing to type. An admin account that enrolled one gets no session from `/auth/login`, `/auth/google` or `/auth/apple`: it gets a 5-minute single-use ticket (JWT scope `passkey_ticket`, refused by `get_current_user` and by `/auth/refresh`, bound to purpose + account + `token_version`), and the session is issued by `/auth/passkey/login/verify` (user verification required, RP id + origin from `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN`) or `/auth/passkey/login/recovery`.
- **Recovery:** 10 one-time codes (50 bits each), stored as salted SHA-256, compared over every unused row with `compare_digest`, spent under a row lock. Wrong codes have their own budget (10 / 15 minutes per account), apart from the MEH-3372 password budget. A wrong code does not burn the ticket; the first right one does.
- **Step-up before a change** (add / remove a passkey, new codes): a passkey or a recovery code once one exists — the password alone is no longer enough — else the password, else (a Google / Apple account with neither) the session.
- **Adding a passkey signs every other device out:** `/auth/passkey/register/verify` bumps `token_version` in the same commit as the new row (as logout-all and an email change do, MEH-3425). A new passkey is a new way into the account, so the sessions that existed before it end, and an owner whose session was stolen sees the sign-out on her other devices. The device that added it gets a new session in the same response (access token + refresh and fingerprint cookies), so the page that shows the one-time recovery codes never meets a 401.
- **The admin's own address (MEH-4467):** `admin.mehamakor.co.il` serves only the admin screens (`frontend/lib/admin-host.js`). The token (localStorage) and both cookies are per host, so a script that runs on the public site cannot read the token of a session opened there. Never set a cookie `domain` to share the sign-in: that sends it to every subdomain, staging included. It is separation, not access control; the backend still checks the role on every call. Passkeys work there once its origin is in `WEBAUTHN_ORIGIN`.
- **Off** where the two env vars are unset (local, vercel.app previews); the staging `demo-admin` never enrolls, so E2E is unchanged.
- **Accepted:** spent tickets are remembered in process memory (one uvicorn process); after a restart a ticket can be tried again within its 5 minutes, still needing the passkey or a code. Existing sessions continue through `/auth/refresh` — the gate is at sign-in, as at the big providers — except that adding a passkey ends them (above).
- Tests: `tests/test_meh3305_admin_passkeys_routes.py` (a software authenticator, real verification).

**A business owner's passkey signs in alone (MEH-4467, `services/owner_passkey.py`; off by `OWNER_PASSKEYS_ON`).** The rules differ from the admin's, so the routes do too (`/auth/owner-passkey/*`):
- **Admins never enter here.** The admin site and the public one share an RP id, so an admin's passkey reaches this door; `sign_in` lets in only an unblocked `producer`. A role change to or from admin deletes the account's passkeys and codes, and ends its sessions if it had any, in the same commit.
- **Adding or removing one takes the password, or a Google / Apple sign-in of the last 5 minutes.** Never the session alone: a stolen one would leave with a way in that outlives it. Never the passkey itself: an owner who lost the only device must still be able to remove it, so there are no recovery codes.
- **Single use after a restart too:** a ticket not newer than the passkey's `last_used_at` is refused, under a row lock.
- **Removing one signs the other devices out; adding one does not.** Both mail the account. A password change or reset keeps the passkeys, and its mail says how many there are.

The TOTP sketch below is kept as the alternative that was not chosen.


```python
# pip install pyotp qrcode

import pyotp

# יצירת secret לאדמין (פעם אחת):
secret = pyotp.random_base32()

# אימות:
totp = pyotp.TOTP(secret)
is_valid = totp.verify(user_entered_code)  # קוד מ-Google Authenticator
```

### 16. Account Lockout — לאחר ניסיונות כושלים

```python
# ב-Redis או DB:
async def check_login_attempts(email: str) -> bool:
    key = f"login_attempts:{email}"
    attempts = await redis.get(key) or 0
    
    if int(attempts) >= 5:
        raise HTTPException(429, "חשבון נעול ל-15 דקות")
    
    return True

async def record_failed_attempt(email: str):
    key = f"login_attempts:{email}"
    await redis.incr(key)
    await redis.expire(key, 900)  # 15 דקות

async def clear_attempts(email: str):
    await redis.delete(f"login_attempts:{email}")
```

### 17. Audit Log — מי עשה מה

**Built (MEH-3306):** table `admin_audit_log`, written by
`backend/app/services/admin_audit.py`. One append-only row per **successful
change made by an admin account** — who (`actor_id`), what (`action`: method +
route template), on what (`target_type`, `target_id`), a reduced before/after
(`details`: code-like values only, never contact details or free text), `ip`,
`created_at`.

- The write is scheduled in `get_current_user` (`backend/app/auth.py`), the one
  place every signed-in request passes, so it covers a route gated by
  `require_admin` and equally an owner route an admin enters by an inline role
  check. No route carries logging code.
- Not logged: reads, a refused request, a change that did not go through
  (404 / 409 / 422), and telemetry sent with `get_current_user_lenient`.
- Fail-open by design: the row is written after the response, in its own
  transaction. A failed write is logged as an error (`admin_audit.write_failed`)
  and never fails the admin's action. `created_at` is the insert time.
- Read: `GET /admin/audit-log` (admin only; the IP is stored, not returned).
- Known limits: an admin's **own** actions as a user (a favourite, her own
  password change) are logged too, with no column that separates them from
  admin actions — filter by `action`. (`GET /admin/pages/{slug}`, which created a
  row on a GET, is gone since MEH-4467.) `POST /delivery-waitlist` uses the
  telemetry variant and is not logged.
- Open: no retention rule for the stored IPs yet; logins are not logged (this is
  a log of changes).

---

## 17a. Webhook HMAC verification (MEH-509 PR2c)

The Meta WhatsApp Cloud API delivers inbound messages via
`POST /webhook/whatsapp`. This and `POST /webhook/resend` (§17b) are the
only public endpoints on
`mehamakor.online` that write to a DB table
(`inbound_messages`, `email_events`) without a JWT or `require_admin` dependency —
**the HMAC-SHA256 signature on the request body IS the authentication
gate**. A subtle bug here is the difference between a private inbox
and an open-firehose write endpoint for anyone on the public internet.

### Invariants

1. **Raw body bytes captured BEFORE any FastAPI parsing.** `await
   request.body()` is the first line of the handler. Adding a Pydantic
   body model to the handler signature would consume the stream and
   silently break HMAC verification (the recomputed hash would be over
   `b""`, never matching what Meta signed).
2. **`hmac.compare_digest` for constant-time compare.** Both args MUST
   be `str` (or both `bytes`) — mixed types raise `TypeError`. We use
   `str` on both sides (header value vs `hexdigest()`).
3. **Fail-closed on empty secret.** If `settings.whatsapp_app_secret`
   is `""`, an HMAC computed with an empty key is deterministic and
   trivially derivable by any attacker (no secret = no security). The
   handler explicitly returns 403 BEFORE computing, never letting an
   attacker probe the empty-key path.
4. **Fail-closed on empty verify token.** Same logic for
   `whatsapp_verify_token` on the GET challenge — empty token = 403
   on every challenge attempt.
5. **SHA-1 is NOT accepted as a fallback.** Meta's deprecated
   `X-Hub-Signature` (SHA-1) header would only weaken the gate. We
   only accept `X-Hub-Signature-256` with literal `sha256=` prefix.
6. **`UNIQUE(meta_message_id)` is the replay-protection anchor.**
   Meta delivers at-least-once. A pre-check `SELECT` would race; the
   DB constraint + `IntegrityError` catch is the atomic gate.
7. **Body size capped at 1 MiB via `Content-Length` pre-check (MEH-663).**
   `_MAX_BODY_BYTES = 1_048_576` enforced BEFORE the unbounded
   `await request.body()` allocates. `Content-Length > cap` → 413; non-
   numeric `Content-Length` → 400; missing header is allowed (Meta sends
   it explicitly, but legitimate omissions don't get gratuitously broken
   — the body read still happens and is bounded by the Railway/Vercel
   proxy layer in production). Defense-in-depth: this layer activates
   if/when hosting topology changes and the implicit proxy bound goes
   away.

### PII logging policy

`POST /webhook/whatsapp` deliberately never logs the full phone number
or the message body. The success log line is
`[WEBHOOK] persisted msg from=...XXXX type=text` where `XXXX` is the
last 4 digits of `from_phone`. Header values (including `X-Hub-
Signature-256`) are also never logged on rejection — only the fact of
the mismatch.

### Operational risks

- **Empty secret in Railway env**: would 403 every Meta delivery, then
  Meta retries with exponential backoff for ~24h, then disables the
  subscription. Recovery: set the env var, redeploy, re-subscribe in
  Meta Developer Console. Pre-deploy guard: HANDOFF.md PR2c post-merge
  checklist requires setting `WHATSAPP_APP_SECRET`+`WHATSAPP_VERIFY_TOKEN`
  in Railway BEFORE clicking "Verify and save" in the Meta UI.
- **Logs leaking PII**: any future log-line change in this router
  must run the `from_phone[-4:]` test pattern. If you touch the
  receiver, re-grep `from_phone` for full-string log lines before
  merge.

---


## 17b. Resend delivery events — Svix signature (MEH-3839)

`POST /webhook/resend` (`backend/app/routers/resend_webhook.py`) takes
Resend's delivery events (delivered, bounced, complained, suppressed, failed,
clicked) and writes `email_events`. The Svix signature is the gate.

- **Verified by the Resend SDK** (`resend.Webhooks.verify`): HMAC-SHA256 over
  `svix-id.svix-timestamp.body` with the `whsec_` secret, every `v1,`
  signature compared in constant time, timestamp within ±5 minutes. Any
  failure, a body that is not UTF-8 included, is 401. A replay inside the
  window hits the unique `svix_id` and inserts nothing; after it the
  timestamp refuses it.
- **Off until `RESEND_WEBHOOK_SECRET` is set:** 503, so Resend keeps retrying
  and nothing is accepted unsigned.
- **Bounded:** 300/minute, a 64 KB cap on the declared Content-Length and on
  the body read (a chunked body is bounded by the proxy, as for WhatsApp).
- **No address stored or logged:** the row keeps the recipient's domain and
  the account id; the 401 log line carries the SDK's reason only; the handler
  never logs the payload. Rows are deleted after 30 days and by
  `scripts/anonymize_restored_db.sql`.

## 17b-sheet. Leads sheet sync — a shared secret, read only (MEH-4310)

`GET /internal/leads-sync` (`backend/app/routers/leads_sync.py`) gives the
leads Google Sheet's Apps Script every non-test business: status, phones,
owner yes/no, claim-link state, live URL, and since MEH-4536 every outreach
lead (business name, city, phone, Instagram, website, source, status, the
recommendation text) without the suggester's name, email or opt-in and
without the prefill token. It writes nothing.

- **Why not the admin JWT:** an Apps Script cannot pass the fingerprint
  binding `get_current_user` enforces, so the route has its own gate.
- **Gate:** header `X-Leads-Sync-Token` against `LEADS_SYNC_TOKEN`,
  `hmac.compare_digest` on bytes. The secret is stripped; under 32 characters
  (or unset) the route answers 404 — off. Missing or wrong → 401. 10/minute per
  client IP, counted before the check.
- **No identity beyond the business:** no email, no owner name. The answer is a
  Pydantic model with `extra="forbid"`, so a new field must be added on purpose.
- **Not cached, not reported:** `Cache-Control: no-store` on 200 and 401;
  `app/sentry.py` `SECRET_HEADERS` drops the header from any Sentry event (the
  SDK's default scrubber does not know it by name; `X-Edge-Secret` too).
- **Rotation:** docs/runbooks/security-incident.md. The value lives in Railway
  and in the script's Script properties, nowhere else.

## 17b. Draft-preview link (MEH-3377)

A third signed link next to the claim link and the owner invite, and the weakest of the three on purpose.

- **Scope.** Since MEH-4072 (11/12/2026) the link is only a `share_links` code of scope `draft_preview`, 14 days (`DRAFT_PREVIEW_TTL_DAYS` in `backend/app/services/draft_preview.py`). It began as an HS256 JWT `{producer_id, scope: "producer_draft_preview"}`; MEH-4072 removed that decoder once every such link had expired (the last was minted by the 27/11 release that shipped MEH-3896), so a JWT-shaped token now gets the same 404 as any dead link. A claim token never opened a preview, and `get_current_user` refuses both.
- **What it grants.** Reading one ownerless draft as `ProducerDetailOut`, the same shape the live page serves. It cannot edit or publish. **MEH-4370 (Sapir 06/12/2026): a short `/v/` code also claims an ownerless draft**, through the same `POST /producer-claim` checks as a `/c/` code (verified email, her own declaration and terms ticks, the producer lock and the re-read under it). It never reaches the consent-published exception of `claim_link_usable`, which stays bound to the `/c/` link the admin sent. The reason: outreach already sent `/v/` and `/c/` in one message, so holding one meant holding both; the page now links to `/c/<its own code>` and no `/c/` is minted, so a `/c/` already sent stays valid. A detach expires the draft's preview codes with its claim codes. A legacy preview JWT does not claim. **Second ruling, same day ("כמו גוגל ו-Yelp"): a `/v/` code claims only with a WhatsApp code** sent to the phone already on the draft, or, since MEH-4467 (30/12/2026), by an account that already proved that same number (its own `users.phone_verified_at`; no code is sent) (`POST /producer-claim/phone-code`, a verified account only, 3 per 10 minutes per IP and 5 per draft per 24 hours; `backend/app/services/claim_phone_code.py`, the same `phone_otp_tokens` rows, HMAC, 10-minute TTL and 5-attempt cap as the dashboard's phone check). Since MEH-4467 the dashboard's own send (`POST /producers/me/verify-phone`) has the same 5 a day per business, counted together with the claim page's, and answers 429 after it; before, only 3 per 10 minutes held it. A code WhatsApp refused to send is removed and not counted. The code is spent under the producer lock, before any write, and must match the draft's current phone, so a forwarded `/v/` link alone is not enough. The claim page shows only the last three digits. The claimer cannot change the number there (that would hand the code to whoever holds the link); a wrong number is fixed by the admin, or a `/c/` link is sent, which needs no code. Tests: `tests/test_meh4370_preview_code_claims.py`.
- **The producer row decides.** A preview code is not expired on its own before its 14 days, except by a detach (MEH-4370). The row's state is the revocation: once the draft is published, claimed, rejected or deleted, every link to it answers the same 404 as a forged one.
- **MEH-3896, the short link.** The admin now gets `/v/<code>` (preview) and `/c/<code>` (claim): 12 random base62 characters from `secrets.choice` (~71 bits, above OWASP's 64-bit floor for a value that is itself the credential), stored only as SHA-256 in `share_links`, with its own scope column, a 14-day `expires_at`, and the producer row's state as the revocation, exactly as for the JWT. MEH-4106: a `/c/` code can also be expired on its own — a new mint and an owner detach expire the draft's earlier claim codes (`revoke_share_codes`; the claim route re-reads the code under the producer lock, so a claim waiting on that lock cannot use a code that was just expired), and `POST /producer-claim` requires a verified email (`require_verified_email`, 403 `email_unverified`). A legacy `/claim/<JWT>` cannot be expired; it lives to its own `exp`, 14 days after the release that shipped MEH-3896. MEH-3945: a `/c/` link also survives publish-with-consent on an ownerless page (`claim_link_usable`), and dies at the claim, at hide and at reject, which clear `producers.claim_link_sent_at`. Unknown, expired, wrong-scope and dead codes all get the same 404 as a forged JWT, and a code is shape-checked before any query. Guessing is bounded by the route's rate limit (60/min preview, 30/min claim preview) against a 62^12 space. The claim JWT decoder stays for the claim links already sent, until their `exp`; the preview JWT decoder was removed in MEH-4072. `lib/claim-token.js` and `backend/app/utils/pii.py` redact `/v/<code>`, `/c/<code>` and `/producer-preview/<code>` like the JWT paths. Clarity and Sentry replay do not start on a page opened on an address that holds a secret, `?token=`, `?rt=` and `?prefill=` links included: one list, `frontend/lib/secret-link.js` (MEH-4467). Tests: `tests/test_meh3896_share_links.py`.
- **MEH-4181, the draft's events.** `GET /producer-preview/{token}/events` is a second unauthenticated read behind the same link: it resolves the code through the same helper as the page read (`_draft_from_link`), so it has the same 404 for every dead link and the same 60/min limit, and it returns only what the live page will show once the business says yes (active events of that draft, today onward). The admin may save an event on an ownerless draft without `owner_consent`; the route re-reads the producers row FOR UPDATE before the save, so a claim or a publish cannot land between the check and the commit, and anywhere else the box is still required (422 `owner_consent_required`). Tests: `tests/test_meh4181_draft_events.py`.
- **MEH-3975, the claim code on the verification mail.** An owner who signs up by email from the claim page sends the stashed short code with `POST /auth/register` (`claim_code`, shape-checked by `looks_like_share_code`, 422 otherwise; `send_verify_email` drops anything else as well), and the verify link carries `&claim=<code>`. So the code now also sits in that mailbox and, briefly, in the `/verify-email` address: the page strips it with `history.replaceState` on mount (`lib/claim-return.js`), `redactClaimPath` scrubs `?claim=` (and its encoded form) from telemetry, and Sentry replay and Clarity are off on `/verify-email`. The code grants only what it did before: opening the claim page; claiming still needs a signed-in account and the owner's own consent ticks. Only short codes ride on the mail, never the old JWT links. Not carried: a re-sent verification mail (`resend-verify`) and a sign-up whose tab refused sessionStorage; both land on the home page as before. Tests: `tests/test_meh3975_claim_after_verify.py`, `frontend/__tests__/VerifyEmailReturnsToClaim.test.jsx`, `frontend/__tests__/RegisterSendsClaimCode.test.jsx`.
- **It sits in the address bar** for as long as the page is open, unlike the claim token, which is moved to sessionStorage. So `lib/claim-token.js` redacts `/draft-preview/<jwt>` and `/producer-preview/<jwt>` from Sentry, Speed Insights and analytics events, and the page is `noindex` with `referrer: no-referrer`. The backend logs ids only, and `_URL_TOKEN_PATTERNS` in `backend/app/utils/pii.py` redacts both paths from backend Sentry events and access-log URLs (before 18/11 it did not: the `/producer-preview/<jwt>` request path reached Sentry).
- **Publishing is a separate admin action** (`POST /admin/producers/{id}/publish-with-consent`) and needs a written consent note; the link plays no part in it. An optional screenshot of that consent is stored as a URL (`producers.consent_screenshot_url`): the schema accepts only the URL our own `POST /upload/person-photo/consent` returned (MEH-4839), so the admin page never links elsewhere under an "approval" label, and the field is on `ProducerAdminOut` only — it shows a private person's chat. The image itself sits in our R2 bucket (`people/consent/`, MEH-4839) under an unguessable id: whoever holds the URL can open it. `img.mehamakor.co.il` serves one exact key at a time (the Worker never lists the bucket). A screenshot from before the move also keeps its Cloudinary original until the originals are deleted.

## 17b-staff. Order staff: a second principal on the order routes (MEH-3526)

A business can let up to 5 people handle its orders, and nothing else.

- **The gate.** `require_order_access` (`backend/app/services/order_access.py`) admits the owner, or a user with an `active` row in `producer_staff` on a business that still has an owner. It is read from the database on every request; there is no JWT claim, so a removed member is out on the next call. It guards the eight routes of `product_order_business.py`. MEH-4461 adds the hand-over of bags and group-buy codes: `may_hand_over` on `POST /rescue/orders/{id}/handed`, `POST /group-buys/{id}/commits/{commit_id}/handed` and the pickup list, and `require_hand_over_access` on `GET /producers/me/rescue/orders` and `GET /producers/me/group-buys` (codes and sums, never a buyer; the bag hand-over answers `RescueHandedOut`, without `user_id`). "לא הגיע", paid, cancel and every other owner route, the customer list included, keep their owner checks. Staff keep `role = consumer` and `producer_id = NULL`.
- **Which orders (MEH-4467).** The gate also carries the member's `OrderScope` (`services/order_scope.py`): every order, one pickup point's, or deliveries. An order outside it is a 404, as if it did not exist, on every order route (`tests/test_meh4467_order_scope.py` walks them from the app), and the alert, prep list, bag codes and group-buy hand-over follow the same rule. A deleted point leaves nothing visible. Only the owner sets it.
- **The link.** `secrets.token_urlsafe(32)`, stored only as sha256 (`token_hash`), 7 days, single use through a conditional UPDATE whose row count decides; a resend replaces the hash. Accepting needs a signed-in plain consumer account whose verified email equals the invited one. The page moves the token to sessionStorage and leaves the address; `lib/claim-token.js`, Clarity, the Sentry replay gate and `_URL_TOKEN_PATTERNS` in `backend/app/utils/pii.py` redact `/staff-invite/<token>`; the page is `noindex` and `no-referrer`.
- **The preview (MEH-4137).** `POST /staff-invites/preview` reads a live invite by the same token without sign-in and answers only the business name and the invited address masked by `mask_email` (first letter, `***`, the domain; a 1–2 letter local part is hidden whole). The full address is never sent, so a forwarded link does not leak it. POST so the token stays out of URLs and access logs; 30/hour per IP; a used, withdrawn, expired or unknown token gets the same 404. The wrong-address 403 on accept names the same masked address, and is reachable only with the token too.
- **No enumeration.** The invite answer is the same whether or not the address has an account.
- **Becoming an owner ends it.** A claim, an owner invite or a business registration revokes the account's active membership and deletes pending invites to its address (`services/staff_membership.py`, MEH-4138). Only a proved address deletes invites: an unverified registration waits for `verify_email`, so signing up with someone else's address cannot wipe that person's invites.

## 17b-feed. The owner's private orders calendar link (MEH-3962)

- **The link is the credential.** `GET /calendar/orders/<token>.ics` has no login, because calendar apps cannot sign in. The token is `secrets.token_urlsafe(32)` (`services/one_time_secret.new_token`), stored only as sha256 in `producer_order_feeds.token_hash`, one row per business. Making a new link replaces the hash (the old link answers 404 at once); "הפסקת הקישור" deletes the row; an owner detach deletes it in the same transaction (`forget_feed`), so the old owner's phone stops showing the next owner's orders.
- **What it shows.** Confirmed / ready / handed orders from 7 days back to 90 ahead: the time, the buyer's first name and the items. No phone, no address, no note, no price (`tests/test_order_feed.py` asserts the exact set of event properties).
- **Who can make it.** The owner only (`require_producer`); order staff get 403. The raw token is in the POST answer once and never again.
- **Where it could leak.** The answer is `private, no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`. `_URL_TOKEN_PATTERNS` in `backend/app/utils/pii.py` redacts `/calendar/orders/<token>` from backend Sentry events and access-log URLs. On the dashboard the link is drawn with `data-clarity-mask`, and Sentry replay masks all text. `robots.txt` allows only `/api/calendar/orders/`, because Google Calendar obeys robots.txt when it fetches a subscribed URL. Guessing is bounded by 60/min against 256 bits.

### The link to one list of orders, for a pickup host or a driver (MEH-4232)
- **The link is the credential.** `/order/handover#t=<token>`: the token rides after `#`, so it reaches no server log; the page sends it in a POST body and keeps it in memory only. `one_time_secret.new_token` (256 bits), stored as sha256 in `order_handover_links.token_hash`. One live link per business, day, fulfilment and place: a new one replaces the hash, "הפסקת הקישור" deletes the row, an owner detach deletes all of them (`forget_links`), and it expires 24 hours after the last handover on the list.
- **What it shows.** Confirmed and ready orders of that one list, read live. Host: first name, pickup code, items, sum to collect. Driver: name, phone, address, items, sum. Never the buyer's notes, the business's notes, a host's buyers' phones or surnames, or the pickup code to a driver: the fields are fixed in `schemas/order_handover.py` and `tests/test_meh4232_handover_link.py` asserts the exact set.
- **Who can make it.** The owner only (`require_producer`); order staff get 403.
- **Where it could leak.** Clarity and Sentry replay keep the page address with its hash, so neither runs on `/order/…` (`components/ClarityScript.jsx`, `lib/sentry-replay-gate.js`); Sentry events and PostHog redact `#t=` (`lib/claim-token.js`).
- **Accepted risk.** Whoever the owner forwards it to can read the list until it expires, as with a printed sheet. No login is asked of a driver: the short life, the single list and the stop button bound it. The WhatsApp text asks not to pass it on.

## 17b-search. Search words are taken out before an event is sent (MEH-4467)

- **What.** `?q=` (the search and the API reads it makes), `?st=` (the same words on a result's card link) and `/recommend?name=` carry what someone typed. The site's database deletes search words after 90 days; PostHog keeps an event for a year.
- **How.** The scrub that hides tokens also turns their values into `[search]`: `lib/claim-token.js` for PostHog, Sentry and Vercel Speed Insights in the browser, `redact_url_tokens` in `backend/app/utils/pii.py` for backend Sentry (address, query, Referer). Sentry's click labels lose their text, Next's page-tree header is dropped, and a database error no longer lists its values (`hide_parameters`; Postgres may still quote the line of a malformed query). A new free-text parameter needs its name added in both.
- **Not covered.** Microsoft Clarity (only after full consent) reads the address itself and has no such hook; its own project setting for masking URL parameters does this. A Sentry replay (only after full consent, only on an error, text masked) keeps the address it was recorded on. Vercel's request logs show the query for at most 30 days.

## 17b-favorites. A shared favourites link (MEH-4783)

- **The link is the credential.** `GET /shared-favorites/<token>` and its page `/favorites/shared/<token>` have no login. The token is `secrets.token_urlsafe(16)` (128 bits), one row per user in `favorite_share_links`. It is stored as is, not hashed, because the user copies it again later; it opens only a list of public businesses. No expiry: "הפסקת השיתוף" deletes the row, and a new share is a new token. Deleting the account deletes it.
- **What it shows.** The public business cards of the live saved businesses. Never who the owner is, and never their saved events, experiences or recipes. Unknown, stopped and blocked-owner links get the same 404 body.
- **Where it could leak.** `private, no-store`, noindex, `no-referrer`. The token is redacted from backend Sentry events and access-log URLs (`backend/app/utils/pii.py`) and from Sentry and PostHog in the browser (`lib/claim-token.js`); Clarity and Sentry replay do not start on the page, nor on `/login?redirect=` from it, and a tab that opened a shared list stays without Clarity. A Clarity already running in the tab is not stopped.
- **Accepted risk.** Whoever the link is forwarded to sees the list until its owner stops it; the share panel says that anyone who opens it sees the list.

## 17b-0. The owner links her own Google profile (MEH-3641)

An owner can set `producers.google_place_id` herself (`PUT /producers/me/google-profile`), and that id is what switches on the public Google-rating line. The risk is borrowing a stranger's rating.

- **The gate.** The server fetches the profile live and accepts it only when the Google name or the Google phone matches the business (`services/google_profile.is_her_profile`). A name matches when it is equal after normalising, or when the shorter name's whole words, at least two, appear in order in the longer one; one word ("קפה") never matches a longer name. A phone matches on its national digits, mobile or landline.
- **One profile, one business.** A place_id already linked to another business → 409.
- **The admin hears about it.** A link change on an approved business sends the sensitive-edit email ("הפרופיל בגוגל"). A pending business is seen at approval.
- **Accepted residual risk.** An owner who renames her business to match a stranger's two-word Google name can pass the name test; the admin email on an approved business and the approval review on a pending one are the backstop.
- **Nothing else is stored** (Google ToS §3.2.3(b)); every route is `require_producer`, scoped to `user.producer_id`, 10/hour per IP.

## 17b-1. A restored backup carries no real people (MEH-3406)

A production dump restored anywhere else (staging, a DR drill, a laptop) is one more copy of the database to protect (Privacy Protection Law, amendment 13). So `scripts/restore_from_backup.py` runs `scripts/anonymize_restored_db.sql` right after `pg_restore`, in one transaction, and then fails closed (exit 4) if any real email, phone, push endpoint or inbound WhatsApp message survived.
- **Replaced:** emails → `…@example.com`, phones → `+97250000xxxx`, names, street addresses, osek numbers, invite and status tokens, IP hashes, audit details, order notes.
- **Deleted:** OTP codes, admin passkeys and recovery codes, inbound/outbound WhatsApp, no-show tombstones, push subscriptions.
- **Kept on purpose:** what a business published (name, bio, pickup points, visible reviews). Each kept column is listed with its reason in `tests/test_restore_anonymize.py:EXEMPT`; that test fails on a new PII-shaped column with no entry either way, and on an entry whose column is gone.
- **Accepted risk:** "published" means submitted for publication, so a pending or rejected business keeps its name and bio on the copy. Hidden or flagged review texts are cleared. Decided 19/11, while production holds no real businesses.
- **Older dumps:** a column the dump does not have yet is skipped and logged, never a failed restore. Every account is rewritten, the demo logins too; re-seed them on staging.
- `--keep-pii` is explicit only. The production-target refusal is unchanged.

## 17b-2. Menu upload → a paid model call (MEH-3430)

`POST /producers/me/menu-import/read` takes owner-uploaded photos / a PDF and sends them to Anthropic. What holds it:
- **Type by magic bytes**, never the declared Content-Type (`_media_type`, reusing `upload._sniff_image_type`); HEIC refused.
- **Nothing is stored**: the bytes live for the request; the rows go back to the owner, who reviews every one.
- **Text in the image is data**: the prompt says so, the output is a fixed JSON schema, `to_rows` re-shapes it, and publish re-validates every row through `ProductCreate`. The worst a crafted menu can do is produce wrong rows its own uploader sees.
- **Cost**: 10/hour + 30/day per IP (decorator) and 30/day per business (`READS_PER_BUSINESS`, on the limiter's storage), so a new IP is not a new budget. The PDF page count (`backend/app/services/pdf_pages.py`) also opens compressed object streams; a file whose count is not certain (a stream that does not open to its end, no page found, fewer pages than its own page tree declares) is refused before the read. It is not a PDF library: the per-business budget still bounds the cost of a file built to mislead it.
- **Publish takes the menu fields only** (`MENU_FIELDS`): a photo URL or ingredients in the body are a 422, so neither the MEH-3247 image-ownership check nor the batch text check can be skipped.

### A product list on the same route, and at sign-up (MEH-4821)

`/producers/me/menu-import/read` and the public sign-up read also take an Excel file (.xlsx), a CSV or a Google Sheets link (`backend/app/services/menu_table.py`). What holds it:
- **Type by content** (a ZIP that holds a workbook), never by name. An old `.xls`, a macro file's code and formulas are not run: only saved cell values are read.
- **A ZIP bomb**: at most 500 entries and 30 MB unpacked, counted before the workbook is opened; the sheet is read row by row, at most 2,001 rows and 40 columns.
- **XML entities**: a part that declares a DOCTYPE or an ENTITY is refused.
- **The link** goes through the sheet door (`catalog_sources`): Google's hosts only, every redirect checked, 5 MB, 20 seconds. It is not logged.
- **Cost**: a list with known columns is read without the model; any other list counts on the same daily budget as a menu photo.

## 17b-3. A product photo in the owner's assistant → an upload and a paid model call (MEH-4013)

`POST /chat/owner/product-photo` (`backend/app/routers/chat_owner_photo.py`) takes one photo from a signed-in business owner. What holds it:
- **Owner only**: `require_producer` through `chat_owner._owner_user`; an account with no business is a 404 before anything is stored.
- **The upload path is upload.py's own**: `read_validated_image` (size cap, magic bytes) and `_upload_to_own_folder` (her own folder). Nothing else writes to Cloudinary here.
- **Saves no product**: the card posts to `POST /producers/me/products` after "הוספה", which runs its own cap, moderation and the MEH-3247 image-ownership check, so a URL from another folder is refused there.
- **Text in the photo is data**: the prompt says so, the output is a fixed JSON schema (kind / name / description only, no price, allergens or kashrut), and `to_guess` re-shapes and caps it. The worst a crafted photo can do is a wrong suggested name its own uploader sees and edits.
- **Cost**: 20/hour per IP (`UPLOAD_IMAGE_LIMIT`), 40 photos/day per business (`PHOTOS_PER_BUSINESS_DAY`, on the limiter's storage, before the upload), and each read spends the shared 20/day per-business heavy count. The site-wide `ai_budget` is checked first, inside `product_photo_reader` (MEH-3498 test), so a spent site day does not spend her count. The site ceiling and the shared count fail open like the other owner-assistant counters; the photo count is a plain limiter hit, as in menu_import.

## 17b-4. A photo on a customer review → a public image and a model call (MEH-3034)

`POST /upload/review-photo` (`backend/app/routers/upload.py`) takes one photo from a signed-in user, before her review is sent; `photo_urls` on `POST /producers/{id}/reviews` attaches up to 3. What holds it:
- **Size and type**: the shared `read_validated_image` (size cap, magic bytes). 15/hour (`REVIEW_PHOTO_LIMIT`).
- **No location in the file**: every kind but HEIC is decoded and re-encoded as a JPEG with no EXIF, GPS, XMP, ICC or comment (pixels pasted into a fresh image) (`review_photos.strip_metadata`), turned upright first. Over 25MP is refused before decoding, a JPEG decodes at reduced scale, and at most two decodes run at once. A file that passed the sniff but does not decode is a 400, never sent on. A HEIC, which we cannot open ourselves, is a 400 too (MEH-4837): a photo of a person is sent to no outside service but the vision check.
- **Checked before it is public**: the vision check runs before the store. No verdict fails open, like the review text; it is save moderation and stays out of the daily AI ceiling (`tests/test_ai_daily_caps.py`).
- **Stored in our own bucket (MEH-4837)**: Cloudflare R2 under `people/reviews/<owner_key>/<32 random hex>.jpg`, never Cloudinary, also when R2 is down (the upload fails). Profile photos the same, under `people/avatars/`. The Worker serves them for a day per browser and never redirects.
- **Only this route's output attaches**: a review accepts a URL only from the author's own `people/reviews/<owner_key>/` folder (`check_photos`, strict `is_own_person_photo`; her old Cloudinary uploads stay on the review but are not accepted anew), so a photo that skipped the cleaning or the check, or someone else's, is a 403 and the text is not saved either.
- **A hidden photo stays hidden**: the hide reaches every row of that author with the same photo; compared by asset id, not URL text, against every photo the admin hid on any of her reviews (a re-upload of the same picture is a new asset and is checked again); the author cannot delete a review that holds one (MEH-2348 pattern). An author sync and an admin hide take the same review-row lock.
- **Freed when gone**: removed photos, a deleted review's photos, an erased account's photos (hers, and her customers' on her own business) and a deleted business's customer photos are destroyed after the commit (`destroy_image`, which keeps an asset another row still uses). Picked but never sent photos are deleted by the nightly cleanup a week later, as is a photo whose deletion failed (`services/people_photos_cleanup.py`).

## 17b-5. A photo with a sample-page request → the one upload with no account (MEH-4399)

`POST /upload/request-photo` (`backend/app/routers/upload.py`) takes one photo from anyone, for the "הכינו לי אתר" form (`/recommend?mine=1`); `photo_urls` on `POST /business-suggestions` attaches up to 3. A business asking for a page has no account yet, which is why it is open. What holds it:
- **Size, type, metadata**: the review photo's pipeline (17b-4): `read_validated_image`, then `review_photos.strip_metadata` (no EXIF/GPS; HEIC → Cloudinary `format="jpg"`). 10/hour per IP (`REQUEST_PHOTO_LIMIT`).
- **Not shown on the site, so no AI check**: the URL is written only into the lead's notes, which only the admin reads, and `is_allowed_new_url` refuses a `mehamakor/` asset outside the caller's own folders, so it cannot be put on a product or a gallery. The asset itself is a plain Cloudinary delivery URL: whoever holds the URL can open it, and nothing moderates it. The name is a fresh UUID in `mehamakor/requests/`, never the file name.
- **Only this route's output attaches**: `request_photos.is_request_photo` (the strict `_CANONICAL` shape, the asset id the destroy path parses, our cloud name when set, the `mehamakor/requests/` prefix); any other URL is a 422 and nothing is stored. Ignored on a community suggestion.
- **Freed after 60 days** (Sapir 13/12): `services/request_photo_purge.py` deletes, every Sunday in production, each photo in the folder older than 60 days, unless a row of the image registry stores it (a business page uses it); a failed listing or reference check deletes nothing. Until then the IP limit and a site-wide count of 150 a day (`upload.REQUEST_PHOTOS_PER_DAY`, MEH-4900) bound the folder.

## 17c. Outside production, no message reaches a real person (MEH-3402)

The environment decides, not the row. `is_test` (MEH-2952) drops sends caused by a marked row in every environment (one exception, refs MEH-4467: the messages of an admin's own order from a hidden test business); this guard covers the row nobody marked — a staging business built from real data, or a restored production backup.

- **Production** = `ENV=production` or `RAILWAY_ENVIRONMENT=production` (the same test as `config.py`). Everything else is guarded, including an unknown or empty environment name: fail-closed. A non-empty `RAILWAY_ENVIRONMENT` other than `production` wins over `ENV=production` (a staging or PR environment that copied production's variables stays guarded).
- **Email** (`services/email.py` → `services/outbound_guard.py::route_email`): `ADMIN_EMAIL`, `CONTACT_EMAIL`, `SUPER_ADMIN_EMAIL` and their plus-aliases (`you+biz1@…`) are delivered as addressed. A single plain address only — a list (`a@x,b@y`), display name or whitespace is never allowed. Any other recipient is **redirected to `ADMIN_EMAIL`**, subject prefixed `[STAGING → ***@domain]` (masked: the subject reaches logs and Sentry), the full original recipient on the first body line, and `reply_to` dropped so a reply from the staff inbox cannot reach the real person (Sapir 18/11). No `ADMIN_EMAIL`, or the guard itself raising → not sent (fail-closed, `send_email` still never raises). Reserved test domains (`example.com`…) are still skipped before this.
- **WhatsApp** (`services/whatsapp.py`): only `ADMIN_WHATSAPP_TO` and `OTP_TEST_NUMBERS` (digits compared, `0…` = `972…`; a `+972 0…` or `00972…` form does not match and is dropped — fail-closed). Others: not sent, nothing persisted, returns False. `OTP_TEST_NUMBERS` must therefore be numbers the team owns — any WhatsApp, not only the OTP, may reach them from staging. Except a template that links to the site: its Meta text holds `https://mehamakor.co.il/…` in every environment, so outside production only templates marked `sends_outside_production` (no link; today `OtpCodeV1`) are sent (MEH-3414, fail-closed — a new template is blocked until marked).
- **Scheduled jobs (MEH-4146):** a job wrapped in `@heartbeat` runs inside `outbound_guard.scheduled_job`; outside production nothing it sends goes anywhere — email (staff addresses included), `enqueue_email`, order messages (`product_order_outbox._owe`, so a repeat order or an expiry owes none), WhatsApp. Mail a tester's own action caused keeps the rules above. Only the outbox ticks (`email-outbox-tick`, `product-orders-tick`) opt out with `delivers_queued_mail=True`, because they deliver mail a request queued. `tests/test_meh4146_staging_scheduled_mail.py` fails on a registered job outside both lists.
- **Push** (`services/push.py`): never outside production — a subscription is a browser, not a staff member.
- **Push endpoint (SSRF):** a subscription's `endpoint` comes from the browser, so the server POSTs only to a real push service. `services/push_endpoint.py::is_push_service` allows https on the FCM, Mozilla, Apple and WNS hosts only, rejects a host the two URL parsers (urlsplit, urllib3) read differently, and runs on input (`AlertPrefsIn` and business `PushEndpoint`) and again before every send; the sender follows no redirect (`max_redirects=0`). The order-dashboard GET uses a SHA-256 fingerprint instead of the capability URL in its query. Legacy raw query input remains accepted; not a proxy-log redaction guarantee. Send failures log only a numeric status (or `unknown`), not provider response/exception text. Tests: `tests/test_favorite_alert_push_ssrf.py` and `tests/test_meh4650_order_push.py`.
- **Newsletter** (`services/newsletter_sync.py`): Resend Contacts is the list real Broadcasts go to, so staging neither adds nor deletes contacts.
- **A new channel** (Instagram publishing, payments, SMS) asks `outbound_guard` before its first external call. Tests: `tests/test_meh3402_outbound_guard.py`; the rest of the suite runs the guard as production via the `_outbound_guard_as_production` autouse fixture.

## 17d. Changing the account email (MEH-3095, MEH-3104)

`PATCH /users/me` with a new `email` (`backend/app/routers/users_me.py::_change_email`):

- **The current password is required.** A session alone cannot move the account: otherwise a stolen session could change the address, ask for a reset there and keep the account. Wrong or missing password → 403, checked before the 409 "already in use", so a session-only caller learns nothing about other addresses.
- **Google / Apple accounts and the super-admin cannot change it** (400): the OAuth sign-in falls back to matching by email, and the owner account is protected by its exact address (`services/account_guards.is_super_admin`).
- **The address waits for its link (Sapir 30/12/2026, Refs MEH-4467; `services/email_change.py`):** the request writes `users.pending_email` and mails a link (24 hours, stored as sha256) to the NEW address only. Until it is used, sign-in, resets and every mail stay on the old address, so a typing mistake or a stolen session changes nothing. The link moves the account, marks the address verified, and clears the pending verify and reset links of the old one. A second request replaces the first, the current address sent again drops it, and "send again" mails the new address. The wish dies when the password changes or is reset, when the account signs out everywhere, when Google or Apple is linked, when the account is blocked, and when someone else holds the address by the time of the click (409; the unique index decides a race). Tests: `tests/test_meh4467_email_change_confirm.py`.
- **The old address gets a notice** (masked new address, no name), queued after the commit that moved the account. A takeover is not silent.
- **OAuth email match also checks the provider id** (`auth.py` Google / Apple upsert): an address that matches an account bound to a different provider id → 409, never a sign-in.
- **Per-account cap (MEH-3425; since MEH-4900 one count for the email change, the password change, deleting the account and adding a passkey, admin included):** besides each route's limit per IP, 5 WRONG passwords an hour per account lock these steps for that account (429), even for the right password ("שכחתם סיסמה?" still works); a right password spends nothing. Counter in `backend/app/services/email_change_guard.py`, fail-open like `resend_verify_cap.py`. The user row is locked (`SELECT … FOR UPDATE`) before the check, so parallel guesses are counted one at a time (measured: 10 parallel wrong guesses → 5×403, 5×429). An absent password spends nothing. Limits: the window is fixed, not moving (up to 10 guesses around a window edge), and the counter is in process memory, so a deploy resets it.
- **Other devices signed out (MEH-3425):** using the link bumps `token_version`, as `/auth/logout-all-devices` does. A browser that opens the link while signed in to that account gets a fresh session; any other browser is told the address is confirmed and gets no session. Asking for the change signs nobody out.
- **No password on the account (MEH-3425):** a non-OAuth account with no `password_hash` gets its own 403, which points to "שכחתם סיסמה?", instead of "הסיסמה הנוכחית שגויה".

## 17d-1. One address in any letter case is one account (Refs MEH-4259, 09/12/2026)

A capital letter used to open a second account (`Golan@` next to `golan@`), because signup, login and the Google / Apple fallback matched the address exactly. Since then `users.email` is stored trimmed and lowercased on every write (`User._canonical_email`), and every lookup by address goes through `signup_race.user_by_email`: one query on `lower(email)`, the exact spelling first, so a known and an unknown address take the same time (MEH-626). The OAuth fallback still never links by email: a different provider id is 409. Every mail goes to the stored address, never the typed one. `is_super_admin` stays exact (plus the setting's lowercased form), so an old case-variant row does not inherit the owner's protection. Old pairs still exist until they are merged; a unique `lower(email)` index follows that. Guard: `tests/test_meh4259_email_letter_case.py`.

## 17e. Password changed notice (MEH-3591)

A successful `PATCH /users/me/password` or `POST /auth/reset-password` queues one email to the account address after the commit (`services/auth_emails.py::send_password_changed_notice`): no password, no token, no name, with links to `/forgot-password` and `/contact`. A refused request (wrong current password, bad or expired token, policy failure) raises before the task is queued. Spam is bounded by the routes themselves: a reset needs a single-use token, a change needs a session and the current password (5/hour).

The group-buy join confirmation (same PR) goes only to a **verified** address: without that, join/leave in a loop on an account registered with someone else's unverified address would mail that address from our domain.

## 17f. One-time secrets are stored as hashes (03/12/2026)

Password-reset, email-verification and email-change links, owner-invite links and codes, and every
phone code go through `backend/app/services/one_time_secret.py` (staff invites, share
links, admin recovery codes and order-status links hash their own high-entropy
tokens with sha256). A long token is stored as its
sha256; a six-digit code (a phone code, or the owner-invite email code bound to the
business id) as HMAC(server secret, subject:code), because a plain
hash of a million values is reversed from a dump at once. A read of the database
or a backup therefore gives no working link or code. Each phone code dies after 5
wrong guesses (the business-phone code had no cap until then). Migration
`f2a8c4e6b9d1` hashed the stored tokens in place, so links already mailed keep
working, and retired the phone codes in flight. `tests/test_one_time_secrets.py`
lists every column named like a token or code with how it is stored; a new one
fails until it is listed. Readable on purpose: `registrations.cancel_token` and
`outreach_leads.prefill_token` (rebuilt into links later), pickup codes (shown to
both sides).

## 18. Skills supply chain (MEH-397)

Mehamakor loads 83 third-party skills via Claude Code's skill ingestion
mechanism. Each load is an opportunity for a malicious skill to read
source files, env vars, OAuth flows, or persist prompt-injection
instructions across sessions. Empirical baseline:

- Snyk ToxicSkills (Feb 2026) — 13.4% of 3,984 ClawHub skills with
  critical security issues; 76 confirmed malicious payloads
- Aguara — 31K+ skills, 485 critical findings
- Liu et al. — 26.1% with vulnerable patterns

Authorship of the 83 skills (after MEH-397):

| Source | Count | Verification |
|---|---|---|
| `pbakaus/impeccable` | 21 | named author |
| `coreyhaines31/marketingskills` | 38 | named author |
| `skills-il/localization` | 14 | **anonymous** — manual review required |
| `skills-il/security-compliance` | 9 | **anonymous** — manual review required |
| `local` (`ui-ux-pro-max`) | 1 | bypassed lock; Python scripts manually audited in MEH-397 |

### 5-layer defense

1. **Tool deny + WebFetch allowlist + subprocess bypass guard**
   (`.claude/settings.json` + PreToolUse hooks at
   `.claude/hooks/check-env-read.sh`,
   `.claude/hooks/check-webfetch-allowlist.sh`, and (MEH-422)
   `.claude/hooks/check-skill-bypass.sh`). Read on `.env` files
   blocked; WebFetch limited to 7 parent domains (github, anthropic,
   npmjs, pypi, mehamakor, vercel, railway); Bash commands matching
   subprocess-bypass patterns (`tools/clis/`, `(node|python|bash|sh)
   ...tools/`) blocked. All hooks fail-closed if `jq` missing.
2. **Allowlist registry** (`.claude/skills-allowlist.json`) — 71
   entries (post MEH-423); every skill on disk must be listed with a
   non-blocked verdict. Verdict `approved_local_unlocked` is a 30-day
   transitional slot for skills that bypassed the lock; **after
   MEH-423, no skill currently holds it** (ui-ux-pro-max was the
   prior holder and is now locked).
3. **Audit script** (`.claude/scripts/audit-skills.sh`) — scans every
   `SKILL.md` for 4 pattern classes (network / exec / secret-name /
   prompt-injection). Combination of ≥2 classes in a single file =
   critical, exit 1. Self-test fixture at
   `.claude/scripts/test/fixtures/bad-skill/SKILL.md` proves the
   detector works. **Pass 4 (MEH-420)** also recomputes every locked
   skill's content hash via `compute-skill-hash.sh` and fails on
   `[HASH-DRIFT]` (content vs lock mismatch) or `[HASH-COMPUTE]`
   (symlink injection inside skill dir). **Pass 6 (MEH-714)** measures
   each `description:` frontmatter length against Anthropic's 1024-char
   max — `[DESC-BLOAT-FAIL]` (>1024) is critical, `[DESC-BLOAT-WARN]`
   (>500) plus first-person/vague flags are info-only — curbing
   per-startup context overhead (every description loads into the system
   prompt). Since 24/12/2026 a description over 350 characters, or all of
   them together over 20,800, blocks in `skills-layout-guard.sh`.
4. **CI gate + lock enforcement** (`.github/workflows/skills-audit.yml`)
   — runs on every PR touching skills, the lock, the audit / hash /
   backfill scripts, or the workflow. Three-stage: self-test must
   exit 1 (proves detection); real audit must exit 0 (proves clean
   content + matching hashes); `backfill-skill-hashes.sh --dry-run`
   must exit 0 (catches PRs that change skill content without
   rerunning the backfill). Any failure blocks merge.
5. **Documentation** — full policy in
   [.claude/rules/skills.md](../.claude/rules/skills.md), 4-step
   add-skill protocol, 30-day SLA on transitional verdicts.

#### Hash enforcement (MEH-420)

Before MEH-420, layer 4's lock was decorative — `computedHash` values
in `skills-lock.json` did not match actual `SKILL.md` SHA256s for any
of the 74 locked skills, and no script or workflow read the field. The
"5-layer defense" was functionally 4. MEH-402 adversarial review
surfaced the gap; MEH-420 closed it.

**Hash algorithm** — `.claude/scripts/compute-skill-hash.sh`:

- All regular files in the skill dir contribute (SKILL.md, SKILL_HE.md,
  reference/, references/, scripts/, data/, top-level JSON, anything else)
- Excludes only known noise: `.git/`, `__pycache__/`, `.pytest_cache/`, `.DS_Store`, `*.pyc`; a file there that is not the cache of a `.py` source beside it fails loud (MEH-4694)
- `.agents/skills/**` is `-text` in `.gitattributes`: every platform hashes the bytes as committed (a `core.autocrlf` checkout used to change every skill hash)
- Sorted byte-order via `LC_ALL=C sort -z` for cross-platform determinism
- Per-file digest = `sha256(<relpath>\0 + content + \0)`; final = `sha256` of concatenated digests
- Symlinks inside a skill dir fail-loud — they bypass `find -type f` so
  silent acceptance would create a tampering blind spot

**Backfill** — `.claude/scripts/backfill-skill-hashes.sh`:

- Default mode rewrites `skills-lock.json` atomically (tmp + jq validate + mv)
- `--dry-run` (= `--verify`) prints `OLD -> NEW` per drifted skill;
  exit 1 if any drift, exit 0 if clean
- A skill listed in the lock but missing from disk is fatal in either
  mode (named in the error message; never silently skipped)

**Threat model coverage:** the hash detects content edits, file additions,
file renames within a skill, and symlink injection. It does not cover
file modes (rwx) or directory mtimes — those aren't part of the prompt
injection / supply-chain threat model.

### Adding a new skill

See `.claude/rules/skills.md` Layer 5 (4-step protocol). Default
verdict `review_needed`. `skills-il/*` sources require an "Anonymous
author" note in the allowlist.

### Symlink mechanism

Skill content lives **once** at `.agents/skills/<name>/SKILL.md`. The
harness reads from `.claude/skills/<name>` (a symlink mode `120000`
to `../../.agents/skills/<name>`). Editing either path mutates the
same on-disk content. After MEH-423, all 71 skills follow this
uniform pattern (the prior `ui-ux-pro-max` real-directory exception
has been migrated and locked).

#### Subprocess-bypass class (MEH-422)

Combines what was originally tracked as MEH-406 (Python network
bypass) + MEH-421 (bash shell-out). Two mechanisms route command
execution outside MEH-397's hooks:

- **Class A — Bash shell-out:** 7 SKILL.md files in
  `coreyhaines31/marketingskills` reference `node tools/clis/<x>.js`
  patterns. Mehamakor has no `tools/` directory today — dead pointer.
- **Class B — Python network at script level:**
  `audit_a11y.py` (selenium scan), `check_shabbat.py` (HebCal) — `requests.get(...)` runs
  inside a Python process the Bash hook can't observe.

**Defense (MEH-422):**

1. **`.claude/hooks/check-skill-bypass.sh`** — PreToolUse(Bash) hook.
   Pattern-matches `tools/clis/`, `tools/integrations/`,
   `tools/REGISTRY`, and `(node|python|bash|sh) ...tools/` invocations.
   Direct invocation of known-network Python scripts is allowed only
   if the skill's `allowed_network_hosts` is set to `["*"]` or specific
   hosts. Fail-closed on jq missing, malformed JSON, or empty input.
2. **Allowlist schema** — `allowed_network_hosts` and
   `allowed_shell_invocations` fields per skill. `null`/missing =
   unaudited (Pass 5 critical on match); `[]` = explicit policy
   (dead-pointer for shell, no-network for python); `["*"]` = wildcard;
   non-empty = listed.
3. **Audit Pass 5** (`audit-skills.sh`) — static lint-time
   verification. Markdown scanning is **fenced-code-block-aware** via
   state machine over ` ``` ` lines: matches in code blocks are
   governed by allowlist; matches in prose are documentation,
   informational only.

**Honest limit:** the hook layer cannot intercept `requests.get(url)`
calls inside an already-running Python process. Defense relies on
audit-time script scanning + allowlist documentation. `["*"]`
semantics accept that the URL is user-controlled — the user must
trust what they pass.

**Hook layer detects literal bypass patterns. Obfuscation via bash
evaluation (variable substitution, quote concatenation, subshell
expansion) is not detected by static pattern matching.** Examples
that evade the hook: `t""ools/clis/`, `T=tools; cd $T/clis`,
`$(printf '%s%s' too ls)/clis/`. This is defense-in-depth, not a
complete sandbox. Primary defense against obfuscated supply-chain
attacks is the audit + hash enforcement + author verification stack
(see `.claude/rules/skills.md` "Known limitations (MEH-422
obfuscation bypass)" for the full list).

---

## TRAP 9 — Shai-Hulud baseline (May 2026)

**Incident:** Mini Shai-Hulud (TeamPCP campaign, 11 May 2026) compromised
~120 npm packages across multiple scopes plus a handful of unscoped names,
dropping malicious post-install loaders (`router_init.js`,
`router_runtime.js`) and a Python payload (`transformers.pyz`) that
exfiltrated GitHub tokens to a C2 cluster (getsession.org,
git-tanstack.com, 83.142.209.194, api.masscan.cloud) and installed a
persistence daemon (`gh-token-monitor.plist` / `.service`).

**Baseline audit (MEH-572, 14 May 2026) — RESULT: CLEAN.**

**Install scripts off in CI and on Vercel (MEH-4250, December 2026).** The
attack ran as an npm `postinstall` loader. Every workflow `npm ci` and the
Vercel `installCommand` (`frontend/vercel.json`) run
`npm ci --ignore-scripts && npm run postinstall`: no dependency's lifecycle
script runs, only the repo's own. The six packages that ship one (`esbuild`,
`@swc/core`, `unrs-resolver`, `@parcel/watcher`, `core-js`, `fsevents`) work
without it. Patch doc: `docs/ci/npm-ignore-scripts.patch.md`. A new `npm ci`
in a workflow must carry the flag too.

| Surface | Check | Result |
|---|---|---|
| `frontend/package-lock.json` | 11 compromised scopes + 13 unscoped names | 0 hits |
| `backend/uv.lock` | Same name list + `transformers.pyz` filename | 0 hits |
| `frontend/package-lock.json` + `backend/uv.lock` | Malicious filenames (`router_init.js`, `router_runtime.js`, `transformers.pyz`) | 0 hits |
| `.github/workflows/` + lockfiles | C2 indicators (getsession.org, git-tanstack.com, 83.142.209.194, api.masscan.cloud) | 0 hits |
| repo-wide | `gh-token-monitor` persistence daemon | 0 hits |
| `.github/workflows/*.yml` | `pull_request_target` (write-token + untrusted-fork trigger) | 0 hits |

**Compromised scopes checked:** `@tanstack/`, `@uipath/`, `@mistralai/`,
`@squawk/`, `@tallyui/`, `@beproduct/`, `@draftlab/`, `@draftauth/`,
`@taskflow-corp/`, `@tolka/`, `@guardrails-ai/`.

**Unscoped names checked:** `safe-action`, `ts-dna`, `cross-stitch`,
`cmux-agent-mcp`, `agentwork-cli`, `git-branch-selector`, `wot-api`,
`git-git-git`, `nextmove-mcp`, `ml-toolkit-ts`, `intercom-client`,
`lightning`, `opensearch-project/opensearch`.

### Remediation shipped (MEH-572)

- **GITHUB_TOKEN scope narrowed.** `deploy.yml` gained a workflow-root
  `permissions: contents: read` block. Railway deploys use a Railway-
  scoped token, not GITHUB_TOKEN, so no job needs write scope. `e2e.yml`,
  `pr-checks.yml`, `dependency-audit.yml`, `skills-audit.yml`,
  `claude-review.yml`, `changelog.yml` were already correctly scoped at
  audit time.
- **No `pull_request_target` triggers.** Verified at audit; if a future
  PR introduces one, that PR must also pin the checkout `ref` to
  `github.event.pull_request.head.sha` and refuse to install fork
  dependencies before they're reviewed.

### Out of scope (separate follow-ups)

- **SHA-pinning third-party actions** (`actions/checkout@v6`,
  `dorny/paths-filter@v3`, etc.) — Dependabot handles upgrade cadence;
  pin-to-SHA migration tracked separately.
- **DNS-level C2 blocking** — solo-dev workstation, no enterprise proxy.
  Mitigation is the audit baseline above plus lockfile drift detection
  in `dependency-audit.yml`.

### Re-running this audit

```bash
# IOC patterns kept current with public CISA / GitHub advisory feeds.
# Re-run if any compromised-package advisory mentions a scope we use.
grep -iE '@tanstack/|@uipath/|@mistralai/|@squawk/|@tallyui/|@beproduct/|@draftlab/|@draftauth/|@taskflow-corp/|@tolka/|@guardrails-ai/' frontend/package-lock.json
grep -iE 'router_init\.js|router_runtime\.js|transformers\.pyz' frontend/package-lock.json backend/uv.lock
grep -rn 'pull_request_target' .github/workflows/
```

Any hit on the first two greps → STOP, surface the package + version,
rotate any token the affected job could touch, do not push the audit
PR. Any hit on the third → STOP, review the workflow for `ref` pinning
before merge.

---

## בדיקת אבטחה — הרץ ל-Claude Code

```
Run a security audit on the entire מהמקור codebase:

Use adversarial review:
1. FINDER: Find ALL security vulnerabilities in backend/ and frontend/
   Focus on: SQL injection, XSS, IDOR, exposed secrets, missing auth checks,
   unvalidated uploads, CORS issues, rate limiting gaps
2. ADVERSARY: Try to disprove each finding
3. REFEREE: List only confirmed real vulnerabilities

Then fix them all in order of severity (Critical → High → Medium).
Create SECURITY_REPORT.md with findings and fixes applied.
```

---

## עדכן CLAUDE.md:
```
עדכן CLAUDE.md:
## אבטחה — כללים קריטיים
- JWT_SECRET_KEY חובה מ-.env (לא hardcoded!)
- Rate limiting: slowapi — 5/min על login, 3/hour על register
- SQL: תמיד SQLAlchemy ORM — לא string formatting
- API responses: תמיד Response Schema — לא return model ישיר
- IDOR: בדוק user_id == current_user.id לפני כל עדכון/מחיקה
- File upload: בדוק MIME type + גודל + UUID שם קובץ
- CORS: רק mehamakor.co.il (לא *)
- Passwords: bcrypt בלבד
- Input: `sanitize_text` על כל textarea (בלי ספריית HTML)
- Secrets: .env בלבד, .gitignore מעודכן
```

---

## תהליך האבטחה לפני עלייה לאוויר — 3 שלבים (Silviu Method)

### Step 1 — Security Review

שלחי ל-Claude Code:
```
Run a full security review of the entire מהמקור codebase.

Check every file in backend/ and frontend/ for:
- Hardcoded secrets or API keys
- SQL injection vulnerabilities (f-strings in queries)
- Missing authentication checks on endpoints
- IDOR vulnerabilities (no ownership check before delete/edit)
- XSS — unsanitized user input rendered in HTML
- Insecure file uploads (no MIME type check)
- CORS misconfiguration (allow_origins=["*"])
- Rate limiting missing on auth endpoints
- Sensitive data exposed in API responses
- Weak JWT configuration

Output a file called SECURITY_REPORT.md with:
- 🔴 Critical vulnerabilities (fix before deploy)
- 🟠 High (fix this week)
- 🟡 Medium (fix this month)
- ✅ Already secure
```

### Step 2 — Fix Issues

```
Read SECURITY_REPORT.md.
Fix ALL critical and high vulnerabilities now.
Fix medium vulnerabilities where possible.
Mark each fix with a comment: # SECURITY FIX: [description]
```

### Step 3 — Re-run Review

```
Re-run the security review from Step 1.
Compare to SECURITY_REPORT.md.
Confirm every 🔴 and 🟠 issue is now marked ✅.
If anything is still open — fix it before we continue.
Update SECURITY_REPORT.md with final status.
```

**כלל: אל תעלי לדומיין לפני שכל ה-🔴 הפכו ל-✅**

---

## ✅ 18. Anti-enumeration on registration (MEH-328) — SHIPPED

**Status:** shipped via PR #696, 2026-05-16. Chunks A → B → fix → C → early-D → D-prime → F across 6 commits on `feature/meh-328-register-anti-enum`.

**OWASP source:** [Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) — "Authentication Responses" + "Account creation".

### Threat model

Pre-MEH-328, three surfaces let an attacker enumerate registered emails:

1. `POST /auth/register` returned `400 "האימייל כבר קיים במערכת"` on duplicate email (200 + JWT on new). Status + body diverged.
2. `POST /auth/register/producer` returned `409 "האימייל כבר קיים במערכת. אם כבר נרשמת כצרכנית, התחברי לחשבון שלך."` on duplicate (200 + JWT on new). Same divergence + email-explicit copy.
3. `GET /auth/email-exists?email=...` returned `{exists: bool}` at 30/min/IP — a dedicated oracle.

Combined, a credential-stuffing list filtered to "emails actually at Mehamakor" before login attempts → higher hit rate, slower lockout detection. Also a timing leak: the existing-email branch returned ~1ms (DB read only); the new-email branch ran HIBP + bcrypt for ~100ms.

### Pattern applied

- **Both register endpoints (non-upgrade path) return identical 200 ack** regardless of branch:
  - `RegisterAck = {"detail": "אם המייל פנוי, שלחנו אליו הודעת אימות. כדאי לבדוק את תיבת הדואר."}`
  - Status code, body bytes, and `Set-Cookie` headers identical across new-email / password-collision / **google**-collision / **apple**-collision (pinned by `test_register_three_branches_have_identical_response_bytes` + producer sibling test). **Quad, not triple, since MEH-1624** — the apple branch (`auth.py:338`, and `auth_register_producer.py:643` on the producer endpoint since MEH-3293) was absent from the set, so a divergence unique to Apple would have shipped green. The two test *names* still say `three_branches`: MEH-1624 was a tests-only PR and renaming was left out of it. Read them as the byte-identity tests, not as a branch count.
- **Timing equalised by reorder** (option (iii) from the Phase 0 plan): `validate_password` (HIBP) and `hash_password` (bcrypt) run **before** the existence check on both branches. The discarded hash on the collision branch is the equaliser. End-to-end timing delta post-bcrypt is ~5–30 ms vs ~100 ms of equalised work — acceptable per MEH-191 reference pattern.
- **Server-side out-of-band notification:** the collision branches dispatch `send_duplicate_attempt_email(to, name, provider)` to the legitimate owner. Two body variants — `provider="password"` ("את כבר רשומה אצלנו עם סיסמה") or `provider="google"/"apple"` ("את כבר רשומה אצלנו דרך {Google|Apple}"). Both subject lines identical (`"ניסיון רישום במהמקור — את כבר רשומה"`) so a 3rd party scanning Subject headers cannot distinguish provider.
- **`/auth/email-exists` deleted entirely.** No 30/min oracle. Frontend caller in `register/producer/page.js` removed.
- **`POST /producer-identity-check` (MEH-3884) is a phone → "a page exists" lookup, accepted on purpose.** The sign-up form warns a staff member or co-owner that her business already has a page (Farmerim, 26/11). What an anonymous caller learns per phone: that a business (any status) carries that number as its main or second phone, and the masked login email of its oldest account (`o***@domain`; a 1–2 letter local part is hidden whole). Limits that keep it from being the oracle this section removed: no email is read from the body (a signed-in caller is checked on her OWN email and phone, and only once each is verified, since anyone can sign up unverified); an owner's account phone (never published) is never matched here, signed in or not (the admin email still compares it, server side; /security-review 26/11); 10/min + 60/hour per IP; no name, id or status in the answer. The exposure that remains — the domain of the login email, for a non-public page — was accepted by Sapir with the copy (MEH-3883). Pinned by `tests/test_meh3884_business_identity.py`.
- **`POST /producer-access-request` (MEH-4096) lets an anonymous caller email a business owner, on purpose and narrowly.** It emails only the owner of the page the warning above already named for that phone, or, when that page has no account (MEH-4590), the admin: that email says the match does not prove who asked, has no reply address and holds no claim link (the page is found again server side, `business_identity.signup_match`; no business id is accepted, so it cannot be aimed elsewhere). The email carries the requester's name and typed address (flattened to one line) and grants nothing: the owner adds her through the staff invite, and she accepts from an account with that address. Limits: 3/hour + 10/day per IP; per business 3 a day and the same address once in 7 days; the answer is `{sent}` only, never the owner's address: `true` for a send, a repeat inside the week and the owner's own address alike, and on a day whose cap is full `false` for every address alike (the cap is checked first, so the answer never tells who asked before; rule-5a review 01/12). The name must be letters (no `:`, `/`, `.`, `@`, digits), because the HTML email turns a URL into a link. A signed-in caller's verified email replaces the typed one. Residual, accepted: someone can put another person's address in the email (it says "הבקשה נשלחה בשם … מהמייל …", a claim, not a verified fact), and one person with three invented addresses can use up a business's 3 for the day, so a real staff member that day sees "הבקשה לא נשלחה" and can still "כתבו לנו". Pinned by `tests/test_meh4096_request_access.py`.
- **`POST /producers/{id}/ownership-request` (MEH-4590) lets anyone on a live, ownerless page ask for the shop.** It writes only to the admin, never to the business, and grants nothing. Unlike the route above it does name a business, so it answers 404 for one that is not public, and sends nothing when the page has an owner by now or no saved phone/email. The email shows the saved contact and says to ask there first; the hand-over link of a live page is a bearer link (`routers/producer_owner_invite.py`), so it goes only to that contact, and a saved phone or email is not changed on the word of a visitor who then asks for the shop. The reply is `{sent}` only. Same human check, IP limits and per-business cap as above. **Accepted disclosure (Sapir, 31/12/2026, by choosing the link):** the page and its API answer (`can_request_ownership`) show that no account owns this business; never on a list.
- **`services/access_request.py start_handover` (MEH-4590) lets the holder of a shop's SAVED phone or email take the shop with no person in between.** On a test shop only (`handover_enabled`), by Sapir's decision of 31/12/2026. A code goes to the saved phone (10 minutes, 5 tries, 3 a day per business) or a single-use link to the saved email; nothing typed is ever a destination, and the answer never says which contact it was. A right code answers with an owner invite, whose own page still asks for an email code, the terms and the declarations. A press never replaces a live invite; only a right code does. A person decides when the phone is a landline, the contact is on two businesses, the shop was handed over before, or the day's codes ran out. The admin gets an email after every such hand-over, with the way to undo it. Mail caused by a test shop never leaves (MEH-2952), so in the trial that email and the link by email are proved by tests only. **Remaining risk:** someone who persuades the business to read the code out.
- **Account deletion needs proof, not just a session (MEH-3248).** `POST /auth/me/delete` (5/hour) requires the current password; an account without one sends a fresh Google/Apple `id_token` whose `sub` is this account's linked id and whose `iat` is ≤5 min old (`services/account_guards.verify_deletion_credentials`). A provider token never stands in for a password. Admins and the super-admin are refused (403) before any credential check, on the self door and on `DELETE /admin/users/{id}` (`assert_deletable`). The bodyless `DELETE /auth/me` is gone (405).
- **No auto-login on register.** `lib/auth-context.js::register()` returns the ack to the caller; no `localStorage.setItem("token")`, no `/auth/me` chain. Users verify via the email link. Since MEH-3087 a valid link also signs in **the browser that registered**: every register reply (all branches, same shape) sets an HttpOnly `signup_marker` cookie = HMAC(secret, verify token); `POST /auth/verify-email` returns an access token and sets the refresh + fingerprint cookies only when that cookie matches the link, the user is not blocked and the browser carries no session. Any other holder of the link is verified and logs in with a password — so registering another person's email with your own password never leaves you inside the account they are signed in to. The register response still carries no token and no session cookie. Password login at `/auth/login` works before verification too. Frontend success screens show a unified inbox-check UI (its wording never says whether the address already has an account) on both `/register` and `/register/producer` non-upgrade.
- **Upgrade path preserved** (authenticated user adding producer to existing account): still returns `ProducerRegistrationResponse {access_token, whatsapp_sent}`, still stores token, still renders the existing dashboard CTA on step 3. No enumeration vector — caller already proved control of the email via JWT.

### Files changed

Backend:
- `backend/app/routers/auth.py` — `/register` rewritten (Chunk A); `/register/producer` non-upgrade rewritten + side-effect-symmetry (Chunk B); `/email-exists` handler deleted (Chunk C); `EmailStr` import removed.
- `backend/app/schemas/schemas.py` — new `RegisterAck` model; `RegisterResponse` later deleted by MEH-625 (zero runtime callers post-MEH-328).
- `backend/app/services/auth_emails.py` — new `send_duplicate_attempt_email(email, name, provider)` helper with Hebrew נקבה copy.

Frontend:
- `frontend/lib/auth-context.js` — `register()` simplified; no token, no `/auth/me` chain.
- `frontend/app/[locale]/register/page.js` — inbox-check unified success screen; `emailExistsError` lifecycle removed.
- `frontend/app/[locale]/register/producer/page.js` — `emailExistsWarning` (Chunk C/early-D) + `emailExistsSubmitError` (Chunk D) lifecycles removed; `didUpgrade` branch signal; step 3 split into upgrade vs non-upgrade renders; `handleEmailBlur` deleted with the deleted endpoint.

Tests:
- `tests/test_api.py` — flipped duplicate-email asserts; new identical-bytes tests for both endpoints; collision-side-effect-symmetry test; `/email-exists` 404 regression guard; `test_get_me_after_registration` rewired off the deleted token surface.
- `tests/test_auth.py`, `tests/test_auth_email_notify.py`, `tests/test_producer_license.py`, `tests/test_whatsapp_notify.py` — collateral updates to match the new ack contract (whatsapp_sent assertions moved to upgrade path).
- `frontend/e2e/flows/11-password-policy.spec.ts` — success-text regex updated to match the new headline.

### Tests

- **Identical-response-bytes invariant** asserted across all **4** non-upgrade branches — new / password-collision / google-collision / apple-collision — for both `/register` (`test_register_three_branches_have_identical_response_bytes`, `tests/test_api.py:156`) and `/register/producer` (`test_register_producer_three_branches_identical_response_bytes`, `tests/test_api.py:415`). MEH-1624 widened both from 3 to 4 and left the `three_branches` names in place (tests-only PR); the producer test also rotates the source IP per branch, because the endpoint's 3/hour per-IP cap (`auth.py:378`) put the original triple exactly on the ceiling and a 4th request would have returned 429 instead of a comparable body.
- **Upgrade path regression** covered by pre-existing `test_logged_in_user_can_upgrade_to_producer` + `test_upgrade_twice_returns_409` — both kept passing post-refactor.
- **`/email-exists` deletion** pinned by `test_email_exists_endpoint_removed` (404 regression guard).
- **Cookie/token absence on non-upgrade** asserted by `test_register_no_longer_returns_access_token`, `test_register_no_longer_sets_fingerprint_cookie`, and the producer-sibling test.
- **Collision side-effect symmetry** asserted by `test_register_producer_collision_creates_no_producer_row` — no `Producer` / `ProducerCategory` / `DeliveryArea` row created on collision.

### Follow-up items (post-MEH-328)

Filed as separate Linear tickets:

1. ~~**Per-email rate-limit key on `/register` + `/register/producer`** — `backend/app/routers/auth.py:249, 352` use only the per-IP `@limiter.limit(...)`. The MEH-191 `/forgot-password` reference uses an additional `key_func=email_from_body` dual-key. Without it, a botnet rotating IPs can still spray one victim email with 10 attempts per IP per hour. `email_from_body` is already imported (`auth.py:65`). Estimated 30 min.~~ **DONE (MEH-624, PR #723).**
2. ~~**`RegisterResponse` Pydantic class deletion** — `backend/app/schemas/schemas.py:135-138`. No runtime callers post-MEH-328 (grep verified). Deferred per Chunk A spec ("do NOT delete in this chunk"). Estimated 10 min cleanup.~~ **DONE (MEH-625, PR #721).**
3. **`/login` timing equalisation** — `backend/app/routers/auth.py:818-830`. Wrong-password runs `verify_password` (bcrypt); wrong-email skips it. Same threat model as MEH-328 on a sibling endpoint; same fix shape (bcrypt against a fixed sentinel hash on the no-user branch). Out of scope for MEH-328 per Phase 0 plan.

### Deploy order

Backend first, frontend within 5 minutes. The `/auth/register` response shape change (`Token + email_sent` → `RegisterAck`) is breaking for cached frontend bundles that expect a token. Vercel + Railway deploy windows are ~2 min each; brief overlap acceptable pre-launch.

## ✅ 19. Delivery-waitlist host confirmation — signed-link posture (MEH-2673) — SHIPPED 05/11/2026

The "אשמח לארח נקודת מסירה" box on the city waitlist is a **double opt-in**: the row stays `wants_to_host=false` until the address itself clicks the link mailed to it (`POST /delivery-waitlist/host-confirm`), so nobody can hand a stranger's email to a business. `host_confirmed_at` is the consent record.

- **Token:** stateless, signed with the app secret, `sub` = entry id, `scope = delivery_waitlist_host_confirm` — a different scope from the unsubscribe link, so neither link can do the other's job. **`exp` = 7 days**, checked in `services/delivery_waitlist._decode` (unsubscribe tokens still never expire). A non-numeric `exp` is "invalid", not "expired".
- **Mail volume (anti-flood):** at most one confirmation mail per **entry** per 24 h and `HOST_CONFIRM_ADDRESS_CAP = 3` per **address** per 24 h across every business and city, serialised per address with `pg_advisory_xact_lock(hashtext(email))` (index `ix_delivery_waitlist_email_host_sent`). The form is told the truth (`sent | already_sent | limit_reached | confirmed`), never "check your inbox" for a mail that did not go.
- **Expired link resends itself:** an unauthenticated `POST` holding an **expired but validly signed** token gets `410 {detail, resent}` and, under the same cooldown/cap, a fresh link to the address on file. It confirms nothing. Bounded by the signature (only the link holder), the per-entry/per-address caps and the route's `10/min` per-IP limit. An expired link on an already-confirmed entry is the idempotent `200`.
- **Accepted disclosure:** a repeat signup with the box ticked tells an anonymous caller `confirmed` / `already_sent` / `limit_reached` for that (business, city, email) — the same class as `exists` since MEH-2618. Relabeling `confirmed` would lie to the address's real owner; the honest tightening, if ever wanted, is `null`, not `already_sent`. Cost of probing: the attacker needs email + business + city and learns a fact that business already sees.
- **Accepted limits of the cap:** a third party who knows an address can burn its 3/day with other business/city combos (the real request waits a day — delay, not exposure), and the route's `10/min` per-IP limit, with 30 an hour for one visitor over all businesses, is the backstop. Every spelling of one inbox (`+tag`, Gmail dots) also shares one daily budget (`rate_limit.within_mailbox_budget`, MEH-4900). The `resent` flag on 410 reveals whether a mail went in the last 24 h to the link holder — an oracle only to someone already holding a signed link for that entry.
- **Reach:** the owner reads confirmed hosts only for their own business (`GET /producers/me/analytics → pickup_hosts`, scoped to `require_producer`'s `pid`, capped at 50, newest confirmation first).

## 20. Least privilege in the database — the app cannot change the schema (MEH-3307) — code shipped, switch-over per environment

The backend can run as `app_runtime`, a role that reads and writes rows and nothing else; the migrations keep the schema owner through `MIGRATION_DATABASE_URL` (`app/database.py::migration_database_url`, used by `alembic/env.py` and `backend/scripts/migrate_on_boot.py`). A SQL injection, or a stolen app credential, can then change data but cannot make a persistent schema change: no table, column, index, view or function created, altered or dropped (a session's `TEMP` table, which PUBLIC keeps, is the one exception and dies with the session). Runbook and order: [DEPLOYMENT.md §1.3](./DEPLOYMENT.md). The SQL lives in `backend/scripts/app_runtime_role.py`; `tests/test_meh3307_app_runtime_role.py` runs it on a database at head and proves the writes work, `SET ROLE mcp_reader` works, and CREATE / ALTER / DROP / TRUNCATE / CREATE INDEX / VIEW / FUNCTION / COMMENT are refused.

- **Until the variables change, nothing changes:** with `MIGRATION_DATABASE_URL` unset the app and the migrations share the owner URL, as before.
- **Accepted:** `app_runtime` can still `DELETE` every row of a table it can write; that is the backups' job (daily `pg_dump` to R2, DEPLOYMENT.md), not the role's. `TRUNCATE` is refused.

---

## 21. On-site product orders — guest surface (MEH-3263) — dark behind `PRODUCT_ORDERS_ENABLED`

Stage 2b of on-site ordering adds the first routes where a **guest** writes data that a business acts on. Every route answers 404 while the flag is off.

- **Unauthenticated code sender:** `POST /product-orders/phone-code` messages a phone through WhatsApp. Bounds: only for a business that takes orders now; 5/hour per IP; 3 codes an hour and 8 a day per phone, and 500 a day site-wide, both counted in `product_order_phone_codes` (not in memory). At the site-wide ceiling the route answers 503 and logs an error: it fails closed. **Accepted cost:** an attacker with several IPs can spend the ceiling and close ordering for the day, and can spend a victim phone's codes, 8 a day at most, so that phone waits until the next day (MEH-4900: fewer unwanted messages were worth more). Delay, not exposure. The route does not say whether a phone is blocked for no-shows.
- **Robot check before a code is sent (MEH-4467, 23/12/2026):** with `TURNSTILE_SECRET_KEY` set, the route asks Cloudflare Turnstile about the token in `X-Human-Check` before anything is written or sent (`services/human_check.py`); a missing, used or foreign token is a 403. The same check guards the contact form, the newsletter and business suggestions. It also guards `/auth/register`, `/auth/register/producer` (new accounts only; a signed-in upgrade is not asked) and `/auth/forgot-password`, where it runs before the account lookup so a refusal reveals nothing. Since the third part of MEH-4467 every write anyone may call either runs the check or says in `docs/route-access-public.tsv` why it needs none: event and workshop sign-ups, delivery waitlist, category requests, reports, sample-page photos, the menu and site readers before sign-up, the duplicate check and the access request, the pricing reader and the chat. It runs before the database and before the AI budget, so a robot cannot use up the daily share (`tests/test_meh4467_check_runs_first.py`). `/experiences/validate` was closed to signed-in users instead: only the dashboard and the admin call it. It fails **open** when our server cannot reach Cloudflare or our key is wrong (logged), so the limits above stay the floor. It is **closed** when the visitor's browser cannot reach Cloudflare (a blocker, a Cloudflare outage on their side): no token is a 403 that says what to try, because letting a missing token through would let every robot through. On this route it runs before the first query. Which open routes have it, and why the others do not, is the third column of `docs/route-access-public.tsv`, held by `tests/test_meh4454_route_access_map.py`. **Order:** CSP, then the site key, then the secret; off: the secret first.
- **When the robot check starts (Sapir, 31/12/2026):** when a person touches a field, as Shopify does
  ([shopify.dev](https://shopify.dev/docs/storefronts/themes/trust-security/captcha)), so the token is
  usually ready at the send. Not at page load, though Cloudflare advises to start as early as possible:
  whoever only reads would be checked too, and `/privacy` says it happens on an action. `human_check_wait`
  in PostHog measures what real sends wait; above 2–3 s at the 75th percentile, start it on opening the
  form pages and the chat, and put the changed `/privacy` sentence to Sapir first. A field added inside
  a form that starts the check needs nothing; a new form calls `startHumanCheck` (`HumanCheck.test.js`
  fails without it).
- **The code:** six digits, 10 minutes, newest only, single use. Stored as `HMAC-SHA256(server secret, phone:code)`. A wrong try is committed before the 422, so five wrong tries end the code even when every request fails.
- **No code for the account's own verified phone (MEH-3680):** a logged-in buyer (Bearer token, the full `get_current_user` checks) whose `phone_verified` is true and whose account phone equals the order phone in canonical form orders without a code. A phone change through `PATCH /users/me` clears `phone_verified_at`, so an old verification never covers a new number. The codeless path keeps the old bound: from the 4th order to one phone within an hour a code is asked again (`_codeless_orders_left`), so an order-then-cancel loop is bounded as it was by the 3 codes an hour. **Accepted risk:** a verification has no maximum age and `users.phone` is not unique, so the former holder of a recycled number keeps a codeless path to it until she changes her phone. The new holder would get the order's WhatsApp messages and could be blocked by two no-shows. Same exposure as any account with a stale verified phone; a maximum age on `phone_verified_at` is the fix if this shows up.
- **No code for a guest whose device proved the phone (MEH-3684):** when a guest's order or custom request spends a WhatsApp code, the answer sets the cookie `__Secure-order_phone`: the id of the spent `product_order_phone_codes` row, signed in its own scope by `services/email_link_token.py`, `HttpOnly; Secure; SameSite=Lax; Path=/api/product-orders`, host-only, 30 days. It holds no phone and no name. The next guest order **to the same phone** with that cookie needs no code (`backend/app/services/product_order_device.py`). The row is the proof, so the server decides every time: the phone matches, the code was spent less than 30 days ago (a codeless order renews nothing), no no-show on the phone and no "הסר" from it since the code, and the same bound as every codeless order (from the 4th order to the phone within an hour, with or without a code). Deleting an account ends the proof on every device: the code rows of its verified phone and of the phones on its orders are deleted. A number that was only typed on the account, never proved, also loses its proof, because the deletion erases its WhatsApp messages and an erased "הסר" would bring the device back; its rows stay and still count towards the 3 codes an hour, so deleting accounts buys no extra codes to someone else's phone. The limits by phone (3 open orders, 2 no-shows) run unchanged. A signed-in buyer, the AI app and the weekly repeat never use it. `POST /product-orders/phone-known` answers only from the caller's own cookie, so it is no oracle for other phones; the phone travels in the body, and the site never fills the number in from the cookie. **Accepted risk:** on a shared browser, someone who knows the number can order in its owner's name for up to 30 days; the owner of the phone gets the order's WhatsApp messages and can cancel. A `JWT_SECRET_KEY` rotation ends every such cookie. **Accepted risk, recycled number:** a guest order's phone proof may now be up to 30 days old, so in that window an order can be placed to a number its owner has since given up, and its new holder would see it (MEH-4070 below).
- **An order code verifies the account phone (09/12/2026):** an order or custom request accepted with a WhatsApp code proves the number exactly as `/users/me/verify-phone/confirm` does (a six-digit code to that number, single use, 5 tries), so a logged-in buyer's account keeps it verified (`user_phone_verify.keep_proved_phone`). Only an empty account phone or the same unverified number is written; a different number is never replaced, and WhatsApp alert consent is not set. Since 30/12/2026 the code sent to a business's number (dashboard, or claiming by a `/v/` code) does the same for the one account that typed it, never for a partner of that business. The reverse holds too (Sapir's card, 30/12/2026): when the owner's own account already carries the same number verified, `POST /producers/me/verify-phone` marks the business verified and sends no code, and `/producer-claim` with a `/v/` code asks for none (`user_phone_verify.account_phone_verified`; only the caller's own account counts, never a partner's). **Accepted risk:** as for the codeless order above, an account verification has no maximum age, so the former holder of a recycled number could still claim a draft that carries it, with a live `/v/` link in hand, until another account proves that number. **One number, one account (Sapir's card, 30/12/2026):** the last account that typed a code for a number holds it; the mark of any other account with the same number ends in the same transaction, under a lock per number (`_take_from_others`). Its stored number, its WhatsApp consent and its business's own mark stay. A guest's code takes nothing: there is no account to hold the number. A wrong code takes nothing. An account that carries another number keeps its own, and still ends the older mark. An order that repeats every week goes on without a code, as before. The mark is written only while the account still holds the number that was proved, and a changed number always clears it, also when both land at the same moment (`_write_proof`, `on_phone_changed`). Every such proof is listed in `docs/proofs-kept.tsv`, held by `tests/test_proof_kept_on_account.py`.
- **Guest status token:** `base64url(HMAC(server secret, "product-order-status:" + idempotency key))`; only its sha256 is stored. It travels in the POST **body**, never in a URL. The buyer view masks the phone, omits the street address, shows the pickup code only while it can be used, sends `Cache-Control: no-store`, and stops answering 30 days after the order closed.
- **A verified account phone is a second key to a guest order (MEH-4070):** a signed-in buyer whose account phone is verified (a WhatsApp code to it) sees guest orders placed to that phone, through `backend/app/services/product_order_buyer_scope.py`, and can cancel or accept a change on them. Two limits close the obvious holes: an order another account placed is never matched, and only guest orders placed **before** her verification match, because a verification stamp never expires and the number may since have passed to someone else. **Accepted risk:** a new holder of a recycled number who verifies it sees the previous holder's guest orders on that number that are still within 30 days of closing (name, items, note, and the pickup code while confirmed/ready; never the street address or the full phone). Israeli carriers hold a released number for months before reissuing it, which is longer than that window in almost every case.
- **The 30-day window after close binds the token and the phone match, not the account (MEH-4122):** an order whose `user_id` is the signed-in buyer is listed and readable by id for good (`visible_after_close`), like any shop's order history. A token is a link that may have been forwarded and a phone number may change hands, so a token read and a phone-matched guest order keep `BUYER_VIEW_AFTER_CLOSE`. A request carrying a token is judged by the token even when signed in.
- **10-minute replay window:** a repeat of `POST /product-orders` with the same idempotency key, phone and business within 10 minutes returns the same order and token **without a new code** (a lost answer must not cost the buyer her order). For those 10 minutes the key is a credential. It is a client-made UUID that appears in no response, view or log. Since MEH-4467 the buyer's own browser keeps it (localStorage `meh_send_*`, `lib/send-once.js`) until the server answers, at most a day, and sign-out removes it. **The frontend must never put it in a URL or an analytics event.**
- **What a business may do alone:** confirm at or below the total the buyer saw, and only before the slot starts. Anything else needs the buyer's acceptance. Two no-shows in 90 days that the business's own account marked block a phone (a mark by its order staff closes the order and does not count, MEH-4467), so a no-show can be reported only after the slot of an order that was confirmed in time.
- **Ownership:** a business reaches only its own orders (404 otherwise); there is no admin path yet (stage 6).

### One owner link, one page (MEH-4821, Sapir 01/01/2027)

- **What changed:** the `/auth/owner-invite/*` accept routes also take the `/c/` link of a draft (`services/owner_link.py`). Before, such a link needed an account with a verified email that signed in; now it needs a code sent to an address the holder names, as an owner invite always did. Both prove a mailbox, and neither proves that the mailbox is the business's: a `/c/` link is a bearer link, as before.
- **What limits it:** the link is the one the admin sent, 14 days, expired by a new mint and a detach, and dead on a page that left the draft without recorded consent. The accept re-reads the link under the producer row lock, clears `claim_link_sent_at`, and the page stays a draft until the admin approves it. A new mint also clears the email code an earlier link asked for.
- **One link at a time:** an owner invite the admin creates or resends expires the page's `/c/` link (`revoke_share_codes`), so a link that reached a wrong number cannot take the published page. An invite the site mints by itself (`access_request`) leaves it, so a visitor's press never kills a link its owner holds; a later resend then drops the address on the row, which the `/c/` holder may have typed.
- **What it refuses:** a `/v/` preview code, on every one of these routes; it still claims only through `POST /producer-claim` with a WhatsApp code.
- **No oracle:** every dead link of either kind gets one 404 with the same body. `POST /auth/owner-invite/open` takes the token in the body, because a `/c/` code in an address would reach access logs; the older `GET /auth/owner-invite/{token}` opens invites only. On a draft it never returns the address an earlier visitor typed.
- Tests: `tests/test_meh4821_one_owner_link.py`.

### Owner invite on an existing account: a fresh Google sign-in replaces the email code (MEH-3675)

- **What the code proves:** on `POST /auth/owner-invite/accept-existing` the emailed code shows that whoever is at the screen can reach the account right now. An old session alone never accepts.
- **The Google path:** the body may carry `google_id_token` instead of `code`. It counts only when `verify_google_token` passes (signature, `aud`, `iss`, `exp`; None when Google sign-in is unconfigured), `email_verified is True`, `sub` equals the account's linked `google_id` (never the email, same rule as `/auth/google`), and `iat` is at most 5 minutes old (30 s future skew). Any missing or odd claim fails closed with the same 422 as a missing code (`backend/app/services/owner_invite_google.py`).
- **Precedent:** OIDC `max_age` / `auth_time` re-authentication, GitHub sudo mode.
- **What it does not change:** admin and has-business refusals come first; a refused token spends none of the code's attempts and does not consume a live code; the `token_version` bump on accept is unchanged. The lock order is user, then producer (MEH-4821), the same as `POST /producer-claim` and detach-owner.
- **Client side:** the credential lives only in page state, dropped on sign-out or an account change (`useFreshGoogleCredential.js`); never stored or logged.
- Tests: `tests/test_meh3675_owner_invite_google_fresh.py`, `frontend/__tests__/OwnerInviteExistingGoogle.test.jsx`.

## 22. Backend error reports carry no request bodies (07/12/2026)

`init_sentry()` (`backend/app/sentry.py`) sets `max_request_body_size="never"`
and `include_local_variables=False` (a stack frame's local variables hold the
parsed body as well).
Until then the FastAPI integration copied every JSON body up to 10 KB (search
text, form fields, MCP tool arguments) into each error event sent to Sentry.
Debugging needs the error, the route and the stack, not what the visitor typed,
so the body stays out (data minimisation; Sapir 07/12: do what large companies
do). Headers and URLs still go through the scrubbers above. Test:
`tests/test_sentry_no_request_bodies.py` runs the real `init_sentry()`, raises
in a route that got a JSON body, and reads the event: before the change it held
the body, after it holds none.
