"""AI description writer for producer profiles (MEH-56; MEH-1173).

Composes a Hebrew business description of up to BIO_MAX_CHARS from STRUCTURED input —
what the business sells, its area, what's special, and an optional
Instagram link used as inspiration only — then calls Claude Haiku.

MEH-1173: the old free-text ``{source}`` + Instagram-scrape path is gone.
Instagram blocks datacenter IPs (Railway), so the scrape failed and fed
Haiku a raw handle → generic bio. Input is now the 3-question form from
the dashboard "תיאור העסק" card. Prompt is gender-neutral (ADR-024).

Fail-open: returns "" if ANTHROPIC_API_KEY is missing or any step fails.
"""

from __future__ import annotations

from typing import Any
import logging

from app.config import ai_fast_request_kwargs, settings
from app.services import ai_budget


logger = logging.getLogger(__name__)

_client: Any = None


def _get_client() -> Any:
    global _client
    if _client is not None:
        return _client
    if not settings.anthropic_api_key:
        logger.debug("[bio] ANTHROPIC_API_KEY not set — bio generation disabled")
        return None
    try:
        import anthropic

        _client = anthropic.Anthropic(
            api_key=settings.anthropic_api_key,
            http_client=anthropic.DefaultHttpxClient(),
        )
        return _client
    except Exception as e:
        logger.warning("[BIO] Failed to init Anthropic client: %s", e)
        return None


# MEH-1173: LOCKED gender-neutral prompt (ADR-024). Empty optional fields
# drop their whole line so Haiku is never handed a dangling "אזור פעילות: ".
# MEH-4229: 150 → 400. The description box holds 750 (MEH-4014) and 25 of 26
# live pages run past 150, so a 150-char draft was always too thin to keep.
BIO_MAX_CHARS = 400

_PROMPT_HEADER = (
    f"כתוב תיאור בעברית לעסק מזון ישראלי, 2–4 משפטים, עד {BIO_MAX_CHARS} תווים, בלשון ניטרלית "
    "או בגוף ראשון רבים — בלי הנחות על מגדר הבעלים. החזר רק את התיאור, "
    "ללא הסברים."
)


def _compose_prompt(
    sells: str,
    area: str | None,
    special: str | None,
    instagram: str | None,
) -> str:
    lines = [_PROMPT_HEADER, f"מה העסק מוכר: {sells.strip()}"]
    if area and area.strip():
        lines.append(f"אזור פעילות: {area.strip()}")
    if special and special.strip():
        lines.append(f"מה מיוחד: {special.strip()}")
    if instagram and instagram.strip():
        lines.append(f"אינסטגרם (השראה בלבד): {instagram.strip()}")
    return "\n".join(lines)


def _cut(bio: str) -> str:
    """Bound the bio at BIO_MAX_CHARS, ending on a whole sentence when one fits."""
    if len(bio) <= BIO_MAX_CHARS:
        return bio
    head = bio[:BIO_MAX_CHARS]
    end = max(head.rfind(mark) for mark in (".", "!", "?"))
    return head[: end + 1] if end > 0 else head.rstrip()


def generate_bio(
    sells: str,
    area: str | None = None,
    special: str | None = None,
    instagram: str | None = None,
) -> str:
    """Generate a Hebrew business description (≤ BIO_MAX_CHARS) from structured input.

    sells is required; area / special / instagram are optional context.
    Returns "" on any failure (fail-open) or when sells is blank.
    """
    client = _get_client()
    if not client:
        logger.warning(
            "[BIO] Anthropic client unavailable — returning empty (fail-open)"
        )
        return ""

    if not sells or not sells.strip():
        return ""
    if not ai_budget.allow("fast"):  # MEH-3498: today's ceiling is spent
        return ""

    prompt = _compose_prompt(sells, area, special, instagram)

    try:
        msg = client.messages.create(
            **ai_fast_request_kwargs(),
            # MEH-4229: 400 chars of Hebrew is ~300 tokens, + ~30% for Haiku
            # 5.5's tokenizer (MEH-2335). _cut() below still bounds the bio.
            max_tokens=400,
            messages=[{"role": "user", "content": prompt}],
        )
        bio = next(
            (b.text for b in msg.content if getattr(b, "type", None) == "text"), ""
        ).strip()
        return _cut(bio)
    except Exception as e:
        logger.warning("[BIO] Haiku call failed: %s", e)
        return ""
