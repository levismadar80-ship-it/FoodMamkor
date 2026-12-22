"""
Module:   availability_validation
Purpose:  Server-side guards shared by every availability_state write path
          — value membership, the allowed-transition matrix, and the
          vacation return-date rules (required + not-in-the-past, in
          Israel time).
Touches:  Nothing — pure validation; callers persist.
Does NOT: write the producer row (routers/producer_me.py +
          routers/admin.py do that) and does NOT decide listing exclusion
          (app/services/producer_listing.py).
Related:  app/schemas/schemas.py:370 (AVAILABILITY_STATES),
          app/utils/clock.py (israel_today), routers/producer_me.py:344.
History:  AUD-039/040 (creation) — past vacation_until was accepted and the
          transition matrix was implicit (MEH-214).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from app.schemas.schemas import AVAILABILITY_STATES, WRITABLE_AVAILABILITY_STATES
from app.utils.clock import ISRAEL_TZ, israel_today

ON_VACATION = "on_vacation"

# Allowed-transition matrix (AUD-039 Phase 0). A producer controls their own
# availability, so every state may move to every WRITABLE state. It is encoded
# explicitly (rather than assumed) so (a) an invalid current_state can never
# silently pass, and (b) any future restriction is a one-line edit here, not a
# scattered router change.
#
# MEH-2758 / MEH-2782: both sets are the same two values (pause-only).
ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    state: frozenset(WRITABLE_AVAILABILITY_STATES) for state in AVAILABILITY_STATES
}


class AvailabilityValidationError(ValueError):
    """Raised on an invalid availability write. Carries a Hebrew message and
    a `kind` so the router can map it to the right HTTP status (400 for an
    invalid value, 422 for a semantic/return-date violation)."""

    def __init__(
        self,
        message: str,
        *,
        kind: str,
        code: str | None = None,
        params: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.kind = kind
        self.code = code
        self.params = params

    def detail(self) -> str | dict[str, object]:
        """The HTTP `detail` for this error.

        MEH-1943: an error that carries a `code` answers `{code, message,
        params}`; one that does not keeps its plain Hebrew sentence.
        """
        if self.code is None:
            return str(self)
        return {"code": self.code, "message": str(self), "params": self.params or {}}


def validate_transition(current_state: str | None, new_state: str) -> None:
    """Reject an unknown target state or a disallowed transition.

    `current_state` is `None` for a brand-new producer (any initial state
    is allowed). Raises `AvailabilityValidationError(kind="value")`.
    """
    if new_state not in WRITABLE_AVAILABILITY_STATES:
        raise AvailabilityValidationError(
            "מצב לא תקין",
            kind="value",
            code="invalid_availability_state",
            params={"allowed": list(WRITABLE_AVAILABILITY_STATES)},
        )
    if current_state is None:
        return
    if current_state not in ALLOWED_TRANSITIONS:
        # Defensive: a producer row carrying a state outside the enum (legacy
        # drift) — treat as no constraint rather than locking them out.
        return
    if new_state not in ALLOWED_TRANSITIONS[current_state]:
        # MEH-1943: the two states are internal enum values — they go to
        # params, never into the sentence the business owner reads.
        raise AvailabilityValidationError(
            "אי אפשר לעבור למצב הזה עכשיו",
            kind="value",
            code="invalid_availability_transition",
            params={"from": current_state, "to": new_state},
        )


def resolve_vacation_until(new_state: str, vacation_until: date | None) -> date | None:
    """Validate + normalize the return date for a write.

    - `on_vacation` with a date: the date must not be in the past (compared
      against Israel local date, not the server's UTC date).
    - `on_vacation` with no date is «סגור זמנית» (MEH-4571, Google's
      «temporarily closed»): paused with no return date. Accepted.
    - Any other state clears `vacation_until` to `None`.

    Raises `AvailabilityValidationError(kind="return_date")` on a past date.
    """
    if new_state != ON_VACATION:
        return None
    if vacation_until is None:
        return None
    if vacation_until < israel_today():
        raise AvailabilityValidationError(
            "תאריך החזרה לחופשה חייב להיות עתידי", kind="return_date"
        )
    return vacation_until


def opening_soon(producer: Any) -> bool:
    """MEH-4571: «נפתח בקרוב» — the business has not opened yet (its
    `opening_date` is after today, Israel calendar). The opening day is open,
    so the state ends by itself. Frontend twin: lib/availability.js
    isOpeningSoon. Readers: product_order_menu.takes_orders (+ its SQL twin
    producer_listing.site_orders_condition), the chat context, the MCP card."""
    opens = getattr(producer, "opening_date", None)
    return bool(opens is not None and opens > israel_today())


def confirmation_still_holds(
    confirmed_at: datetime | None, state: str | None, vacation_until: date | None
) -> datetime | None:
    """MEH-2697 decision 3 (3/12): the «עדיין נכון» stamp, or None when it no
    longer vouches for what the page says.

    A vacation whose return date has passed shows the business as open again.
    A stamp given on or before that date confirmed «on vacation», not «open»,
    so it is dropped until the owner confirms again; a later stamp confirmed
    what she saw and stays. Every reader of the stamp (the public payload and
    the owner's dashboard) goes through here.
    """
    if (
        confirmed_at is not None
        and state == ON_VACATION
        and vacation_until is not None
        and vacation_until < israel_today()
        and confirmed_at.astimezone(ISRAEL_TZ).date() <= vacation_until
    ):
        return None
    return confirmed_at
