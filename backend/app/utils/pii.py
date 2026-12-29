"""PII masking helpers for log/error output."""


def mask_phone(phone: str | None) -> str:
    """Return a masked phone safe for logs: last 4 digits only.

    None / empty -> '<missing>'. Fewer than 4 digits -> '***'.
    Strips non-digits before slicing so '050-123-4567', '+972501234567',
    and '0501234567' all yield '***4567'.
    """
    if not phone:
        return "<missing>"
    digits = "".join(c for c in phone if c.isdigit())
    if len(digits) < 4:
        return "***"
    return f"***{digits[-4:]}"


def mask_email_for_log(email: str | None) -> str:
    """An address for a log line: its domain only (MEH-1613). The part before
    the @ is often a person's full name, so it is never shown."""
    if not email:
        return "<no-recipient>"
    _, at, domain = email.rpartition("@")
    return f"***@{domain}" if at and domain else "***"


# ---------------------------------------------------------------------------
# MEH-2974 — bearer tokens that travel in a URL path
# ---------------------------------------------------------------------------

import re  # noqa: E402 — kept beside the only block that uses it

# Three shapes, and the repo already encodes exactly these three on the client
# (frontend/lib/claim-token.js). This is the SERVER half, which was missing:
# Sentry's `request_info.url` and the `route` tag are bound from the raw path
# in middleware.py, and `before_send` does no URL redaction — so a sampled
# trace or any captured exception on one of these routes shipped a live
# credential to a third-party processor. uvicorn's access log goes through the
# same list since MEH-4861 (logging_config.py). Railway's edge keeps its own log;
# that one is not ours to scrub, and it is recorded as a residual risk.
#
# `producer_claim.py:76-81` is the written decision this restores on the
# server side: it moved the claim preview to a POST specifically so the token
# would stay out of "Railway access logs and the Sentry request context".
#
# The 40-character floor on the two `token_urlsafe` shapes is deliberate and
# matches the client: it is what keeps a build artifact
# (`owner-invite/[token]/page-8f21c0.js`) from being rewritten, so stack frames
# keep pointing at their source.
#
# DO NOT loosen a pattern to "anything after the prefix" — that is the change
#        that silently turns every frame from these routes into `[token]`.
_URL_TOKEN_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    # /claim/<compact JWT> — three base64url segments, header always "eyJ".
    (re.compile(r"/claim/eyJ[\w-]*\.[\w-]+\.[\w-]+"), "/claim/[token]"),
    # /producer-preview/<JWT> (API) and /draft-preview/<JWT> (the page, seen in
    # Referer) — the admin's 14-day draft-preview link.
    (
        re.compile(r"(/producer-preview|/draft-preview)/eyJ[\w-]*\.[\w-]+\.[\w-]+"),
        r"\1/[token]",
    ),
    # MEH-3896: the short links — /producer-preview/<code> (API), /v/<code> and
    # /c/<code> (the pages, seen in Referer). 12 base62 characters; the
    # look-ahead keeps a longer word out.
    (
        re.compile(r"(/producer-preview|/v|/c)/[A-Za-z0-9]{12}(?![\w-])"),
        r"\1/[token]",
    ),
    # The same, percent-encoded inside a `redirect=` value (a Referer).
    (
        re.compile(
            r"(%2F(?:[a-z]{2}%2F)?(?:v|c|producer-preview))%2F[A-Za-z0-9]{12}(?![\w-])",
            re.IGNORECASE,
        ),
        r"\1%2F[token]",
    ),
    # /owner-invite/<token_urlsafe(32)> — the page, and /auth/owner-invite/…,
    # which this matches as a substring.
    (re.compile(r"/owner-invite/[\w-]{40,}"), "/owner-invite/[token]"),
    # MEH-3962: the owner's private calendar feed, /calendar/orders/<token>.ics.
    # It never expires, so it must never reach Sentry.
    (re.compile(r"(/calendar/orders)/[\w-]{40,}"), r"\1/[token]"),
    # MEH-4783: a shared favourites link, /shared-favorites/<token_urlsafe(16)>
    # (API) and /favorites/shared/<…> (the page, seen in Referer). Exactly 22
    # characters, so a build artifact's name stays.
    (
        re.compile(r"(/shared-favorites|/favorites/shared)/[\w-]{22}(?![\w-])"),
        r"\1/[token]",
    ),
    # The same, percent-encoded inside a `redirect=` value (a Referer).
    (
        re.compile(r"(%2Ffavorites%2Fshared)%2F[\w-]{22}(?![\w-])", re.IGNORECASE),
        r"\1%2F[token]",
    ),
    # MEH-3526: /staff-invite/<token_urlsafe(32)> — the order-staff invite page.
    (re.compile(r"/staff-invite/[\w-]{40,}"), "/staff-invite/[token]"),
    # /registration(s)/<token_urlsafe(32)> — the sign-up cancel link.
    (re.compile(r"(/registrations?)/[\w-]{40,}"), r"\1/[token]"),
    # MEH-3273: /register/producer/prefill/<token_urlsafe(32)> (returns lead
    # PII) and /home-products/rate/<token_urlsafe(32)> — same 40-char floor.
    (re.compile(r"(/prefill|/rate)/[\w-]{40,}"), r"\1/[token]"),
    # MEH-3273: any `token=` / `*_token=` query value (`/verify-email?token=`,
    # `/reset-password?token=`, `/newsletter/unsubscribe?token=`, and Meta's
    # `hub.verify_token=`, with a dot, MEH-4861). Anchored on
    # `?`/`&` or the start, so it also covers a bare query string.
    (
        re.compile(r"((?:^|[?&])[\w.-]*token=)[^&#\s]*", re.IGNORECASE),
        r"\1[token]",
    ),
    # MEH-4467: ?rt=<token>, the owner's review-invite link (30 days), and
    # ?prefill=<token>, the sign-up link that returns a lead's name and phone.
    # ?endpoint=<url>, a device's push address: whoever holds it can write to the
    # device (business_push.py, MEH-4861).
    (re.compile(r"((?:^|[?&])(?:rt|prefill|endpoint)=)[^&#\s]*"), r"\1[token]"),
    # MEH-4467: ?q=<what someone searched for>. Not a token, but /privacy says
    # search words are deleted after 90 days, and Sentry keeps its own time.
    # Same names in the browser: SEARCH_QUERY in frontend/lib/claim-token.js.
    # `search` is the admin lists' box, where a name or an email is typed (MEH-4861).
    # sentry-sdk hands over the query already decoded, with real spaces and a
    # typed «&», so a value runs until the next `&key=`.
    (
        re.compile(r"((?:^|[?&])(?:q|st|name|search)=)(?:(?!&[\w-]+=).)+", re.DOTALL),
        r"\1[search]",
    ),
    # The same, percent-encoded inside a `redirect=` value (a Referer).
    (
        re.compile(
            r"((?:%3F|%26)(?:q|st|name|search)%3D)(?:(?!%26|%23)[^&#\s])+",
            re.IGNORECASE,
        ),
        r"\1[search]",
    ),
)


def redact_url_tokens(value: str | None) -> str | None:
    """Replace any bearer token carried in a URL path with `[token]`.

    Takes and returns the value unchanged when it is not a string, so a caller
    can wrap a field whose type it does not control without a guard of its own.
    """
    if not isinstance(value, str):
        return value
    for pattern, replacement in _URL_TOKEN_PATTERNS:
        value = pattern.sub(replacement, value)
    return value


# ---------------------------------------------------------------------------
# MEH-3219 (B17) — a visitor's location is kept to ~1 km
# ---------------------------------------------------------------------------


def round_coord(value: float | None) -> float | None:
    """Round a visitor-supplied latitude/longitude to 2 decimals (at most
    ~0.7 km off). The frontend already rounds before it sends; this is the
    server half, so a client that skips it still never has its exact point
    used in a query or carried further. The privacy page promises it."""
    return None if value is None else round(value, 2)
