# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   ownerless_draft
Purpose:  Reads a draft page that no account owns yet, or refuses.
Does NOT: hold a route; routers/producer_draft_preview.py does.
Related:  backend/app/routers/producer_draft_preview.py.
History:  Moved out of routers/producer_draft_preview.py, unchanged, because other files use it too (MEH-4467).
"""

from app.models import Producer
from app.services.business_owner import has_owner
from sqlalchemy.orm import Session


def _ownerless_draft(db: Session, producer: Producer) -> bool:
    # A draft with an owner is hers: she sees it in her dashboard preview and
    # she is the one who submits it. Neither route here is for that row.
    # `kind` mirrors the live page's own gate (producers.get_producer): an
    # organizer row has no business page, so it has no preview of one and is
    # not published as one.
    if producer.status != "draft" or producer.kind != "producer":
        return False
    return not has_owner(db, producer.id)
