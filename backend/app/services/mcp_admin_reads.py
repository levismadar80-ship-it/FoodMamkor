"""
Module:   mcp_admin_reads
Purpose:  What the admin MCP read tools add to a business or lead row beyond
          the bare columns (MEH-4612): the Hebrew status the admin screens
          show, the section links of the edit page, the review queue's
          duplicate / missing / risk fields, and the fuller business view
          (categories, products, upcoming events, images, order state).
Touches:  reads producers, events, products, producer_order_settings.
Does NOT: decide what a business lacks (services/submission_gate.py),
          what counts as a duplicate (services/producer_duplicates.py), or
          write anything.
Related:  services/mcp_admin_tools.py (calls these) ·
          services/mcp_output_docs_admin.py (a sentence per field) ·
          tests/test_meh4612_admin_mcp_reads.py.
History:  16/12/2026 (MEH-4612 items 8 and 9).
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from sqlalchemy.orm import Session

from app.models import Event, Producer, Product
from app.models.product_orders import ProducerOrderSettings
from app.services.admin_draft_missing import missing_items_for
from app.services.mcp_directory import site_url
from app.services.producer_duplicates import name_key, phone_key
from app.services.submission_gate import submission_missing_items
from app.utils.clock import israel_iso, israel_today

# The words the admin screens use: frontend/messages/he.json,
# admin.producers.status_label and admin.outreach.status. A test loads the
# JSON and holds these equal, so a renamed label cannot drift from here.
PRODUCER_STATUS_HE = {
    "draft": "טיוטה",
    "pending": "ממתינה לאישור האדמין",
    "approved": "מאושר",
    "rejected": "נדחה",
    "inactive": "לא פעילה",
}
LEAD_STATUS_HE = {
    "new": "חדש",
    "contacted": "פניתי",
    "replied": "ענו",
    "registered": "נרשמה",
    "declined": "סירבה",
}

MAX_LISTED = 50
MAX_DUPLICATE_IDS = 10

# Sections of the admin edit page that have an anchor (id="edit-…" in
# frontend/app/[locale]/admin/producers/[id]/edit/page.js).
EDIT_SECTIONS = ("products", "events", "orders", "owner", "details", "delivery")


def status_he(status: Any) -> str | None:
    return PRODUCER_STATUS_HE.get(str(status)) if status else None


def lead_status_he(status: Any) -> str | None:
    return LEAD_STATUS_HE.get(str(status)) if status else None


def edit_url(producer_id: Any, section: str | None = None) -> str:
    anchor = f"#edit-{section}" if section else ""
    return site_url(f"he/admin/producers/{producer_id}/edit{anchor}")


def edit_links(producer_id: Any) -> dict[str, str]:
    return {s: edit_url(producer_id, s) for s in EDIT_SECTIONS}


def duplicate_ids(db: Session, producers: list[Producer]) -> dict[Any, list[str]]:
    """For each producer, the ids of other businesses with the same name key
    or phone key (the «כפילות?» rule), in one read of three columns."""
    by_name: dict[str, list[Any]] = defaultdict(list)
    by_phone: dict[str, list[Any]] = defaultdict(list)
    for pid, name, phone in db.query(Producer.id, Producer.name, Producer.phone).all():
        if nk := name_key(name):
            by_name[nk].append(pid)
        if pk := phone_key(phone):
            by_phone[pk].append(pid)
    out: dict[Any, list[str]] = {}
    for p in producers:
        found: dict[str, None] = {}
        nk, pk = name_key(str(p.name)), phone_key(str(p.phone) if p.phone else None)
        for pid in by_name.get(nk or "", []) + by_phone.get(pk or "", []):
            if pid != p.id:
                found[str(pid)] = None
        out[p.id] = list(found)[:MAX_DUPLICATE_IDS]
    return out


def queue_extras(db: Session, producers: list[Producer]) -> dict[Any, dict[str, Any]]:
    dups = duplicate_ids(db, producers)
    missing = missing_items_for(db, producers)
    return {
        p.id: {
            "possible_duplicate": bool(dups[p.id]),
            "duplicate_ids": dups[p.id],
            "missing": missing[p.id],
            "risk_score": getattr(p, "risk_score", None),
            "resubmitted_at": israel_iso(getattr(p, "resubmitted_at", None)),
        }
        for p in producers
    }


def date_of(e: Event) -> Any:
    return e.event_date


def _admin_event_row(e: Event) -> dict[str, Any]:
    return {
        "id": str(e.id),
        "title": e.title,
        "event_date": israel_iso(date_of(e)),
        "start_time": e.event_time.strftime("%H:%M") if e.event_time else None,
    }


def event_start_time(event: Event) -> str | None:
    start: str | None = _admin_event_row(event)["start_time"]
    return start


def _product_row(p: Product) -> dict[str, Any]:
    return {
        "id": str(p.id),
        "name": p.name,
        "price_min": float(p.price_min) if p.price_min is not None else None,
        "price_max": float(p.price_max) if p.price_max is not None else None,
        "in_stock": bool(p.in_stock),
        "is_orderable": bool(p.is_orderable),
    }


def business_extras(db: Session, producer: Producer) -> dict[str, Any]:
    products = sorted(producer.products or [], key=lambda p: str(p.name))
    gallery: Any = producer.images or []
    images = [str(u) for u in gallery]
    categories: Any = producer.categories or []
    upcoming = (
        db.query(Event)
        .filter(
            Event.producer_id == producer.id,
            Event.is_active.is_(True),
            Event.event_date >= israel_today(),
        )
        .order_by(Event.event_date, Event.event_time)
        .limit(MAX_LISTED)
        .all()
    )
    settings = (
        db.query(ProducerOrderSettings.enabled)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .first()
    )
    return {
        "status_he": status_he(producer.status),
        "category_names": [str(c.name) for c in categories][:MAX_LISTED],
        "product_rows": [_product_row(p) for p in products[:MAX_LISTED]],
        "upcoming_events": [_admin_event_row(e) for e in upcoming],
        "images_count": len(images),
        "orders_enabled": bool(settings and settings[0]),
        "missing": submission_missing_items(producer),
        "resubmitted_at": israel_iso(getattr(producer, "resubmitted_at", None)),
        "edit_links": edit_links(producer.id),
    }
