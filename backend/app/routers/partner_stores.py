"""
Module:   partner_stores
Purpose:  GET /partner-stores (MEH-4272): the store names the «שמות החנויות»
          field offers as one-tap suggestions, so the same store is spelled
          the same way on every business.
Touches:  producers.partner_stores (read only).
Does NOT: validate or store names (schemas/partner_stores.py does, on the
          producer write routes); render anything (PartnerStoresField.jsx).
Related:  backend/app/services/producer_listing.py `is_business` (which rows
          count), frontend/components/PartnerStoresField.jsx (the caller).
History:  MEH-4272 (creation).
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Producer
from app.rate_limit import limiter
from app.services.producer_listing import is_business

router = APIRouter(tags=["partner-stores"])

# MEH-4272: the stores Sapir named for the first partner-only business
# (haziza-agriculture, MEH-3977). Shown even before any business lists them.
SEED_PARTNER_STORES: tuple[str, ...] = ("פארמרים", "הענתיות", "עלה הביתה")

# More than a field can show as chips; the field shows the first ones.
MAX_KNOWN_STORES = 50


def _live_store_counts(db: Session) -> list[tuple[str, int]]:
    """(name, how many live businesses list it), one row per spelling."""
    name = func.unnest(Producer.partner_stores).label("name")
    sub = db.query(Producer.id, name).filter(is_business()).subquery()
    rows = (
        db.query(sub.c.name, func.count(func.distinct(sub.c.id)))
        .group_by(sub.c.name)
        .all()
    )
    return [(str(n), int(c)) for n, c in rows]


@router.get("/partner-stores", response_model=list[str])
@limiter.limit("60/minute")
def list_partner_stores(request: Request, db: Session = Depends(get_db)) -> list[str]:
    """Seed first, then live names, most-used first; one entry per name
    whatever its letter case (the most-used spelling wins)."""
    totals: dict[str, int] = {}
    spelling: dict[str, tuple[int, str]] = {}
    for raw, count in _live_store_counts(db):
        key = raw.casefold()
        totals[key] = totals.get(key, 0) + count
        best = spelling.get(key)
        # A tie goes to the spelling that sorts first («Green Box» before
        # «green box»), so the answer does not depend on row order.
        if best is None or count > best[0] or (count == best[0] and raw < best[1]):
            spelling[key] = (count, raw)
    out = list(SEED_PARTNER_STORES)
    seen = {s.casefold() for s in out}
    ranked = sorted(
        (k for k in totals if k not in seen),
        key=lambda k: (-totals[k], spelling[k][1]),
    )
    out.extend(spelling[k][1] for k in ranked)
    return out[:MAX_KNOWN_STORES]
