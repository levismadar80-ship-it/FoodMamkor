# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-297 PR)
"""
Module:   signup_import (schemas)
Purpose:  What the signup opener sends (a link and the ownership tick) and
          what it gets back (the details and product rows read from the
          business's own website). MEH-297 + MEH-3457.
Does NOT: hold the menu photo answer (MenuReadOut, schemas/menu_import.py).
Related:  app/routers/signup_import.py · app/services/site_scan.py
History:  MEH-297 + MEH-3457 (creation, 21/12/2026).
"""

from pydantic import BaseModel, Field

from app.schemas.menu_import import MenuRow


class SignupScanIn(BaseModel):
    url: str = Field(..., min_length=3, max_length=500)
    # MEH-3457 (Sapir 21/12): the ownership box. Required to be true.
    owner_confirmed: bool


class SignupScanOut(BaseModel):
    ok: bool
    # Why nothing was read (services/outside_fetch.py FetchRefused.reason).
    reason: str | None = None
    url: str
    name: str | None = None
    phone: str | None = None
    city: str | None = None
    address: str | None = None
    description: str | None = None
    instagram: str | None = None
    facebook: str | None = None
    opening_hours: list[str] = Field(default_factory=list, max_length=14)
    products: list[MenuRow] = Field(default_factory=list, max_length=100)
    # MEH-4407 prefill (22/12): what the presence check at /join/check may
    # suggest for «how do customers order?». `store` is the store builder the
    # page was made with (shopify / woocommerce / quickfood), so the site sells online;
    # `whatsapp_link` is true when the page links to a WhatsApp chat.
    store: str | None = None
    whatsapp_link: bool = False
