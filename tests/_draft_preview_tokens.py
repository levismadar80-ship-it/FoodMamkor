"""MEH-4072: mint an old-style (pre-MEH-3896) draft-preview JWT, for tests only.

Since MEH-3896 the app sends short codes (/v/<code>) and never mints this JWT
again; it only still decodes one that was sent before, until its `exp`. The
mint lived in app/services/draft_preview.py with no app caller, which the
weekly vulture scan flagged. It moved here so production code holds only the
decode side, and the tests can still prove an old link opens.

Remove together with the legacy decode path (LEGACY marker in
app/routers/producer_draft_preview.py).
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID

from joserfc import jwt as jose_jwt

from app.auth import _jwt_key
from app.config import settings
from app.services.draft_preview import DRAFT_PREVIEW_SCOPE, DRAFT_PREVIEW_TTL_DAYS


def mint_old_draft_preview_token(producer_id: UUID) -> tuple[str, datetime]:
    """Return (token, expires_at), exactly as the app minted it before MEH-3896."""
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=DRAFT_PREVIEW_TTL_DAYS)
    payload = {
        "producer_id": str(producer_id),
        "exp": expire,
        "iat": int(now.timestamp()),
        "scope": DRAFT_PREVIEW_SCOPE,
    }
    token = jose_jwt.encode({"alg": settings.algorithm}, payload, _jwt_key())
    return token, expire
