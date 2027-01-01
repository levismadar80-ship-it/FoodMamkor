# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   menu_upload
Purpose:  Read an uploaded menu file, after checking its size and type.
Does NOT: hold a route; routers/menu_import.py does.
Related:  backend/app/routers/menu_import.py.
History:  Moved out of routers/menu_import.py, unchanged, because other files use it too (MEH-4467).
"""

import logging
from typing import Any

from fastapi import HTTPException, UploadFile

from app.api_errors import api_error_detail
from app.services.image_type import _sniff_image_type
from app.services.pdf_pages import count_pages

logger = logging.getLogger(__name__)


MAX_FILES = 5


# The real ceiling is in front of us: Vercel refuses a body over ~4.5 MB
# (MEH-3399) and BodySizeLimitMiddleware one over 6 MB (body_limit.py). The
# browser shrinks photos to fit; these only refuse what got past it.
MAX_FILE_BYTES = 4 * 1024 * 1024


MAX_TOTAL_BYTES = 6 * 1024 * 1024


MAX_PDF_PAGES = 10


_MEDIA = {
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "gif": "image/gif",
}


# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md.
_BAD_FILE = api_error_detail(
    "menu_import_file_type_unsupported", "אפשר להעלות תמונות JPG/PNG/WebP או קובץ PDF"
)


_TOO_BIG = api_error_detail(
    "menu_import_files_too_large",
    "הקבצים גדולים מדי. אפשר עד 5 קבצים, עד 4MB כל אחד.",
)


_TOO_MANY_PAGES = api_error_detail(
    "menu_import_pdf_too_many_pages",
    "אפשר להעלות PDF של עד {max_pages} עמודים",
    max_pages=MAX_PDF_PAGES,
)


def _media_type(data: bytes) -> str:
    """Magic bytes, never the browser's Content-Type (security.md)."""
    if data.startswith(b"%PDF-"):
        pages = count_pages(data)
        if pages is not None and pages > MAX_PDF_PAGES:
            raise HTTPException(status_code=413, detail=_TOO_MANY_PAGES)
        if pages is not None:
            return "application/pdf"
        # Falls through: no image starts like this, so it is refused below.
        logger.info("menu file: a PDF whose pages cannot be counted")
    kind = _sniff_image_type(data[:16])
    if kind not in _MEDIA:  # HEIC included: the model cannot read it
        raise HTTPException(status_code=415, detail=_BAD_FILE)
    return _MEDIA[kind]


async def read_upload(
    upload: UploadFile, room: int = MAX_FILE_BYTES
) -> tuple[str, bytes]:
    """One uploaded file's (media type, bytes): 413 past MAX_FILE_BYTES or
    past `room` (what the request may still carry), 415/413 by its magic
    bytes. Also the form-fill photo's check (routers/form_fill.py)."""
    cap = min(MAX_FILE_BYTES, room)
    # Read one byte past the cap so an oversized file is refused without
    # holding all of it.
    data = await upload.read(cap + 1)
    if len(data) > cap:
        raise HTTPException(status_code=413, detail=_TOO_BIG)
    return _media_type(data), data


async def read_uploads(
    files: list[UploadFile], too_big: str | dict[str, Any]
) -> list[tuple[str, bytes]]:
    """Every file, sniffed and within the caps; 413 with `too_big` when there
    are none or too many. Shared with routers/signup_import.py (MEH-297)."""
    if not files or len(files) > MAX_FILES:
        raise HTTPException(status_code=413, detail=too_big)
    payload: list[tuple[str, bytes]] = []
    total = 0
    for upload in files:
        media, data = await read_upload(upload, MAX_TOTAL_BYTES - total)
        total += len(data)
        payload.append((media, data))
    return payload
