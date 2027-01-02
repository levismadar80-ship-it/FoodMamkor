# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   admin_requests (schemas)
Purpose:  The admin screen «פניות»: one request as the list shows it, and the
          mark «נענה» with its undo.
Does NOT: hold the rules of what waits (services/request_inbox.py).
Related:  backend/app/routers/admin_requests.py.
History:  MEH-4467 (creation).
"""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field

RequestSource = Literal[
    "contact", "wrong_info", "review_report", "new_link", "whatsapp"
]
#: The most rows one press of «נענה» marks.
IDS_MAX = 500


class AdminRequestOut(BaseModel):
    """`ids`: the stored rows behind the item, more than one when a person sent
    several WhatsApp messages. A report has no name or address here."""

    ids: list[UUID]
    source: RequestSource
    name: str = ""
    email: str = ""
    phone: str = ""
    text: str = ""
    producer_id: UUID | None = None
    producer_name: str = ""
    # MEH-4118: a message about an order: how many such messages about this
    # business in the last 90 days (request_inbox.ORDER_PROBLEM_DAYS).
    order_problems: int = 0
    sent_at: datetime
    answered_at: datetime | None = None


class AdminRequestMark(BaseModel):
    source: RequestSource
    ids: Annotated[list[UUID], Field(min_length=1, max_length=IDS_MAX)]
    answered: bool
