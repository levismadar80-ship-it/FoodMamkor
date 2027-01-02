"""
Module:   ready_reads
Purpose:  Reads the rows of docs/RELEASE_CHECKLIST.md that a script can read, for
          `release.py ready`, so nobody types a tick for them.
Touches:  GitHub's API, read only, through the `gh` function it is given.
Does NOT: decide the full browser run and the real phones (release.py does), or
          read Sentry (reliability.py, release_check.py); those say NOT READ.
Related:  scripts/release/release.py (ready), docs/RELEASE_CHECKLIST.md
History:  MEH-4821 (creation)
"""

from __future__ import annotations

import datetime as dt
from typing import Callable, NamedTuple
from urllib.parse import quote

OK, MISSING, NOT_READ = "OK", "MISSING", "NOT READ"
GATES = ("CI gate (required)", "Deploy gate (required)")
SWIPE = "ios-side-swipe"
WAIT_STEP = "Wait for the new build to be live"  # post-deploy-checks.yml
PICTURES = "<!-- release-pictures -->"  # release-pictures.yml
PICTURES_SHA = 9  # home_pictures.mjs prints this many characters of a commit
BACKUP_DAYS = 8  # the drill runs weekly
BY_HAND = (
    ("Sentry since the staging deploy", "look in Sentry"),
    ("error budget", "python scripts/release/reliability.py budget --last28 …"),
    ("visitors' speed", "python scripts/release/reliability.py vitals --last28 …"),
)


class Row(NamedTuple):
    state: str
    name: str
    text: str
    blocks: bool = True

    def problem(self) -> str | None:
        """What keeps the release back: a row that must hold and was not seen holding."""
        return f"{self.name}: {self.text}" if self.blocks and self.state != OK else None


def check_row(name: str, runs: list[dict]) -> Row:
    """The newest run of a check on the commit. A skipped run proves nothing."""
    ran = sorted((r for r in runs if r["conclusion"] != "skipped"), key=lambda r: r["started_at"] or "")
    if not ran:
        return Row(MISSING, name, "did not run on this commit")
    last = ran[-1]
    if last["status"] != "completed":
        return Row(MISSING, name, f"not over yet: {last['html_url']}")
    good = last["conclusion"] == "success"
    return Row(OK if good else MISSING, name, f"{'green' if good else last['conclusion']}: {last['html_url']}")


def swipe_row(runs: list[dict]) -> Row:
    """Red blocks. Not run only informs: a private repo has no Mac minutes of its own."""
    row = check_row(SWIPE, runs)
    never = all(r["conclusion"] == "skipped" for r in runs)
    return row._replace(text=f"{row.text}; by hand: ios-safari-check.yml", blocks=False) if never else row


def deploy_row(runs: list[dict], jobs: Callable[[int], list[dict]], log: Callable[[int], str]) -> Row:
    """Post-deploy checks of staging, newest first, starting with this commit's run.

    A run is green also when the new build was never seen live. The next push
    compares itself with that green run and skips the wait, so a skipped wait is
    traced back to the run that did wait.
    """
    name = "Post-deploy checks (staging)"
    if not runs:
        return Row(MISSING, name, "did not run on this commit")
    run = runs[0]
    if run["status"] != "completed":
        return Row(MISSING, name, f"not over yet: {run['html_url']}")
    if run["conclusion"] != "success":
        return Row(MISSING, name, f"{run['conclusion']}: {run['html_url']}")
    for seen in (r for r in runs if r["conclusion"] == "success"):
        job = jobs(seen["id"])[0]
        wait = next((s["conclusion"] for s in job["steps"] if s["name"] == WAIT_STEP), None)
        if wait == "skipped":
            continue
        if "TARGET_STATUS: confirmed" not in log(job["id"]):
            return Row(MISSING, name, f"green, but the build was not confirmed live: {seen['html_url']}")
        if seen is run:
            return Row(OK, name, f"green, on this build: {run['html_url']}")
        return Row(OK, name, f"green, nothing it checks changed since the build confirmed in {seen['html_url']}")
    return Row(MISSING, name, f"no run that confirmed the build was found behind {run['html_url']}")


def pictures_row(comments: list[dict], sha: str) -> Row:
    name = "home page pictures"
    body = next((c["body"] for c in reversed(comments)
                 if c["user"]["login"] == "github-actions[bot]" and c["body"].startswith(PICTURES)), None)
    if body is None:
        return Row(MISSING, name, "no comment on the release PR (release-pictures.yml)")
    if "הגרסאות בתמונות אומתו" not in body or sha[:PICTURES_SHA] not in body:
        return Row(MISSING, name, "the comment does not prove this commit: re-run release-pictures.yml")
    return Row(OK, name, "the comment shows this commit; a thread still looks at them")


def backup_row(runs: list[dict], today: dt.date) -> Row:
    """Quoted in the release PR; it does not hold a release (RELEASE_CHECKLIST ה׳)."""
    name = "last backup restore drill"
    if not runs:
        return Row(MISSING, name, "no finished run", blocks=False)
    run = runs[0]
    day = run["created_at"][:10]
    good = run["conclusion"] == "success" and (today - dt.date.fromisoformat(day)).days <= BACKUP_DAYS
    return Row(OK if good else MISSING, name, f"{run['conclusion']} on {day}: {run['html_url']}", blocks=False)


def read(name: str, row: Callable[[], Row]) -> Row:
    """One row that could not be read must not hide the others, and is not a pass."""
    try:
        return row()
    # release.py's gh() leaves with SystemExit on a failed call.
    except (SystemExit, OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        return Row(NOT_READ, name, f"could not be read: {str(exc)[:200]}")


def rows(gh: Callable[[str], object], log: Callable[[int], str], repo: str, sha: str, pr: dict | None) -> list[Row]:
    """Every row read from GitHub, then the ones no script here reads."""
    def checks(name: str) -> list[dict]:
        return gh(f"repos/{repo}/commits/{sha}/check-runs?per_page=100&check_name={quote(name)}")["check_runs"]

    def runs(flow: str, query: str) -> list[dict]:
        return gh(f"repos/{repo}/actions/workflows/{flow}/runs?{query}")["workflow_runs"]

    def staging_deploys() -> list[dict]:
        found = runs("post-deploy-checks.yml", "event=push&branch=staging&per_page=30")
        mine = [i for i, r in enumerate(found) if r["head_sha"] == sha]
        return found[mine[0]:] if mine else []

    def jobs(run: int) -> list[dict]:
        return gh(f"repos/{repo}/actions/runs/{run}/jobs")["jobs"]

    def comments() -> list[dict]:
        found: list[dict] = []
        while len(found) % 100 == 0:
            page = gh(f"repos/{repo}/issues/{pr['number']}/comments?per_page=100&page={len(found) // 100 + 1}")
            if not page:
                break
            found += page
        return found

    out = [read(gate, lambda gate=gate: check_row(gate, checks(gate))) for gate in GATES]
    out.append(read("Post-deploy checks (staging)", lambda: deploy_row(staging_deploys(), jobs, log)))
    out.append(read(SWIPE, lambda: swipe_row(checks(SWIPE))))
    if pr:
        out.append(read("home page pictures", lambda: pictures_row(comments(), sha)))
    out.append(read("last backup restore drill", lambda: backup_row(
        runs("backup-restore-verify.yml", "status=completed&per_page=1"), dt.datetime.now(dt.timezone.utc).date()))
        ._replace(blocks=False))
    return out + [Row(NOT_READ, name, how, blocks=False) for name, how in BY_HAND]
