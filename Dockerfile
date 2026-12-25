FROM python:3.12-slim

# System deps: libpq for psycopg2 runtime; build-essential kept for any
# transitive wheels that need C compilation.
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install uv for fast, reproducible installs from the lock file.
# MEH-4270: a fixed version and digest, never `:latest`, so a new uv release
# cannot change the build of a commit that already passed CI. To move it:
# take the version from pypi.org/project/uv and the index digest of
# ghcr.io/astral-sh/uv:<version>. tests/test_meh4270_dockerfile_nonroot.py.
COPY --from=ghcr.io/astral-sh/uv:0.13.17@sha256:8378047194bd6f361220fb1a9af9cebb3f348ae967f2c7d5997d47fc3dd64fe9 /uv /bin/uv

WORKDIR /app

# Compile bytecode at install time (faster cold-start) and use copy mode
# so the venv works correctly when the layer is committed to the image.
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# Build context is the REPO ROOT (not backend/) so Railway finds this
# Dockerfile at the top level without needing a Root Directory setting.
# All COPY paths are prefixed with backend/ accordingly.
#
# MEH-260 — Railway's BuildKit only accepts `type=cache` mounts, and
# even those require a Railway-specific `id=s/<service-uuid>-<name>`
# format. `type=bind` mounts (which we used to avoid a COPY layer)
# are rejected outright with:
#   "other mount types are not supported"
# So we fall back to the standard pattern: COPY the lockfiles first,
# run uv sync, then COPY the app code. When only app/ code changes,
# the uv sync layer still hits the Docker layer cache as long as the
# COPY of uv.lock + pyproject.toml is identical.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev

# Put the venv on PATH so `python` and `uvicorn` resolve from the venv.
ENV PATH="/app/.venv/bin:${PATH}"

COPY backend/ .

# MEH-4270: the server runs as a user without root (CIS Docker Benchmark 4.1,
# hadolint DL3002). The files above stay owned by root, so the process can
# read its code but not rewrite it. Nothing writes to the image at runtime:
# uploads go to Cloudinary / R2, and neither Railway service mounts a volume
# (checked 17/12/2026). A volume would mount as root: if one is ever added,
# give its path to this user, or set RAILWAY_RUN_UID=0 (Railway docs, volumes).
# The bytecode of the app code is compiled here, because the server user
# cannot write __pycache__ next to it (the venv's was compiled by uv sync).
# DO NOT add `--chown=app` to the COPY lines above — MEH-4270.
RUN python -m compileall -q /app/app /app/scripts /app/alembic \
    && useradd --system --uid 10001 --create-home --home-dir /home/app app
USER app

# Railway (and most PaaS) injects $PORT at runtime. Default to 8000 for
# docker-compose / local runs.
ENV PORT=8000
EXPOSE 8000

# Flush Python stdout/stderr immediately — without this, startup logs
# can be invisible in Railway's log panel for the first few minutes.
ENV PYTHONUNBUFFERED=1

# MEH-4819: cap glibc malloc arenas. ~1,000 sync route handlers run on
# uvicorn's thread pool; glibc gives threads up to 8 arenas per core and keeps
# their freed memory, so production RSS climbed ~420 MB -> 1.2 GB in two days
# (memory is most of the Railway bill). Standard fix, see Heroku "Tuning glibc
# memory behavior". Applies to the outbox worker too (same image).
# tests/test_dockerfile_malloc_arena.py pins it.
ENV MALLOC_ARENA_MAX=2

# CMD notes:
#   - `sh -c` is required so ${PORT:-8000} is expanded at runtime
#   - `exec` makes python replace sh as PID 1, so SIGTERM from Railway
#     reaches uvicorn cleanly instead of being eaten by the shell
#   - `python -u -m uvicorn` is equivalent to the `uvicorn` console
#     script but guarantees unbuffered stdout even if PYTHONUNBUFFERED
#     somehow isn't honored
#   - DO NOT also set `start` for the web service in .railway/railway.ts — Railway runs
#     that without a shell and ${PORT:-8000} would be passed literally,
#     causing "Invalid value for '--port'". Let the Dockerfile CMD win.
#   - MEH-2903: migrations run through scripts/migrate_on_boot.py, which
#     runs `alembic upgrade head` and records the chain in alembic_lineage,
#     unless the database is AHEAD of this image and this image's head is
#     recorded there (a rollback): then it logs ROLLBACK MODE and skips the
#     upgrade. Every non-zero exit (1 failed migration, 2 no migrations,
#     3 split history) stops the boot through `&&`, as `upgrade head` did.
#     docs/release/ROLLBACK.md §2d. tests/test_dockerfile_boot_cmd.py pins it.
CMD ["sh", "-c", "python -u scripts/migrate_on_boot.py && exec python -u -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
