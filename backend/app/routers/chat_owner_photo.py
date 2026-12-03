# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4013 PR)
"""
Module:   chat_owner_photo
Purpose:  POST /chat/owner/product-photo — the owner attaches a photo of a
          product in her dashboard assistant; the photo is stored in her own
          upload folder and the model suggests a name and a short description
          for the card she then checks, prices and adds. MEH-4013.
Touches:  Cloudinary (through upload.py's own-folder upload) · the Anthropic
          API (services/product_photo_reader.py, fast tier).
Does NOT: create the product (POST /producers/me/products does, after she
          taps «הוספה», with the same ownership check on the photo, MEH-3247);
          guess a price or allergens; read a menu (a menu photo comes back as
          kind="menu" and the chat opens the menu upload, routers/menu_import.py).
Related:  app/routers/upload.py:read_validated_image / _upload_to_own_folder ·
          app/routers/chat_owner.py:_heavy_allowed (the shared 20-a-day count)
History:  MEH-4013 (creation).
"""

import asyncio
import logging
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile

from app.models import User
from app.rate_limit import limiter
from app.routers import chat_owner
from app.routers.upload import (
    UPLOAD_IMAGE_LIMIT,
    _sniff_image_type,
    _upload_to_own_folder,
    read_validated_image,
)
from app.schemas.owner_chat import OwnerPhotoOut
from app.services import menu_reader, product_photo_reader

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["chat"])

# What the model can look at; a HEIC is stored (Cloudinary converts it) but
# not read, so its card opens with an empty name.
_MEDIA = {
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "gif": "image/gif",
}


@router.post("/owner/product-photo", response_model=OwnerPhotoOut)
# REUSES: backend/app/routers/upload.py:125 — the same per-IP upload limit.
@limiter.limit(UPLOAD_IMAGE_LIMIT)
async def owner_product_photo(
    request: Request,  # required by slowapi
    file: UploadFile = File(...),
    locale: Literal["he", "en"] = Form("he"),
    user: User = Depends(chat_owner._owner_user),
) -> OwnerPhotoOut:
    # MEH-3456: one size cap and one magic-byte sniff for every image route.
    contents = await read_validated_image(file)
    url = await _upload_to_own_folder(contents, user)
    business = f"{user.producer_id or user.id}"
    media = _MEDIA.get(_sniff_image_type(contents[:32]) or "")
    if menu_reader._get_client() is None:
        return OwnerPhotoOut(image_url=url, status="offline")
    if media is None:
        return OwnerPhotoOut(image_url=url, status="failed")
    # MEH-4013: one count with the chat's product reads and page fills.
    if not chat_owner._heavy_allowed(business):
        return OwnerPhotoOut(image_url=url, status="limit")
    # The SDK is sync and a read takes seconds: off the event loop (MEH-2551).
    guess = await asyncio.to_thread(
        product_photo_reader.read_product_photo, media, contents, locale
    )
    if guess is None:
        return OwnerPhotoOut(image_url=url, status="failed")
    logger.info("owner photo read: business=%s kind=%s", business, guess.kind)
    return OwnerPhotoOut(
        image_url=url,
        status="ok",
        kind=guess.kind,
        name=guess.name,
        description=guess.description,
    )
