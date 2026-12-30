"""After a deploy, make sure the server did not land far from its database.

    python3 scripts/ci/railway_server_near_db.py <sha> <service> <site> [--only-warn]

Railway puts every deployment on a machine of its own choice, and has no setting
for it. On 30/12/2026 staging landed on another kind of machine than its
Postgres: every query waited on the way, answers went from 0.03 to 1.8 seconds,
the browser tests failed and nothing could merge for two hours. A redeploy put
it back beside the database and the answers were 0.02 seconds again.

How far: /health/readiness asks the database a few times and /health/liveness
asks nothing, so the difference between the two, call by call, is the way to
the database. Measured from outside on a near server: 4 ms.

One slow measurement proves nothing (the network between here and there shakes),
so a far one is taken again after a pause and the smaller of the two counts.

Too far: the same build is deployed again, twice at most, and measured again.
Any other deployment that shows up on the way, a newer push above all, ends it.
With --only-warn (the live site) it only says so: a restart there is a person's
decision. Never red: a far server is slow, not broken.

Needs what railway_ensure_deployed.py needs, and VERCEL_AUTOMATION_BYPASS_SECRET
for staging.
"""

import os
import statistics
import subprocess
import sys
import time
import urllib.request

import railway_ensure_deployed as railway

FAR_MS = 15
PAIRS = 25
MOVES = 2
UP_SECONDS = 180  # a redeploy of a built image took 35 seconds
POLL_SECONDS = 10
SETTLE_SECONDS = 20  # the old server still answers for a moment
AGAIN_SECONDS = 30  # between the two measurements of a far server
LAST_MOVE_SECONDS = 360  # no move starts later: the job stops at 20 minutes


def answer_ms(url: str) -> float:
    request = urllib.request.Request(url)
    if secret := os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET"):
        request.add_header("x-vercel-protection-bypass", secret)
    start = time.perf_counter()
    with urllib.request.urlopen(request, timeout=20) as answer:
        answer.read()
    return (time.perf_counter() - start) * 1000


def distance_ms(site: str) -> float:
    """What the database adds to one answer: the median of call-by-call differences."""
    health = f"{site}/api/health"
    return statistics.median(
        answer_ms(f"{health}/readiness") - answer_ms(f"{health}/liveness")
        for _ in range(PAIRS)
    )


def steady_distance_ms(site: str) -> float:
    """The distance; a far one is measured again, and the smaller counts."""
    first = distance_ms(site)
    if first < FAR_MS:
        return first
    time.sleep(AGAIN_SECONDS)
    second = distance_ms(site)
    print(f"far, so measured twice: {first:.1f} ms, {second:.1f} ms")
    return min(first, second)


def move(sha: str, service: str) -> str | None:
    """Deploy the same build again. The reason it was not done, or None when it is up."""
    before = railway.newest_deployment(service)
    if railway.commit_of(before) != sha or railway.branch_head() != sha:
        return "a newer push is on its way"
    railway.run("railway", "redeploy", "--service", service, "--yes")
    start = time.monotonic()
    moved_to = None
    while time.monotonic() - start < UP_SECONDS:
        time.sleep(POLL_SECONDS)
        row = railway.newest_deployment(service)
        if not row or row["id"] == before["id"]:
            continue
        moved_to = moved_to or row["id"]
        if railway.commit_of(row) != sha or row["id"] != moved_to:
            return "another deployment took its place"
        if row["status"] in railway.UP:
            time.sleep(SETTLE_SECONDS)
            return None
    return f"the new deployment is not up after {UP_SECONDS} seconds"


def keep_near(sha: str, service: str, site: str, only_warn: bool) -> None:
    start = time.monotonic()
    for left in range(MOVES, -1, -1):
        far = steady_distance_ms(site)
        print(f"{service}: the database adds {far:.1f} ms to an answer (far: {FAR_MS})")
        if far < FAR_MS:
            return
        late = time.monotonic() - start > LAST_MOVE_SECONDS
        stop = "only a warning here" if only_warn else None
        stop = stop or ("still far" if late or not left else None)
        stop = stop or move(sha, service)
        if stop:
            print(
                f"::warning title=The server is far from its database::{service}: "
                f"{far:.0f} ms, {stop}. Railway > the service > Redeploy places it again"
            )
            return


if __name__ == "__main__":
    args = [arg for arg in sys.argv[1:] if arg != "--only-warn"]
    if len(args) != 3 or len(args[0]) != 40:
        sys.exit(__doc__)
    try:
        keep_near(*args, only_warn="--only-warn" in sys.argv)
    except (
        OSError,
        RuntimeError,
        KeyError,
        ValueError,
        subprocess.TimeoutExpired,
    ) as exc:
        print(f"::warning title=Distance to the database not measured::{exc}")
