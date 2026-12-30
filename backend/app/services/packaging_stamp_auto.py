# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-4406 PR body).
"""
Module:   packaging_stamp_auto
Purpose:  Approve a product's package stamp with no admin when the photo
          plainly shows what the owner typed (Sapir 14/12/2026: «אוטומטי רק
          כשהכול תואם»). Anything less stays 'pending' for the admin, as before.
Touches:  products.packaging_stamp_status (pending → approved, one conditional
          UPDATE) · Cloudinary over HTTPS and the Anthropic API (through
          kashrut_cert_reader) · the admin's morning digest (AUTO section).
Does NOT: reject: a doubtful reading leaves the stamp for the admin
          (routers/admin_product_stamps.py), who still sees it in her list.
          Does not touch the business's kashrut badge (ADR-022): a package
          stamp is a product fact, never «כשר» for the business.
Related:  services/packaging_stamp.py (owner writes → 'pending') ·
          services/owner_page_writes.py (queues this after the save) ·
          services/kashrut_cert_reader.py (fetch_cert_image, read_certificate).
History:  MEH-4406 (creation, 14/12/2026).

Fail-open toward review: no AI key, no budget, a photo that will not load or
any error → nothing changes and the admin reviews it, exactly as before.
"""

from __future__ import annotations

import logging
import re
from typing import Any
from uuid import UUID

from sqlalchemy import String, cast, select

from app.services import admin_audit, admin_digest, ai_budget
from app.services.kashrut_cert_reader import fetch_cert_image, read_certificate
from app.services.image_ownership import fixed_upload_pid

log = logging.getLogger(__name__)

# The short words a stamp or an owner adds around the body's name.
_FILLER = re.compile(r"^(בהשגחת|בהשגחה|השגחת|כשרות|תעודת)\s+")
_MARKS = re.compile(r"[\"'״׳`.,:;()\-–־]")
# Shorter than this, «contains» says nothing («בד» is in many names).
MIN_NAME_LETTERS = 4
# Reads a day for the whole site, out of the «menu» tier (200) that the menu
# reader and the admin's own certificate reading use too (MEH-4900).
READS_PER_DAY = 60

# The end of the admin's reject route (routers/admin_product_stamps.py), as the
# admin log writes it.
REJECT_ROUTE = "/product-stamps/{product_id}/reject"


def normalize_body(name: str | None) -> str:
    """A kashrut body's name in one spelling: no quotes, dots or dashes, one
    space between words, no leading «בהשגחת» / «כשרות», no «ה» on «רבנות»."""
    text = _MARKS.sub(" ", name or "")
    text = " ".join(text.split())
    while True:
        stripped = _FILLER.sub("", text)
        if stripped == text:
            break
        text = stripped
    return re.sub(r"(^|\s)הרבנות(\s|$)", r"\1רבנות\2", text)


def bodies_match(typed: str | None, printed: str | None) -> bool:
    """The owner's body is the printed one: equal after normalize_body, or the
    printed name holds the typed one whole (typed «בד"ץ העדה החרדית», printed
    «בד״ץ העדה החרדית ירושלים»), the typed one at least 4 letters. Never the
    other way: a typed name that says more than the stamp waits for the admin,
    because the page shows what was typed (MEH-4900)."""
    a, b = normalize_body(typed), normalize_body(printed)
    if not a or not b:
        return False
    if a == b:
        return True
    letters = len(a.replace(" ", ""))
    return letters >= MIN_NAME_LETTERS and f" {a} " in f" {b} "


def full_match(reading: dict[str, Any] | None, typed_body: str | None) -> bool:
    """Everything agrees: the photo is a package stamp, a body is printed on
    it, and it is the body the owner typed."""
    if reading is None or reading.get("packaging_stamp") is not True:
        return False
    return bodies_match(typed_body, reading.get("issuer"))


def rejection_key(producer_id: Any) -> str:
    """How the admin log names the business of a rejected stamp: a code, the
    only kind of text the log keeps (admin_audit._CODE_VALUE)."""
    return f"b-{producer_id}"


def _admin_rejected_before(db: Any, product_id: UUID) -> bool:
    """An admin once said no to a stamp of this business: from then on a
    person looks. Read from the admin log, which keeps every rejection
    (services/admin_audit.py), so a new upload does not wipe it."""
    from app.models import Product

    producer_id = db.scalar(select(Product.producer_id).where(Product.id == product_id))
    # Rejections from before the log named the business are found by product.
    products = select(cast(Product.id, String)).where(
        Product.producer_id == producer_id
    )
    return admin_audit.was_logged(
        db, REJECT_ROUTE, business=rejection_key(producer_id), targets=products
    )


def auto_review_stamp(
    product_id: UUID, stamp_url: str, supervisor: str, product_name: str
) -> bool:
    """Background task queued after an owner save that left the stamp
    'pending'. Returns True when it approved. Never raises."""
    from app.config import settings
    from app.database import SessionLocal
    from app.models import Product

    # Not a photo stored with us (MEH-4899), or nothing can read it: the admin
    # reviews, as before.
    if fixed_upload_pid(stamp_url) is None or not settings.anthropic_api_key:
        return False
    if not ai_budget.allow_share("stamp-auto", READS_PER_DAY):
        return False
    try:
        image = fetch_cert_image(stamp_url)
        reading = read_certificate(image, "") if image is not None else None
        if not full_match(reading, supervisor):
            return False
        db = SessionLocal()
        try:
            if _admin_rejected_before(db, product_id):
                return False
            # Only the exact photo, body and product that were sent to review,
            # still waiting: an owner edit in the meantime needs a new look.
            updated = (
                db.query(Product)
                .filter(
                    Product.id == product_id,
                    Product.packaging_stamp_status == "pending",
                    Product.packaging_stamp_url == stamp_url,
                    Product.packaging_supervisor == supervisor,
                    Product.name == product_name,
                )
                .update(
                    {"packaging_stamp_status": "approved"}, synchronize_session=False
                )
            )
            if updated:
                product = db.query(Product).filter(Product.id == product_id).first()
                business = getattr(product, "producer", None)
                # A test business stays out of the admin's email, as with every
                # other item that goes up on its own (content_publish.py).
                if product and business and not business.is_test:
                    admin_digest.defer_in(
                        db,
                        admin_digest.AUTO,
                        f"חותמת כשרות על אריזה: {product.name} ({supervisor})",
                    )
            db.commit()
            return bool(updated)
        finally:
            db.close()
    except Exception:  # noqa: BLE001 — a failed read leaves it for the admin
        log.exception("[STAMP-AUTO] %s left for review", product_id)
        return False
