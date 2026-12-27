"""MEH-4455: the values of a bookkeeping stamp on a business row.

A send stamp (weekly summary, freshness email) is not a page edit, so it must
not move ``Producer.updated_at``, which feeds the sitemap ``<lastmod>`` and
«עודכן לאחרונה». A Core ``update()`` applies the column's ``onupdate`` unless
the statement sets the column itself; setting it to its own value holds it,
as ``semantic_search.py`` does.
"""

from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import Producer


def send_stamp(**columns: Any) -> dict[str, Any]:
    """``.values(**send_stamp(weekly_summary_sent_at=now))``."""
    return {**columns, "updated_at": Producer.updated_at}


def claim_stamp(db: Session, producer_id: Any, *still_due: Any, **stamp: Any) -> bool:
    """Stamp the row for THIS run; True only for the winner.

    ``still_due`` is the sender's own rule for who is due. It is checked again
    inside the UPDATE, so a second run that picked the same business before the
    first committed gets no row back (Postgres reads the row again after the
    first run's write). Committed at once so the other run can see it.
    """
    stmt = (
        update(Producer)
        .where(Producer.id == producer_id, *still_due)
        .values(**send_stamp(**stamp))
        .returning(Producer.id)
        .execution_options(synchronize_session=False)
    )
    won = db.execute(stmt).first() is not None
    db.commit()
    return won


def unclaim_stamp(
    db: Session, producer_id: Any, column: str, claimed: Any, previous: Any
) -> None:
    """Put the previous stamp back, only if it is still this run's claim."""
    db.execute(
        update(Producer)
        .where(Producer.id == producer_id, getattr(Producer, column) == claimed)
        .values(**send_stamp(**{column: previous}))
        .execution_options(synchronize_session=False)
    )
    db.commit()
