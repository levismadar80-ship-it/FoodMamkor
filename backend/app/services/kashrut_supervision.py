# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   kashrut_supervision
Purpose:  «מי משגיח» (MEH-4467): which supervising bodies a business shows
          today, and the ?supervisor= listing condition.
Touches:  kashrut_badge_requests (read only).
Does NOT: say that a business is kosher or touch producers.kashrut_*: a body
          with no rabbinate certificate beside it never reads as «כשר», in the
          tag, the ?kosher filter or the search. The document itself is never
          public (kashrut_cert_proxy serves VALID_BADGE_CODES only).
Related:  app/kashrut_supervisors.py (the list) ·
          app/services/cert_badges.py (reads the rows of a page once) ·
          app/routers/admin_kashrut.py (approve, grant, revoke).
History:  MEH-4467 (creation, Sapir 25/12/2026).
"""

from __future__ import annotations

from collections.abc import Collection, Iterable
from typing import Any

from sqlalchemy import ColumnElement, exists

from app.kashrut_supervisors import (
    OTHER_SUPERVISOR,
    SUPERVISOR_CODES,
    SUPERVISOR_NAMES,
)
from app.models import KashrutBadgeRequest, Producer
from app.services.kashrut_status import kashrut_current
from app.utils.clock import israel_today


def supervision_of(
    producer: Any, rows: Iterable[tuple[str, str | None]]
) -> dict[str, Any] | None:
    """What the page says about who supervises, from the business's live
    (code, typed name) rows. None when nobody does.

    `kosher_shown` is whether the page also shows the checked «כשר» line. When
    it is False every surface that names a body adds that it is a private body
    and that the business has no rabbinate certificate."""
    held = set(rows)
    codes = {code for code, _ in held}
    bodies = [
        {"code": code, "name": SUPERVISOR_NAMES[code]}
        for code in SUPERVISOR_CODES
        if code in codes
    ]
    bodies += [
        {"code": OTHER_SUPERVISOR, "name": name}
        for name in sorted({n for code, n in held if code == OTHER_SUPERVISOR and n})
    ]
    if not bodies:
        return None
    return {
        "bodies": bodies,
        "kosher_shown": kashrut_current(
            getattr(producer, "kashrut_verified_at", None),
            getattr(producer, "kashrut_expires_at", None),
        ),
    }


def supervisor_condition(codes: Collection[str] | None) -> ColumnElement[bool] | None:
    """Businesses with a live, approved document of ANY of these bodies; None
    when none is asked. The same rows the page shows."""
    if not codes:
        return None
    return (Producer.kind == "producer") & exists().where(
        KashrutBadgeRequest.producer_id == Producer.id,
        KashrutBadgeRequest.status == "approved",
        KashrutBadgeRequest.badge_code.in_(sorted(set(codes))),
        KashrutBadgeRequest.expires_on >= israel_today(),
    )


def apply_supervisor(q: Any, count_q: Any, filters: dict[str, Any]) -> tuple[Any, Any]:
    """Both queries unchanged unless ?supervisor= is asked."""
    cond = supervisor_condition(filters.get("supervisor"))
    if cond is None:
        return q, count_q
    return q.filter(cond), count_q.filter(cond)
