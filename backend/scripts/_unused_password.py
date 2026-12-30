"""Module: _unused_password
Purpose:  One password hash for the seed accounts nobody signs in to.
Touches:  nothing; returns a string.
Does NOT: serve an account with a known password (DEMO_*_PASSWORD) or a user of
          the site. Those hash their own, with a salt of their own.
Related:  backend/scripts/seed_demo_*.py, seed_type_demos.py, _seed_every_state.py ·
          tests/test_reset_staging.py (runs the whole seed under a 60 s limit)
History:  MEH-4467 (creation). bcrypt is slow on purpose, and the seed hashed a
          fresh random password for each of 60 reviewers and followers: half of
          the seed's time, on staging and at the start of every E2E job.
"""

import secrets
from functools import cache

from app.auth import hash_password


@cache
def unused_password_hash() -> str:
    """The hash of a random password that is written nowhere, made once a run.

    For disposable example accounts of the seed only, never for a person's."""
    return hash_password(secrets.token_urlsafe(32))
