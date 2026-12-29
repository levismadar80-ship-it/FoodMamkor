"""
Module:   oauth (models)
Purpose:  The table behind «חיבור עוזרת AI»: a business owner lets Claude or
          ChatGPT reach her own page through the owner MCP server
          (/api/mcp/owner), by OAuth 2.1 as the MCP authorization spec
          (2025-11-25) asks. One row = one connection: this owner, this
          business, this app, with its one-time code and current token pair.
Touches:  DB tables oauth_grants and ended_sessions (the site's own sign-in,
          MEH-4467; its class says what it holds).
Does NOT: hold any code or token itself — only its SHA-256, like
          share_links.code_hash: a database read yields nothing that works.
          Does NOT decide what a token may do (services/oauth_server.py does,
          and re-checks the owner on every call).
Related:  app/services/oauth_server.py (the only writer and reader) ·
          app/routers/oauth.py · app/routers/mcp_owner.py ·
          app/services/retention_purge.py (deletes dead grants) ·
          docs/MCP.md «The owner server».
History:  owner MCP chunk A (03/12/2026, refs MEH-2109); customer audience
          (04/12/2026, MEH-2109 step 2a): audience column, producer_id nullable.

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
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now


class OAuthGrant(UpdatedAt, Base):
    __tablename__ = "oauth_grants"
    __table_args__ = (
        Index("ix_oauth_grants_producer_id", "producer_id"),
        Index("ix_oauth_grants_user_id", "user_id"),
        # MEH-2109 customer ordering: an owner grant names her business; a
        # customer grant (orders in an AI chat) names none.
        Index("ix_oauth_grants_user_id_audience", "user_id", "audience"),
        CheckConstraint(
            # 'admin' (10/12/2026): Sapir's admin MCP connection, no business.
            "audience IN ('owner', 'customer', 'admin')",
            name="oauth_grants_audience_check",
        ),
        CheckConstraint(
            "(audience = 'owner') = (producer_id IS NOT NULL)",
            name="oauth_grants_audience_producer_check",
        ),
        CheckConstraint(
            "customer_details_since IS NULL OR audience = 'owner'",
            name="oauth_grants_customer_details_owner_check",
        ),
    )

    # Typed columns (SQLAlchemy 2.0 Mapped): a new model, so mypy --strict
    # holds it (code-execution.md §17).
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    # Which MCP server the grant opens: "owner" (/mcp/owner, her business)
    # or "customer" (/mcp/customer, her own orders). A token of one never
    # opens the other (services/oauth_server.py filters on it).
    audience: Mapped[str] = mapped_column(
        String(10), nullable=False, default="owner", server_default=text("'owner'")
    )
    # Set for an owner grant, NULL for a customer grant (the CHECK above).
    producer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=True,
    )
    # What the AI app sent as client_id: a self-contained signed id for a
    # dynamically registered client, or the https URL of its metadata
    # document (CIMD). Kept to recognise the app on refresh and to show it.
    client_id: Mapped[str] = mapped_column(String(1024), nullable=False)
    client_name: Mapped[str] = mapped_column(String(200), nullable=False)
    scope: Mapped[str] = mapped_column(String(200), nullable=False)
    # When the owner let this app see customer details (a name, what a customer
    # wrote on an order, the customer list), NULL = never or switched off (refs
    # MEH-2109, Sapir 27/12). Hers to switch on the consent page and in her
    # settings, never the app's to ask for: that is why it is not a scope.
    # Owner grants only (the CHECK above).
    customer_details_since: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # The user's token_version when she approved: «התנתקות מכל המכשירים»
    # bumps it and so ends every connection too.
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )
    last_used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)

    # The authorization code: single use, five minutes. code_used_at stays set
    # so a second use is seen (and ends the connection, RFC 6749 §4.1.2).
    code_hash: Mapped[str | None] = mapped_column(
        String(64), nullable=True, unique=True
    )
    code_expires_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    code_used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    code_challenge: Mapped[str | None] = mapped_column(String(128), nullable=True)
    redirect_uri: Mapped[str] = mapped_column(String(512), nullable=False)

    access_token_hash: Mapped[str | None] = mapped_column(
        String(64), nullable=True, unique=True
    )
    access_expires_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    refresh_token_hash: Mapped[str | None] = mapped_column(
        String(64), nullable=True, unique=True
    )
    refresh_expires_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # The refresh token this one replaced, to see a replay (OAuth 2.1 §4.3.1).
    previous_refresh_hash: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )
    refreshed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class EndedSession(Base):
    """A sign-in session ended before its tokens expired: a logout, or a new
    sign-in over the old one (ASVS 5.0 V7.4.1, MEH-4467). Not a list of live
    sessions, and nothing about a person: a random id and a date. Written and
    read by app/auth.py; services/retention_purge.py deletes expired rows."""

    __tablename__ = "ended_sessions"
    __table_args__ = (Index("ix_ended_sessions_expires_at", "expires_at"),)

    # The `sid` claim every token of the session carries.
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    # When the last token of the session has expired by itself.
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
