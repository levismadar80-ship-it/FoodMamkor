# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner assistant PR)
"""
Module:   owner_chat (schemas)
Purpose:  The owner-dashboard assistant's request and answer: her chat, the
          screen she is on and her interface language; and back, the answer,
          plus (when she asked for it) a draft of the page fields or product
          rows that nothing has saved yet, or a step to show in the chat.
Does NOT: validate the draft as a write — the fields she ticks go through
          PUT /producers/me (ProducerUpdate), like «ספרו לנו על העסק».
Related:  app/routers/chat_owner.py · app/schemas/site.py ChatMessage (the
          same per-message caps) · app/schemas/page_fill.py PageDraft
History:  owner assistant (26/11); actions, locale, unanswered (26/11, MEH-3902);
          OwnerPhotoOut, a product photo attached in the chat (MEH-4013);
          OwnerChange, a change to her page waiting for her button (MEH-2109).
"""

import json
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.menu_import import MenuRow
from app.schemas.page_fill import PageDraft
from app.schemas.site import ChatMessage

SECTION_MAX = 80
# The site keeps this many messages of the chat, to send them back.
OWNER_CHAT_MAX_MESSAGES = 40

# What the chat can open in place (each is an existing card, saved by its own
# route): the menu upload, the photos card, and the send-for-review step.
OwnerAction = Literal["add_products", "upload_photos", "send_for_review"]


class OwnerChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(
        min_length=1, max_length=OWNER_CHAT_MAX_MESSAGES
    )
    # The dashboard path she is on; the server keeps it only when it is one of
    # app/owner_sections.py's screens.
    section: str | None = Field(default=None, max_length=SECTION_MAX)
    # The interface language; the answer comes in the same one.
    locale: Literal["he", "en"] = "he"


# MEH-2109: a change the assistant prepared with an owner tool. Nothing is
# saved until she presses the button, which sends it back to
# POST /chat/owner/confirm; the tool re-checks it and the token binds the
# exact arguments to the preview she saw.
TOOL_NAME_MAX = 64
CONFIRM_TOKEN_MAX = 200


# The largest tool call (a workshop with its sessions) is a few KB; the cap
# stops a huge body before the tool's own schema check (MEH-3022).
ARGUMENTS_MAX_BYTES = 16_000


class OwnerChange(BaseModel):
    tool: str = Field(max_length=TOOL_NAME_MAX)
    arguments: dict[str, Any]
    confirm_token: str = Field(max_length=CONFIRM_TOKEN_MAX)

    @field_validator("arguments")
    @classmethod
    def _arguments_fit(cls, value: dict[str, Any]) -> dict[str, Any]:
        size = len(json.dumps(value, ensure_ascii=False, default=str).encode())
        if size > ARGUMENTS_MAX_BYTES:
            raise ValueError("arguments too large")
        return value


class OwnerConfirmRequest(OwnerChange):
    locale: Literal["he", "en"] = "he"


class OwnerConfirmResponse(BaseModel):
    ok: bool
    reply: str


class OwnerChatResponse(BaseModel):
    reply: str
    draft: PageDraft | None = None
    # Product rows read from her own chat text, for the menu review.
    products: list[MenuRow] | None = None
    action: OwnerAction | None = None
    # A question the assistant could not answer: the screen it was about (a
    # key from app/owner_sections.py) or "other". Never her words.
    unanswered: str | None = None
    change: OwnerChange | None = None


# MEH-4013: what a product photo attached in the chat comes back as. The photo
# is already stored (the owner's own upload folder); nothing else is saved.
# status: ok = the model looked at it; failed = it could not (an error, a
# refusal, a HEIC it cannot read); offline = no AI key; limit = today's
# suggestions for this business are spent. Every status still has image_url.
OwnerPhotoStatus = Literal["ok", "failed", "offline", "limit"]


class OwnerPhotoOut(BaseModel):
    image_url: str
    status: OwnerPhotoStatus
    # "menu" → the chat offers the menu upload instead of a product card.
    kind: Literal["product", "menu", "other"] | None = None
    name: str | None = None
    description: str | None = None
