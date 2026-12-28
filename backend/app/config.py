import logging
import secrets
from pydantic import field_validator
from pydantic_settings import BaseSettings

from app.market import MARKET  # MEH-4444

logger = logging.getLogger(__name__)

# SECURITY FIX #1 (docs/SECURITY.md): the previous default was the literal
# string "change-me-in-production" which made JWT forgery trivial if
# the env var wasn't set. Now:
#   - Dev: a per-process random secret is generated if JWT_SECRET_KEY
#     isn't set, so local dev still works without config but each restart
#     invalidates tokens (which is fine locally).
#   - Prod: if ENV=production is set AND no JWT_SECRET_KEY was provided,
#     the app refuses to start. See `_require_secret_key`.
_DEV_SECRET_SENTINEL = "__ephemeral_dev_secret__"


class Settings(BaseSettings):
    database_url: str = "postgresql://postgres:postgres@localhost:5432/mehamakor"
    # MEH-408 Phase 3: environment-aware DB URL. pydantic-settings maps these
    # field names to DATABASE_URL_PRODUCTION and DATABASE_URL_STAGING env vars.
    # _load_settings() below resolves which one to use based on ENV.
    database_url_production: str = ""
    database_url_staging: str = ""
    secret_key: str = (
        _DEV_SECRET_SENTINEL  # overridden by SECRET_KEY / JWT_SECRET_KEY env
    )
    algorithm: str = "HS256"
    # MEH-326: short-TTL access token (15 min) paired with a 14-day refresh
    # token delivered via HttpOnly cookie. The frontend axios interceptor
    # silently calls /auth/refresh on 401 and retries the original request,
    # so users no longer feel the rotation. Backward compat: tokens issued
    # before this PR (no `scope` claim) keep validating until natural expiry
    # — see get_current_user fail-open at backend/app/auth.py.
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 14

    # Environment flag (dev|staging|production). Set via ENV=production.
    env: str = "development"

    # SECURITY FIX #7 (CORS). Comma-separated list via env. Default is dev
    # hosts only — production MUST set CORS_ORIGINS explicitly.
    cors_origins: str = "http://localhost:3000,http://localhost:8000"

    # Cloudinary
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""

    # MEH-4190: Cloudflare R2 holds a copy of every uploaded image in fixed
    # widths, served from img.mehamakor.co.il, so Cloudinary stops serving
    # (and billing) each view. Any one unset → the copy is skipped.
    # DO NOT reuse R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY: those are the DB
    # backup token (scripts/backup_production_db.py, bucket mehamakor-backups).
    r2_account_id: str = ""
    r2_images_access_key_id: str = ""
    r2_images_secret_access_key: str = ""
    r2_images_bucket: str = ""

    # Google OAuth
    google_client_id: str = ""
    # MEH-3690: our own Google button sends an authorization code; the server
    # swaps it at Google's token endpoint, which needs the client secret.
    # Unset → POST /auth/google/code answers 503 and signs nobody in.
    google_client_secret: str = ""

    # Apple Sign In
    apple_client_id: str = ""

    # WhatsApp Cloud API (MEH-508 — direct Meta Graph, replaces Twilio).
    # phone_number_id + access_token come from Meta WhatsApp Business
    # Manager (MEH-507 Section C). business_id is reserved for future
    # template-management calls; api_version pins the Graph endpoint.
    whatsapp_phone_number_id: str = ""
    whatsapp_access_token: str = ""
    whatsapp_business_id: str = ""
    whatsapp_api_version: str = "v21.0"
    # MEH-3327 (Sapir 16/12): the token of the Meta system user «Mehamakor
    # API», which publishes an approved brand post to our Instagram and
    # Facebook Page (services/social_publisher.py). Empty = nothing is
    # published (staging, dev, CI); production only, whatever is set.
    meta_publish_token: str = ""
    # MEH-2231: a fixed OTP code for a fixed allow-list of TEST phone numbers,
    # so a harness can pass the `phone_verified` submission gate outside
    # production. BOTH empty by default = feature OFF; absence of config is
    # never an implicit allow. The environment refusal (production is never
    # honoured, whatever these say) lives in producer_me._otp_test_code_for,
    # NOT here — config declares the numbers, the route decides whether the
    # environment may use them.
    otp_test_numbers: str = ""  # comma-separated, exact match on producer.phone
    otp_test_code: str = ""  # exactly 6 digits, else the feature stays off
    # Railway injects RAILWAY_ENVIRONMENT ("staging" / "production") into every
    # service; declared here so the OTP test-mode gate reads it through
    # Settings like every other knob (reviewer, PR #3393). Empty = not Railway.
    railway_environment: str = ""
    admin_whatsapp_to: str = ""

    # MEH-509 PR2c — inbound webhook receiver (GET challenge + POST receive).
    # `whatsapp_app_secret` is the Meta App Secret used to compute the
    # X-Hub-Signature-256 HMAC over each POST body; `whatsapp_verify_token`
    # is the static token Meta sends in the GET subscription challenge.
    # Empty defaults are fail-closed: empty app_secret → all POST signatures
    # fail verification; empty verify_token → all GET challenges return 403.
    # Configured in Railway via WHATSAPP_APP_SECRET / WHATSAPP_VERIFY_TOKEN.
    whatsapp_app_secret: str = ""
    whatsapp_verify_token: str = ""

    # MEH-4310 — shared secret for GET /internal/leads-sync (the leads Google
    # Sheet's Apps Script). Empty default = the route answers 404, i.e. off.
    # Configured in Railway via LEADS_SYNC_TOKEN. DO NOT log it.
    leads_sync_token: str = ""

    # MEH-2134 — invite link to the "מהמקור · עדכונים לבתי עסק" WhatsApp
    # community, offered in the producer-approval email and, since 27/11, in
    # the dashboard home row «קבוצת העדכונים לבתי עסק» (`community_invite_url`
    # on `GET /producers/me/dashboard`, approved non-organizer businesses only).
    #
    # DO NOT hardcode the real URL here or anywhere else in the tree — the
    # repo is public since June 2026, and an invite link in a tracked file is
    # a link anyone can use to join without ever being approved as a
    # business. Set via WHATSAPP_COMMUNITY_INVITE_URL in Railway.
    #
    # The empty default is the fail-safe, not a placeholder: an unset value
    # drops the whole community block from the email (see
    # `_producer_approved_body` in routers/admin.py), so this ships safely
    # before the link exists.
    whatsapp_community_invite_url: str = ""

    # Email — Resend HTTP API (replaces smtplib; Railway blocks SMTP ports)
    # Sign up at resend.com, verify mehamakor.co.il domain, copy the API key.
    resend_api_key: str = ""
    # MEH-3839: the signing secret (whsec_…) of the Resend webhook that
    # reports delivered / bounced / complained / clicked. Unset → the webhook
    # answers 503 and stores nothing; sending is unaffected.
    resend_webhook_secret: str = ""
    # MEH-453: extracted from email.py module constant. Override per env via
    # EMAIL_FROM_ADDRESS in Railway.
    #
    # MEH-2123: the Phase-2 flip to .co.il is DONE — this line read
    # `noreply@mehamakor.online` until 19/08. What made it safe to do rather
    # than a deploy-day surprise is that it changes nothing where it matters:
    # Railway sets EMAIL_FROM_ADDRESS in every deployed environment (confirmed
    # by Sapir 18/08), so this default is only ever reached at a boot with no
    # env — local dev and CI. The canonical domain is mehamakor.co.il.
    email_from_address: str = f"מהמקור <noreply@{MARKET.site_domain}>"
    # Admin account — used as the notification recipient AND as the initial
    # admin user seeded on first boot (see seed_data.py).
    # Leave admin_password empty in local dev to skip the admin seed.
    # MEH-2575: admin_password is read ONLY when the admin row is first
    # created. Changing ADMIN_PASSWORD later (e.g. in Railway) does not
    # change the password of an existing admin — use forgot-password.
    admin_email: str = ""
    admin_password: str = ""
    # Destination for public contact-form submissions (POST /contact). Set
    # independently from admin_email so the public inbox can be a distinct
    # address (e.g. a branded Gmail alias). Falls back to admin_email when
    # unset so existing installs keep working.
    contact_email: str = ""

    # App
    frontend_url: str = "http://localhost:3000"

    # MEH-3305: admin passkeys (WebAuthn). The relying-party id is the bare
    # domain the passkey is bound to (mehamakor.co.il / staging.mehamakor.co.il)
    # and the origin is the exact https URL the browser reports. Either empty =
    # the feature is off (local, vercel.app previews): admins sign in with
    # their password only, as today. Not secrets — they are public names.
    webauthn_rp_id: str = ""
    webauthn_origin: str = ""

    # Anthropic (home-product moderation)
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-opus-4-6"

    # MEH-1490: server-side Google Maps Platform key for the quiet Google-rating
    # trust line (Places API New, Enterprise SKU: rating/userRatingCount).
    # SERVER-SIDE ONLY — never sent to the client (distinct from the frontend
    # NEXT_PUBLIC_GOOGLE_MAPS_API_KEY used for address autocomplete). Empty by
    # default: routers/google_rating.py fail-quiets to 204 when unset, so the
    # feature is dormant (and free) until an operator sets GOOGLE_PLACES_API_KEY
    # in Railway. ⚠️ Adding the value in Railway needs explicit sign-off (new
    # env var + billed Enterprise SKU).
    google_places_api_key: str = ""

    # MEH-4369: Gemini API key for the meaning-based search fallback
    # (services/semantic_search.py, gemini-embedding-001, free tier). Make it
    # in an AI Studio project WITHOUT billing so it cannot be charged. Empty =
    # the fallback is off and search behaves exactly as before (fail-open).
    # Also read by services/ai_visibility_runner.py (the AI-visibility test,
    # Google-grounded answers on the same free tier).
    gemini_api_key: str = ""

    # MEH-54: VAPID keys for Web Push notifications. Generate with:
    #   python -c "from py_vapid import Vapid; v=Vapid(); v.generate_keys(); print(v.private_pem().decode()); print(v.public_key.public_bytes_raw().hex())"
    # Leave empty to disable push (fail-open — alerts still send via WhatsApp if opted in).
    vapid_private_key: str = ""
    vapid_public_key: str = ""
    # MEH-2123: .co.il, and `contact@` rather than `admin@` — the latter was
    # never a real mailbox. VAPID's subject is the contact a push service uses
    # to reach the sender about a problem with its pushes, so it has to be an
    # address someone actually reads; contact@mehamakor.co.il is the one the
    # site already publishes.
    vapid_subject: str = f"mailto:contact@{MARKET.site_domain}"

    # MEH-509 PR2b: after-hours watchdog feature flag. Default False so the
    # 5-min APScheduler job does not run until PR2c (the Meta webhook
    # receiver) ships and creates rows in `inbound_messages`. Set
    # WATCHDOG_ENABLED=true in Railway staging first for smoke, then
    # production. Pytest leaves it False — the watchdog never starts under
    # tests, which exercise run_watchdog() directly via the public API.
    watchdog_enabled: bool = False

    # MEH-3535: who runs the outbox dispatchers (the email queue and the
    # on-site order tick). False = the web process's scheduler, as before.
    # True = the separate Railway worker service (python -m app.worker) owns
    # them and the web process skips both. Set it in the WEB service only
    # after the worker service is deployed and logging its ticks; two
    # dispatchers at once are safe (SKIP LOCKED) but none at all is not.
    outbox_external_worker: bool = False

    # MEH-2644: rescue-bags pilot. Both default off/empty, so every /rescue
    # route answers 404 until RESCUE_BAGS_ENABLED=true is set in Railway, and
    # an enabled pilot opens in no town until RESCUE_BAGS_CITIES names one
    # (comma-separated). The frontend half is NEXT_PUBLIC_RESCUE_BAGS_ENABLED
    # in Vercel, set together with this one (it is inlined at build time).
    rescue_bags_enabled: bool = False
    rescue_bags_cities: str = ""
    # MEH-3605: the rescue pickup-code WhatsApp digest (MEH-2756). Off until
    # Meta approves rescue_codes_digest_v1; read by services/rescue_digest.py.
    rescue_digest_enabled: bool = False

    # MEH-3393: monthly page-freshness email to owners + the Sunday admin
    # digest of pages unconfirmed for 60 days. Off until
    # PAGE_FRESHNESS_ENABLED=true is set in Railway; confirming a link and the
    # admin stale filter work either way.
    page_freshness_enabled: bool = False
    # MEH-3296: on-site product ordering (stages 2a-4). Off everywhere until
    # Sapir turns it on; the routers read it with getattr(..., False).
    product_orders_enabled: bool = False
    weekly_owner_summary_enabled: bool = False

    # MEH-2890 (Sapir 10/11): the one account no admin can demote or delete.
    # It used to be a hard-coded address in admin_extra.py AND in the admin
    # users page — the owner's private mailbox, in a repo that is public.
    # Set SUPER_ADMIN_EMAIL in Railway (staging and production). FAIL CLOSED:
    # production refuses to boot without a valid value (_load_settings), the
    # same as JWT_SECRET_KEY — a running production must never have an
    # unprotected owner account. Elsewhere unset means "nobody is protected"
    # (dev, tests, a staging that forgot it), and that is logged.
    super_admin_email: str = ""

    class Config:
        env_file = ".env"
        # Read JWT_SECRET_KEY env var into .secret_key (the more canonical name).
        # pydantic-settings reads both SECRET_KEY and JWT_SECRET_KEY via env
        # aliases below.

    # MEH-4467: a value of only spaces counts as empty, for every setting. Every
    # secret is checked with `if not secret`, and "   " used to pass that check.
    # DO NOT strip real values here: a changed SECRET_KEY signs everyone out.
    @field_validator("*", mode="before")
    @classmethod
    def _blank_is_empty(cls, value: object) -> object:
        return "" if isinstance(value, str) and not value.strip() else value

    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


def _default_env_from_railway(s: Settings) -> None:
    """ENV missing on Railway → take Railway's own name for the environment.

    MEH-4467: the database choice and the start-up checks read `env` alone, so
    a forgotten ENV made production behave like a developer's machine."""
    named = s.railway_environment.strip().lower()
    if named in ("production", "staging") and (
        "env" not in s.model_fields_set or not s.env
    ):
        s.env = named


def _choose_database_url(s: Settings) -> None:
    # MEH-408 Phase 3: resolve database_url based on ENV.
    # Priority: DATABASE_URL_<ENV> → DATABASE_URL (deprecated fallback).
    _env = s.env.lower()
    if _env == "production" and s.database_url_production:
        s.database_url = s.database_url_production
    elif _env == "staging" and s.database_url_staging:
        s.database_url = s.database_url_staging
    elif _env in ("production", "staging"):
        logger.warning(
            "DATABASE_URL_%s not set — falling back to DATABASE_URL "
            "(deprecated; set DATABASE_URL_%s in Railway to suppress this).",
            _env.upper(),
            _env.upper(),
        )
    # dev / test: s.database_url already carries DATABASE_URL (or localhost default).


def _require_secret_key(s: Settings) -> None:
    if s.secret_key in ("", _DEV_SECRET_SENTINEL):
        if _is_production(s):
            # SECURITY FIX #1: fail-fast in production with no secret set
            raise RuntimeError(
                "SECURITY: JWT_SECRET_KEY (or SECRET_KEY) must be set in "
                "production. Generate one with: python -c "
                '"import secrets; print(secrets.token_hex(32))"'
            )
        # Dev mode: generate ephemeral secret so the app still boots without
        # config. Tokens become invalid on every restart, which is fine for dev.
        s.secret_key = secrets.token_hex(32)
        logger.warning(
            "SECURITY: JWT_SECRET_KEY not set — generated an ephemeral dev "
            "secret. DO NOT run this process in production without setting "
            "JWT_SECRET_KEY in the environment."
        )


def _is_production(s: Settings) -> bool:
    """ENV=production OR Railway's own RAILWAY_ENVIRONMENT, which Railway sets
    itself and cannot be forgotten."""
    return (
        s.env.strip().lower() == "production"
        or s.railway_environment.strip().lower() == "production"
    )


def _require_super_admin_email(s: Settings, is_production: bool) -> None:
    # MEH-2890: EXACT match, not case-insensitive. Registration stores the
    # local part as typed and email uniqueness is case-sensitive, so a
    # case-insensitive match would let anyone register «Owner@…» and inherit
    # the owner's protection (fresh reviewer on #4280). Only whitespace and
    # surrounding quotes (a common paste mistake in a dashboard) are stripped.
    s.super_admin_email = s.super_admin_email.strip().strip("\"'").strip()
    if not _looks_like_email(s.super_admin_email):
        if is_production:
            # FAIL CLOSED (Sapir 10/11). Railway keeps the previous deployment
            # serving when a new one fails its healthcheck, so this blocks the
            # bad deploy rather than taking the site down.
            raise RuntimeError(
                "SECURITY: SUPER_ADMIN_EMAIL must be set to the protected "
                "owner's email address in production (MEH-2890)."
            )
        logger.warning(
            "SUPER_ADMIN_EMAIL not set (or not an email address) — no account "
            "is protected from demotion or deletion in this environment."
        )
        s.super_admin_email = ""


def _require_public_frontend_url(s: Settings, is_production: bool) -> None:
    _frontend_url = s.frontend_url.strip()
    if is_production and (
        not _frontend_url
        or "localhost" in _frontend_url
        or "127.0.0.1" in _frontend_url
        or "staging" in _frontend_url.lower()
    ):
        raise RuntimeError(
            "FRONTEND_URL must be the production site in production — it is "
            f"{_frontend_url or '(empty)'!r}. Every link in every email is "
            "built from it, so a localhost or staging value sends customers "
            "there. Set it on the Railway production environment."
        )


def _load_settings() -> Settings:
    """Read the environment, then refuse to boot on a value production must have."""
    import os

    # Let JWT_SECRET_KEY override SECRET_KEY too (both names accepted)
    if not os.environ.get("SECRET_KEY") and os.environ.get("JWT_SECRET_KEY"):
        os.environ["SECRET_KEY"] = os.environ["JWT_SECRET_KEY"]

    s = Settings()
    _default_env_from_railway(s)
    _choose_database_url(s)
    _require_secret_key(s)
    is_production = _is_production(s)
    _require_super_admin_email(s, is_production)
    _require_public_frontend_url(s, is_production)
    return s


def _looks_like_email(value: str) -> bool:
    """A real address by the same validator the API uses for every email field
    (pydantic EmailStr / email-validator, no DNS lookup). Rejects `mailto:x@y`,
    `a@b..c`, spaces, a missing TLD."""
    from pydantic import EmailStr, TypeAdapter, ValidationError

    # The try sits under `if value:` on purpose: scripts/check_env_drift.sh
    # reads every 4-space-indented `name:` line in this file as a settings
    # field, so a bare 4-space `try:` reported a phantom env var `TRY`.
    if value:
        try:
            TypeAdapter(EmailStr).validate_python(value)
        except ValidationError:
            return False
        return True
    return False


settings = _load_settings()


# MEH-509 PR2b: business-hours window for the after-hours watchdog.
# Module-level constants (not Pydantic fields) — these are policy, not
# env-driven. Asia/Jerusalem timezone honours DST automatically via
# stdlib zoneinfo (Python ≥3.9). is_within_business_hours() in
# app/services/auto_reply_watchdog.py is the sole consumer.
#
# Schedule: Sun-Thu 09-19, Fri 09-13, Sat closed. Hours are half-open
# (start <= hour < end) so 19:00 itself counts as after-hours.
BUSINESS_HOURS_TIMEZONE: str = MARKET.time_zone  # MEH-4444
BUSINESS_HOURS: dict[str, tuple[int, int] | None] = {
    "sunday": (9, 19),
    "monday": (9, 19),
    "tuesday": (9, 19),
    "wednesday": (9, 19),
    "thursday": (9, 19),
    "friday": (9, 13),
    "saturday": None,  # closed
}
WATCHDOG_INTERVAL_MINUTES: int = 5
WATCHDOG_LOOKBACK_MINUTES: int = 30

# MEH-2335: single source of truth for the fast-tier Claude model used by
# chat, review / experience / recipe moderation, producer risk scoring and
# the bio draft. A module constant on purpose, NOT a Settings field — a
# Settings field would become an env var (ANTHROPIC_FAST_MODEL), and the
# card rules out adding one.
#
# Haiku 5.5 runs adaptive thinking by default, and thinking tokens count
# toward max_tokens — on the 100–520 token caps these routes use, that can
# end a response before any text block, which the callers read as an empty
# reply and fail open (APPROVED). Haiku 4.5 never thought on these routes,
# so thinking stays off; effort "low" is the level `disabled` is accepted
# at. Do not pass temperature/top_p/top_k or an assistant prefill: both 400
# on this model.
AI_FAST_MODEL = "claude-haiku-5-5"


# MEH-3430: the menu reader (owner uploads a menu photo/PDF → product rows).
# Opus, not the fast tier: in the accuracy test (synthetic Hebrew menus, clean
# and bad-photo) Opus read 211/212 names and every price; Haiku moved prices
# to the wrong line on a blurred photo without flagging them. A module
# constant, not a Settings field, for the same reason as AI_FAST_MODEL.
AI_MENU_MODEL = "claude-opus-5-5"

# MEH-4717: on claude-opus-5-5 thinking cannot be disabled, runs adaptively
# at effort "medium" by default, and its tokens count toward max_tokens.
# This floor gives the shorter readers more headroom; it does not prevent
# every max_tokens stop. Output tokens (including thinking) are billed as
# used, so requests that run longer can cost more.
AI_MENU_MIN_MAX_TOKENS = 8000


# MEH-4443: the longest one Anthropic HTTP request may take on a client built
# with no timeout of its own. The SDK default is 600 s with 2 retries (~30
# min), and the call usually runs inside the request's open DB transaction,
# so a hung API held a connection that long. 60 s is the menu reader's value
# (the slowest call, Opus reading a whole menu). httpx applies it per phase
# (connect, read, write); a hang stalls in one, so with the SDK's 2 retries the
# worst case is ~3 min, under the DB's idle-in-transaction cutoff
# (app/database.py IDLE_IN_TRANSACTION_TIMEOUT_MS).
AI_HTTP_TIMEOUT_S = 60.0


#: A JSON Schema object for structured outputs (MEH-2351).
JsonSchema = dict[str, object]


def ai_fast_request_kwargs(json_schema: JsonSchema | None = None) -> dict[str, object]:
    """Model + thinking/effort kwargs for every fast-tier messages.create.

    A function, not a shared dict, so no caller can mutate the defaults.
    ``json_schema`` adds structured outputs (MEH-2351): the API then returns
    JSON valid against it on any completed response, so a fenced / prose-
    wrapped / invented-status reply can no longer fail open.
    """
    # No annotated locals at 4-space indent in this file:
    # scripts/check_env_drift.sh reads every `    name:` line here as a
    # pydantic-settings field (→ env var NAME) and fails the PR.
    fmt = (
        {}
        if json_schema is None
        else {"format": {"type": "json_schema", "schema": json_schema}}
    )
    return {
        "model": AI_FAST_MODEL,
        "thinking": {"type": "disabled"},
        "output_config": {"effort": "low", **fmt},
    }
