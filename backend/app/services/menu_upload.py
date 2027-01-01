# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   menu_upload
Purpose:  Read what an owner sends as a menu or a product list (photos, a PDF, Excel, a sheet), after checking its size and type.
Does NOT: hold a route; routers/menu_import.py does.
Related:  backend/app/routers/menu_import.py.
History:  Moved out of routers/menu_import.py, unchanged, because other files use it too (MEH-4467).
"""

import asyncio
import logging
from dataclasses import dataclass
from typing import Any

from fastapi import HTTPException, UploadFile

from app.api_errors import api_error_detail
from app.services.catalog_source_errors import source_error
from app.schemas.menu_import import MenuRow
from app.services.catalog_sources import (
    SourceError,
    fetch_sheet_csv,
    parse_sheet_url,
)
from app.services.menu_table import (
    CSV,
    csv_or_none,
    is_xlsx,
    model_text,
    read_table,
    xlsx_to_csv,
)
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


_BAD_MENU_FILE = api_error_detail(
    "menu_bad_file", "אפשר להעלות תמונות JPG/PNG/WebP, קובץ PDF או קובץ אקסל"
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


def _table(data: bytes, filename: str | None) -> bytes | None:
    """MEH-4821: an Excel or CSV product list as CSV, or None when the file is
    neither."""
    try:
        return xlsx_to_csv(data) if is_xlsx(data) else csv_or_none(data, filename)
    except SourceError as exc:
        logger.info("menu table refused: %s", exc)
        raise HTTPException(status_code=415, detail=_BAD_MENU_FILE)


async def _capped_bytes(upload: UploadFile, room: int) -> bytes:
    cap = min(MAX_FILE_BYTES, room)
    # Read one byte past the cap so an oversized file is refused without
    # holding all of it.
    data = await upload.read(cap + 1)
    if len(data) > cap:
        raise HTTPException(status_code=413, detail=_TOO_BIG)
    return data


async def read_upload(upload: UploadFile) -> tuple[str, bytes]:
    """One photo or PDF as (media type, bytes): 413 past MAX_FILE_BYTES,
    415/413 by its magic bytes (the form-fill photo, routers/form_fill.py)."""
    data = await _capped_bytes(upload, MAX_FILE_BYTES)
    return _media_type(data), data


async def read_uploads(
    files: list[UploadFile], too_big: str | dict[str, Any], tables: bool = False
) -> list[tuple[str, bytes]]:
    """Every file, sniffed and within the caps; 413 with `too_big` when there
    are none or too many. Shared with routers/signup_import.py (MEH-297).
    `tables`: an Excel or CSV list is taken too, and comes back as text/csv."""
    if not files or len(files) > MAX_FILES:
        raise HTTPException(status_code=413, detail=too_big)
    payload: list[tuple[str, bytes]] = []
    total = 0
    for upload in files:
        data = await _capped_bytes(upload, MAX_TOTAL_BYTES - total)
        total += len(data)
        # Unpacking is CPU work: off the event loop.
        table = (
            await asyncio.to_thread(_table, data, upload.filename) if tables else None
        )
        if table is not None:
            payload.append((CSV, table))
            continue
        try:
            payload.append((_media_type(data), data))
        except HTTPException as exc:
            if tables and exc.status_code == 415:
                raise HTTPException(status_code=415, detail=_BAD_MENU_FILE)
            raise
    return payload


@dataclass
class ListRead:
    """MEH-4821: what was read with no AI, and what is left for the model."""

    rows: list[MenuRow]
    for_model: list[tuple[str, bytes]]
    capped: bool = False


def read_tables(payload: list[tuple[str, bytes]]) -> ListRead:
    """Tables whose columns we know become rows here; photos, PDFs and every
    other table stay for the paid read."""
    out = ListRead(rows=[], for_model=[])
    for media, data in payload:
        if media != CSV:
            out.for_model.append((media, data))
            continue
        try:
            got = read_table(data)
            if got is not None:
                out.rows.extend(got.rows)
                out.capped = out.capped or got.capped
                continue
            text, cut = model_text(data)
        except SourceError:
            raise HTTPException(status_code=415, detail=_BAD_MENU_FILE)
        out.capped = out.capped or cut
        out.for_model.append((CSV, text.encode()))
    return out


def read_sheet_link(url: str) -> bytes:
    """The sheet behind a Google link, as CSV; Google's hosts only, and the
    owner's own sentence when it is not shared (catalog_connections.py)."""
    try:
        return fetch_sheet_csv(parse_sheet_url(url))
    except SourceError as exc:
        raise source_error(exc, sheet=True)


async def gather_list(
    files: list[UploadFile] | None,
    sheet_url: str | None,
    source: str | None,
    too_big: str | dict[str, Any],
) -> ListRead:
    """The files or the sheet link of one read, sorted by who reads them."""
    if sheet_url and not files:
        payload = [(CSV, await asyncio.to_thread(read_sheet_link, sheet_url))]
    else:
        # A screenshot of an ordering app or a catalog is never a table.
        payload = await read_uploads(files or [], too_big, tables=source is None)
    return await asyncio.to_thread(read_tables, payload)
