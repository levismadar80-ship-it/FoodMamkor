"""
Module:   draft_preview
Purpose:  The signed token behind a draft business's read-only preview link
          (MEH-3377): decode only. Since MEH-3896 the app sends short codes
          and mints no JWT; an old link still opens until its `exp`. The
          mint moved to tests/_draft_preview_tokens.py (MEH-4072).
Does NOT: decide who may see a draft (routers/producer_draft_preview.py reads
          the row and refuses anything that is not an ownerless draft), or
          grant any write. The scope is its own — a preview link cannot claim
          a business, and a claim link is not a preview link.
Related:  backend/app/auth.py create/decode_producer_claim_token (the shape
          this copies, scope and all).
History:  MEH-3377 (creation) · MEH-4072 (mint moved to tests).
"""

from uuid import UUID

from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwt import JWTClaimsRegistry

from app.auth import _jwt_key
from app.config import settings

DRAFT_PREVIEW_SCOPE = "producer_draft_preview"
# The same horizon as the claim link, so the two links an admin may send for
# one draft lapse together.
DRAFT_PREVIEW_TTL_DAYS = 14


def decode_draft_preview_token(token: str) -> UUID | None:
    """The producer id, or None on ANY failure (bad signature, expired, no
    `exp`, another scope, malformed id). Never raises."""
    try:
        token_obj = jose_jwt.decode(token, _jwt_key(), algorithms=[settings.algorithm])
        # `exp` essential: this travels as a shareable link, and one minted
        # without it must not show a draft forever.
        JWTClaimsRegistry(exp={"essential": True}).validate(token_obj.claims)
    except (JoseError, ValueError):
        return None
    claims = token_obj.claims
    if claims.get("scope") != DRAFT_PREVIEW_SCOPE:
        return None
    try:
        return UUID(str(claims.get("producer_id")))
    except (TypeError, ValueError):
        return None
