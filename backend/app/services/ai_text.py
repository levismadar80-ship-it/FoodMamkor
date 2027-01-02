# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3479 PR)
"""
Module:   ai_text
Purpose:  One short plain-text answer from Claude, and the claim filter, for
          the owner-side suggestions: a product description (MEH-3479) and a
          review-reply draft (MEH-3480). Also strips emoji from any model
          text a person will read (MEH-3668), the chat reply included.
Touches:  The Anthropic API only.
Does NOT: save, moderate or decide what is asked — each caller builds its own
          prompt (services/description_writer.py, services/reply_writer.py).
History:  MEH-3479 (creation; shared with the MEH-3480 reply draft);
          MEH-3668 (strip_emoji: the site shows no emoji, Sapir 22/11)
"""

from __future__ import annotations

import logging
import re

from app.services.ai_client import log_stopped
from app.config import ai_fast_request_kwargs
from app.services import ai_budget
from app.services.menu_reader import (
    _get_client,
    as_fast,
)  # REUSES: one Anthropic client, http_client lock

logger = logging.getLogger(__name__)

_SENTENCE = re.compile(r"(?<=[.!?…])\s+")
# Niqqud and cantillation marks, then hyphen / maqaf / dashes: «ללא־גלוטן» and
# «כָּשֵׁר» must match the plain term (review, MEH-3479).
_MARKS = re.compile(r"[\u0591-\u05C7]")
_JOINERS = re.compile(r"[-\u05BE\u2010-\u2015]+")
_SPACES = re.compile(r"\s+")
# MEH-3668: the same ranges as scripts/checks/no-emoji-backend-guard.sh, plus
# the invisible joiners (U+FE0F, U+200D) that ride on them. ✓ ✗ ✕ ★ ☆ are
# typography there too (MEH-1681) and stay.
_EMOJI = re.compile(
    "[\U0001f000-\U0001faff\u2600-\u2604\u2607-\u2712\u2714\u2716"
    "\u2718-\u27bf\u2b00-\u2bff\u231a-\u23ff\ufe0f\u200d"
    # Keycap tail, ‼ ⁉ ℹ ↩ ↪ ▪ ▫ ▶ ◀ ◻-◾ 〰 〽 ㊗ ㊙ and subdivision-flag tags.
    # ™ (U+2122) is left alone: it is ordinary typography in a product name.
    "\u20e3\u203c\u2049\u2139\u21a9\u21aa\u25aa\u25ab\u25b6\u25c0"
    "\u25fb-\u25fe\u3030\u303d\u3297\u3299\U000e0020-\U000e007f]"
)
_ANGLE_QUOTES = re.compile("[«»]")
# The same rules as frontend/lib/long-dash.js; both run
# tests/fixtures/long_dash_cases.json.
# A dash between two numbers or two weekdays is a range, spaced or not
# («10:00 – 14:00», «ראשון — חמישי»): it becomes the short dash, not a comma,
# which would turn one span into two values.
_DAY = r"(?:יום\s+)?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|[א-ו]['׳])"
# One sign beside a number: a currency, a percent.
_UNIT = r"[^A-Za-z0-9_א-ת\s.,!?:;)\"]?"
_DASHES = r"[ \t\u00A0]*[—–][ \t\u00A0]*"
_NUMBER_RANGE = re.compile(rf"([0-9]{_UNIT}){_DASHES}(?={_UNIT}[0-9])")
# A chain of days is one match, so three days with dashes stay whole.
_DAY_RANGE = re.compile(rf"(?<![א-ת]){_DAY}(?:{_DASHES}{_DAY})+(?![א-ת])")
_DASH_RUN = re.compile(r"[ \t\u00A0—–]+")
_PAUSE = frozenset(".,!?:;…")
_GAP = re.compile(r"[ \t]{2,}")
_SPACE_BEFORE_MARK = re.compile(r"(?<![ \t])[ \t]+([.,!?:;])")


def _plain(text: str) -> str:
    # Joiners first: the maqaf (U+05BE) sits inside the marks range.
    return _SPACES.sub(" ", _MARKS.sub("", _JOINERS.sub(" ", text))).lower()


def strip_emoji(text: str) -> str:
    """Model text with every emoji removed and the gap it left closed.

    The prompts already ask for no emoji; this is the part a model cannot
    talk its way past (MEH-3668)."""
    if not _EMOJI.search(text):
        return text
    out = _EMOJI.sub("", text)
    out = _SPACE_BEFORE_MARK.sub(r"\1", _GAP.sub(" ", out))
    return "\n".join(line.strip() for line in out.split("\n")).strip()


def _short_day_range(days: re.Match[str]) -> str:
    return _DASH_RUN.sub(
        lambda m: "–" if "—" in m.group() or "–" in m.group() else m.group(),
        days.group(),
    )


def _swap_clause(run: re.Match[str]) -> str:
    """A long dash is a pause anywhere, a short one only with a space on each side."""
    dash, text = run.group(), run.string
    pause = "—" in dash or (dash.strip() == "–" and dash[0] != "–" != dash[-1])
    before, after = (
        text[max(run.start() - 1, 0) : run.start()],
        text[run.end() : run.end() + 1],
    )
    # A dash that opens a line is a list marker, so a character must come
    # before it. A dash alone in brackets is a sign, not a pause, and stays.
    if (
        not (pause and before.strip() and after.strip())
        or before == "("
        or after == ")"
    ):
        return dash
    if after in _PAUSE:
        return ""
    return " " if before in _PAUSE else ", "


def strip_long_dash(text: str) -> str:
    """Model text with a comma where the model joined two clauses with «—».

    Models lean on it, and Sapir (22/12) wants no text on the site to read as
    written by AI. After a mark that already pauses, the dash just goes."""
    out = _NUMBER_RANGE.sub(r"\1–", text)
    return _DASH_RUN.sub(_swap_clause, _DAY_RANGE.sub(_short_day_range, out))


def clean_for_reader(text: str) -> str:
    """What every model text passes before a person reads it. Angle quotes
    become plain ones: they read as written by AI (Sapir 31/12)."""
    return _ANGLE_QUOTES.sub('"', strip_long_dash(strip_emoji(text)))


def wrap(tag: str, value: str) -> str:
    """Owner text between tags the prompt names as data; angle brackets out,
    so the text cannot close the tag early."""
    return f"<{tag}>{value.replace('<', ' ').replace('>', ' ')}</{tag}>"


def ask(
    prompt: str, *, tag: str, max_tokens: int = 600, timeout: float | None = None
) -> str | None:
    """The model's text, or None when it could not be asked or stopped early.

    `timeout` (seconds) shortens the shared client's for this call only: a
    caller inside a visitor's request (the search rewrite, MEH-4341) must not
    wait the client's full minute."""
    # MEH-4717: 20 s and one retry, unless the caller set its own timeout: a
    # caller inside a visitor's request (the search rewrite) gets no retry.
    client = _get_client() if timeout is not None else as_fast(_get_client())
    if client is None or not ai_budget.allow("fast"):  # MEH-3498
        return None
    try:
        response = client.messages.create(
            # The fast tier, thinking off (config.py AI_FAST_MODEL): a short
            # rewrite, not a reading task like the menu photo (AI_MENU_MODEL).
            **ai_fast_request_kwargs(),
            max_tokens=max_tokens,
            messages=[{"role": "user", "content": prompt}],
            **({"timeout": timeout} if timeout is not None else {}),
        )
    except Exception as exc:
        logger.warning("[%s] suggest failed: %s", tag, type(exc).__name__)
        return None
    if response.stop_reason != "end_turn":
        log_stopped(f"{tag} suggest", response.stop_reason)
        return None
    text = next(
        (b.text for b in response.content if getattr(b, "type", "") == "text"), None
    )
    return clean_for_reader(text) if text else text


def split_sentences(text: str) -> list[str]:
    return [s for s in _SENTENCE.split(text.strip()) if s]


def drop_unbacked(text: str, source: str, terms: tuple[str, ...], limit: int) -> str:
    """Drop every sentence holding one of `terms` that `source` does not; trim
    to `limit` characters at a word."""
    plain_source = _plain(source)
    plain_terms = [_plain(t) for t in terms]
    kept = [
        s
        for s in _SENTENCE.split(text.strip())
        if s and not any(t in _plain(s) and t not in plain_source for t in plain_terms)
    ]
    out = " ".join(kept).strip().strip('"').strip("«»").strip()
    if len(out) > limit:
        out = out[:limit].rsplit(" ", 1)[0].rstrip(",;:") + "…"
    return out
