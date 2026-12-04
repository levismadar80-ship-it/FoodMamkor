# guard-ok: not in [tool.mypy].files — imports routers/upload.py and services/testimonials.py, which read untyped app/limits.py and app/models (MEH-4271)
"""
Module:   testimonials
Purpose:  Customer-praise screenshots (MEH-4271): the owner uploads, lists and
          deletes her own; an admin approves or rejects; only approved ones
          reach the public page.
Touches:  Cloudinary (one asset per upload, the uploader's own folder),
          DB producers.testimonial_images through services/testimonials.py.
Does NOT: serve the public list (ProducerDetailOut.testimonial_images), or
          touch reviews or the rating.
Related:  app/routers/upload.py read_validated_image (size + magic bytes) and
          _upload_to_own_folder (Cloudinary, width 1200; the incoming
          transformation re-encodes the image, which drops its metadata).
History:  MEH-4271 (creation, chunk 2)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.routers.upload import (  # REUSES: one size cap, one sniff, one folder rule
    _upload_to_own_folder,
    read_validated_image,
)
from app.schemas.testimonials import (
    TestimonialOut,
    TestimonialQueueRow,
    TestimonialStatusIn,
)
from app.services import testimonials as svc

router = APIRouter(prefix="/producers/me", tags=["producer-management"])
admin_router = APIRouter(prefix="/admin", tags=["admin"])


def _my_producer(user: User, db: Session) -> Producer:
    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    if producer is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail(
                "testimonial_business_not_found", "בית העסק לא נמצא"
            ),
        )
    return producer


@router.get("/testimonials", response_model=list[TestimonialOut])
def list_my_testimonials(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return svc.entries(_my_producer(user, db))


@router.post("/testimonials", response_model=TestimonialOut, status_code=201)
@limiter.limit("30/hour")  # MEH-3022; the cap (10) bounds storage
async def upload_my_testimonial(
    request: Request,  # required by slowapi
    file: UploadFile,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = _my_producer(user, db)
    svc.check_room(producer)  # before Cloudinary, so a full list orphans nothing
    contents = await read_validated_image(file)
    url = await _upload_to_own_folder(contents, user)
    return svc.add(db, producer, url)


@router.delete("/testimonials/{testimonial_id}", status_code=204)
@limiter.limit("60/hour")  # MEH-3022
def delete_my_testimonial(
    request: Request,  # required by slowapi
    testimonial_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Response:
    svc.remove(db, _my_producer(user, db), str(testimonial_id))
    return Response(status_code=204)


@admin_router.get("/testimonials", response_model=list[TestimonialQueueRow])
def admin_testimonial_queue(
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return svc.pending_queue(db)


@admin_router.put(
    "/producers/{producer_id}/testimonials/{testimonial_id}",
    response_model=TestimonialOut,
)
def admin_set_testimonial_status(
    producer_id: UUID,
    testimonial_id: UUID,
    body: TestimonialStatusIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail(
                "testimonial_business_not_found", "בית העסק לא נמצא"
            ),
        )
    return svc.set_status(db, producer, str(testimonial_id), body.status)
