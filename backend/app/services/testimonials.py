# guard-ok: not in [tool.mypy].files — it imports app/limits.py and app/models, which are untyped and would be reported as this file's (same reason as schemas/product_organize.py, MEH-3055)
"""
Module:   testimonials
Purpose:  The one owner of producers.testimonial_images (MEH-4271): customer
          praise screenshots a business uploads, an admin approves, and the
          public page shows under «עליי» with a fixed label.
Touches:  DB producers.testimonial_images (JSONB) under a row lock.
Does NOT: upload bytes (routers/testimonials.py via routers/upload.py), render
          anything, or touch reviews / avg_rating / reviews_count — a
          screenshot is never a review.
Related:  app/limits.py MAX_TESTIMONIAL_IMAGES · alembic f1a3c5e7b9d2 ·
          schemas/producer_out.py ProducerDetailOut.testimonial_images (the
          public filter: approved only)
History:  MEH-4271 (creation, chunk 2)
"""

import uuid
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.api_errors import api_error_detail
from app.limits import MAX_TESTIMONIAL_IMAGES
from app.models import Producer
from app.utils.clock import utc_now

STATUSES = ("pending", "approved", "rejected")
ADMIN_STATUSES = ("approved", "rejected")


def entries(producer: Producer) -> list[dict[str, Any]]:
    raw: Any = producer.testimonial_images or []
    return [dict(e) for e in raw if isinstance(e, dict)]


def approved_urls(raw: Any) -> list[str]:
    """The public view. Anything not explicitly approved stays private."""
    return [
        str(e["url"])
        for e in (raw or [])
        if isinstance(e, dict) and e.get("status") == "approved" and e.get("url")
    ]


def _save(db: Session, producer: Producer, items: list[dict[str, Any]]) -> None:
    producer.testimonial_images = items or None  # type: ignore[assignment]
    flag_modified(producer, "testimonial_images")
    db.commit()


def _not_found() -> HTTPException:
    return HTTPException(
        status_code=404,
        detail=api_error_detail("testimonial_not_found", "צילום ההמלצה לא נמצא"),
    )


def check_room(producer: Producer) -> None:
    """Before the upload: refuse early so no photo is stored for nothing."""
    if len(entries(producer)) >= MAX_TESTIMONIAL_IMAGES:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "testimonial_cap",
                "אפשר להעלות עד {max} צילומי המלצות. כדי להוסיף צילום חדש, צריך קודם למחוק אחד.",
                max=MAX_TESTIMONIAL_IMAGES,
            ),
        )


def add(db: Session, producer: Producer, url: str) -> dict[str, Any]:
    db.refresh(
        producer, with_for_update=True
    )  # two uploads at once cannot pass the cap
    check_room(producer)
    item = {
        "id": str(uuid.uuid4()),
        "url": url,
        "status": "pending",
        "created_at": utc_now().isoformat(),
    }
    _save(db, producer, [*entries(producer), item])
    return item


def remove(db: Session, producer: Producer, testimonial_id: str) -> str | None:
    """Drop one entry; return its URL so the caller destroys the asset after
    this commit (the external-cleanup rule, MEH-375)."""
    db.refresh(producer, with_for_update=True)
    items = entries(producer)
    kept = [e for e in items if e.get("id") != testimonial_id]
    if len(kept) == len(items):
        raise _not_found()
    _save(db, producer, kept)
    gone = next(e for e in items if e.get("id") == testimonial_id)
    url = gone.get("url")
    return url if isinstance(url, str) else None


def set_status(
    db: Session, producer: Producer, testimonial_id: str, status: str
) -> dict[str, Any]:
    db.refresh(producer, with_for_update=True)
    # Here, not at the top: the schemas import this module, and the notices need them.
    from app.services.change_notices import testimonial_decided  # noqa: PLC0415

    items = entries(producer)
    for e in items:
        if e.get("id") == testimonial_id:
            before, e["status"] = str(e.get("status")), status
            testimonial_decided(db, producer, before, status)
            _save(db, producer, items)
            return e
    raise _not_found()


def queue(db: Session, status: str = "pending") -> list[dict[str, Any]]:
    """Businesses with at least one screenshot in `status`, oldest upload
    first. "pending" is the admin's to-do list; "approved" is what is live on
    the pages, so she can take one down (MEH-4271 review)."""
    rows = (
        db.query(Producer)
        .filter(Producer.testimonial_images.contains([{"status": status}]))
        .all()
    )
    out: list[dict[str, Any]] = []
    oldest: dict[int, str] = {}
    for p in rows:
        items = [e for e in entries(p) if e.get("status") == status]
        oldest[len(out)] = min(str(e.get("created_at", "")) for e in items)
        out.append({"producer_id": p.id, "producer_name": p.name, "items": items})
    order = sorted(range(len(out)), key=oldest.__getitem__)
    return [out[i] for i in order]
