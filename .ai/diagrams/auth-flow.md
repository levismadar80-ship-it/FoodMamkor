# מהמקור — Auth flow

> Mermaid diagrams for the auth surface: consumer/producer registration,
> login, Google OAuth, Apple OAuth, JWT lifecycle, and role-gated
> dependencies. Designed to be loaded into every Claude Code session via
> `--append-system-prompt "$(cat .ai/diagrams/*.md)"` so I start with
> architecture context without needing to re-read files.
>
> **Ground truth:** `backend/app/routers/auth.py` + `backend/app/routers/auth_register_producer.py` (business registration, MEH-3293) + `backend/app/auth.py`
> (see `docs/DATA.md` endpoints table). If the diagrams drift from the
> code, the code wins — update the diagram.

## 1. Registration — three paths, three endpoints

```mermaid
flowchart TD
    Start([New user lands on /register]) --> Choice{Consumer or<br/>business owner?}

    Choice -->|Consumer — default| ConsumerForm[/register page.js]
    ConsumerForm --> CP[POST /auth/register]
    CP --> CreateConsumer[Create User<br/>role=consumer]
    CreateConsumer --> IssueJWTc[create_access_token user.id]
    IssueJWTc --> ReturnTokenC[Return Token<br/>access_token 15min +<br/>HttpOnly refresh cookie 14d]

    Choice -->|Business owner — multi-step| ProducerForm[/register/producer page.js<br/>4 steps: account → business → delivery → consents]
    ProducerForm --> PP[POST /auth/register/producer]
    PP --> TxBegin[DB transaction]
    TxBegin --> CreateProducer[Create Producer<br/>status=draft<br/>MEH-2100: NOT in the admin queue yet]
    CreateProducer --> CreateUser[Create User<br/>role=producer<br/>producer_id=new producer.id]
    CreateUser --> LinkCats[Link producer_categories + delivery_areas]
    LinkCats --> TxEnd[Commit tx]
    TxEnd --> NotifyAdmin[Optional: admin email via Resend<br/>WhatsApp only as template admin_business_pending_v1<br/>fail-open on missing config]
    NotifyAdmin --> IssueJWTp[create_access_token user.id]
    ReturnTokenP -.->|owner completes profile,<br/>then presses שליחה לבדיקה| SubmitReview[POST /producers/me/submit-for-review<br/>MEH-2100: draft-only, server-side gate<br/>image + product + category + location + phone_verified]
    SubmitReview -->|gate passes| Pending[status=pending<br/>submitted_for_review_at stamped<br/>3-business-day SLA starts HERE]
    SubmitReview -->|gate fails| Gate422[422 code=submit_gate_incomplete<br/>params.missing = the codes]
    IssueJWTp --> ReturnTokenP[Return Token<br/>access_token 15min +<br/>HttpOnly refresh cookie 14d]

    Choice -->|OAuth one-click| OAuthChoice{Google or Apple?}
    OAuthChoice -->|Google| GoogleCode[our button → Google popup → one-time code<br/>POST /auth/google/code swaps it at oauth2.googleapis.com/token<br/>GOOGLE_CLIENT_SECRET · returns the verified id_token · MEH-3690]
    GoogleCode --> GoogleFlow[POST /auth/google<br/>body: id_token + terms_accepted?<br/>MEH-2080: true from /register → stamp terms]
    OAuthChoice -->|Apple| AppleFlow[POST /auth/apple<br/>body: identity_token + terms_accepted?<br/>required for App Store]
    GoogleFlow --> VerifyG[google-auth:<br/>verify id_token against<br/>GOOGLE_CLIENT_ID]
    AppleFlow --> VerifyA[PyJWT:<br/>verify identity_token against<br/>Apple public keys + APPLE_CLIENT_ID]
    VerifyG --> UpsertG[Upsert User by google_id<br/>role=consumer<br/>MEH-3104: email match with a different provider id → 409]
    VerifyA --> UpsertA[Upsert User by apple_id<br/>role=consumer]
    UpsertG --> IssueJWTo[create_access_token user.id]
    UpsertA --> IssueJWTo
    IssueJWTo --> ReturnTokenO[Return Token<br/>access_token 15min +<br/>HttpOnly refresh cookie 14d]

    ReturnTokenC --> Client[Frontend stores JWT<br/>in auth-context]
    ReturnTokenP --> Client
    ReturnTokenO --> Client

    Client -.->|MEH-2322: arrived via an owner-claim link<br/>/claim/&lt;token&gt;, signed in with ANY path above| Claim[POST /producer-claim<br/>body: token + declaration + terms<br/>token scope=producer_claim, 14d, exp essential<br/>MEH-4370: or a short /v/ draft_preview code, ownerless draft only,<br/>plus phone_code from POST /producer-claim/phone-code (WhatsApp to the draft phone)]
    Claim -->|MEH-4106: unverified email → 403 email_unverified<br/>only the newest /c/ code is live; detach expires codes| ClaimLock[Producer row FOR UPDATE<br/>must be status=draft AND ownerless<br/>else 409; admin 403; already-owner 409]
    ClaimLock --> ClaimLink[User role=producer,<br/>producer_id=draft.id<br/>stamp declared_at + terms_accepted_at]
    ClaimLink -.->|same path as a self-registered draft| SubmitReview
```

## 2. Login — single endpoint, rate-limited

```mermaid
sequenceDiagram
    actor U as User
    participant FE as "Frontend (app/login/page.js)"
    participant BE as "Backend (POST /auth/login)"
    participant DB as PostgreSQL

    U->>FE: email + password
    FE->>BE: POST /auth/login<br/>{email, password}
    Note over BE: slowapi: 5/minute per IP
    BE->>DB: SELECT User WHERE lower(email)=lower(?) (exact first, Refs MEH-4259)
    alt User not found
        BE-->>FE: 401 Invalid credentials
    else is_blocked=true
        BE-->>FE: 403 Account blocked
    else password mismatch
        BE-->>FE: 401 Invalid credentials
    else all good
        BE->>BE: create_access_token(user.id, fp_hash)<br/>HS256, 15min exp, userFingerprint claim (MEH-327)
        BE-->>FE: {access_token, token_type: "bearer"}<br/>+ Set-Cookie: __Secure-Refresh (14d, HttpOnly)<br/>+ Set-Cookie: __Secure-Fgp (14d, HttpOnly, MEH-327)
        FE->>FE: store in auth-context<br/>+ localStorage
    end
```

### 2b. Admin with a passkey — the second step (MEH-3305)

```mermaid
sequenceDiagram
    actor A as Admin
    participant FE as Frontend (auth-context finishSignIn)
    participant BE as Backend
    A->>FE: password, or Google / Apple
    FE->>BE: POST /auth/login (or /auth/google, /auth/apple)
    BE-->>FE: {passkey_required, ticket, options} — no token, no cookies
    FE->>A: navigator.credentials.get (fingerprint / face / PIN)
    alt device answered
        FE->>BE: POST /auth/passkey/login/verify {ticket, credential}
        BE-->>FE: Token + __Secure-Refresh + __Secure-Fgp
    else cancelled or device lost
        FE->>A: recovery-code form on /login
        FE->>BE: POST /auth/passkey/login/recovery {ticket, code}
        BE-->>FE: Token + cookies (the code is spent)
    end
```

### 2c. Business owner signs in with a passkey alone (MEH-4467, off until its screens ship)

`POST /auth/owner-passkey/login/options` gives a random challenge and a ticket
that names no account. The passkey's id finds the row, its `userHandle` must be
that row's user, and only an unblocked `producer` gets a session from
`POST /auth/owner-passkey/login/verify`. An admin's passkey is refused here.

## 3. JWT verification + role gates on every authenticated request

```mermaid
flowchart LR
    Request[Incoming HTTP request] --> Header{Has<br/>Authorization<br/>Bearer header?}
    Header -->|No| NoAuth[get_current_user_optional<br/>returns None]
    NoAuth --> Anonymous[Anonymous route continues<br/>e.g. GET /producers]

    Header -->|Yes| Decode[jose.jwt.decode<br/>JWT_SECRET_KEY, HS256]
    Decode -->|Invalid/expired| WhichDep{MEH-1627:<br/>which dep?}
    WhichDep -->|get_current_user<br/>or _optional| Raise401[HTTPException 401<br/>+ WWW-Authenticate:<br/>Bearer error=invalid_token]
    WhichDep -->|_lenient — the 2 sendBeacon<br/>telemetry routes ONLY| NoAuth
    Decode -->|Valid| LoadUser[SELECT User WHERE id=sub]
    LoadUser -->|Not found| Raise401b[HTTPException 401]
    LoadUser -->|Found| FpGate{MEH-327:<br/>userFingerprint<br/>claim present?}
    FpGate -->|No — fail-open<br/>pre-MEH-327 token| BumpLastActive[_maybe_bump_last_active<br/>throttled 5 min<br/>feeds /admin DAU chart]
    FpGate -->|Yes| CookieCheck{hash(__Secure-Fgp)<br/>== claim?}
    CookieCheck -->|match| BumpLastActive
    CookieCheck -->|mismatch or<br/>cookie absent| Raise401fp[HTTPException 401]

    BumpLastActive --> RoleDep{Which dep<br/>was called?}
    RoleDep -->|get_current_user| Pass[Return User]
    RoleDep -->|require_producer| ProdCheck{user.role ==<br/>producer?}
    RoleDep -->|require_admin| AdminCheck{user.role ==<br/>admin?}
    RoleDep -->|require_order_access<br/>MEH-3526, the 8 order routes only| OrderCheck{owner, or an ACTIVE<br/>producer_staff row on a<br/>business that still has an owner?<br/>read from the DB, no JWT claim}
    OrderCheck -->|yes| Pass
    OrderCheck -->|no| Raise403o[HTTPException 403]

    ProdCheck -->|yes| Pass
    ProdCheck -->|no| Raise403p[HTTPException 403<br/>Producer access required]
    AdminCheck -->|yes| Pass
    AdminCheck -->|no| Raise403a[HTTPException 403<br/>Admin access required]

    Pass --> Handler[Route handler runs<br/>with User object]
```

## 4. JWT lifecycle + secret loading (CLAUDE.md locked decision)

```mermaid
flowchart TD
    Start[Backend boot] --> LoadEnv{JWT_SECRET_KEY<br/>env var set?}
    LoadEnv -->|Yes| UseEnv[settings.secret_key = env value]
    LoadEnv -->|No| CheckProd{ENV ==<br/>production?}
    CheckProd -->|Yes| FailFast[RuntimeError:<br/>refuse to start<br/>SECURITY FIX #1]
    CheckProd -->|No / dev| Ephemeral[Generate ephemeral<br/>secrets.token_hex 32<br/>+ loud warning log]

    UseEnv --> Tokens[Used for both:<br/>1 JWT sign/verify<br/>2 analytics IP hash salt]
    Ephemeral --> Tokens

    Tokens --> TTL[Token TTL = 15min access<br/>+ 14d refresh cookie<br/>ACCESS_TOKEN_EXPIRE_MINUTES=15<br/>REFRESH_TOKEN_EXPIRE_DAYS=14]
    TTL --> Rotation[Rotate secret →<br/>invalidates all tokens +<br/>resets analytics hash salt]
```

## 5. Refresh token rotation (MEH-326)

```mermaid
sequenceDiagram
    actor C as "Client (browser)"
    participant AX as "axios interceptor (lib/api.js)"
    participant BE as Backend
    participant DB as PostgreSQL

    C->>AX: Any authenticated request
    AX->>BE: Request + Authorization: Bearer <access_token>
    BE-->>AX: 401 (access token expired)

    Note over AX: 401 on non-skip URL →<br/>refresh flow starts.<br/>Concurrent 401s share<br/>one refreshPromise.

    AX->>BE: POST /auth/refresh<br/>(no body; __Secure-Refresh cookie auto-attached<br/>because withCredentials: true)
    BE->>BE: decode_refresh_token(cookie)<br/>validate scope=refresh, exp, tv
    BE->>DB: SELECT User WHERE id=sub
    alt user not found / blocked / tv drift
        BE-->>AX: 401 / 403
        AX->>AX: _expireSession()<br/>fire auth:expired event
        AX-->>C: Show toast + redirect /login
    else valid
        BE->>BE: generate_fingerprint()<br/>create_access_token (15min, fp hash in claim)<br/>create_refresh_token (14d, rotated)
        BE-->>AX: {access_token}<br/>+ Set-Cookie: __Secure-Refresh (new, 14d, HttpOnly)<br/>+ Set-Cookie: __Secure-Fgp (new, 14d, HttpOnly, MEH-327)
        AX->>AX: localStorage.setItem("token", access_token)
        AX->>BE: Retry original request<br/>with new Bearer token + __Secure-Fgp cookie
        BE-->>C: Original response (transparent to user)
    end
```

**`token_version` (tv) is the kill switch.** Every access and refresh token carries the user's
`token_version`; a mismatch is the «tv drift» 401 above. Bumping it retires every session the
account holds at once. Writers: `POST /auth/logout-all-devices`, owner-invite accept on an existing account
(MEH-3256 D8; proved by the emailed code or, MEH-3675, a Google sign-in of the linked identity ≤ 5 min old), an email change (`POST /auth/verify-email` with the link sent to the new address, MEH-3425), an admin adding a passkey (`POST /auth/passkey/register/verify`, MEH-3305), and admin «ניתוק בעלים» (`POST /admin/producers/{id}/detach-owner`, MEH-3256 D9).

**`sid` ends one session (MEH-4467).** Every access and refresh token also names its
sign-in session. `POST /auth/refresh` carries the id forward, so copies made before or after a
rotation share it. `POST /auth/logout`, and a new sign-in over an old one, write the id to
`ended_sessions`; `get_current_user` and `/auth/refresh` answer 401 for it. The row is deleted
15 days later, when no token of the session can still be valid. A token with no `sid` (minted
before the change) is accepted and gets one at its next refresh.

**Email change (MEH-3425).** A successful `PATCH /users/me` that changes the
email bumps `token_version` (same effect as logout-all): every other device's
access and refresh tokens fail the `tv` check above. The device that made the
change gets a fresh `__Secure-Refresh` + `__Secure-Fgp` cookie in the same
response, so its next refresh succeeds. Wrong current passwords are capped at
5/hour per account (`services/email_change_guard.py`), under a row lock.

**Password changed notice (MEH-3591).** A successful `PATCH /users/me/password`
or `POST /auth/reset-password` queues one email to the account's address after
the commit (`services/auth_emails.py::send_password_changed_notice`): no
password, no token, links to `/forgot-password` and `/contact`. Same shape as
the MEH-3104 email-change notice.

**Reset link check.** `/reset-password` calls `POST /auth/reset-password/check`
on arrival: 404 (unknown or used) and 410 (expired) show «ask for a new link»
instead of the password form. It reads only; the token is consumed by
`POST /auth/reset-password`, which also marks the email verified (MEH-4467:
only the inbox had the link).
