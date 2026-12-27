"""MEH-4270 — the backend image runs as a user without root, from a pinned uv.

Source-text test on purpose: nothing in the Python suite builds the image, so
the Dockerfile's shape is the only thing a test here can read (testing.md
«A test runs the code», config-shape exception). The image itself was built
and booted against Postgres when this landed (PR body, «Real data»).

- The last `USER` before `CMD` names a user that is not root (CIS Docker
  Benchmark 4.1; hadolint DL3002).
- The app files stay owned by root: the server user can read them but not
  rewrite its own code.
- `uv` comes from a fixed version with a digest, never `:latest`, so a new uv
  release cannot change a build of the same commit.
"""

from __future__ import annotations

import re
from pathlib import Path

DOCKERFILE = Path(__file__).resolve().parents[1] / "Dockerfile"


def _instructions() -> list[tuple[str, str]]:
    """(KEYWORD, rest) per instruction, comments dropped, continuations joined."""
    out: list[tuple[str, str]] = []
    buf = ""
    for raw in DOCKERFILE.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not buf and (not line or line.startswith("#")):
            continue
        buf += " " + line.rstrip("\\").strip() if buf else line.rstrip("\\").strip()
        if line.endswith("\\"):
            continue
        keyword, _, rest = buf.partition(" ")
        out.append((keyword.upper(), rest.strip()))
        buf = ""
    return out


def test_the_server_runs_as_a_user_that_is_not_root():
    ins = _instructions()
    cmd_at = max(i for i, (k, _) in enumerate(ins) if k == "CMD")
    users = [rest for k, rest in ins[:cmd_at] if k == "USER"]
    assert users, "no USER before CMD: the server runs as root"
    user = users[-1].split(":")[0]
    assert user not in {"root", "0"}, f"USER {users[-1]} is root"


def test_the_app_code_is_not_owned_by_the_server_user():
    # A COPY --chown=<server user> would let the process rewrite its own code.
    for keyword, rest in _instructions():
        if keyword == "COPY":
            assert "--chown" not in rest, f"COPY {rest}"
        if keyword == "RUN":
            assert not re.search(r"\bchown\b[^&;|]*\s/app/?(\s|$)", rest), f"RUN {rest}"


def test_uv_is_pinned_to_a_version_and_digest():
    sources = [
        m.group(1)
        for k, rest in _instructions()
        if k == "COPY"
        for m in [re.search(r"--from=(\S+)", rest)]
        if m and "astral-sh/uv" in m.group(1)
    ]
    assert sources, "uv is no longer copied from its image"
    for src in sources:
        assert re.search(r"astral-sh/uv:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$", src), src
