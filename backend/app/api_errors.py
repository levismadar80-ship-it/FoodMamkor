"""
Module:   api_errors
Purpose:  Build the `{code, message, params}` error detail (MEH-1943) that an
          HTTPException carries, so the copy a person reads lives in
          frontend/messages/*.json under `error.api.<code>` and the backend
          sends a stable code plus the facts the copy needs.
Does NOT: hold the copy a person reads on the site. That lives once, in
          he.json `error.api.<code>`, and may use next-intl plurals.
          `message` is a plain fallback for clients that do not resolve codes
          (the MCP servers, API callers, server-side code): one sentence with
          only `{name}` placeholders, and it does NOT have to equal he.json
          (16/12: requiring equality made two homes for one text, and broke
          when he.json gained a plural). The site resolves every code through
          frontend/components/ApiErrorCopyBridge.jsx.
          scripts/checks/backend-error-copy-guard.sh checks that each code has
          he/en keys and that `params` carries every argument they read.
Related:  frontend/lib/errors.js (`errorMessage` resolves `error.api.<code>`),
          backend/app/auth.py `_EMAIL_UNVERIFIED_DETAIL` (MEH-1164, the first
          instance of this shape).
History:  MEH-1943 (creation; 16/12 fallback no longer mirrors he.json).
"""

from __future__ import annotations

from typing import Any


def api_error_detail(code: str, message: str, **params: Any) -> dict[str, Any]:
    """Return the detail for `HTTPException(detail=...)`.

    `message` is the plain fallback sentence, with `{name}` placeholders
    filled from `params` (Python `str.format`, so no plural syntax). The
    localized copy is he.json `error.api.<code>`, rendered by the site from
    `code` and `params`.
    """
    return {
        "code": code,
        "message": message.format(**params) if params else message,
        "params": params,
    }


def detail_text(detail: Any) -> str:
    """The plain sentence of an HTTPException detail, for code that passes an
    error on as text (the MCP servers, logs): the object shape's `message`,
    or the string itself. Never the dict's repr.
    """
    if isinstance(detail, dict):
        return str(detail.get("message") or detail.get("code") or "")
    return str(detail)
