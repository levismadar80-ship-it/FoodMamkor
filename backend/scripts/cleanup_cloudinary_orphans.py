"""Cloudinary orphan-image cleanup (MEH-375 Chunk I).

Scans Cloudinary for assets uploaded into mehamakor/* folders that are
no longer referenced from any DB column, then deletes them.

Default mode is dry-run — `--apply` is required to actually delete.
The dry-run path is non-destructive: no Cloudinary writes, only reads.

Usage:
    python -m scripts.cleanup_cloudinary_orphans            # dry-run
    python -m scripts.cleanup_cloudinary_orphans --apply    # real delete

Chunk I lands in 5 sub-chunks:
    I.1 (this commit) — skeleton + argparse + Cloudinary config + missing-config exit
    I.2 — referenced-set DB query (the image_refs registry, 12 columns since MEH-3247)
    I.3 — paginated cloudinary.api.resources() + depth-1 filter + reject-list + min-age
    I.4 — orphan compute + dry-run summary
    I.5 — --apply: confirmation prompt + batch delete + per-ID logging
"""

import argparse
import logging
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable

# Allow running as `python -m scripts.cleanup_cloudinary_orphans` from backend/.
# Mirrors scripts/import_producers.py:12-15.
ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.cloudinary_utils import RESERVED_PUBLIC_ID_PREFIXES  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.services import outbound_guard  # noqa: E402

# MEH-3247: the referenced-column registry lives in ONE place, shared with the
# pre-destroy reference check. It used to be a second, shorter list here that
# missed recipe, rescue-review, owner and kashrut photos.
from app.services.image_refs import (  # noqa: E402
    ARRAY_URL_SOURCES,
    JSONB_URL_SOURCES,
    SCALAR_URL_SOURCES,
    jsonb_urls,
)

logger = logging.getLogger("scripts.cleanup_cloudinary_orphans")

# MEH-3247: uploads now land in per-uploader folders (mehamakor/u/<key>/),
# which the bare scan's depth-1 filter skips, so they get their own prefix.
DEFAULT_PREFIXES = ("mehamakor", "mehamakor/avatars", "mehamakor/u")
# Cloudinary's delete_resources accepts up to 100 public_ids per call per the
# Admin API guidance: https://cloudinary.com/documentation/admin_api#delete_resources
BATCH_SIZE_HARD_CAP = 100
DEFAULT_MIN_AGE_HOURS = 24

# Image-bearing columns we treat as the referenced set: SCALAR_URL_SOURCES +
# ARRAY_URL_SOURCES from app.services.image_refs (MEH-3247). The reserved
# story-card namespace (mehamakor/producers/<id>/story-card.jpg) is excluded at
# the Cloudinary-scan side via RESERVED_PUBLIC_ID_PREFIXES and the depth-1
# filter (I.3); story_card_url is in the registry belt-and-braces so a
# misconfigured scan can never delete a live referenced asset.


def _bounded_batch_size(raw: str) -> int:
    """argparse type — int but capped at BATCH_SIZE_HARD_CAP. Larger requests
    can drop public_ids silently inside the SDK's parameter mapping, so we
    refuse to send more than the documented soft-limit per call."""
    return min(int(raw), BATCH_SIZE_HARD_CAP)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cleanup_cloudinary_orphans",
        description=(
            "Find Cloudinary assets that are no longer referenced by any DB "
            "column. With --apply, delete them; otherwise dry-run."
        ),
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Actually delete orphans. Without this flag, the script reports only.",
    )
    parser.add_argument(
        "--min-age-hours",
        type=int,
        default=DEFAULT_MIN_AGE_HOURS,
        help=(
            "Skip assets younger than N hours — race-condition guard for "
            f"in-flight uploads. Default: {DEFAULT_MIN_AGE_HOURS}."
        ),
    )
    parser.add_argument(
        "--prefix",
        action="append",
        # IMPORTANT: default=None then post-fill. argparse `action="append"`
        # appends to the default list rather than replacing it, so a literal
        # default would produce e.g. ["mehamakor", "mehamakor/avatars", "user-arg"].
        default=None,
        help=(
            "Cloudinary folder prefix to scan. Repeatable. "
            f"Default: {list(DEFAULT_PREFIXES)}."
        ),
    )
    parser.add_argument(
        "--batch-size",
        type=_bounded_batch_size,
        default=BATCH_SIZE_HARD_CAP,
        help=(
            f"public_ids per delete_resources call. Capped at "
            f"{BATCH_SIZE_HARD_CAP}. Default: {BATCH_SIZE_HARD_CAP}."
        ),
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help=(
            "Skip the confirmation prompt. Required for non-TTY contexts "
            "(CI/cron). Default: prompt for explicit lowercase 'yes'."
        ),
    )
    return parser


def _add_scalar_urls(target: set[str], rows: Iterable) -> None:
    """Drain `rows` (iterable of 1-tuples from `db.query(col)`) into `target`,
    filtering out None and empty strings. Pure — no DB, no SQLA.
    """
    for (url,) in rows:
        if url:
            target.add(url)


def _add_array_urls(target: set[str], rows: Iterable) -> None:
    """Drain `rows` (iterable of 1-tuples wrapping PG text[] arrays) into
    `target`, flattening each array and filtering None / empty. Pure —
    no DB, no SQLA.
    """
    for (arr,) in rows:
        for url in arr or ():
            if url:
                target.add(url)


def build_referenced_url_set(db) -> set[str]:
    """Collect every Cloudinary URL referenced from the DB into one set.

    Iterates every column in SCALAR_URL_SOURCES + ARRAY_URL_SOURCES,
    drops None / empty strings, and returns a deduped set. PG `text[]`
    arrays are iterated in Python (no `func.unnest`) — matches the
    rest of the codebase, which has no existing unnest pattern.
    """
    referenced: set[str] = set()
    for col in SCALAR_URL_SOURCES:
        _add_scalar_urls(referenced, db.query(col).filter(col.isnot(None)))
    for col in ARRAY_URL_SOURCES:
        _add_array_urls(referenced, db.query(col).filter(col.isnot(None)))
    # MEH-4271: praise screenshots, every status (a pending one is not orphaned).
    for col in JSONB_URL_SOURCES:
        for (value,) in db.query(col).filter(col.isnot(None)):
            referenced.update(u for u in jsonb_urls(value) if isinstance(u, str) and u)
    return referenced


# Depth-1 filter for the bare `mehamakor` scan. Single segment under the
# root means producer-uploaded image OR placeholder-uuid avatar; deeper
# paths are reserved (mehamakor/producers/<id>/...) or future subfolders
# the operator hasn't sanctioned (default-deny).
_DEPTH_1_PUBLIC_ID_RE = re.compile(r"^mehamakor/[^/]+$")
_RESOURCES_PAGE_SIZE = 500


def _passes_depth_filter(public_id: str, scan_prefix: str) -> bool:
    """Default-deny on unknown subfolders under mehamakor/ when scanning the
    bare top-level. Sub-prefix scans (e.g. `mehamakor/avatars`) opt out —
    the operator is explicitly targeting that subtree.
    """
    if scan_prefix != "mehamakor":
        return True
    return bool(_DEPTH_1_PUBLIC_ID_RE.match(public_id))


def _passes_reject_filter(public_id: str) -> bool:
    """Defense-in-depth filter on every page result before any delete call.
    Independent of `app.cloudinary_utils.extract_public_id` so an SDK
    response shape change cannot bypass it.
    """
    if "/placeholder" in public_id:
        return False
    if any(public_id.startswith(p) for p in RESERVED_PUBLIC_ID_PREFIXES):
        return False
    return True


def _passes_age_filter(created_at_iso: str, cutoff: datetime) -> bool:
    """True when the asset is older than the cutoff (safe to consider for
    deletion). Strict `<` boundary: an asset whose `created_at == cutoff`
    is treated as too young — protects in-flight upload races where
    Cloudinary's `created_at` and our DB INSERT happen seconds apart.
    """
    created = datetime.fromisoformat(created_at_iso.replace("Z", "+00:00"))
    return created < cutoff


def list_cloudinary_assets(
    prefixes: list[str],
    min_age_hours: int,
) -> list[tuple[str, str, int]]:
    """List Cloudinary assets across `prefixes`, applying depth-1 filter,
    reject list, and min-age cutoff. Returns `(public_id, secure_url, bytes)`
    tuples surviving all filters.

    Pagination terminates on missing or empty `next_cursor`. Any SDK
    exception is logged with prefix context and re-raised — caller decides
    exit code.
    """
    import cloudinary  # noqa: F401, PLC0415 — needed before cloudinary.api is importable
    import cloudinary.api  # noqa: PLC0415

    cutoff = datetime.now(timezone.utc) - timedelta(hours=min_age_hours)
    candidates: list[tuple[str, str, int]] = []
    for scan_prefix in prefixes:
        cursor: str | None = None
        page = 0
        while True:
            page += 1
            kwargs = {
                "prefix": scan_prefix,
                "type": "upload",
                "resource_type": "image",
                "max_results": _RESOURCES_PAGE_SIZE,
            }
            if cursor:
                kwargs["next_cursor"] = cursor
            try:
                response = cloudinary.api.resources(**kwargs)
            except Exception as exc:
                logger.error(
                    "cloudinary.api.resources failed for prefix=%r page=%d: %s",
                    scan_prefix,
                    page,
                    exc,
                )
                raise
            for asset in response.get("resources", []):
                public_id = asset.get("public_id", "")
                if not _passes_depth_filter(public_id, scan_prefix):
                    continue
                if not _passes_reject_filter(public_id):
                    continue
                created_at = asset.get("created_at", "")
                if not _passes_age_filter(created_at, cutoff):
                    continue
                candidates.append(
                    (
                        public_id,
                        asset.get("secure_url", ""),
                        asset.get("bytes", 0),
                    )
                )
            cursor = response.get("next_cursor")
            if not cursor:
                break
    return candidates


def compute_orphans(
    candidates: list[tuple[str, str, int]],
    referenced: set[str],
) -> list[tuple[str, str, int]]:
    """Return the subset of `candidates` whose `secure_url` is NOT in
    `referenced`. Pure — no mutation of either input. Preserves input
    ordering (which is the Cloudinary page-fetch order, prefix-by-prefix).

    The comparison key is `secure_url` not `public_id`: every DB write site
    persists the value of `cloudinary` `result["secure_url"]` directly, and
    string equality on that value avoids parsing transformation prefixes
    or version segments out of the URL — same posture as the helper's
    `extract_public_id` xfail-strict on signed URLs (we just don't parse).
    """
    return [
        (public_id, secure_url, size_bytes)
        for (public_id, secure_url, size_bytes) in candidates
        if secure_url not in referenced
    ]


def _format_bytes(n: int) -> str:
    """Human-readable bytes, base-1024 with the conventional loose `KB`/`MB`/
    `GB` suffixes. Matches `du -h` output and operator expectations in
    ops summaries; not strict IEC binary prefixes (KiB/MiB/GiB)."""
    if n < 1024:
        return f"{n} B"
    for suffix, scale in (("KB", 1024), ("MB", 1024**2), ("GB", 1024**3)):
        if n < scale * 1024:
            return f"{n / scale:.1f} {suffix}"
    return f"{n / 1024**4:.1f} TB"


def print_dry_run_summary(
    candidates: list[tuple[str, str, int]],
    referenced: set[str],
    orphans: list[tuple[str, str, int]],
    *,
    sample_size: int = 5,
) -> None:
    """Print a block to STDOUT summarizing the dry-run result. Uses `print()`
    not `logger.info` so operators can `2>cleanup.log` to capture stderr ops
    output while preserving the human-readable summary on stdout. Sample
    is the first-N orphans in input order (deterministic — no sorting).
    """
    total_bytes = sum(size_bytes for _, _, size_bytes in orphans)
    print()
    print("=" * 60)
    print(f"Cloudinary candidates (after filters): {len(candidates)}")
    print(f"DB-referenced URLs:                    {len(referenced)}")
    print(f"Orphans:                               {len(orphans)}")
    print(
        f"Orphan total bytes:                    "
        f"{total_bytes} ({_format_bytes(total_bytes)})"
    )
    print()
    if orphans:
        shown = min(sample_size, len(orphans))
        print(f"First {shown} orphan public_ids:")
        for public_id, _, _ in orphans[:sample_size]:
            print(f"  - {public_id}")
        print()
    print("Re-run with --apply to delete.")
    print("=" * 60)


def _confirm_or_abort(
    orphan_count: int,
    total_bytes: int,
    *,
    _input=None,
) -> None:
    """Block on stdin for an explicit lowercase `yes`. Anything else aborts
    with exit code 0 and an `Aborted.` line on stdout. Accidental Enter,
    typo, or partial-match (`y`, `Y`, `YES`) cannot proceed to delete.

    `_input` is a keyword-only seam for direct tests. Default `None`
    resolves to the live `input` builtin at call-time (NOT def-time) so
    `monkeypatch.setattr("builtins.input", ...)` works through main()
    integration tests too. After read, `.strip()` is applied so a trailing
    newline or surrounding whitespace doesn't accidentally fail equality.
    """
    reader = _input if _input is not None else input
    prompt = (
        f"Delete {orphan_count} orphans ({_format_bytes(total_bytes)})? "
        f"Type 'yes' to confirm: "
    )
    response = reader(prompt)
    if response.strip() != "yes":
        print("Aborted.")
        sys.exit(0)


def _batch_delete_orphans(
    orphans: list[tuple[str, str, int]],
    batch_size: int,
) -> tuple[int, int, int]:
    """Delete `orphans` in chunks of `batch_size` via
    `cloudinary.api.delete_resources`. Returns `(deleted, not_found, errors)`.

    Per-batch exception handling: if `delete_resources` raises, the entire
    batch is counted as `errors` and the loop continues to the next batch.
    Rationale: a transient network blip in batch 5 of 20 should not
    abort sweeps 6-20. Progress accumulated by successful batches is real;
    the next cleanup run picks up the remainder.

    Per-asset status (from `result["deleted"]` dict per asset):
      - `"deleted"`     → INFO log + deleted++
      - `"not_found"`   → WARNING log + not_found++
      - any other value → WARNING log with status string + errors++

    Kwargs to `delete_resources` are locked at `type="upload"`,
    `resource_type="image"`, `invalidate=False` — matches Phase 1 SDK
    signature research.
    """
    import cloudinary  # noqa: F401, PLC0415 — needed before cloudinary.api is importable
    import cloudinary.api  # noqa: PLC0415

    deleted = 0
    not_found = 0
    errors = 0

    for batch_start in range(0, len(orphans), batch_size):
        batch = orphans[batch_start : batch_start + batch_size]
        batch_pids = [public_id for public_id, _, _ in batch]
        try:
            result = cloudinary.api.delete_resources(
                public_ids=batch_pids,
                type="upload",
                resource_type="image",
                invalidate=False,
            )
        except Exception as exc:
            logger.error(
                "cloudinary.api.delete_resources failed for batch of %d: %s",
                len(batch_pids),
                exc,
            )
            errors += len(batch_pids)
            continue

        per_id_status = result.get("deleted", {}) if isinstance(result, dict) else {}
        for pid in batch_pids:
            status = per_id_status.get(pid, "missing-from-response")
            if status == "deleted":
                logger.info("deleted %s", pid)
                deleted += 1
            elif status == "not_found":
                logger.warning("not_found %s", pid)
                not_found += 1
            else:
                logger.warning("unexpected status %r for %s", status, pid)
                errors += 1

    return deleted, not_found, errors


def _refuse_outside_production() -> None:
    """MEH-4878: one Cloudinary cloud serves staging and production. Compared
    with staging's database, every photo of the live site is an "orphan"."""
    if not outbound_guard.is_production():
        logger.error(
            "--apply refused: not the production environment, so live photos "
            "would be read as orphans"
        )
        sys.exit(1)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(levelname)s %(name)s: %(message)s",
    )
    args = build_parser().parse_args(argv)
    if args.prefix is None:
        args.prefix = list(DEFAULT_PREFIXES)

    if not settings.cloudinary_cloud_name:
        logger.info("Cloudinary not configured — no-op")
        return 0

    if args.apply:
        _refuse_outside_production()

    # Lazy import: keeps `--help` and the missing-config exit path from
    # paying the SDK import cost. The SDK reaches out to the network on
    # first config call in some configurations, so we also delay until
    # after the early-exit gates.
    from app.cloudinary_utils import configure_cloudinary  # noqa: PLC0415  MEH-4443

    configure_cloudinary()

    logger.info(
        "Parsed args: apply=%s min_age_hours=%d prefix=%s batch_size=%d",
        args.apply,
        args.min_age_hours,
        args.prefix,
        args.batch_size,
    )

    db = SessionLocal()
    try:
        try:
            referenced = build_referenced_url_set(db)
        except Exception:
            logger.exception("DB query failed; aborting before Cloudinary listing")
            return 1
    finally:
        db.close()
    logger.info(
        "Referenced-set built: %d unique URLs across %d sources",
        len(referenced),
        len(SCALAR_URL_SOURCES) + len(ARRAY_URL_SOURCES) + len(JSONB_URL_SOURCES),
    )

    try:
        candidates = list_cloudinary_assets(args.prefix, args.min_age_hours)
    except Exception:
        logger.exception("Cloudinary listing failed; aborting before any delete call")
        return 1
    logger.info("Cloudinary candidates after filters: %d", len(candidates))

    orphans = compute_orphans(candidates, referenced)

    if args.apply and not orphans:
        # Empty-orphan short-circuit — still print the summary so the
        # operator gets a confirmation that nothing was needed, rather
        # than silently exiting with no output.
        logger.info("Nothing to delete; orphan list is empty.")
        print_dry_run_summary(candidates, referenced, orphans)
        return 0

    if args.apply:
        total_bytes = sum(b for _, _, b in orphans)
        if not args.yes:
            _confirm_or_abort(len(orphans), total_bytes)
        logger.info("Beginning batch delete of %d orphans...", len(orphans))
        deleted, not_found, errors = _batch_delete_orphans(orphans, args.batch_size)
        logger.info(
            "Delete summary: deleted=%d not_found=%d errors=%d",
            deleted,
            not_found,
            errors,
        )
        # Apply-path stdout summary — symmetric with the dry-run block so
        # `--apply --yes 2>cleanup.log` still surfaces the final result on
        # stdout. Operational logs (per-ID, listing, etc.) stay on stderr.
        exit_code = 1 if (not_found > 0 or errors > 0) else 0
        status = "PARTIAL" if exit_code else "CLEAN"
        print()
        print("=" * 60)
        print(
            f"Apply complete: deleted={deleted} not_found={not_found} errors={errors}"
        )
        print(f"Status: {status} — exit code {exit_code}")
        print("=" * 60)
        return exit_code

    print_dry_run_summary(candidates, referenced, orphans)
    return 0


if __name__ == "__main__":
    sys.exit(main())
