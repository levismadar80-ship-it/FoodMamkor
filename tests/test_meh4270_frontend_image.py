"""MEH-4270 — the local docker-compose frontend image builds.

Source-text checks on purpose: nothing in CI builds this image (Vercel builds
the frontend), so a config shape is the only thing a test can hold.
Measured 17/12: with the spec context and the build arg below, the image
builds and `next start` answers."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCKERFILE = (ROOT / "frontend" / "Dockerfile").read_text()
COMPOSE = (ROOT / "docker-compose.yml").read_text()
# The frontend service block: from its key to the next top-level service.
FRONTEND = re.search(
    r"^  frontend:\n(.*?)(?=^  \S|^\S|\Z)", COMPOSE, re.M | re.S
).group(1)


def _ci_node_majors() -> set[str]:
    majors = set()
    for wf in (ROOT / ".github" / "workflows").glob("*.yml"):
        majors |= set(re.findall(r'node-version:\s*"?(\d+)', wf.read_text()))
    return majors


def test_frontend_image_uses_the_node_version_ci_builds_with():
    image_major = re.search(r"^FROM node:(\d+)", DOCKERFILE, re.M).group(1)
    assert _ci_node_majors() == {image_major}


def test_frontend_build_gets_the_openapi_spec():
    # MEH-4440: lib/generated/ is made from ../backend/openapi.json at build.
    assert re.search(r"additional_contexts:\s*\n\s+spec: \./backend\n", FRONTEND)
    assert "COPY --from=spec openapi.json /backend/openapi.json" in DOCKERFILE
    assert re.search(r"^WORKDIR /app$", DOCKERFILE, re.M)


def test_frontend_build_has_the_required_api_url():
    # MEH-1754: NEXT_PUBLIC_API_URL has no fallback, so the build needs it.
    # Once as a build arg, once in the runtime environment it already had.
    assert FRONTEND.count("NEXT_PUBLIC_API_URL: http://backend:8000") == 2
    assert "ARG NEXT_PUBLIC_API_URL" in DOCKERFILE
