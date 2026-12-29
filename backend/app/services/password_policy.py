"""MEH-305 — Password policy validation service.

Stateless, async. Returns a structured PolicyResult so callers (MEH-306
wire-up) can render per-failure errors. NIST SP 800-63B Rev 4 aligned:
no composition rules, no forced rotation; only length floor + breach
check + reuse check.

Layered checks (cheapest first):
  1. length      — local, instant
  2. deny-list   — local frozenset (~10k SecLists top common credentials),
                   and a password built on the site's own name (MEH-4874)
  3. HIBP range  — k-anonymity, 5-char SHA-1 prefix only; FAIL-OPEN
  4. reuse       — bcrypt verify against current_hash (only if provided)

HIBP fail-open mirrors the AI-feature pattern in the codebase: missing
network / timeout / 5xx must never block a user from signing up or
changing their password. The deny-list is the local backstop so a
common credential is still rejected when HIBP is unreachable.
"""

import asyncio
import hashlib
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import httpx

from app.auth import verify_password
from app.schemas.password import MIN_LENGTH

logger = logging.getLogger(__name__)

PolicyFailure = Literal["too_short", "too_common", "same_as_current"]

HIBP_RANGE_URL = "https://api.pwnedpasswords.com/range/{prefix}"
_DENY_LIST_PATH = Path(__file__).parent / "deny_list_10k.txt"

# MEH-2220: reuse check goes through auth.verify_password (single-wrapper
# invariant) so the 72-byte truncation lives in exactly one place.


def _load_deny_list(path: Path) -> frozenset[str]:
    with path.open("r", encoding="utf-8") as fp:
        return frozenset(line.strip().lower() for line in fp if line.strip())


_DENY_LIST: frozenset[str] = _load_deny_list(_DENY_LIST_PATH)

# MEH-4874 (ASVS 5.0 6.1.2, 6.2.11): the site's names, the first thing an
# attacker adds to a list. `nvneur` is «מהמקור» typed with the keyboard left on
# English. The name is not forbidden; it only counts for nothing, so what is
# left must hold NIST's minimum of 8 on its own, and not be a common password.
# Longest first; read after the dots, dashes and spaces are taken out.
_SITE_NAMES = ("mehamakorcoil", "foodmamkor", "mehamakor", "מהמקור", "nvneur")
_SEPARATORS = re.compile(r"[\s._\-]+")
_MIN_BESIDE_NAME = 8


def _leans_on_site_name(lowered: str) -> bool:
    joined = _SEPARATORS.sub("", lowered)
    rest = joined
    for name in _SITE_NAMES:
        rest = rest.replace(name, "")
    if rest == joined:
        return False
    return len(rest) < _MIN_BESIDE_NAME or rest in _DENY_LIST


@dataclass
class PolicyResult:
    ok: bool
    failures: list[PolicyFailure] = field(default_factory=list)


async def _check_hibp(candidate: str, timeout_seconds: float) -> bool:
    """Return True iff HIBP reports a match. FAIL-OPEN on any error."""
    sha1_hex = hashlib.sha1(candidate.encode("utf-8")).hexdigest().upper()
    prefix, suffix = sha1_hex[:5], sha1_hex[5:]
    url = HIBP_RANGE_URL.format(prefix=prefix)
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            resp = await client.get(url, headers={"Add-Padding": "true"})
        if resp.status_code >= 500:
            logger.warning("hibp_5xx_fail_open status=%s", resp.status_code)
            return False
        if resp.status_code != 200:
            logger.warning(
                "hibp_unexpected_status_fail_open status=%s", resp.status_code
            )
            return False
        for line in resp.text.splitlines():
            row_suffix, _, count = line.partition(":")
            if row_suffix.strip().upper() == suffix and count.strip() not in ("", "0"):
                return True
        return False
    except (httpx.TimeoutException, httpx.RequestError) as exc:
        logger.warning("hibp_network_fail_open err=%s", type(exc).__name__)
        return False


def _check_reuse_sync(candidate: str, current_hash: str) -> bool:
    """bcrypt verify is sync; wrapped via asyncio.to_thread by caller."""
    try:
        return verify_password(candidate, current_hash)
    except Exception as exc:
        logger.warning("reuse_check_error err=%s", type(exc).__name__)
        return False


def _is_reused(typed: str, trimmed: str, current_hash: str) -> bool:
    return any(_check_reuse_sync(form, current_hash) for form in {typed, trimmed})


async def validate_password(
    candidate: str,
    *,
    current_hash: str | None = None,
    hibp_timeout_seconds: float = 2.0,
) -> PolicyResult:
    """Validate a password against length, deny-list, HIBP, and (optional) reuse.

    Returns a PolicyResult — never raises. Caller decides whether to
    render failures or accept a degraded check (e.g., HIBP fail-open
    is not a failure; only confirmed matches are).
    """
    failures: list[PolicyFailure] = []

    # MEH-395: spaces around the password add no strength, so length, the deny
    # list and HIBP judge it without them ("          aa" is 2 chars;
    # "password    " is too_common). MEH-4467: the caller stores the value as
    # typed, so the reuse check reads both forms.
    typed = candidate
    candidate = candidate.strip()

    if len(candidate) < MIN_LENGTH:
        failures.append("too_short")

    lowered = candidate.lower()
    deny_listed = lowered in _DENY_LIST or _leans_on_site_name(lowered)
    if deny_listed:
        failures.append("too_common")

    hibp_task: asyncio.Task[bool] | None = None
    reuse_task: asyncio.Task[bool] | None = None

    # Concurrent execution: HIBP + bcrypt verify run in parallel via create_task.
    # Conditional shape (Optional[Task]) keeps deny-listed candidates from
    # hitting HIBP and password-only flows from running bcrypt.
    if not deny_listed:
        hibp_task = asyncio.create_task(_check_hibp(candidate, hibp_timeout_seconds))
    if current_hash is not None:
        reuse_task = asyncio.create_task(
            asyncio.to_thread(_is_reused, typed, candidate, current_hash)
        )

    if hibp_task is not None:
        if await hibp_task:
            failures.append("too_common")
    if reuse_task is not None:
        if await reuse_task:
            failures.append("same_as_current")

    return PolicyResult(ok=not failures, failures=failures)
