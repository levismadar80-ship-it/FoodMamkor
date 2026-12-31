"""After a push, make sure every Railway service runs that commit.

    python3 scripts/ci/railway_ensure_deployed.py <sha> <service> [<service> ...]

Railway normally deploys a push by itself within seconds. On v1.5.6 and v1.5.51
it opened no deployment at all, and `railway redeploy` rebuilt the OLD commit
(docs/DEPLOYMENT.md, "GitHub Actions auto-deploy"). So: wait for Railway's own
deployment of this commit, ask for exactly this commit where none came, and end
green only when every service is up on it. Safe to run twice: a service that
already has it is left alone.

Needs the Railway CLI, RAILWAY_TOKEN, and GH_REPO + GITHUB_REF_NAME to see that
the branch did not move on (an older commit must never replace a newer one).
"""

import json
import os
import subprocess
import sys
import time

OWN_DEPLOY_SECONDS = 120  # how long Railway gets to start on its own
TOTAL_SECONDS = 480  # the job stops at 10 minutes
POLL_SECONDS = 15
UP = {"SUCCESS", "SLEEPING"}
BROKEN = {"FAILED", "CRASHED"}


def run(*cmd: str) -> str:
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if r.returncode:
        raise RuntimeError(
            f"{' '.join(cmd[:3])}: {(r.stderr or r.stdout).strip()[:500]}"
        )
    return r.stdout


def newest_deployment(service: str) -> dict | None:
    """The service's newest deployment that was not skipped."""
    rows = json.loads(
        run(
            "railway",
            "deployment",
            "list",
            "--service",
            service,
            "--limit",
            "5",
            "--json",
        )
    )
    if isinstance(rows, dict):
        rows = rows["deployments"]
    if rows and not any((row.get("meta") or {}).get("commitHash") for row in rows):
        raise RuntimeError(
            "no deployment names its commit; the CLI's answer changed shape"
        )
    return next((row for row in rows if row["status"] != "SKIPPED"), None)


def commit_of(row: dict | None) -> str | None:
    return ((row or {}).get("meta") or {}).get("commitHash")


def status_of(service: str, sha: str) -> str | None:
    """Status of the service's newest deployment, or None when it is another commit's."""
    row = newest_deployment(service)
    return row["status"] if row and commit_of(row) == sha else None


def branch_head() -> str:
    ref = f"repos/{os.environ['GH_REPO']}/commits/{os.environ['GITHUB_REF_NAME']}"
    return run("gh", "api", ref, "--jq", ".sha").strip()


def ensure(sha: str, services: list[str]) -> int:
    waiting = {service: "no answer yet" for service in services}
    asked: set[str] = set()
    failed = False
    start = time.monotonic()
    while waiting:
        for service in list(waiting):
            # One service's trouble never stops the others; it is tried again.
            try:
                status = status_of(service, sha)
                waiting[service] = status or "no deployment of this commit"
                if status in UP:
                    print(f"{service}: up on {sha[:9]}")
                    del waiting[service]
                elif status in BROKEN:
                    print(
                        f"::error title=Railway deployment failed::{service} on {sha[:9]}: {status}. "
                        "Running this job again does not rebuild it: see its build logs, "
                        "then Railway > the service > Deploy Latest Commit"
                    )
                    failed = True
                    del waiting[service]
                elif (
                    status is None
                    and service not in asked
                    and time.monotonic() - start >= OWN_DEPLOY_SECONDS
                ):
                    if branch_head() != sha:
                        print(
                            f"::notice::the branch moved past {sha[:9]}; its newer push deploys {service}"
                        )
                        del waiting[service]
                        continue
                    run(
                        "railway",
                        "redeploy",
                        "--service",
                        service,
                        "--commit",
                        sha,
                        "--yes",
                    )
                    asked.add(service)
                    print(
                        f"::warning title=Railway missed this push::{service}: asked for {sha[:9]}"
                    )
            except (
                RuntimeError,
                KeyError,
                ValueError,
                subprocess.TimeoutExpired,
            ) as exc:
                waiting[service] = str(exc)
        if waiting and time.monotonic() - start >= TOTAL_SECONDS:
            break
        if waiting:
            time.sleep(POLL_SECONDS)
    for service, why in waiting.items():
        print(
            f"::error title=Railway is not on this commit::{service} is not up on {sha[:9]}: {why}"
        )
    return 1 if failed or waiting else 0


if __name__ == "__main__":
    if len(sys.argv) < 3 or len(sys.argv[1]) != 40:
        sys.exit(__doc__)
    sys.exit(ensure(sys.argv[1], sys.argv[2:]))
