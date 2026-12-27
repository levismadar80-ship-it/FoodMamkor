# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-2572 PR)
"""
Module:   kashrut_text_claims
Purpose:  The morning digest's line about a live business whose own text says
          it is kosher while no current certificate stands behind it: once,
          and again if the words change or a certificate it later gets lapses.
Touches:  reads producers; writes one admin_settings row (REPORTED_KEY),
          committed by the digest.
Does NOT: change or hide a business's text, or judge the claim: the admin
          reads it and decides. Does NOT read product names or descriptions.
          Does NOT look at the badge, which lapses by itself
          (kashrut_status.py, lapsed_documents.py).
Related:  services/lapsed_documents.py (the same digest shape) ·
          services/bio_generator.py (_CLAIM_RE, the same words in text the
          model writes, where a doubt drops the sentence)
History:  MEH-2572 (creation, 23/12/2026)
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable
from datetime import datetime

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Producer
from app.models.utc_datetime import as_utc
from app.services.nightly_reported import read_reported, stage_reported
from app.services.sanitization import unlinked
from app.services.producer_listing import is_business
from app.utils.clock import utc_now

REPORTED_KEY = "kashrut_text_claims_reported"
QUOTE_MAX = 60
# Internal copy, to the admin only.
LINE = "{business}: בעמוד כתוב «{quote}», ואין אצלנו תעודת כשרות בתוקף. לעדכון: {link}"

# Whole words with the usual prefixes, so «כשרון» and «מוכשרת» are not claims.
# «הכשרה» is training, so כשרה does not take ה.
_KOSHER = (
    r"(?<![א-ת])ו?ש?(?:(?:בה|[הבלמ])?כשר(?:ים|ות)?|[הבלמ]?מהדרין|[בלמ]?כשרה)(?![א-ת])"
    r"|\bkosher\b"
)
_SUPERVISED = (
    r"(?<![א-ת])ו?(?:[הבלמ]?בד[\"״”“']?ץ|גלאט|(?:ב|ה)?השגחה(?!\s+(?:וטרינר|הורי|רפואי))|"
    r"(?:ב|ה)?השגחת\s+ה?רב|(?<!רחוב )(?<!רח' )[הבלמ]?רבנות)(?![א-ת])"
)
_CLAIM_RE = re.compile(f"{_KOSHER}|{_SUPERVISED}", re.IGNORECASE)
# «לא כשר», «אין לנו תעודת כשרות», «כשרות: אין». Only words that belong to such a
# phrase may stand between, so «ללא גלוטן וכשר» is still a claim. «לא כשר לפסח»
# and «לא רק כשר» are not denials.
_DENIAL_RE = re.compile(
    r"(?<![א-ת])ו?(?:לא|בלי|ללא|אין|אינו|אינה|אינם|איננו|טרם)\s+"
    r"(?:(?:לנו|לי|לעסק|עדיין|עוד|מחזיק(?:ה|ים)?|קיבלנו|ב?תעודת|השגחת|תחת)\s+){0,4}"
    f"(?:{_KOSHER}|{_SUPERVISED})(?!\\s+לפסח)"
    r"|כשרות\s*[:–-]\s*(?:אין|לא|ללא)(?![א-ת])"
    r"|\b(?:not|non)[\s-]+kosher\b",
    re.IGNORECASE,
)
_SENTENCE_RE = re.compile(r"[.!?]\s+|\n+")


def claimed_kashrut(texts: Iterable[str | None]) -> str | None:
    """The first sentence that says the business is kosher, or None. A denial
    covers what follows it («הבשר לא כשר: השחיטה כשרה»), not what came before
    («העוגות כשרות, הלחם לא כשר» is a claim). A doubt is a claim: the
    cost is one line the admin reads once."""
    for text in texts:
        for sentence in _SENTENCE_RE.split(text or ""):
            denial = _DENIAL_RE.search(sentence)
            said = sentence[: denial.start()] if denial else sentence
            if _CLAIM_RE.search(said):
                return sentence.strip().rstrip(".")
    return None


def claim_lines(db: Session, *, now: datetime | None = None) -> list[str]:
    """One line per case not reported yet: this business, these words, this
    lapsed certificate. The saved list is staged in the caller's transaction,
    so an email that was not sent saves nothing, and is added to, never
    replaced (a quiet morning commits nothing)."""
    at = as_utc(now or utc_now())
    lines: dict[str, str] = {}
    rows = (
        db.query(
            Producer.id,
            Producer.name,
            Producer.short_description,
            Producer.description,
            Producer.owner_bio,
            Producer.kashrut_verified_at,
            Producer.kashrut_expires_at,
        )
        .filter(is_business())
        .order_by(Producer.name)
    )
    for pid, name, short, description, bio, verified_at, expires_at in rows:
        if verified_at and (expires_at is None or as_utc(expires_at) > at):
            continue
        quote = claimed_kashrut((description, short, bio))
        if quote:
            words = hashlib.sha256(quote.encode()).hexdigest()[:12]
            lapsed = as_utc(expires_at).date().isoformat() if verified_at else "never"
            lines[f"{pid}:{lapsed}:{words}"] = _claim_line(pid, str(name), quote)
    reported = read_reported(db, REPORTED_KEY)
    if not lines.keys() <= reported:
        stage_reported(db, REPORTED_KEY, reported | lines.keys())
    return [line for key, line in lines.items() if key not in reported]


def _quote_around_claim(sentence: str) -> str:
    """At most about QUOTE_MAX characters, always with the claim inside."""
    if len(sentence) <= QUOTE_MAX:
        return sentence
    claim = _CLAIM_RE.search(sentence)
    end = max(claim.end() if claim else 0, QUOTE_MAX)
    start = max(0, end - QUOTE_MAX)
    before = "…" if start else ""
    after = "…" if end < len(sentence) else ""
    return f"{before}{sentence[start:end].strip()}{after}"


def _claim_line(producer_id: object, business: str, quote: str) -> str:
    from app.services.auth_notifications import _sanitize_wa_param

    # Both are typed by the owner: flattened so they cannot add a line.
    flat = _quote_around_claim(" ".join(quote.split()))
    site = settings.frontend_url.rstrip("/")
    return LINE.format(
        business=unlinked(_sanitize_wa_param(business)),
        quote=unlinked(_sanitize_wa_param(flat)),
        link=f"{site}/admin/producers/{producer_id}/edit",
    )
