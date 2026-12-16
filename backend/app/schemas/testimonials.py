# guard-ok: not in [tool.mypy].files — kept beside services/testimonials.py, which imports untyped app/limits.py (MEH-4271)
"""
Module:   testimonials (schemas)
Purpose:  Request and response bodies for customer-praise screenshots
          (MEH-4271).
Does NOT: the public side — ProducerDetailOut.testimonial_images (approved
          URLs only) lives in schemas/producer_out.py.
Related:  app/routers/testimonials.py · app/services/testimonials.py
History:  MEH-4271 (creation)
"""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel


class TestimonialOut(BaseModel):
    id: str
    url: str
    status: Literal["pending", "approved", "rejected"]
    created_at: str


class TestimonialStatusIn(BaseModel):
    # An admin decides; «pending» is never set by hand.
    status: Literal["approved", "rejected"]


class TestimonialQueueRow(BaseModel):
    producer_id: UUID
    producer_name: str
    items: list[TestimonialOut]  # all in the status the queue was asked for
