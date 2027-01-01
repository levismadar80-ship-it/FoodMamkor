# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   producer_name_taken
Purpose:  Mark a requested business name that another business already uses.
Does NOT: hold a route; routers/producer_name_requests.py does.
Related:  backend/app/routers/producer_name_requests.py.
History:  Moved out of routers/producer_name_requests.py, unchanged, because other files use it too (MEH-4467).
"""

from collections.abc import Iterable
from typing import Any

from sqlalchemy.orm import Session

from app.models.models import Producer, ProducerNameChangeRequest
from app.schemas.group_buys_requests import NameTakenByOut
from app.schemas.schemas import ProducerNameChangeRequestOut
from app.services.producer_duplicates import name_key, names_are_close


def _with_taken_by(
    db: Session, rows: Iterable[ProducerNameChangeRequest]
) -> list[ProducerNameChangeRequestOut]:
    """Each waiting request says which other businesses have that name or one
    close to it. One query for the whole queue."""
    out = [ProducerNameChangeRequestOut.model_validate(r) for r in rows]
    if not any(r.status == "pending" for r in out):
        return out
    businesses: list[Any] = db.query(Producer.id, Producer.name, Producer.status).all()
    for r in out:
        if r.status != "pending":
            continue
        key = name_key(r.requested_name)
        r.taken_by = sorted(
            (
                NameTakenByOut(
                    id=b.id, name=b.name, status=b.status, same=name_key(b.name) == key
                )
                for b in businesses
                if b.id != r.producer_id and names_are_close(b.name, r.requested_name)
            ),
            key=lambda t: (not t.same, t.name),
        )
    return out
