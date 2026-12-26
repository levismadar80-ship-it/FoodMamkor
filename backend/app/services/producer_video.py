"""
Module:   producer_video
Purpose:  Turn a pasted video link into (provider, key) and back into the one
          canonical URL the site links or embeds, and decide which video a
          business page shows.
Touches:  nothing — pure functions; no network call, no DB write.
Does NOT: fetch anything from YouTube or Meta (a liveness check is phase 2,
          not built), store anything (routers/producer_video.py), or render
          (frontend components/VideoChip.jsx).
Related:  backend/app/routers/producer_video.py (owner + admin routes),
          backend/app/models/models.py Producer.video_* columns,
          docs/STATE_MACHINES.md «Business video».
History:  MEH-339 (creation, 03/12/2026 — phase 1: YouTube plays in the page,
          Instagram and Facebook open in their own app).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import SplitResult, parse_qs, urlsplit

YOUTUBE = "youtube"
INSTAGRAM = "instagram"
FACEBOOK = "facebook"
PROVIDERS = (YOUTUBE, INSTAGRAM, FACEBOOK)

# The longest link a person pastes, with tracking params. Longer = not a link.
MAX_URL_LENGTH = 500

_YT_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_IG_CODE = re.compile(r"^[A-Za-z0-9_-]{5,64}$")
_FB_NUM = re.compile(r"^[0-9]{5,25}$")
_FB_CODE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")

# MEH-339: a closed host list. A host not here is not a video we support,
# whatever its path looks like. DO NOT add a host that serves user HTML.
_YT_HOSTS = {"youtube.com", "m.youtube.com", "www.youtube.com", "music.youtube.com"}
_YT_SHORT_HOSTS = {"youtu.be", "www.youtu.be"}
_IG_HOSTS = {"instagram.com", "www.instagram.com", "m.instagram.com"}
_FB_HOSTS = {
    "facebook.com",
    "www.facebook.com",
    "m.facebook.com",
    "web.facebook.com",
    "mbasic.facebook.com",
}
_FB_SHORT_HOSTS = {"fb.watch", "www.fb.watch"}

_IG_KINDS = {"reel": "reel", "reels": "reel", "p": "p", "tv": "tv"}
# Path words that look like a code but are not one (/reels/audio/<id> is a
# sound page, /tv/reels/… a listing) — MEH-4251 review.
_IG_NOT_CODE = {"audio", "reel", "reels", "p", "tv", "explore", "stories"}


@dataclass(frozen=True)
class ParsedVideo:
    provider: str
    key: str  # provider-specific; see canonical_url

    @property
    def url(self) -> str:
        return canonical_url(self.provider, self.key)


def _segments(path: str) -> list[str]:
    return [s for s in path.split("/") if s]


def _youtube(host: str, path: str, query: str) -> str | None:
    segs = _segments(path)
    if host in _YT_SHORT_HOSTS:
        candidate = segs[0] if segs else ""
    elif segs[:1] == ["watch"]:
        candidate = (parse_qs(query).get("v") or [""])[0]
    elif len(segs) >= 2 and segs[0] in {"shorts", "embed", "live", "v"}:
        candidate = segs[1]
    else:
        return None
    return candidate if _YT_ID.match(candidate) else None


def _instagram(path: str) -> str | None:
    segs = _segments(path)
    # /reel/CODE, /p/CODE, /tv/CODE, /<user>/reel/CODE, /share/reel/CODE
    for i, seg in enumerate(segs[:3]):
        kind = _IG_KINDS.get(seg)
        if (
            kind
            and i + 1 < len(segs)
            and segs[i + 1].lower() not in _IG_NOT_CODE
            and _IG_CODE.match(segs[i + 1])
        ):
            if i == 1 and segs[0] == "share":
                return f"share/{kind}/{segs[i + 1]}"
            if i <= 1:
                return f"{kind}/{segs[i + 1]}"
    return None


def _video_key_if(shape: re.Pattern[str], prefix: str, video_id: str) -> str | None:
    """`prefix/id` when the id has the provider's shape."""
    return f"{prefix}/{video_id}" if shape.match(video_id) else None


def _facebook(host: str, path: str, query: str) -> str | None:
    segs = _segments(path)
    if host in _FB_SHORT_HOSTS:
        return _video_key_if(_FB_CODE, "fbw", segs[0] if segs else "")
    if segs[:1] == ["share"] and len(segs) >= 3 and segs[1] in {"v", "r"}:
        return _video_key_if(_FB_CODE, f"share/{segs[1]}", segs[2])
    if segs[:1] == ["watch"]:
        return _video_key_if(_FB_NUM, "v", (parse_qs(query).get("v") or [""])[0])
    if segs[:1] == ["reel"] and len(segs) >= 2:
        return _video_key_if(_FB_NUM, "v", segs[1])
    # /<page>/videos/<id> and /<page>/videos/<title>/<id>
    if len(segs) >= 3 and segs[1] == "videos":
        return _video_key_if(_FB_NUM, "v", segs[-1])
    return None


def _web_address(raw: str | None) -> tuple[str, SplitResult] | None:
    """(host, parts) of an http(s) link with no user name or port."""
    text = (raw or "").strip()
    if not text or len(text) > MAX_URL_LENGTH or any(c.isspace() for c in text):
        return None
    if "://" not in text:
        text = "https://" + text
    try:
        parts = urlsplit(text)
        # .port raises on a non-numeric port («javascript:alert(1)//…»).
        bad_authority = bool(parts.username or parts.port)
        host = (parts.hostname or "").lower()
    except ValueError:
        return None
    if parts.scheme.lower() not in {"https", "http"} or bad_authority:
        return None
    return host, parts


def parse_video_url(raw: str | None) -> ParsedVideo | None:
    """Return the video a link points at, or None for anything else.

    https (or http, rebuilt as https), a closed host list, a strict id shape per provider. A link
    to a profile, a channel or a playlist is None: the page shows one video.
    """
    address = _web_address(raw)
    if address is None:
        return None
    host, parts = address
    key: str | None
    if host in _YT_HOSTS or host in _YT_SHORT_HOSTS:
        key, provider = _youtube(host, parts.path, parts.query), YOUTUBE
    elif host in _IG_HOSTS:
        key, provider = _instagram(parts.path), INSTAGRAM
    elif host in _FB_HOSTS or host in _FB_SHORT_HOSTS:
        key, provider = _facebook(host, parts.path, parts.query), FACEBOOK
    else:
        return None
    return ParsedVideo(provider, key) if key else None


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
