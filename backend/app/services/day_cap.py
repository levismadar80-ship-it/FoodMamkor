# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4900 PR)
"""
Module:   day_cap
Purpose:  A daily count for something a per-IP limit does not bound: a new IP
          is a new per-IP budget, so mail and storage also get one count per
          account or for the whole site (MEH-4900). A refusal is logged.
Touches:  the limiter's storage (rate_limit.py), in memory.
Does NOT: count AI calls; that is services/ai_budget.py.
Related:  services/resend_verify_cap.py (per account, verification mails).
History:  MEH-4900 (creation)
"""

import logging

from limits import parse as parse_limit

from app.rate_limit import limiter
from app.utils.clock import israel_today

logger = logging.getLogger(__name__)

NAMESPACE = "day_cap"
SITE = "site"


def take(name: str, per_day: int, who: str = SITE) -> bool:
    """Spend one unit of today's count (Israel day); False when none is left.

    Fail-OPEN when the counter cannot be read, like ai_budget.allow: the
    per-IP limit on the route still holds.
    """
    try:
        allowed = bool(
            limiter._limiter.hit(
                parse_limit(f"{per_day}/day"),
                NAMESPACE,
                name,
                who,
                israel_today().isoformat(),
            )
        )
    except Exception as e:  # noqa: BLE001 — the cap is best-effort, logged
        logger.warning("[day-cap] %s counter unavailable: %s", name, e)
        return True
    if not allowed:
        logger.warning("[day-cap] %s is spent, %d a day", name, per_day)
    return allowed
