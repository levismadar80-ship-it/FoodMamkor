# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   saved_visible
Purpose:  Which saved events and recipes a visitor may still see.
Does NOT: hold a route; routers/saved_items.py does.
Related:  backend/app/routers/saved_items.py.
History:  Moved out of routers/saved_items.py, unchanged, because other files use it too (MEH-4467).
"""

from sqlalchemy.orm import Query, Session, joinedload

from app.models import Event, Producer, ProducerRecipe
from app.services.offer_supply import public_recipes_query
from app.services.producer_listing import not_test_producer


def _visible_recipes(db: Session) -> Query[ProducerRecipe]:
    return public_recipes_query(db).options(joinedload(ProducerRecipe.producer))


def _visible_events(db: Session) -> Query[Event]:
    return (
        db.query(Event)
        .options(joinedload(Event.producer))
        .join(Producer, Event.producer_id == Producer.id)
        .filter(Producer.status == "approved", not_test_producer())  # MEH-2952
    )
