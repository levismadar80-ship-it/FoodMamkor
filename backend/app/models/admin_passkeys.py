# guard-ok: backend/pyproject.toml is deny-listed for CC; the [tool.mypy].files line for this module rides in the Chrome commit of MEH-3305 chunk 2. It passes mypy --strict (PR body).
"""
Module:    models/admin_passkeys
Purpose:   Where an account's registered passkeys (WebAuthn credentials) live:
           an admin's second step, a business owner's sign-in (MEH-4467). And
           an admin's one-time recovery codes.
Touches:   admin_passkeys, admin_recovery_codes.
Does NOT:  Verify a signature or a code (that is the passkey service, chunk 3),
           and never stores a recovery code in the clear — only its hash.
Related:   alembic/versions/*_meh3305_admin_passkeys.py (the schema),
           models/users.py User (the account both tables hang off).
History:   MEH-3305 (creation — Sapir's approval 18/11: passkey for admin,
           recovery codes for a lost phone).
"""

import uuid

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    LargeBinary,
    String,
    false,
    func,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UpdatedAt
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column


class AdminPasskey(UpdatedAt, Base):
    """One registered passkey of an admin account.

    `credential_id` is the authenticator's own id and is unique across the
    table: one credential can never sign in as two accounts. `sign_count` is
    the authenticator's counter, kept to detect a cloned key (a count that
    goes backwards). Rows go with the account (ON DELETE CASCADE).
    """

    __tablename__ = "admin_passkeys"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    credential_id: Mapped[bytes] = mapped_column(
        LargeBinary, nullable=False, unique=True
    )
    public_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    sign_count: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    # From py_webauthn's registration result: the authenticator model, and
    # whether the passkey is synced (backup-eligible) and currently backed up.
    # Kept now so the settings list can say «מסונכרן» without a second migration.
    aaguid: Mapped[str | None] = mapped_column(String(36), nullable=True)
    backup_eligible: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    backup_state: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    # "internal,hybrid" — what the browser reported, passed back as a hint.
    transports: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # The admin's own label («הטלפון», «המחשב»). Never shown to anyone else.
    name: Mapped[str | None] = mapped_column(String(60), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class AdminRecoveryCode(UpdatedAt, Base):
    """One one-time recovery code, stored as a hash. `used_at` set = spent."""

    __tablename__ = "admin_recovery_codes"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    code_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
