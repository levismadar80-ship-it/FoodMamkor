"""MEH-4467: the seed hashes one password for the accounts nobody signs in to.

bcrypt is slow on purpose. A hash per demo reviewer took half of the staging
seed's time, and on a loaded CI machine the seed passed its 60 seconds.
"""

import re
from pathlib import Path

from app.auth import verify_password
from scripts._unused_password import unused_password_hash

SCRIPTS = Path(__file__).resolve().parents[1] / "backend" / "scripts"


def test_one_hash_a_run_and_no_guessable_password():
    first = unused_password_hash()
    assert unused_password_hash() == first
    assert first.startswith("$2")
    for guess in ("", "demo", "password", "unused"):
        assert not verify_password(guess, first)


def test_no_seed_hashes_a_random_password_of_its_own():
    """Seed scripts only: their accounts are disposable examples. A script that
    gives a real person a random password hashes it on its own, as it should."""
    own = re.compile(r"hash_password\(\s*secrets\.")
    found = [
        path.name
        for path in sorted(SCRIPTS.rglob("*seed*.py"))
        if own.search(path.read_text("utf-8"))
    ]
    assert found == [], "use unused_password_hash() from scripts/_unused_password.py"
