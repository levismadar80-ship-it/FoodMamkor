"""
Module:   test_meh4869_backup_image_locked
Purpose:  The backup image runs with production database credentials, so every
          package it installs, dependencies included, has one version and a hash
          (ASVS 5.0 15.2.4). pip refuses the whole install when one is missing;
          this says so before the image is built.
Touches:  scripts/requirements.txt, Dockerfile.cron (read only).
Related:  scripts/backup_production_db.py
History:  MEH-4869 (creation, 26/12/2026).
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _requirements() -> list[str]:
    text = (ROOT / "scripts/requirements.txt").read_text()
    lines = [x for x in text.splitlines() if not x.startswith("#")]
    return [x for x in "\n".join(lines).replace("\\\n", " ").splitlines() if x.strip()]


def test_every_package_has_a_version_and_a_hash():
    found = _requirements()
    unlocked = [
        r[:60]
        for r in found
        if not re.match(r"^[a-z0-9-]+==\S+\s+--hash=sha256:[0-9a-f]{64}(\s|$)", r)
    ]
    assert not unlocked, unlocked
    names = {r.split("==")[0] for r in found}
    # The two the script uses, and what boto3 brings with it.
    assert {"boto3", "psycopg2-binary", "botocore", "urllib3"} <= names


def test_the_image_installs_from_that_file():
    assert (
        "pip install --no-cache-dir -r /app/requirements.txt"
        in (ROOT / "Dockerfile.cron").read_text()
    )
