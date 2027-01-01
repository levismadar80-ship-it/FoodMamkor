# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   product_group_names
Purpose:  Refuse product group names that repeat or do not exist.
Does NOT: hold a route; routers/product_organize.py does.
Related:  backend/app/routers/product_organize.py.
History:  Moved out of routers/product_organize.py, unchanged, because other files use it too (MEH-4467).
"""

from fastapi import BackgroundTasks

from app.models import Producer, User
from app.schemas.product_organize import ProductGroupsIn
from app.services import approved_edit_moderation
from app.services import product_organize as svc


def check_group_names(
    background_tasks: BackgroundTasks,
    producer: Producer,
    user: User,
    body: ProductGroupsIn,
) -> None:
    """MEH-4242: a group name is a public chip on the business page. The
    owner's AI tools check here too (services/mcp_owner_sections.py)."""
    approved_edit_moderation.check_list(
        background_tasks,
        producer,
        [g["name"] for g in svc.groups_of(producer)],
        [g.name for g in body.groups],
        "product_groups",
        bool(producer.is_test or getattr(user, "is_test", False)),
    )
