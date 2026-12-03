"""
guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner MCP PR).
Module:   oauth (models)
Purpose:  The table behind «חיבור עוזרת AI»: a business owner lets Claude or
          ChatGPT reach her own page through the owner MCP server
          (/api/mcp/owner), by OAuth 2.1 as the MCP authorization spec
          (2025-11-25) asks. One row = one connection: this owner, this
          business, this app, with its one-time code and current token pair.
Touches:  DB table oauth_grants.
Does NOT: hold any code or token itself — only its SHA-256, like
          share_links.code_hash: a database read yields nothing that works.
          Does NOT decide what a token may do (services/oauth_server.py does,
          and re-checks the owner on every call).
Related:  app/services/oauth_server.py (the only writer and reader) ·
          app/routers/oauth.py · app/routers/mcp_owner.py ·
          app/services/retention_purge.py (deletes dead grants) ·
          docs/MCP.md «The owner server».
History:  owner MCP chunk A (03/12/2026, refs MEH-2109).

Why there is no clients table: a dynamically registered client gets a
client_id that carries its own name and redirect URIs, signed by us
(services/oauth_server.py), and a CIMD client is read from its URL. Nothing is
stored until an owner approves, so anonymous registrations cannot fill a table.

Why the tokens live on the grant row and not in a token table: a connection
holds one access token and one refresh token at a time (the refresh rotates
both), so a row per connection is bounded by construction — nothing grows
while an assistant refreshes every hour for a year.
"""

import uuid

from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.utils.clock import utc_now


class OAuthGrant(Base):
    __tablename__ = "oauth_grants"
    __table_args__ = (
        Index("ix_oauth_grants_producer_id", "producer_id"),
        Index("ix_oauth_grants_user_id", "user_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    producer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    # What the AI app sent as client_id: a self-contained signed id for a
    # dynamically registered client, or the https URL of its metadata
    # document (CIMD). Kept to recognise the app on refresh and to show it.
    client_id = Column(String(1024), nullable=False)
    client_name = Column(String(200), nullable=False)
    scope = Column(String(200), nullable=False)
    # The user's token_version when she approved: «התנתקות מכל המכשירים»
    # bumps it and so ends every connection too.
    token_version = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=utc_now)
    last_used_at = Column(DateTime, nullable=True)

    # The authorization code: single use, five minutes. code_used_at stays set
    # so a second use is seen (and ends the connection, RFC 6749 §4.1.2).
    code_hash = Column(String(64), nullable=True, unique=True)
    code_expires_at = Column(DateTime, nullable=True)
    code_used_at = Column(DateTime, nullable=True)
    code_challenge = Column(String(128), nullable=True)
    redirect_uri = Column(String(512), nullable=False)

    access_token_hash = Column(String(64), nullable=True, unique=True)
    access_expires_at = Column(DateTime, nullable=True)
    refresh_token_hash = Column(String(64), nullable=True, unique=True)
    refresh_expires_at = Column(DateTime, nullable=True)
    # The refresh token this one replaced, to see a replay (OAuth 2.1 §4.3.1).
    previous_refresh_hash = Column(String(64), nullable=True, index=True)
    refreshed_at = Column(DateTime, nullable=True)
