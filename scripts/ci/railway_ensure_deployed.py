"""After a push, make sure every Railway service runs that commit.

    python3 scripts/ci/railway_ensure_deployed.py <sha> <service> [<service> ...]

Railway normally deploys a push by itself within seconds. On v1.5.6 and v1.5.51
it opened no deployment at all, and `railway redeploy` rebuilt the OLD commit
(docs/DEPLOYMENT.md, "GitHub Actions auto-deploy"). So: wait for Railway's own
deployment of this commit, and only for a service that got none ask for exactly
this commit. Safe to run twice: a service that already has it is left alone.

Needs the Railway CLI, RAILWAY_TOKEN, and GH_REPO + GITHUB_REF_NAME to see that
the branch did not move on (an older commit must never replace a newer one).
"""

import json
import os
import subprocess
import sys
import time

WAIT_SECONDS = 120
POLL_SECONDS = 15
NEVER_RAN = {"SKIPPED"}
BROKEN = {"FAILED", "CRASHED"}


def run(*cmd: str) -> str:
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if r.returncode:
        raise RuntimeError(
            f"{' '.join(cmd[:3])}: {(r.stderr or r.stdout).strip()[:500]}"
        )
    return r.stdout


def status_of(service: str, sha: str) -> str | None:
    """The newest status of this commit on this service; None = no deployment."""
    rows = json.loads(
        run(
            "railway",
            "deployment",
            "list",
            "--service",
            service,
            "--limit",
            "20",
            "--json",
        )
    )
    if isinstance(rows, dict):
        rows = rows["deployments"]
    if rows and not any((row.get("meta") or {}).get("commitHash") for row in rows):
        raise RuntimeError(
            f"{service}: no deployment names its commit; the CLI's answer changed shape"
        )
    for row in rows:
        if (row.get("meta") or {}).get("commitHash") == sha and row[
            "status"
        ] not in NEVER_RAN:
            return row["status"]
    return None


def branch_head() -> str:
    ref = f"repos/{os.environ['GH_REPO']}/commits/{os.environ['GITHUB_REF_NAME']}"
    return run("gh", "api", ref, "--jq", ".sha").strip()


def ensure(sha: str, services: list[str]) -> int:
    found: dict[str, str] = {}
    deadline = time.monotonic() + WAIT_SECONDS
    while True:
        for service in services:
            if service not in found and (status := status_of(service, sha)):
                found[service] = status
        if len(found) == len(services) or time.monotonic() >= deadline:
            break
        time.sleep(POLL_SECONDS)

    for service, status in found.items():
        print(f"{service}: Railway has {sha[:9]} ({status})")
    missed = [s for s in services if s not in found]
    if missed and branch_head() != sha:
        print(
            f"::notice::the branch moved past {sha[:9]}; its newer push deploys {', '.join(missed)}"
        )
        missed = []
    for service in missed:
        run("railway", "redeploy", "--service", service, "--commit", sha, "--yes")
        print(
            f"::warning title=Railway missed this push::{service}: asked for {sha[:9]}"
        )

    broken = [s for s, status in found.items() if status in BROKEN]
    for service in broken:
        print(
            f"::error title=Railway deployment failed::{service} did not come up on {sha[:9]}; see its build logs"
        )
    return 1 if broken else 0


if __name__ == "__main__":
    if len(sys.argv) < 3 or len(sys.argv[1]) != 40:
        sys.exit(__doc__)
    try:
        sys.exit(ensure(sys.argv[1], sys.argv[2:]))
    except (RuntimeError, KeyError, ValueError, subprocess.TimeoutExpired) as exc:
        sys.exit(f"::error title=Railway deploy check::{exc}")
