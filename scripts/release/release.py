#!/usr/bin/env python3
"""Release staging to main in one command (MEH-4762, Sapir 21/12/2026).

Three steps, each safe to run twice:

  python scripts/release/release.py prepare [--minor] [--dry-run]
      Works out the next version from main and the published tags, groups the PRs merged
      to staging since main into release notes, names the rollback target
      (production's current commit and its Vercel / Railway deployments, read
      from GitHub's deployment records), and opens the staging -> main PR as a
      draft with all of it. An open release PR → prints it and stops.
      Nothing merges: main only on Sapir's «go merge» (RELEASE_CHECKLIST.md).

  python scripts/release/release.py ready [--no-phones "<why>"]
      Says whether staging, as it is now, may go out: a full browser run on this
      very commit is green, and a whole order passed on a real iPhone and a real
      Android since the last release (Sapir 30/12/2026). It also prints a line
      for every row of RELEASE_CHECKLIST.md a script can read (ready_reads.py):
      OK, MISSING, or NOT READ with where to look. Reads only; exits 1 with what
      to start when a row that must hold is missing. Run it before «go merge».
      --no-phones is for BrowserStack having no minutes left (the free plan is
      100 in all, a round takes about 6): the why goes in the release PR.

  python scripts/release/release.py finish <PR number>
      After she merged the release PR: tags the merge commit, publishes the
      GitHub Release with the same notes and the rollback target, and opens the
      main -> staging back-merge PR. Done parts print «already done».
      Nobody has to remember it: release-check.yml does the same every hour
      for a release that was merged and not published (register_release.py).

No new rollback here: post-deploy-checks.yml already rolls Vercel back when
the render check fails (vercel_rollback.mjs), and docs/release/ROLLBACK.md is
the manual path. This script only writes down what to roll back to.
Why a script: every release so far was done by hand (#7038 listed bare PR
numbers, the tag and the back-merge were separate steps, and the rollback
records in docs/release/anchors/ stopped at v1.5.9).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ready_reads import MISSING, NOT_READ, OK, Row, rows  # noqa: E402

REPO = "levismadar80-ship-it/FoodMamkor"
GROUPS = [  # (title, conventional-commit prefixes)
    ("Features", ("feat",)),
    ("Fixes", ("fix",)),
    ("Copy and design", ("copy", "a11y", "design", "style")),
    ("Speed", ("perf",)),
    ("Data and migrations", ("db", "migration")),
    ("CI, tests and docs", ("ci", "test", "docs", "build", "chore", "refactor")),
]
MARK = "<!-- release.py -->"
# A PR opened from a project thread starts with who asked for it; MARK follows.
ATTRIBUTION = re.compile(r"\A<!-- claude-projects-attribution: [^\n]*-->\s*(?:_Requested by [^\n]*_\s*)?")


def sh(*args: str, check: bool = True, env: dict | None = None) -> str:
    r = subprocess.run(args, capture_output=True, encoding="utf-8", env={**os.environ, **(env or {})})
    if check and r.returncode != 0:
        sys.exit(f"error: {' '.join(args[:3])}…: {r.stderr.strip()[:400]}")
    return r.stdout.strip()


def gh(path: str, *extra: str) -> object:
    out = sh("gh", "api", path, *extra)
    return json.loads(out) if out else None


def bump(tag: str, minor: bool) -> str:
    m = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", tag)
    if not m:
        sys.exit(f"error: newest tag {tag!r} is not vX.Y.Z")
    a, b, c = map(int, m.groups())
    return f"v{a}.{b + 1}.0" if minor else f"v{a}.{b}.{c + 1}"


def release_entry(ref: str) -> str:
    """The newest entry is first, including versions with no visible news."""
    src = sh("git", "show", f"{ref}:frontend/lib/whats-new.js")
    match = re.search(r'^\s*\{\s*version:\s*"(\d+\.\d+\.\d+)"', src, re.MULTILINE)
    if not match:
        sys.exit(f"error: cannot identify the release in {ref}:frontend/lib/whats-new.js")
    return f"v{match.group(1)}"


def published_tags() -> list[str]:
    """The vX.Y.Z tags GitHub has; a local copy can lag."""
    refs = sh("git", "ls-remote", "--tags", "--refs", "origin", "refs/tags/v*")
    return re.findall(r"refs/tags/(v\d+\.\d+\.\d+)$", refs, re.MULTILINE)


def last_version() -> str:
    """A production merge can precede its tag. Neither number may be reused."""
    return max([release_entry("origin/main"), *published_tags()], key=lambda tag: tuple(map(int, tag[1:].split("."))))


def fetch_branches() -> None:
    # An old local tag can differ from GitHub. Do not overwrite it.
    sh("git", "fetch", "-q", "--no-tags", "origin",
       "refs/heads/main:refs/remotes/origin/main", "refs/heads/staging:refs/remotes/origin/staging")


def untagged(version: str) -> str | None:
    """A release that `finish` was never run for."""
    return None if version in published_tags() else (
        f"{version} has no tag or GitHub Release: release-check.yml publishes it within an hour of the merge, see its last run")


def group_notes(subjects: list[str]) -> str:
    """One line per merged PR, grouped by its conventional-commit prefix."""
    buckets: dict[str, list[str]] = {g: [] for g, _ in GROUPS}
    other: list[str] = []
    for s in subjects:
        if re.match(r"(chore: back-merge|Merge branch|auto: update CHANGELOG)", s):
            continue
        m = re.match(r"(\w+)(\([^)]*\))?!?:\s*(.+)", s)
        kind = m.group(1).lower() if m else ""
        for title, prefixes in GROUPS:
            if kind in prefixes:
                buckets[title].append(s)
                break
        else:
            other.append(s)
    parts = []
    for title, _ in GROUPS:
        if buckets[title]:
            parts.append(f"### {title}\n" + "\n".join(f"- {s}" for s in buckets[title]))
    if other:
        parts.append("### Other\n" + "\n".join(f"- {s}" for s in other))
    return "\n\n".join(parts) or "_No PRs since the last release._"


def production_target(main: str) -> str:
    """Production's current deployments, from GitHub's deployment records."""
    lines = []
    main_sha = sh("git", "rev-parse", "origin/main")
    for env, who in (("Production", "Vercel"), ("believable-tenderness / production", "Railway")):
        deps = gh(f"repos/{REPO}/deployments?environment={env.replace(' ', '%20').replace('/', '%2F')}&per_page=5") or []
        for d in deps:
            # Any success, not only the newest status: a replaced deployment
            # reads `inactive`, and Railway may post a failure after its own
            # retry went live (21/12: the v1.5.48 record ends in `failure`).
            st = [x for x in (gh(f"repos/{REPO}/deployments/{d['id']}/statuses?per_page=10") or []) if x["state"] == "success"]
            if st:
                url = st[0].get("environment_url") or st[0].get("target_url") or ""
                note = "" if d["sha"] == main_sha else " ⚠️ not main's commit in GitHub's record; check the live one in " + who
                lines.append(f"| {who} | `{d['sha'][:12]}` | {url or '(no url)'}{note} |")
                break
        else:
            lines.append(f"| {who} | not found in GitHub deployments | read it from {who} |")
    return (f"`main` is at `{main}` (the commit to return to).\n\n"
            "| Service | Commit | Deployment |\n|---|---|---|\n" + "\n".join(lines))


def whats_new_has(version: str) -> bool:
    return release_entry("origin/staging") == version


def open_release_pr() -> dict | None:
    prs = gh(f"repos/{REPO}/pulls?state=open&base=main&head=levismadar80-ship-it:staging") or []
    return prs[0] if prs else None


def pictures_note() -> None:
    """Say so when the nightly pictures PR still waits (docs/features/product-shots.md)."""
    waiting = gh(f"repos/{REPO}/pulls?state=open&base=staging&head=levismadar80-ship-it:feature/meh-4467-product-pictures") or []
    if waiting:
        print(f"product pictures are older than the screens: merge {waiting[0]['html_url']} to staging before this release")


def release_body(pr: dict) -> str:
    """The PR body without the thread's attribution lines."""
    return ATTRIBUTION.sub("", pr.get("body") or "")


def notes_match(pr: dict, sha: str) -> bool:
    body = release_body(pr)
    return bool(re.fullmatch(r"[0-9a-f]{40}", sha)) and body.startswith(MARK) and (
        f"Promotes staging (`{sha}`) to main." in body)


def check_notes(pr: dict, sha: str) -> None:
    if not notes_match(pr, sha):
        sys.exit("error: release notes do not match staging; run prepare --dry-run and review the PR body")


FULL_RUN = "a full browser run (nightly or started by hand)"
PHONES = "Whole order on two real phones"  # run-name in iphone-real-device.yml


def full_run_problem(runs: list[dict], jobs: list[dict]) -> str | None:
    """Why staging's commit has no green full run; None when it has one.

    A push runs a part of the tests only, so it never counts. A job that is let
    to fail leaves its run green, so the jobs are read too.
    """
    full = [r for r in runs if r["event"] in ("schedule", "workflow_dispatch")]
    if not full:
        return f"{FULL_RUN} was not started on this commit: gh workflow run e2e.yml --ref staging"
    run = full[0]  # GitHub lists the newest first
    if run["status"] != "completed":
        return f"the full browser run is not over yet: {run['html_url']}"
    red = [j["name"] for j in jobs if j["conclusion"] not in ("success", "skipped", "neutral")]
    if run["conclusion"] != "success" or red:
        return f"the full browser run is red ({', '.join(red[:5]) or run['conclusion']}): {run['html_url']}"
    return None


def phones_problem(runs: list[dict], since: str) -> str | None:
    """Why no whole order on real phones counts for this release; None when one does."""
    rounds = [r for r in runs if r["display_title"] == PHONES and r["created_at"] > since]
    if not rounds:
        return "no whole order on real phones since the last release: gh workflow run iphone-real-device.yml --ref staging -f what=order"
    run = rounds[0]
    if run["status"] != "completed":
        return f"the order on real phones is not over yet: {run['html_url']}"
    return None if run["conclusion"] == "success" else f"the order on real phones is red: {run['html_url']}"


def job_log(job: int) -> str:
    return sh("gh", "api", f"repos/{REPO}/actions/jobs/{job}/logs")


def release_rows(pr: dict | None, sha: str, last: str) -> list[Row]:
    """The release PR and the «what's new» entry of the version it carries."""
    titled = re.fullmatch(r"Release (v\d+\.\d+\.\d+) to production", (pr or {}).get("title") or "")
    version = titled.group(1) if titled else bump(last, minor=False)
    has = whats_new_has(version)
    news = Row(OK if has else MISSING, "what's new", f"{'has' if has else 'no'} entry for {version} in whats-new.js")
    if not pr:
        return [Row(MISSING, "release PR", "not open: release.py prepare"), news]
    good = notes_match(pr, sha)
    return [Row(OK if good else MISSING, "release PR",
                f"{'its notes are of this commit' if good else 'its notes are of another commit: prepare --dry-run'}: "
                f"{pr['html_url']}"), news]


def ready(no_phones: str | None = None) -> None:
    fetch_branches()
    sha = sh("git", "rev-parse", "origin/staging")
    last = last_version()
    since = sh("git", "log", "-1", "--format=%cd", "--date=format-local:%Y-%m-%dT%H:%M:%SZ", "origin/main", env={"TZ": "UTC"})
    actions = f"repos/{REPO}/actions"
    full = [r for event in ("workflow_dispatch", "schedule")
            for r in gh(f"{actions}/workflows/e2e.yml/runs?branch=staging&head_sha={sha}&event={event}&per_page=20")["workflow_runs"]]
    full.sort(key=lambda r: r["created_at"], reverse=True)
    jobs = gh(f"{actions}/runs/{full[0]['id']}/jobs?per_page=100")["jobs"] if full else []
    phones = gh(f"{actions}/workflows/iphone-real-device.yml/runs?branch=staging&per_page=30")["workflow_runs"]
    phones_say = None if no_phones else phones_problem(phones, since)
    pr = open_release_pr()
    no_tag = untagged(last)
    found = [*release_rows(pr, sha, last), *rows(gh, job_log, REPO, sha, pr),
             Row(MISSING if no_tag else OK, "last release", no_tag or f"{last} is tagged", blocks=False)]
    for row in found:
        print(f"{row.state:<8} {row.name}: {row.text}")
    print(f"The other rows of docs/RELEASE_CHECKLIST.md are ticked by hand, and {NOT_READ} is not a pass.\n", flush=True)
    problems = [p for p in (full_run_problem(full, jobs), phones_say, *(row.problem() for row in found)) if p]
    if problems:
        sys.exit(f"NOT READY, staging {sha[:10]}:\n" + "\n".join(f"- {p}" for p in problems))
    on_phones = f"real phones were NOT checked: {no_phones}" if no_phones else "a whole order passed on real phones"
    print(f"READY: staging {sha[:10]} has a green full browser run, and {on_phones}")


def prepare(minor: bool, dry: bool) -> None:
    fetch_branches()
    pictures_note()
    existing = open_release_pr()
    staging = sh("git", "rev-parse", "origin/staging")
    main_sha = sh("git", "rev-parse", "origin/main")
    if existing and not dry:
        check_notes(existing, staging)
        if f"`main` is at `{main_sha}`" not in existing["body"]:
            sys.exit("error: rollback target changed; regenerate and review release notes")
        print(f"already open: #{existing['number']} {existing['html_url']}")
        return
    last = last_version()
    if no_tag := untagged(last):
        print(f"note: {no_tag}")
    version = bump(last, minor)
    subjects = sh("git", "log", "--first-parent", "--format=%s", "origin/main..origin/staging").splitlines()
    if not subjects:
        print("nothing to release: staging has no commits that main lacks")
        return
    notes = group_notes(subjects)
    target = production_target(main_sha)
    wn = "yes" if whats_new_has(version) else (
        f"**missing**: add `{{ version: \"{version[1:]}\", … }}` to frontend/lib/whats-new.js "
        "(`items: 0` if nothing reaches businesses); whats-new-release-guard.sh blocks the PR without it")
    body = f"""{MARK}
## Release {version}

Promotes staging (`{staging}`) to main. Previous release: {last}.
Before «go merge», verify that `python scripts/release/release.py ready` reports READY.
Merging this PR is Sapir's step («go merge»); within an hour after it `release-check.yml` publishes the tag and the Release and opens the back-merge PR.

«מה חדש» entry for {version[1:]}: {wn}

## What's in it ({len(subjects)} commits)

{notes}

## Rollback target (production before this release)

{target}

Automatic: when the render check fails after the deploy, post-deploy-checks.yml rolls Vercel back by itself (scripts/checks/vercel_rollback.mjs). By hand, and for Railway: docs/release/ROLLBACK.md.

## Checklist

docs/RELEASE_CHECKLIST.md, sections א׳–ו׳, each line with its evidence.
"""
    if dry:
        print(f"title: Release {version} to production\n\n{body}")
        return
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "notes.md"
        path.write_text(body, encoding="utf-8")
        pr = gh(f"repos/{REPO}/pulls", "-f", "base=main", "-f", "head=staging",
                "-f", f"title=Release {version} to production", "-F", f"body=@{path}", "-F", "draft=true")
    print(f"opened #{pr['number']} {pr['html_url']}")


def publish(rel: dict, version: str, sha: str, notes: str, *, newest: bool = True) -> None:
    """Tag the release's merge commit and publish its GitHub Release, once."""
    if sh("git", "tag", "--list", version):
        if sh("git", "rev-parse", f"refs/tags/{version}^{{commit}}") != sha:
            sys.exit(f"error: the release tag {version} already points to a different commit")
        # A tag can exist without release notes. A failed lookup must not create a release.
        # The list, not releases/tags/<tag>: that one hides a draft. Not GraphQL: a
        # cloud thread is refused it, so `finish` could not run there (MEH-4821).
        existing = [x for x in gh(f"repos/{REPO}/releases?per_page=100") if x["tag_name"] == version]
        if existing:
            if existing[0]["draft"]:
                sys.exit(f"error: release {version} exists as a draft; review it before continuing")
            print(f"already done: release {version}")
            return
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "notes.md"
        path.write_text(notes + f"\n\nRelease PR: #{rel['number']}\n", encoding="utf-8")
        r = gh(f"repos/{REPO}/releases", "-f", f"tag_name={version}", "-f", f"target_commitish={sha}",
               "-f", f"name={version}", "-f", f"make_latest={'true' if newest else 'false'}", "-F", f"body=@{path}")
    print(f"published {r['html_url']}")


def back_merge(version: str) -> None:
    back = gh(f"repos/{REPO}/pulls?state=open&base=staging&head=levismadar80-ship-it:main") or []
    ahead = sh("git", "rev-list", "--count", "origin/staging..origin/main")
    if back:
        print(f"already open: back-merge #{back[0]['number']}")
    elif ahead == "0":
        print("already done: staging has everything main has")
    else:
        pr = gh(f"repos/{REPO}/pulls", "-f", "base=staging", "-f", "head=main",
                "-f", f"title=chore: back-merge main after {version}",
                "-f", f"body=Brings the {version} merge commit back to staging (release.py finish).")
        print(f"opened back-merge #{pr['number']} {pr['html_url']}")


def finish(pr_number: int) -> None:
    if pr_number < 1:
        sys.exit("error: pass the approved release PR number")
    sh("git", "fetch", "-q", "origin", "main", "staging", "--tags")
    rel = gh(f"repos/{REPO}/pulls/{pr_number}")
    if not isinstance(rel, dict):
        sys.exit("error: the release PR was not found")
    head, base = rel.get("head") or {}, rel.get("base") or {}
    title = re.fullmatch(r"Release (v\d+\.\d+\.\d+) to production", rel.get("title") or "")
    if (
        rel.get("number") != pr_number
        or not rel.get("merged_at")
        or not release_body(rel).startswith(MARK)
        or not title
        or head.get("ref") != "staging"
        or base.get("ref") != "main"
        or (head.get("repo") or {}).get("full_name") != REPO
        or (base.get("repo") or {}).get("full_name") != REPO
    ):
        sys.exit("error: expected the specified merged staging-to-main release PR")
    version = title.group(1)
    sha = rel.get("merge_commit_sha") or ""
    if not re.fullmatch(r"[a-f0-9]{40}", sha) or sha != sh("git", "rev-parse", "origin/main"):
        sys.exit("error: the selected release is not the current commit on main")
    check_notes(rel, head.get("sha") or "")
    publish(rel, version, sha, release_body(rel).replace(MARK, "").strip())
    back_merge(version)
    old = sh("git", "rev-parse", f"{sha}^1")
    print("next, 30 to 60 minutes after the deploy (docs/SLO.md): release-check.yml, or by hand "
          f"python scripts/release/reliability.py queries --new {sha} --old {old}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("prepare")
    p.add_argument("--minor", action="store_true", help="bump X.Y+1.0 instead of the patch number")
    p.add_argument("--dry-run", action="store_true", help="print the PR, open nothing")
    r = sub.add_parser("ready")
    r.add_argument("--no-phones", metavar="WHY", help="only when BrowserStack has no minutes left")
    f = sub.add_parser("finish")
    f.add_argument("pr_number", type=int, help="number of the approved and merged main PR")
    a = ap.parse_args()
    if a.cmd == "prepare":
        prepare(a.minor, a.dry_run)
    elif a.cmd == "ready":
        ready(a.no_phones)
    else:
        finish(a.pr_number)


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    main()
