"""
Module:   mcp_dry_run
Purpose:  A preview of the admin MCP says what the confirm will really do: it
          runs the save itself up to its commit, reads the row, and undoes it.
          A refusal (a reserved address, a field that does not fit the page) is
          met at the preview, and a value the save drops or changes is shown.
Touches:  the caller's session, inside a savepoint that is always rolled back.
Does NOT: commit, or run what a save queues for after it (the caller passes a
          BackgroundTasks that is thrown away). A save run here must do nothing
          outside the database before its commit.
Related:  services/admin_producer_writes.py and routers/events.py (the saves'
          `dry_run`) · services/mcp_admin_writes.py ·
          services/mcp_admin_draft_sections.py (the callers).
History:  Refs MEH-4467 (27/12/2026).
"""

from __future__ import annotations

import logging
from typing import Any, Callable

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

from app.services.mcp_directory import ToolInputError

logger = logging.getLogger(__name__)


def dry_run(
    db: Session,
    save: Callable[[BackgroundTasks], Any],
    read: Callable[[Any], dict[str, Any]],
    message_of: Callable[[HTTPException], str],
) -> dict[str, Any]:
    """`read` of what `save` would leave, or the save's refusal as a tool error."""
    point = db.begin_nested()
    try:
        return read(save(BackgroundTasks()))
    except HTTPException as exc:
        raise ToolInputError(message_of(exc)) from None
    except Exception:
        logger.exception("admin MCP preview: the save would fail")
        raise ToolInputError(
            "This change cannot be saved as given. Nothing was saved. Check the "
            "values, or change it on /admin."
        ) from None
    finally:
        if point.is_active:
            point.rollback()


__all__ = ["dry_run"]
