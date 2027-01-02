# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3740 PR)
"""
Module:   form_fill
Purpose:  One route for every «fill the form from text» box on the owner
          dashboard (MEH-3740): POST /producers/me/ai-fill/{form} returns a
          draft of that form. form=recipe today; a new form is a new field
          map in app/data/form_maps/ (and, if it picks from the owner's own
          rows, one entry in _CHOICES), not a new route.
Touches:  reads the owner's products; the Anthropic API
          (services/form_filler.py). No DB writes.
Does NOT: save — the screen fills its form and the owner saves through the
          form's own route. Page fill (routers/page_fill.py) and the menu
          reader (routers/menu_import.py) keep their routes (the card's scope).
Related:  routers/page_fill.py (same limits, REUSES _business_key and
          _mark_owner) · schemas/form_fill.py
History:  MEH-3740 (creation) · MEH-3752 (order_setup gets the owner's products) ·
          MEH-4057 (delivery gets the cities table, to check a drafted city) ·
          04/12 (form=experience, form=group_buy: new maps, the cities table;
          POST /admin/producers/{id}/ai-fill/{form} for event and experience;
          the post-photo reads, /ai-fill-image, owner and admin) ·
          MEH-4124 v2 (POST /pricing/ai-fill: the public pricing calculator's
          «ספרו במילים», services/pricing_reader.py)
"""

import asyncio
from typing import NoReturn
from collections.abc import Callable
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session

from app.body_limit import FORM_LIMITS
from app.auth import require_admin
from app.database import get_db
from app.data.cities import city_key
from app.models import Product, User
from app.models.models import City
from app.rate_limit import limiter
from app.services.menu_upload import read_upload  # REUSES: size + magic bytes
from app.services.ai_helper_limits import _business_key, _mark_owner  # REUSES
from app.schemas.form_fill import (
    FormFillImageOut,
    FormFillIn,
    FormFillOut,
    PricingDraft,
    PricingFillIn,
    PricingFillOut,
)
from app.services.human_check import require_human  # MEH-4467
from app.services import form_filler, pricing_reader
from app.services.producer_queries import get_producer_or_404
from app.utils.db_worker import run_db_read_snapshot, run_db_worker_anyio

router = APIRouter(tags=["producer-management"], form_limits=FORM_LIMITS)

# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md. The same
# text as page fill: the card reuses its approved failure message.
UNAVAILABLE_DETAIL = "לא הצלחנו לקרוא את הטקסט כרגע. אפשר למלא את הפרטים ידנית."
NOT_FOUND_DETAIL = "הטופס לא נמצא"
# MEH-3751 follow-up (04/12): the forms an admin fills for a business — the
# two she builds on its behalf (routers/admin_business_content.py). The
# owner-only forms read the owner's own rows, so they stay off this route.
ADMIN_FORMS = frozenset({"event", "experience"})
DAILY_CAP = "20/day"


def _owner_products(db: Session, user: User) -> list[tuple[str, str]]:
    rows = (
        db.query(Product.id, Product.name)
        .filter(Product.producer_id == user.producer_id)
        .order_by(Product.name)
        .all()
    )
    return [(str(pid), str(name)) for pid, name in rows]


def _known_cities(db: Session, _user: User) -> list[tuple[str, str]]:
    """MEH-4057: the seeded cities table, so a drafted city off the short
    static list («פרדס חנה-כרכור», «אור עקיבא») is not dropped."""
    return [(city_key(n), str(n)) for (n,) in db.query(City.name_he).all()]


# form -> {field key: the owner's own options}. Only lists the owner owns,
# and the site's own city list (form_filler.KNOWN_CITIES, never in the prompt).
_CHOICES: dict[str, dict[str, Callable[[Session, User], list[tuple[str, str]]]]] = {
    "recipe": {"product_ids": _owner_products},
    "order_setup": {"product_ids": _owner_products},  # MEH-3752
    "delivery": {form_filler.KNOWN_CITIES: _known_cities},  # MEH-4057
    # MEH-3751 follow-up (04/12): a workshop or a group buy in a town off the
    # short static list keeps its drafted city, as delivery does.
    "experience": {form_filler.KNOWN_CITIES: _known_cities},
    "group_buy": {form_filler.KNOWN_CITIES: _known_cities},
}


def _unknown_form() -> NoReturn:
    raise HTTPException(status_code=404, detail=NOT_FOUND_DETAIL)


def _unavailable() -> NoReturn:
    raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL)


def _draft_choices(
    db: Session, user: User, form: str, producer_id: UUID | None
) -> dict[str, list[tuple[str, str]]]:
    if producer_id is not None:
        get_producer_or_404(db, producer_id)  # same 404 as the admin's save
    if form not in form_filler.forms():
        _unknown_form()
    return {key: get(db, user) for key, get in _CHOICES.get(form, {}).items()}


async def _draft(
    db: Session, user: User, form: str, text: str, producer_id: UUID | None = None
) -> FormFillOut:
    """Keep the Session alive for DB reads; the provider only gets plain choices."""
    choices = await run_db_read_snapshot(
        db, _draft_choices, db, user, form, producer_id
    )
    draft = await asyncio.to_thread(form_filler.fill, form, text, choices)
    if draft is None:
        _unavailable()
    return FormFillOut(form=form, draft=draft)


@router.post("/producers/me/ai-fill/{form}", response_model=FormFillOut)
# Shared: a plain limit counts per URL, so per form and not per business.
# First in the list, so counted last: a press another limit refused does not spend it.
@limiter.shared_limit(DAILY_CAP, scope="ai-fill-form", key_func=_business_key)
@limiter.limit("10/hour")
async def fill_my_form(
    request: Request,
    form: str,
    body: FormFillIn,
    user: User = Depends(_mark_owner),
    db: Session = Depends(get_db),
) -> FormFillOut:
    return await _draft(db, user, form, body.text)


# DO NOT add a form whose choices read `user` (the owner's products): here
# `user` is the admin, not the business — MEH-3751 follow-up, 04/12.
@router.post(
    "/admin/producers/{producer_id}/ai-fill/{form}", response_model=FormFillOut
)
@limiter.limit("60/hour")
async def admin_fill_business_form(  # noqa: PLR0913 — all args are FastAPI-injected
    request: Request,  # required by slowapi
    producer_id: UUID,
    form: str,
    body: FormFillIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> FormFillOut:
    """The same draft for an admin building a business's event or experience
    from its post (MEH-3873 / MEH-4181). No save, as on the owner's route."""
    if form not in ADMIN_FORMS:
        _unknown_form()
    return await _draft(db, admin, form, body.text, producer_id)


# MEH-3751 follow-up (04/12): «או העלו צילום של המודעה». A photo (or PDF) of
# the post becomes its text; the screen puts the text in the box and reads
# the draft from it with the route above, so every check stays in one place.
# Nothing is stored: the bytes live for the request only.
async def _transcribe(upload: UploadFile) -> FormFillImageOut:
    media, data = await read_upload(upload)  # 413 / 415 by magic bytes
    text = await asyncio.to_thread(form_filler.transcribe, media, data)
    if text is None:
        _unavailable()
    return FormFillImageOut(text=text)


@router.post("/producers/me/ai-fill-image", response_model=FormFillImageOut)
@limiter.limit("10/hour")  # each read is one paid menu-tier call
@limiter.limit(DAILY_CAP, key_func=_business_key)
async def read_my_post_image(
    request: Request,  # required by slowapi
    file: UploadFile = File(...),
    user: User = Depends(_mark_owner),
) -> FormFillImageOut:
    return await _transcribe(file)


@router.post(
    "/admin/producers/{producer_id}/ai-fill-image", response_model=FormFillImageOut
)
@limiter.limit("30/hour;100/day")  # paid calls: a day cap too (review 04/12)
async def admin_read_post_image(
    request: Request,  # required by slowapi
    producer_id: UUID,
    file: UploadFile = File(...),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> FormFillImageOut:
    # 404 «בית העסק לא נמצא», as the text route. MEH-4715: the read runs
    # in the thread pool; this route stays async to await the upload.
    await run_db_worker_anyio(get_producer_or_404, db, producer_id)
    return await _transcribe(file)


# MEH-4124 v2 (6/12): «ספרו במילים» on the pricing calculator in the public
# guide «איך לתמחר מוצר». Public on purpose: the guide is read before an owner
# signs up. Per IP, tighter than the owner's route, and under the site-wide
# AI ceiling (ai_budget) like every other read. Nothing is stored.
# 10/12 (Sapir «שניהם»): 5/hour ran out after one fill and two fixes in a
# real test; one product takes a fill plus a few questions. The site cap
# below still bounds the AI spend.
PRICING_HOURLY_CAP = "20/hour"
PRICING_DAILY_CAP = "60/day"
# All visitors together: the public box cannot spend the fast tier the
# owners' own fills share (ai_budget), whatever the number of IPs.
PRICING_SITE_CAP = "300/day"


def _site_key() -> str:
    """One key for every visitor (slowapi calls a key_func without arguments
    when it takes none)."""
    return "pricing-ai-fill"


@router.post("/pricing/ai-fill", response_model=PricingFillOut)
# The site's cap is first in the list, so counted last: a press the visitor's
# own limits refused does not spend everybody's (MEH-4900).
@limiter.limit(PRICING_SITE_CAP, key_func=_site_key)
@limiter.limit(PRICING_DAILY_CAP)
@limiter.limit(PRICING_HOURLY_CAP)
async def fill_pricing_calculator(
    request: Request,  # required by slowapi
    body: PricingFillIn,
) -> PricingFillOut:
    await asyncio.to_thread(require_human, request, "pricing_fill")
    now = body.now.model_dump() if body.now else None
    draft = await asyncio.to_thread(pricing_reader.read, body.text.strip(), now)
    if draft is None:
        _unavailable()
    return PricingFillOut(draft=PricingDraft(**draft))


# MEH-4124 v2 (7/12, Sapir «אפשר לחשב מתמונה?»): «או העלו צילום של ההודעה» on
# the pricing calculator. The photo becomes its text (the same transcribe as
# the owner's post photo), the screen puts it in the box and reads the numbers
# through /pricing/ai-fill, so every check stays in one place. Each read is a
# menu-tier (Opus) call, whose site ceiling owners' menu reads share: tighter
# than the text route, and its own site cap far under that ceiling.
PRICING_IMAGE_SITE_CAP = "40/day"


def _image_site_key() -> str:
    """One key for every visitor's photo reads."""
    return "pricing-ai-fill-image"


@router.post("/pricing/ai-fill-image", response_model=FormFillImageOut)
@limiter.limit(PRICING_IMAGE_SITE_CAP, key_func=_image_site_key)
@limiter.limit("3/hour;6/day")
async def read_pricing_photo(
    request: Request,  # required by slowapi
    file: UploadFile = File(...),
) -> FormFillImageOut:
    await asyncio.to_thread(require_human, request, "pricing_fill")
    return await _transcribe(file)
