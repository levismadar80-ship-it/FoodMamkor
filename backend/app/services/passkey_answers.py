# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   passkey_answers
Purpose:  What the admin's and the owner's passkey routes share: their refusals, one passkey as it is shown, and reading one that belongs to this account.
Does NOT: hold a route; routers/admin_passkey.py does.
Related:  backend/app/routers/admin_passkey.py.
History:  Moved out of routers/admin_passkey.py, unchanged, because other files use it too (MEH-4467).
"""

from uuid import UUID

from app.api_errors import api_error_detail
from app.models import User
from app.models.admin_passkeys import AdminPasskey
from app.schemas.admin_passkey import PasskeyOut
from fastapi import HTTPException
from sqlalchemy.orm import Session

_OFF = "מפתח גישה לא זמין בסביבה הזאת"


_FAILED = "האימות לא הצליח. אפשר לנסות שוב"


_CAP = "אפשר לשמור עד 10 מפתחות גישה"


def _out(row: AdminPasskey) -> PasskeyOut:
    return PasskeyOut(
        id=row.id,
        name=row.name,
        synced=bool(row.backup_eligible),
        created_at=row.created_at,
        last_used_at=row.last_used_at,
    )


def _own_passkey(db: Session, user: User, passkey_id: UUID) -> AdminPasskey:
    row = (
        db.query(AdminPasskey)
        .filter(AdminPasskey.id == passkey_id, AdminPasskey.user_id == user.id)
        .first()
    )
    # Another account's passkey answers exactly like a missing one.
    if row is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("admin_passkey_not_found", "מפתח הגישה לא נמצא"),
        )
    return row
