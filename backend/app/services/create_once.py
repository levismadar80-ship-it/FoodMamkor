# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   create_once
Purpose:  A create that was saved but whose answer never arrived is sent again
          by the browser with the same `Idempotency-Key` header. This gives the
          row an id computed from that key and its owner, so the second request
          finds the first one's row and answers with it instead of adding a
          copy. No table or column of its own: the row's id is the record.
Touches:  reads the model it is given; a transaction advisory lock per key, so
          a second request that arrives while the first still runs waits for it.
Does NOT: compare contents. Another key, or no key (an older browser, the MCP
          tools), always creates a new row: a deliberate duplicate stays
          possible. Orders have their own key column
          (services/product_order_create.py `_replayed`).
Related:  frontend/lib/create-once.js (sends the key) · used by the routes that
          add a bag reservation, a bag, an event, a workshop, a group buy, a
          product, a recipe or a business's question
History:  2026-12-27 (creation)
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, Generic, TypeVar, cast
from uuid import UUID, uuid5

from fastapi import Request
from sqlalchemy import event, inspect, text
from sqlalchemy.orm import Session

HEADER = "Idempotency-Key"

Row = TypeVar("Row")


def nth_id(row_id: UUID, n: int) -> UUID:
    """The id of the n-th row one create adds (a weekly series); 0 is the row itself."""
    return row_id if n == 0 else uuid5(row_id, str(n))


class CreateOnce(Generic[Row]):
    """`saved`: the row an earlier try with this key already created."""

    def __init__(self, model: type[Row], row_id: UUID | None, saved: Row | None):
        self.model = model
        self.row_id = row_id
        self.saved = saved

    def count(self, db: Session, most: int) -> int:
        """How many of the rows that create added (at most `most`) are still there."""
        if self.row_id is None:
            return 0
        ids = [nth_id(self.row_id, n) for n in range(most)]
        return db.query(self.model).filter(self.model.id.in_(ids)).count()  # type: ignore[attr-defined]  # every mapped model has it

    @contextmanager
    def naming(self, db: Session) -> Iterator[None]:
        """Rows of the model added inside get the key's ids. The create
        services stay as they are, also for the callers that send no key."""
        row_id = self.row_id
        if row_id is None:
            yield
            return

        def give_ids(session: Session, *_: Any) -> None:
            fresh = [o for o in session.new if isinstance(o, self.model)]
            fresh.sort(key=lambda o: cast(Any, inspect(o)).insert_order or 0)
            for n, obj in enumerate(fresh):
                obj.id = nth_id(row_id, n)  # type: ignore[attr-defined]  # every mapped model has it

        event.listen(db, "before_flush", give_ids)
        try:
            yield
        finally:
            event.remove(db, "before_flush", give_ids)


def _sent_key(request: Request) -> UUID | None:
    try:
        return UUID(request.headers.get(HEADER, ""))
    except ValueError:
        return None


def look(
    request: Request, db: Session, model: type[Row], owner_id: Any, *live: Any
) -> CreateOnce[Row]:
    """What this request's key already created for `owner_id`. `live`: filters
    a row must pass to count as the answer; one the owner cancelled or removed
    since does not, and the create then makes a new row."""
    key = _sent_key(request)
    if key is None:
        return CreateOnce(model, None, None)
    table = model.__tablename__  # type: ignore[attr-defined]  # every mapped model has it
    row_id = uuid5(key, f"{table}:{owner_id}")
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
        {"k": f"create-once:{row_id}"},
    )
    mine = db.query(model).filter(model.id == row_id)  # type: ignore[attr-defined]  # every mapped model has it
    saved = mine.filter(*live).first()
    if saved is None and mine.first() is not None:
        return CreateOnce(model, None, None)
    return CreateOnce(model, row_id, saved)
