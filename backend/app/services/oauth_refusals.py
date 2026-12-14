"""
Module:   oauth_refusals
Purpose:  So a new AI assistant is never missed: when an app that is not on
          the allowlist tries to register (POST /oauth/register), log it and
          put one line in the admin's 08:00 digest — its name and the host it
          wanted codes sent to — so Sapir can decide to add it.
Touches:  email_outbox (one admin_digest row per app+host while the digest is
          unsent, at most MAX_PENDING), logs.
Does NOT: decide who is allowed (services/oauth_clients.py REDIRECT_URIS),
          send anything itself (services/admin_digest.py sends the digest).
Related:  routers/oauth.py oauth_register · admin_digest.defer_in
History:  MEH-2109 (08/12/2026: Sapir — «שלא נפספס» a new assistant).
"""

from __future__ import annotations

import logging
import re
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.email_outbox import EmailOutbox
from app.services import admin_digest
from app.services.oauth_clients import redirect_allowed

logger = logging.getLogger(__name__)

# /oauth/register is open to anyone: a cap keeps a flood of made-up names out
# of her email. The log still has every refusal.
MAX_PENDING = 5
MAX_HOSTS = 3
MAX_NAME = 40
# Copy approved word for word by Sapir, 08/12/2026.
LINE = "עוזר AI שעוד לא אישרנו ניסה להתחבר: {name} ({hosts})"
_PREFIX = LINE.split("{", 1)[0]
# The name and hosts come from an anonymous caller and land in her email,
# whose HTML turns http(s):// into a link (email_layout._URL). Keep letters,
# digits, spaces and -_' in a name, so no URL, markup or control character
# survives; a host is plain DNS or "?" (rule-5a review, Fable 08/12).
_NAME_DROP = re.compile(r"[^\w '\-]+")
_HOST_OK = re.compile(r"[a-z0-9.-]{1,253}")
# One lock key for the read-count-insert below (two workers, one digest).
_LOCK_KEY = 2109_0812


def _clean_client_name(raw: Any) -> str:
    if not isinstance(raw, str):
        return ""
    return " ".join(_NAME_DROP.sub(" ", raw.replace("_", " ")).split())[:MAX_NAME]


def _hosts(redirects: Any) -> str:
    if not isinstance(redirects, list):
        return "?"
    hosts: list[str] = []
    for uri in redirects:
        if not isinstance(uri, str):
            continue
        try:
            host = urlsplit(uri[:512]).hostname or ""
        except ValueError:
            continue
        host = host.lower()
        if not _HOST_OK.fullmatch(host):
            host = "?"
        if host and host not in hosts:
            hosts.append(host)
    return ", ".join(hosts[:MAX_HOSTS]) or "?"


def note_refused(db: Session, body: Any) -> None:
    """Record one refused registration. Never raises: the caller is the
    registration route, which must still answer the app."""
    try:
        data = body if isinstance(body, dict) else {}
        hosts = _hosts(data.get("redirect_uris"))
        redirects = data.get("redirect_uris")
        if hosts == "?" or (
            isinstance(redirects, list) and all(redirect_allowed(u) for u in redirects)
        ):
            # No callback at all, or only ours (two apps mixed): a broken
            # request, not a new assistant.
            return
        name = _clean_client_name(data.get("client_name")) or "ללא שם"
        logger.warning("[OAUTH] refused client registration: %r → %s", name, hosts)
        line = LINE.format(name=name, hosts=hosts)
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _LOCK_KEY})
        pending = db.query(EmailOutbox.body).filter(
            EmailOutbox.kind == admin_digest.DIGEST_KIND,
            EmailOutbox.outcome == "pending",
            EmailOutbox.body.startswith(_PREFIX),
        )
        bodies = {row[0] for row in pending.all()}
        if line in bodies or len(bodies) >= MAX_PENDING:
            return
        admin_digest.defer_in(db, admin_digest.CHECK, line)
        db.commit()
    except Exception:  # noqa: BLE001 — a notice must never break the route
        db.rollback()
        logger.exception("[OAUTH] could not note a refused registration")
