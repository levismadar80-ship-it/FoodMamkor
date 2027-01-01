# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   public_api_base
Purpose:  The address of the public API.
Does NOT: hold a route; routers/public_openapi.py does.
Related:  backend/app/routers/public_openapi.py.
History:  Moved out of routers/public_openapi.py, unchanged, because other files use it too (MEH-4467).
"""

from __future__ import annotations

from app.market import MARKET

PUBLIC_API_BASE = f"https://{MARKET.site_domain}/api"
