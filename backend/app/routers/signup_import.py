# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-297 PR)
"""
Module:   signup_import
Purpose:  The signup opener «כבר יש לכם אתר או תפריט?» (MEH-297 + MEH-3457):
          before a business has an account, read its own website or a photo
          / PDF of its menu or its product list (Excel, a sheet), and hand back the details and product rows for
          the owner to look over. Both routes refuse to read anything until
          the owner ticked that the business and its content are hers.
Touches:  the business's own website (services/site_scan.py and
          services/store_products.py, through the outside_fetch guard);
          Anthropic for a menu photo (services/menu_reader.py, under the
          shared AI budget and this route's own daily share).
Does NOT: save anything: no producer, no product, no file. The details fill
          the signup form she still submits, and the rows wait in her
          browser until she publishes them from the dashboard
          (routers/menu_import.py publish). Read Instagram, Facebook or Wolt
          (MEH-297 decision 3, Wolt terms 12.3: a Wolt store comes in only as
          the owner's own screenshots, `source="wolt"`, MEH-4590), copy
          images (MEH-1184), or call the AI on a website's text.
Related:  routers/menu_import.py (gather_list, the owner's own read) ·
          frontend/app/[locale]/register/producer/steps/ImportOpener.jsx ·
          frontend/lib/signup-import.js.
History:  MEH-297 + MEH-3457 (creation, 21/12/2026); MEH-4590 (Wolt
          screenshots, 22/12/2026: up to 4 reads of 5 for one store);
          MEH-4821 (an Excel or CSV list and a Google Sheets link).
"""

from __future__ import annotations

import asyncio
import logging

from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile

from app.body_limit import FORM_LIMITS
from app.api_errors import api_error_detail
from app.rate_limit import limiter
from app.services.menu_upload import gather_list
from app.schemas.menu_import import MenuReadOut
from app.schemas.signup_import import SignupScanIn, SignupScanOut
from app.services import ai_budget
from app.services.human_check import require_human  # MEH-4467
from app.services.menu_reader import read_menu
from app.services.site_scan import scan_site
from app.services.store_products import products_for

router = APIRouter(
    prefix="/register/producer/import", tags=["auth"], form_limits=FORM_LIMITS
)
logger = logging.getLogger(__name__)

# MEH-4457: a route anyone may call gets its own daily share of the AI tier,
# so a flood here cannot drain what the owners' own tools use.
SIGNUP_MENU_READS_PER_DAY = 40

# MEH-1943: a code + a fallback; the copy a person reads is he.json
# error.api.<code>.
_NOT_CONFIRMED = api_error_detail(
    "signup_import_not_confirmed", "צריך לאשר שהעסק והתוכן שלכם לפני הייבוא"
)
_TOO_BIG = api_error_detail(
    "signup_import_too_big", "אפשר להעלות עד 5 קבצים, וכל קובץ עד 4 מ״ב"
)
_UNAVAILABLE = api_error_detail(
    "signup_import_unavailable", "לא הצלחנו לקרוא את התפריט כרגע"
)


def _require_consent(confirmed: bool, kind: str, what: str) -> None:
    if not confirmed:
        raise HTTPException(status_code=422, detail=_NOT_CONFIRMED)
    # MEH-3457: the time of the tick (the log line's own time) and what was
    # imported, as a record. No IP: it is personal data we do not need. The
    # link itself is kept on the business row (website) when she signs up.
    logger.info("signup import consent: kind=%s what=%s", kind, what[:200])


def _scan_site_for_signup(url: str) -> SignupScanOut:
    scan = scan_site(url)
    if not scan.ok:
        # Anyone can ask here: a host that is not on the internet gets the same
        # answer as one that does not exist (MEH-4900).
        reason = "unresolvable" if scan.reason == "private_address" else scan.reason
        return SignupScanOut(ok=False, reason=reason, url=scan.url)
    hours = scan.value("opening_hours") or []
    return SignupScanOut(
        ok=True,
        url=scan.url,
        name=scan.value("name"),
        phone=scan.value("phone") or scan.value("whatsapp"),
        city=scan.value("city"),
        address=scan.value("address"),
        description=scan.value("description"),
        instagram=scan.value("instagram"),
        facebook=scan.value("facebook"),
        opening_hours=[str(h) for h in hours][:14],
        products=products_for(scan),
        store=scan.value("platform") or None,
        whatsapp_link=bool(scan.value("whatsapp")),
    )


@router.post("/scan", response_model=SignupScanOut)
@limiter.limit("6/hour;20/day")  # each scan is up to two outside fetches
async def scan_for_signup(
    request: Request,  # required by slowapi
    body: SignupScanIn,
) -> SignupScanOut:
    await asyncio.to_thread(require_human, request, "signup_import")
    _require_consent(body.owner_confirmed, "link", body.url)
    # The fetch is blocking and can take seconds: off the event loop.
    out = await asyncio.to_thread(_scan_site_for_signup, body.url)
    logger.info(
        "signup scan: ok=%s reason=%s products=%s",
        out.ok,
        out.reason,
        len(out.products),
    )
    return out


# MEH-4590: a Wolt store is up to 20 screenshots, read 5 at a time
# (frontend/lib/menu-batches.js), so one store is up to 4 reads. The hourly
# limit lets one whole store through; the daily share above still caps cost.
@router.post("/read", response_model=MenuReadOut)
@limiter.limit("8/hour;12/day")  # each read is one paid AI call, before any account
async def read_for_signup(
    request: Request,  # required by slowapi
    files: list[UploadFile] | None = File(None),
    # MEH-4821: a Google Sheets link instead of files.
    sheet_url: str | None = Form(None, max_length=2000),
    owner_confirmed: bool = Form(False),
    # MEH-4590: a closed list — an ordering app is read from screenshots only.
    source: Literal["wolt"] | None = Form(None),
) -> MenuReadOut:
    await asyncio.to_thread(require_human, request, "signup_import")
    # The link itself is not logged: whoever holds it can open the sheet.
    what = "a sheet link" if sheet_url else f"{len(files or [])} files"
    _require_consent(owner_confirmed, source or "menu", what)
    found = await gather_list(files, sheet_url, source, _TOO_BIG)
    rows = found.rows
    if found.for_model:
        if not ai_budget.allow_share("signup-menu", SIGNUP_MENU_READS_PER_DAY):
            raise HTTPException(status_code=503, detail=_UNAVAILABLE)
        read = await asyncio.to_thread(read_menu, found.for_model, source)
        if read is None:
            raise HTTPException(status_code=503, detail=_UNAVAILABLE)
        rows = [*rows, *read]
    logger.info(
        "signup menu read: source=%s files=%s rows=%s",
        source or ("sheet" if sheet_url else "menu"),
        len(files or []),
        len(rows),
    )
    return MenuReadOut(rows=rows, rows_capped=found.capped)
