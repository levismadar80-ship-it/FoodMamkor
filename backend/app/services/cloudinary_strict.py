"""
Module:   cloudinary_strict
Purpose:  Keep every Cloudinary delivery transformation the site builds marked
          "allowed for strict transformations", so the account can run with
          strict transformations on: Cloudinary then makes only these, and
          nobody can spend the Free plan's quota by asking for sizes the site
          never uses (MEH-4190, 14/12).
Touches:  Cloudinary Admin API (update_transformation; explicit for a string
          Cloudinary has not seen yet).
Does NOT: switch strict transformations on. That is one setting in the
          Cloudinary console (Settings > Security), switched by a person
          once this list is in place.
Related:  backend/app/data/cloudinary_allowed_transformations.json (the list),
          frontend/lib/cloudinary.js (CLOUDINARY_WIDTHS, CLOUDINARY_RATIOS),
          services/image_mirror.py (runs this in the nightly sweep).
"""

import json
import logging
from pathlib import Path

from app.config import settings

log = logging.getLogger(__name__)

ALLOWLIST_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / ("cloudinary_allowed_transformations.json")
)
# A stored image of our cloud that always exists (the home hero). A
# transformation Cloudinary has never made is made once on it, so that it
# exists and can be marked allowed.
SAMPLE_PUBLIC_ID = "home/hero-produce"


def allowed_transformations() -> list[str]:
    return list(
        json.loads(ALLOWLIST_PATH.read_text(encoding="utf-8"))["transformations"]
    )


def _configure() -> bool:
    if not (
        settings.cloudinary_cloud_name
        and settings.cloudinary_api_key
        and settings.cloudinary_api_secret
    ):
        return False
    import cloudinary

    cloudinary.config(
        cloud_name=settings.cloudinary_cloud_name,
        api_key=settings.cloudinary_api_key,
        api_secret=settings.cloudinary_api_secret,
    )
    return True


def _allow_one(tx: str) -> None:
    import cloudinary.api
    import cloudinary.exceptions
    import cloudinary.uploader

    try:
        cloudinary.api.update_transformation(tx, allowed_for_strict=True)
    except cloudinary.exceptions.NotFound:
        # Never made yet: make it once (one transformation), then allow it.
        cloudinary.uploader.explicit(
            SAMPLE_PUBLIC_ID, type="upload", eager=[{"raw_transformation": tx}]
        )
        cloudinary.api.update_transformation(tx, allowed_for_strict=True)


def allow_site_transformations() -> list[str]:
    """Mark every transformation on the list allowed. Returns the ones that
    failed. Never raises: a failure only means that string is not allowed yet,
    which matters only once strict transformations are on."""
    if not _configure():
        return []
    failed: list[str] = []
    for tx in allowed_transformations():
        try:
            _allow_one(tx)
        except Exception:
            log.exception("[CLOUDINARY-STRICT] could not allow %s", tx)
            failed.append(tx)
    if failed:
        from app.sentry import capture_background_exception

        capture_background_exception(
            RuntimeError(f"{len(failed)} Cloudinary transformations not allowed"),
            task="cloudinary_strict_allowlist",
        )
    else:
        log.info(
            "[CLOUDINARY-STRICT] %d transformations allowed",
            len(allowed_transformations()),
        )
    return failed
