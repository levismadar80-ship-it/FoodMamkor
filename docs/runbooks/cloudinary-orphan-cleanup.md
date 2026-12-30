# Runbook — ניקוי קבצים יתומים ב-Cloudinary (MEH-375)

> **Audience:** whoever runs the operator script (Railway container or local terminal).
> **Moved here from `docs/MANUAL_TESTING.md` on 2026-11-07 (MEH-2796).** Content unchanged.

Operator script: `backend/scripts/cleanup_cloudinary_orphans.py`

### Dry-run (read-only, safe)

From inside a Railway-deployed container (where `DATABASE_URL` resolves to the internal Postgres host):

    cd backend
    python -m scripts.cleanup_cloudinary_orphans

From a local machine (where the internal host is unreachable), override `DATABASE_URL` with the public proxy:

    DATABASE_URL="<DATABASE_PUBLIC_URL value>" python -m scripts.cleanup_cloudinary_orphans

Default behavior: lists Cloudinary assets under prefixes `mehamakor/`, `mehamakor/avatars/` and `mehamakor/u/` (per-uploader folders since MEH-3247 part 2), queries the 12 DB image sources registered in `backend/app/services/image_refs.py` (`SCALAR_URL_SOURCES` + `ARRAY_URL_SOURCES`; MEH-3247 added `Producer.owner_photo_url`, `ProducerRecipe.image_url`, `RescueReview.photo_url`, `KashrutBadgeRequest.cert_url`, which the sweep used to miss), computes orphans via `secure_url` string equality, and prints a summary block to stdout.

Expected stdout output:

    ============================================================
    Cloudinary candidates (after filters): <M>
    DB-referenced URLs:                    <N>
    Orphans:                               <K>
    Orphan total bytes:                    <bytes> (<human-readable>)

    First 5 orphan public_ids:
      - mehamakor/...
      - ...
    Re-run with --apply to delete.
    ============================================================

Operational logs go to stderr (INFO/ERROR level). Capture separately with:

    python -m scripts.cleanup_cloudinary_orphans > out.log 2> err.log

### Abort conditions (do NOT proceed to --apply if any of these are true)

- Stacktrace in stderr or exit code != 0
- K (orphans) > 50% of M (Cloudinary candidates) — suggests `secure_url` format mismatch between DB-stored URLs and Cloudinary listing; investigate before deleting
- K = 0 with M > 0 and you expected orphans — filter logic may be too aggressive
- Sample public_ids do not start with `mehamakor/` — wrong prefix filter
- WARNING or ERROR lines in stderr beyond the standard INFO flow

### Apply mode (destructive)

Production only (MEH-4878): staging and production share one Cloudinary cloud, so against staging's database every live photo looks like an orphan. Outside production `--apply` exits 1 before it lists anything. Run it inside the production container, not from a local terminal: the refusal reads the environment's name, not which database is connected, so do not set `ENV=production` by hand to get past it. The dry run works everywhere, but on staging its orphan list means nothing.

Only after a clean dry-run with no abort conditions:

    python -m scripts.cleanup_cloudinary_orphans --apply --yes

`--apply` enables destructive mode. `--yes` skips the interactive confirmation prompt (required for cron/CI; omit for manual runs to get a "type yes to confirm" gate).

Expected stdout output:

    ============================================================
    Apply complete: deleted=<D> not_found=<NF> errors=<E>
    Status: CLEAN — exit code 0
    ============================================================

Where:
- `deleted` = number of assets successfully removed
- `not_found` = assets already gone (idempotent, not an error)
- `errors` = assets that failed to delete (Cloudinary API error)

Status values: `CLEAN` (errors=0), `PARTIAL` (errors>0 — some assets not deleted, re-run to retry).

### Verification (post-apply)

Re-run in dry-run mode immediately after `--apply`:

    python -m scripts.cleanup_cloudinary_orphans

Expected: `Orphans: 0`. If orphans remain, they were either uploaded after the `--apply` run or are in a prefix not covered by the default list.

### Options

- `--prefix PREFIX` — override default prefixes (can specify multiple times)
- `--min-age-hours N` — skip assets younger than N hours (default: 24). Prevents race with in-flight uploads.
- `--batch-size N` — Cloudinary delete batch size, max 100 (default: 100)

### Exit codes

- 0 — success (dry-run: computed cleanly; apply: CLEAN or PARTIAL with not_found only)
- 1 — error (DB connection failed, Cloudinary listing failed, or delete errors > 0)

### Known limitation

Story-card assets under `mehamakor/producers/*` are excluded from cleanup by the reserved-prefix reject list (`RESERVED_PUBLIC_ID_PREFIXES` in `cloudinary_utils.py`). When a producer is deleted, their story-card asset remains in Cloudinary as an untouchable orphan (~few KB each). Tracked for follow-up (R1: story-card orphan accumulation post-producer-delete).


---

## Photos of people (MEH-4837, MEH-4839)

Customer review photos, profile photos, owner photos, praise screenshots,
custom-order photos and consent screenshots live in our Cloudflare R2 bucket
under `people/` and this script does not see them. After the nightly job moves
the old ones, their originals stay in Cloudinary with no database row pointing
at them, so a dry run lists them as orphans and `--apply` **deletes them for
good**. Deleting those originals waits for Sapir's decision; do not run
`--apply` before it.

New photos of businesses (MEH-4225) are not in Cloudinary either, under
`photos/`, and this script does not see them.

---

## Unneeded photos: what is there, and what stops them piling up (MEH-4225)

Measured on 30/12/2026:

- Cloudinary held 2,077 images. All of its storage is about 3% of the monthly
  quota; what fills the quota is people viewing photos. Removing photos frees
  almost nothing.
- 58 of them were Cloudinary's own sample photos (`samples/`, `cld-sample*`,
  `main-sample`). 56 were removed that day at Sapir's request, after a copy of
  each went to the project files (`cloudinary-removed-2026-12-30/`). Two stay:
  `samples/food/dessert` and `samples/food/spices`, which
  `scripts/product-shots/proxy.mjs` shows. The four sample videos (125 MB) went
  the same day, the same way.
- 67 are exact copies of another image, 17 MB together. Most came from sending
  the same photo again to the same business within minutes or hours. Some may be
  in use, and which one of a pair is shown only the database knows.
- How many no row uses is known only from the production database. The nightly
  image job counts it (`business_photos_nightly.py`, log line
  «old photos at Cloudinary: N, unused M», with a count per folder, then the
  names of the unused ones). A photo in
  a draft or on a hidden business counts as used.

Sapir asked on 30/12/2026 to clear the unneeded photos. The rest waits for that
count: remove only what no row and no code uses, copy each file out first, and
tell Sapir what went. The moved originals of photos of people (above) are a
separate question.

A new photo cannot pile up as copies: its name is a fingerprint of the file, so
the same file sent again by the same owner gets the photo that is there, with the
same address (`business_photos.keep_photo`). A file that was cropped or saved
again is a different file and is stored.

New photos of businesses clean up after themselves: one that no row used for 30
days comes off the site at night, and is gone for good 30 days later. Until then,
copy it back from `deleted/photos/` to `photos/` in the bucket.
