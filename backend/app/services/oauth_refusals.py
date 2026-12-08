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
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from app.models.email_outbox import EmailOutbox
from app.services import admin_digest
from app.services.auth_notifications import _sanitize_wa_param

logger = logging.getLogger(__name__)

# /oauth/register is open to anyone: a cap keeps a flood of made-up names out
# of her email. The log still has every refusal.
MAX_PENDING = 5
MAX_HOSTS = 3
MAX_NAME = 60
# Copy: pending Sapir's word-for-word OK (rule 22).
LINE = "עוזר AI שעוד לא אישרנו ניסה להתחבר: {name} ({hosts})"
_PREFIX = LINE.split("{", 1)[0]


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
        if host and host not in hosts:
            hosts.append(host)
    return ", ".join(hosts[:MAX_HOSTS]) or "?"


def note_refused(db: Session, body: Any) -> None:
    """Record one refused registration. Never raises: the caller is the
    registration route, which must still answer the app."""
    try:
        data = body if isinstance(body, dict) else {}
        raw_name = data.get("client_name")
        name = _sanitize_wa_param(raw_name)[:MAX_NAME] if isinstance(raw_name, str) else ""
        name = name or "ללא שם"
        hosts = _sanitize_wa_param(_hosts(data.get("redirect_uris")))
        logger.warning("[OAUTH] refused client registration: %r → %s", name, hosts)
        line = LINE.format(name=name, hosts=hosts)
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
