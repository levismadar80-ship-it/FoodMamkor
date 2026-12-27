# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   group_buy_state
Purpose:  The one place that writes a group buy's status, and the table of the
          moves that exist. Nine places in six files wrote it before.
Touches:  group_buys.status on the row it is given.
Does NOT: lock the row, commit, email or bill: the caller holds the lock and
          does what goes with the move.
Related:  app/services/group_buy_writes.py (what a business or an admin may
          ask for), docs/STATE_MACHINES.md
History:  MEH-4467 (creation)
"""

from app.models.models import GroupBuy

# MEH-2436: what the business may do to its own group buy. Anything not listed
# is a 409: cancelled and fulfilled are final. Since MEH-2866 an admin moves a
# group buy by exactly this table too (Sapir 10/11, state-machine audit B).
# "open -> cancelled" covers both "cancel" before the deadline and "close"
# after it: the row looks the same either way. An open group buy past its
# deadline is closed by the daily job in services/group_buy_expiry.py
# (MEH-3287).
OWNER_TRANSITIONS = frozenset(
    {
        ("open", "cancelled"),
        ("funded", "fulfilled"),
        ("funded", "cancelled"),
    }
)

# What the site does by itself, when the count reaches the goal or drops below.
_GOAL_TRANSITIONS = frozenset({("open", "funded"), ("funded", "open")})

TRANSITIONS = OWNER_TRANSITIONS | _GOAL_TRANSITIONS


def move(gb: GroupBuy, to: str) -> None:
    """Write the new status. A move outside the table is a bug in the caller
    (a person's request was refused with a 409 before this), so it raises."""
    if (str(gb.status), to) not in TRANSITIONS:
        raise ValueError(f"group buy cannot move from {gb.status} to {to}")
    gb.status = to  # type: ignore[assignment]
