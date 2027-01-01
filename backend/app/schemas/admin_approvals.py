# guard-ok: new module; Sapir adds this file to [tool.mypy].files (backend/pyproject.toml is edit-denied for CC)
"""
Module:   admin_approvals
Purpose:  Shapes of the one approval list (GET /admin/approvals): an item, what
          it shows, what may be done with it, and the values a decision sends
          back so nobody decides about something that changed since.
Does NOT: hold the decisions themselves: each kind keeps its own route.
Related:  services/approval_queue.py (builds them) ·
          frontend/lib/api-responses-approvals.js (the reader).
History:  MEH-2359 (creation).
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.schemas.group_buys_requests import NameTakenByOut
from app.schemas.producer_video import VideoOut

ApprovalKind = Literal[
    "report",
    "business",
    "name",
    "certificate",
    "stamp",
    "sheet",
    "recipe",
    "experience",
    "video",
    "praise",
    "category",
]


class ApprovalReason(BaseModel):
    key: str
    label: str


class ApprovalHistory(BaseModel):
    """What the admin already decided about this business. `approved` and
    `rejected` count earlier decisions of the same kind; for a report they are
    earlier reports that were closed (resolved / dismissed)."""

    registered_at: datetime | None = None
    approved: int = 0
    rejected: int = 0


class ApprovalBusiness(BaseModel):
    id: UUID
    name: str
    slug: str | None = None
    status: str
    city: str | None = None


class ApprovalReportLine(BaseModel):
    id: UUID
    reason: str
    category: str | None = None
    guest: bool
    created_at: datetime


class ApprovalReported(BaseModel):
    target_kind: str
    target_id: UUID | None = None
    target_title: str | None = None
    target_path: str | None = None
    # What «להוריד מהאתר» can do for this target; None = only by hand.
    take_down: Literal["business", "recipe", "experience"] | None = None
    lines: list[ApprovalReportLine]


class ApprovalNewBusiness(BaseModel):
    description: str | None = None
    phone: str | None = None
    categories: list[str] = []
    products: int = 0
    missing: list[str] = []
    same_as: list[ApprovalBusiness] = []
    resubmitted: bool = False
    # Why the approval would be refused right now, in the admin's words.
    blocked: str | None = None
    # No English address yet: the one she confirms with the approval.
    suggested_slug: str | None = None


class ApprovalName(BaseModel):
    current: str
    requested: str
    note: str | None = None
    taken_by: list[NameTakenByOut] = []


class ApprovalCertificate(BaseModel):
    badge_code: str
    supervisor_name: str | None = None
    cert_url: str | None = None


class ApprovalStamp(BaseModel):
    product_name: str
    supervisor: str
    stamp_url: str


class ApprovalSheetProduct(BaseModel):
    id: UUID
    name: str
    description: str | None = None
    price: float | None = None
    price_unit: str | None = None
    # Sent back with the approval: the words and the price on her screen.
    seen: str


class ApprovalText(BaseModel):
    """A recipe or a workshop: the words a visitor will read."""

    title: str
    sections: list[str] = []
    ai_note: str | None = None
    updated_at: datetime | None = None


class ApprovalCategory(BaseModel):
    requested: str
    examples: list[str] = []
    request_ids: list[UUID]


class ApprovalItem(BaseModel):
    # Stable across reads: the screen keeps its place by it.
    key: str
    kind: ApprovalKind
    id: str
    business: ApprovalBusiness | None = None
    waiting_since: datetime | None = None
    urgent: bool = False
    # Which sentence «למה זה אצלך» shows (he.json admin.approvals.why.<why>).
    why: str
    images: list[str] = []
    history: ApprovalHistory | None = None
    reasons: list[ApprovalReason] = []
    # True only where the business gets the reason by email.
    reason_is_emailed: bool = False
    can_note: bool = False
    # Exactly one of these is set, by kind.
    report: ApprovalReported | None = None
    new_business: ApprovalNewBusiness | None = None
    name: ApprovalName | None = None
    certificate: ApprovalCertificate | None = None
    stamp: ApprovalStamp | None = None
    sheet: list[ApprovalSheetProduct] | None = None
    content: ApprovalText | None = None
    video: VideoOut | None = None
    category: ApprovalCategory | None = None


class ApprovalQueueOut(BaseModel):
    total: int
    items: list[ApprovalItem]
