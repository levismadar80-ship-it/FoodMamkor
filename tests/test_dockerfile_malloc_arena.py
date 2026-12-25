"""MEH-4819 — the image caps glibc malloc arenas.

Production web memory climbed from ~420 MB to ~1.2 GB in two days after a
deploy, in steps on traffic bursts that never came back (Railway metrics,
23–25/12/2026). About a thousand sync route handlers run on uvicorn's thread
pool, and glibc gives threads up to 8 arenas per core, whose freed memory is
not returned. `MALLOC_ARENA_MAX=2` is the documented fix (Heroku, "Tuning
glibc memory behavior"). Memory is most of the Railway bill, so the setting
is pinned here: dropping it would bring the climb back silently.
"""

from __future__ import annotations

from pathlib import Path

DOCKERFILE = Path(__file__).resolve().parents[1] / "Dockerfile"


def test_dockerfile_sets_malloc_arena_max_2():
    env_lines = [
        line.strip()
        for line in DOCKERFILE.read_text(encoding="utf-8").splitlines()
        if line.strip().startswith("ENV ")
    ]
    assert "ENV MALLOC_ARENA_MAX=2" in env_lines, env_lines
