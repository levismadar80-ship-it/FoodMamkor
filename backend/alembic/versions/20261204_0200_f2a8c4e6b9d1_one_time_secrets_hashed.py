"""one-time secrets are stored as hashes only

Revision ID: f2a8c4e6b9d1
Revises: c7e3a9d1f5b2
Create Date: 2026-12-04 02:00:00.000000+00:00

Approved by Sapir 03/12/2026 (decision card «קודי אימות וקישורי איפוס יישמרו
מוצפנים»). Until now two phone-code tables and two user tokens were stored in
plaintext, so anyone who could read the database (a backup, a read-only role)
could use a live password-reset link or phone code.

* users.reset_token, users.email_verify_token: the value already stored is
  replaced by its sha256 hex IN PLACE (same column, same length 64). The app
  now hashes the token from the link before the lookup, so a link mailed
  before this revision keeps working. Postgres computes the same digest
  as services/one_time_secret.token_hash.
* phone_otp_tokens, user_phone_otp_tokens: a six-digit code needs a keyed
  hash (HMAC with the server secret), which SQL here cannot compute, so the
  codes in flight are retired instead: every unused row is marked used and
  every stored code is set to NULL. A code at most 10 minutes old stops
  working; the person asks for a new one. `code` becomes nullable and waits
  for a drop revision (Expand-Contract, ADR-007); `code_hash` is added, and
  phone_otp_tokens gains `attempts` (5 wrong guesses kill a code, as the user
  and buyer codes already did).

Downgrade: the hashes cannot be turned back into tokens, so pending reset
and verify links are cleared (NULL) and the people ask again; OTP rows with
no plaintext code are deleted (they were all retired above or hold only a
hash), then `code` is NOT NULL again. Deleting those rows also forgets
today's sends, so the per-user and per-phone daily send caps
(services/user_phone_verify) restart from zero for that day. Owner-invite
codes are retired again (an HMAC would not match the old sha256 check).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f2a8c4e6b9d1"
down_revision: Union[str, None] = "c7e3a9d1f5b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_OTP_TABLES = ("phone_otp_tokens", "user_phone_otp_tokens")


def upgrade() -> None:
    for column in ("reset_token", "email_verify_token"):
        op.execute(
            f"UPDATE users SET {column} = "
            f"encode(sha256(convert_to({column}, 'UTF8')), 'hex') "
            f"WHERE {column} IS NOT NULL"
        )

    for table in _OTP_TABLES:
        op.add_column(table, sa.Column("code_hash", sa.String(64), nullable=True))
        op.alter_column(table, "code", existing_type=sa.String(6), nullable=True)
        op.execute(f"UPDATE {table} SET used = true WHERE used = false")
        op.execute(f"UPDATE {table} SET code = NULL WHERE code IS NOT NULL")

    op.add_column(
        "phone_otp_tokens",
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
    )
    _retire_owner_invite_codes()


def _retire_owner_invite_codes() -> None:
    op.execute(
        "UPDATE producers SET owner_invite_code_hash = NULL, "
        "owner_invite_code_expires_at = NULL, owner_invite_code_attempts = NULL "
        "WHERE owner_invite_code_hash IS NOT NULL"
    )


def downgrade() -> None:
    _retire_owner_invite_codes()
    op.drop_column("phone_otp_tokens", "attempts")
    for table in _OTP_TABLES:
        op.execute(f"DELETE FROM {table} WHERE code IS NULL")
        op.alter_column(table, "code", existing_type=sa.String(6), nullable=False)
        op.drop_column(table, "code_hash")

    op.execute(
        "UPDATE users SET reset_token = NULL, reset_token_expires_at = NULL "
        "WHERE reset_token IS NOT NULL"
    )
    op.execute(
        "UPDATE users SET email_verify_token = NULL "
        "WHERE email_verify_token IS NOT NULL"
    )
