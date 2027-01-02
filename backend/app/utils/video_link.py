# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   video_link
Purpose:  The address and the parts of a business's saved video, by where it is hosted.
Touches:  nothing.
Does NOT: read or check a link that an owner pasted (services/producer_video.py).
Related:  backend/app/services/producer_video.py (reads it)
History:  MEH-4467 (moved out of producer_video.py, text unchanged)
"""

from __future__ import annotations
from typing import Any


YOUTUBE = "youtube"


INSTAGRAM = "instagram"


FACEBOOK = "facebook"


PROVIDERS = (YOUTUBE, INSTAGRAM, FACEBOOK)


def canonical_url(provider: str, key: str) -> str:
    """The one URL the site uses for a stored video. Tracking params dropped."""
    if provider == YOUTUBE:
        return f"https://www.youtube.com/watch?v={key}"
    if provider == INSTAGRAM:
        return f"https://www.instagram.com/{key}/"
    if provider == FACEBOOK:
        kind, _, rest = key.partition("/")
        if kind == "fbw":
            return f"https://fb.watch/{rest}/"
        if kind == "v":
            return f"https://www.facebook.com/watch/?v={rest}"
        return f"https://www.facebook.com/{key}/"
    raise ValueError(f"unknown provider {provider!r}")


def video_dict(provider: str | None, key: str | None) -> dict[str, Any] | None:
    """The `{provider, id, url, plays_in_page}` shape every API answer uses."""
    if not provider or not key or provider not in PROVIDERS:
        return None
    return {
        "provider": provider,
        "id": key,
        "url": canonical_url(provider, key),
        # MEH-339 phase 1: only YouTube plays inside the page.
        "plays_in_page": provider == YOUTUBE,
    }
