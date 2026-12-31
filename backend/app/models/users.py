# guard-ok: moved out of models/models.py whole (file-size limit, MEH-4467); its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   models/users
Purpose:  The `users` table: an account, its sign-in fields, role, and the
          business it owns or staffs.
Does NOT: hold Producer or the other core tables (models/models.py), which
          re-exports User, so `from app.models.models import User` still works.
History:  MEH-4467 (moved whole from models/models.py when the typed columns
          took it past the 1,500-line limit; no change in the class).
"""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.database import Base
from app.models.pending_email import PendingEmail
from app.models.utc_datetime import SiteLanguage, UpdatedAt, UtcDateTime, false_flag
from app.utils.clock import utc_now


class User(PendingEmail, SiteLanguage, UpdatedAt, Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)

    # Refs MEH-4259: one stored form per address (trimmed, lowercased), on every
    # write path, so a capital letter can't open a second account. Old rows keep
    # their case until rewritten; lookups go through signup_race.user_by_email.
    @validates("email")
    def _canonical_email(self, _key: str, value: str | None) -> str | None:
        return value.strip().lower() if isinstance(value, str) else value

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    password_hash: Mapped[str | None] = mapped_column(
        String(200), nullable=True
    )  # nullable for Google OAuth users
    city: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(20))
    role: Mapped[str | None] = mapped_column(
        String(20), default="consumer"
    )  # consumer | producer | admin
    producer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    google_id: Mapped[str | None] = mapped_column(
        String(200), unique=True, nullable=True
    )
    apple_id: Mapped[str | None] = mapped_column(
        String(200), unique=True, nullable=True
    )
    is_blocked: Mapped[bool] = false_flag()
    # MEH-2952 (MEH-2892 §C.3): a test identity for the post-release smoke.
    # Same rules as Producer.is_test: NOT NULL + server default false
    # (revision b8cb5480552f), written only by the seed script and an admin
    # toggle (chunk 4), never exposed in a public response.
    is_test: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    created_at: Mapped[datetime | None] = mapped_column(UtcDateTime, default=utc_now)
    # Analytics (feature/producer-analytics): updated on every authenticated
    # request via a tiny middleware in main.py. Used to compute daily-active-user
    # counts on the /admin/dashboard. Nullable for pre-existing users who
    # haven't made a request yet after this column was added.
    last_active_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True, index=True
    )
    # MEH-143: one account / multiple roles. True once the user has ever
    # registered a producer, even if role is later changed by admin.
    is_producer: Mapped[bool] = false_flag()
    # MEH-138: profile photo. Populated from Google OAuth picture on first
    # login, or via manual upload through POST /upload/avatar.
    avatar_url: Mapped[str | None] = mapped_column(String, nullable=True)
    # MEH-166: password reset. Token is a 32-byte URL-safe random string,
    # expires 1 hour after issue, cleared on redeem or re-issue.
    reset_token: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )
    reset_token_expires_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-1995: evidence that this user accepted the terms, and which version.
    # Mirrors the Producer.declared_at / declaration_version pair (see ~:188) —
    # same shape, same rationale, same Expand-only treatment (ADR-007).
    #
    # Both nullable with NO backfill, and that is deliberate rather than lazy:
    # NULL means "we hold no record of acceptance", which is the truth for
    # every user created before this column existed. Writing a retroactive
    # timestamp would assert she agreed at a moment we cannot evidence — worse
    # than an honest NULL, because it manufactures the very proof the column
    # exists to provide.
    #
    # Stamped on ALL THREE password paths (auth.py): consumer register, producer
    # register, and the MEH-143 producer UPGRADE — which mutates current_user
    # instead of constructing a User, and so fell outside the "enumerate every
    # User(...) site" sweep and shipped briefly with the consent discarded. The
    # right question is which routes COLLECT consent, not which build a User.
    # (This comment said "the two password-registration paths" until the upgrade
    # stamp landed; a stale count here is the same enumeration error that caused
    # the bug, so it is worth keeping exact.) The three OAuth account-creation
    # paths present no checkbox at all, so there is no consent event to record
    # there — see the OAuth gap noted on MEH-1995; a product decision, not a gap.
    # DO NOT expose in UserOut — audit-only (MEH-1995). Deliberately absent from
    # every response schema, admin included. This is STRICTER than the sibling
    # pair, NOT a mirror of it: declared_at / declaration_version ARE admin-
    # visible via ProducerAdminOut (schemas.py:2313-2314), while these two are
    # exposed nowhere. Phrasing matters here — "mirroring the sibling's admin-
    # only treatment" would invite a future ADR-006 R2 parity sweep to "restore
    # parity" by publishing a consent timestamp on an admin payload, which is
    # the exact outcome this comment exists to prevent (docs/DATA.md agrees:
    # "stricter than the sibling pair, which is admin-visible").
    # Both UserOut and UserAdminOut
    # enumerate fields explicitly and Pydantic v2 from_attributes maps only
    # declared fields, so these cannot surface by accident — this comment records
    # the omission as intentional so a future ADR-006 R2 parity sweep does not
    # "fix" it by publishing a consent timestamp on a public profile payload.
    terms_accepted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    terms_version: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # MEH-206: logout-all-devices. Encoded as `tv` claim in JWT.
    # POST /auth/logout-all-devices increments this; old tokens with a
    # stale `tv` value are rejected. Fail-open: tokens without a `tv`
    # claim (issued before this column) are still accepted.
    token_version: Mapped[int] = mapped_column(
        Integer, default=1, nullable=False, server_default="1"
    )
    # MEH-305: timestamp of last password change. Compared against the
    # `iat` claim in get_current_user / /auth/refresh — tokens issued
    # before the password change are rejected. NULL = never changed
    # (or pre-MEH-305 user) — fail-open, no token rejection.
    password_changed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    # MEH-192: email verification. Token is cleared on successful verify.
    email_verified: Mapped[bool] = false_flag()
    # MEH-3301 (D14): WhatsApp alerts go only to a phone the user verified
    # with a code (user_phone_otp_tokens). `phone_verified_at` is when THIS
    # `phone` was verified — a phone change clears it. `whatsapp_consent_at`
    # is when she agreed to WhatsApp updates; «הסר» clears it. Both nullable,
    # no backfill: NULL = no evidence, which is the truth for every existing
    # row (same reasoning as terms_accepted_at above). Not in any response
    # schema yet; MEH-3302 decides what the profile shows.
    phone_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    whatsapp_consent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    @property
    def phone_verified(self) -> bool:
        """MEH-3302: the CURRENT phone is verified (UserOut exposes this bool,
        never the timestamps)."""
        return bool(self.phone and self.phone_verified_at is not None)

    @property
    def whatsapp_ready(self) -> bool:
        """MEH-3302: verified AND standing consent — the fire_alerts gate
        (user_phone_verify.can_get_whatsapp). False after «הסר» even though
        the phone stays verified, so the panel offers a new code."""
        return self.phone_verified and self.whatsapp_consent_at is not None

    email_verify_token: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )
    email_verify_expires: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-2644: rescue-bag no-shows. The pilot blocks new reservations after
    # the SECOND no_show inside 30 days, so the window is what decides and
    # `rescue_orders.status` is the authority; this is the cheap denormalised
    # counter the 422 gate checks first, and the number the admin reset
    # endpoint zeroes. NOT NULL DEFAULT 0 — every pre-existing account has
    # had zero no-shows, so there is nothing to backfill.
    rescue_no_show_count: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False, server_default="0"
    )
    # MEH-2646: when an admin released this buyer's rescue-bag block. The 422
    # gate counts only no-shows whose offer `pickup_end` falls AFTER this
    # moment, so one write releases a buyer without deleting the no-show
    # history the chunk-5 metrics read. NULL = never cleared.
    rescue_block_cleared_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-3735: the same release, for the group-buy no-show count, which is
    # separate from the rescue one (services/group_buy_no_show.py).
    group_buy_block_cleared_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )

    # MEH-2974: `foreign_keys` is REQUIRED here, and the requirement arrived
    # with `producers.owner_invite_created_by`. There are now two foreign-key
    # paths between `users` and `producers` — this column, and that one — so
    # SQLAlchemy cannot infer which one joins this relationship and raises
    # AmbiguousForeignKeysError while MAPPING, i.e. on the first ORM query of
    # the process, for every caller, not only the invite's own. Same
    # disambiguation, same reason, as `Product.producer` (:1202, MEH-2137).
    # DO NOT remove it.
    producer = relationship("Producer", foreign_keys="User.producer_id")
    favorites = relationship(
        "Favorite", back_populates="user", cascade="all, delete-orphan"
    )

    @property
    def is_oauth(self) -> bool:
        """MEH-16: True when the user signed up via OAuth (no local
        password). Consumed by UserOut → /settings to hide the
        password-change form for accounts that have no password_hash.
        """
        return not self.password_hash

    @property
    def oauth_provider(self) -> str | None:
        """MEH-3248: which provider an account without a password signs in
        with, so /settings knows which button confirms a deletion. Google
        wins when both are linked — verify_deletion_credentials checks the
        same order."""
        if self.google_id:
            return "google"
        if self.apple_id:
            return "apple"
        return None
