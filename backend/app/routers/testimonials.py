# guard-ok: not in [tool.mypy].files — imports routers/upload.py and services/testimonials.py, which read untyped app/limits.py and app/models (MEH-4271)
"""
Module:   testimonials
Purpose:  Customer-praise screenshots (MEH-4271): the owner uploads, lists and
          deletes her own; an admin approves or rejects; only approved ones
          reach the public page.
Touches:  Cloudflare R2 (one file per upload, people/praise/, MEH-4839),
          DB producers.testimonial_images through services/testimonials.py.
Does NOT: serve the public list (ProducerDetailOut.testimonial_images), or
          touch reviews or the rating.
Related:  app/routers/upload.py read_validated_image (size + magic bytes) and
          _store_person_photo (R2, height ≤ 4000). Every public view
          is a transformed delivery (next/image, Lightbox optimizeCloudinary).
          A removed screenshot's asset is destroyed after the commit.
History:  MEH-4271 (creation, chunk 2)
"""

from typing import Any, Literal
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
    UploadFile,
)
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer
from app.cloudinary_utils import destroy_image
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.routers.upload import (  # REUSES: one size cap, one sniff, one folder rule
    keep_person_photo,
    read_validated_image,
)
from app.schemas.testimonials import (
    TestimonialOut,
    TestimonialQueueRow,
    TestimonialStatusIn,
)
from app.services import admin_audit, change_notices, people_photos
from app.utils.db_worker import run_db_worker_anyio
from app.services import testimonials as svc
from app.services.producer_queries import get_producer_or_404

router = APIRouter(prefix="/producers/me", tags=["producer-management"])
admin_router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/testimonials", response_model=list[TestimonialOut])
def list_my_testimonials(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return svc.entries(get_producer_or_404(db, user.producer_id))


@router.post("/testimonials", response_model=TestimonialOut, status_code=201)
@limiter.limit("30/hour")  # MEH-3022; the cap (10) + destroy-on-delete bound storage
async def upload_my_testimonial(
    request: Request,  # required by slowapi
    file: UploadFile,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # MEH-4715: every DB step runs in the thread pool, off the event loop;
    # the route stays async to await the upload.
    producer = await run_db_worker_anyio(_room_for_one_more, user, db)
    contents = await read_validated_image(file)
    url = await keep_person_photo(contents, people_photos.PRAISE, producer.id)
    try:
        return await run_db_worker_anyio(svc.add, db, producer, url)
    except HTTPException:
        # Lost the race for the last slot (add re-checks under the row lock):
        # the asset just uploaded is nobody's.
        await run_db_worker_anyio(
            destroy_image, url, context="testimonials.upload lost race", db=db
        )
        raise


def _room_for_one_more(user: User, db: Session) -> Producer:
    producer = get_producer_or_404(db, user.producer_id)
    svc.check_room(producer)  # before the upload, so a full list orphans nothing
    return producer


@router.delete("/testimonials/{testimonial_id}", status_code=204)
@limiter.limit("60/hour")  # MEH-3022
def delete_my_testimonial(
    request: Request,  # required by slowapi
    testimonial_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Response:
    url = svc.remove(db, get_producer_or_404(db, user.producer_id), str(testimonial_id))
    # After the commit, and only if no row still stores it (MEH-3247).
    destroy_image(url, context="testimonials.delete", db=db)
    return Response(status_code=204)


@admin_router.get("/testimonials", response_model=list[TestimonialQueueRow])
def admin_testimonial_queue(
    status: Literal["pending", "approved"] = "pending",
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return svc.queue(db, status)


@admin_router.put(
    "/producers/{producer_id}/testimonials/{testimonial_id}",
    response_model=TestimonialOut,
)
def admin_set_testimonial_status(  # noqa: PLR0913 — FastAPI-injected parameters
    producer_id: UUID,
    testimonial_id: UUID,
    body: TestimonialStatusIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is None:
        raise HTTPException(
            status_code=404,
            # A gone business means the screenshot is gone too: one message.
            detail=api_error_detail("testimonial_not_found", "צילום ההמלצה לא נמצא"),
        )
    admin_audit.note(user, after={"status": body.status})  # MEH-4271: the decision
    entry, before = svc.set_status(db, producer, str(testimonial_id), body.status)
    change_notices.testimonial_decided(
        db, background_tasks, producer, before, body.status
    )
    return entry
