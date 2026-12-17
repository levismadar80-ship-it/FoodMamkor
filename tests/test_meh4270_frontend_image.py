"""MEH-4270 — the local docker-compose frontend image builds.

Source-text checks on purpose: nothing in CI builds this image (Vercel builds
the frontend), so a config shape is the only thing a test can hold.
Measured 17/12: with the spec context and the build arg below, the image
builds and `next start` answers."""

import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
DOCKERFILE = (ROOT / "frontend" / "Dockerfile").read_text()
COMPOSE = yaml.safe_load((ROOT / "docker-compose.yml").read_text())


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
    build = COMPOSE["services"]["frontend"]["build"]
    assert build["additional_contexts"]["spec"] == "./backend"
    assert "COPY --from=spec openapi.json /backend/openapi.json" in DOCKERFILE
    assert re.search(r"^WORKDIR /app$", DOCKERFILE, re.M)


def test_frontend_build_has_the_required_api_url():
    # MEH-1754: NEXT_PUBLIC_API_URL has no fallback, so the build needs it.
    args = COMPOSE["services"]["frontend"]["build"]["args"]
    assert args["NEXT_PUBLIC_API_URL"]
    assert "ARG NEXT_PUBLIC_API_URL" in DOCKERFILE
