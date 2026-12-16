# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3740 PR)
"""
Module:   form_fill (schemas)
Purpose:  The shared «fill the form from text» route (MEH-3740): the owner's
          free text in, a draft of one dashboard form out. Nothing is saved.
Does NOT: validate the draft as a write — the owner's approved fields go
          through the form's own route (recipes: POST/PATCH
          /producers/me/recipes) with its validation and moderation.
Related:  app/services/form_filler.py · app/routers/form_fill.py ·
          app/schemas/page_fill.py (same text limits)
History:  MEH-3740 (creation) · MEH-3752 (a list of windows) · MEH-4057 (zones)
"""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.page_fill import TEXT_MAX, PageFillIn

# REUSES: schemas/page_fill.py — the same 20–6,000 characters and the same
# stripped-text validator; the screen keeps the button off under 20.
FormFillIn = PageFillIn


class FormFillOut(BaseModel):
    """Field key -> value. A field the text does not state is null, or an
    empty list for a list field; the form decides which keys it reads."""

    form: str
    # MEH-3752: order_setup's `windows` is a list of {weekday, start_time,
    # end_time, fulfilment}.
    # MEH-4057: delivery's `zones` is a list of {cities: [..], delivery_fee,
    # free_delivery_above, delivery_min_order}, a term null when not stated.
    draft: dict[
        str,
        str | int | list[str] | list[dict[str, str | int | list[str] | None]] | None,
    ]


class FormFillImageOut(BaseModel):
    """MEH-3751 follow-up (04/12): the text read off a post's photo. The
    screen puts it in the box and reads the draft from it as from pasted
    text; "" = the photo had no readable text."""

    text: str


class PricingNow(BaseModel):
    """MEH-4124: the calculator's numbers as they are, sent with a question so
    the answer can use them. Context for the model only; nothing is stored."""

    ingredients: float | None = Field(None, ge=0, le=1_000_000)
    units: float | None = Field(None, ge=0, le=1_000_000)
    waste_pct: float | None = Field(None, ge=0, le=100)
    minutes: float | None = Field(None, ge=0, le=1_000_000)
    hourly_rate: float | None = Field(None, ge=0, le=1_000_000)
    packaging: float | None = Field(None, ge=0, le=1_000_000)
    delivery: float | None = Field(None, ge=0, le=1_000_000)
    quantity: float | None = Field(None, ge=0, le=1_000_000)
    overhead_pct: float | None = Field(None, ge=0, le=1000)
    profit_pct: float | None = Field(None, ge=0, le=1000)
    fee_pct: float | None = Field(None, ge=0, le=100)
    pack_size: float | None = Field(None, ge=0, le=1_000_000)


class PricingFillIn(BaseModel):
    """A description, a pasted message, a fix («המשלוח בעצם 100») or a
    question («כמה רווח מקובל?»): so 3 characters, not the page fill's 20."""

    text: str = Field(..., min_length=3, max_length=TEXT_MAX)
    now: PricingNow | None = None


class PricingDraft(BaseModel):
    """MEH-4124 «ספרו במילים»: the pricing calculator's numbers from the
    owner's text. A number the text does not write is None (the screen asks
    for it); see services/pricing_reader.py."""

    ingredients: float | None = None
    # A decimal when she sells by weight: kilos per batch (10/12).
    units: float | None = None
    waste_pct: float | None = None
    minutes: int | None = None
    hourly_rate: float | None = None
    packaging: float | None = None
    delivery: float | None = None
    quantity: int | None = None
    overhead_pct: float | None = None
    profit_pct: float | None = None
    fee_pct: float | None = None
    # 10/12: units sold together in one pack («מארז של 6»).
    pack_size: int | None = None
    vat: Literal["exempt", "licensed"] | None = None
    # A short answer when the text asked a question; never changes a number.
    answer: str | None = None


class PricingFillOut(BaseModel):
    draft: PricingDraft
