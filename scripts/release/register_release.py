#!/usr/bin/env python3
"""
Module:   register_release
Purpose:  Every release that Sapir merged to main gets its tag, its GitHub
          Release and a back-merge PR by itself. `release.py finish` did this
          only when a person ran it, and v1.5.53 to v1.5.56 went out without it.
Touches:  GitHub: creates tags, Releases and one PR. BACK_MERGE_TOKEN is the
          app's token, because a PR opened with GITHUB_TOKEN starts no CI.
Does NOT: merge anything, move a tag or change a Release that exists.
Related:  scripts/release/release.py (publish, back_merge),
          .github/workflows/release-check.yml (runs this every hour).
History:  MEH-4821 (creation).

  python3 scripts/release/register_release.py [--dry-run]

Exit 1 = a merged release could not be published, or the back-merge PR could
not be opened; the lines say which and why. The others are still published.
"""
from __future__ import annotations

import argparse
import datetime as dt
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import release  # noqa: E402
from release import MARK, REPO, gh, sh  # noqa: E402

DAYS = 30  # an older release without a tag is history, not a missed step


def merged_releases(now: dt.datetime) -> list[tuple[str, dict]]:
    """Version and PR of each release that release.py opened and Sapir merged, oldest first."""
    since = (now - dt.timedelta(days=DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    found = []
    for pr in gh(f"repos/{REPO}/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=50") or []:
        title = re.fullmatch(r"Release (v\d+\.\d+\.\d+) to production", pr["title"])
        same_repo = (pr["head"]["repo"] or {}).get("full_name") == REPO
        if (title and same_repo and pr["head"]["ref"] == "staging" and (pr["merged_at"] or "") > since
                and release.release_body(pr).startswith(MARK)):
            found.append((title[1], pr))
    return sorted(found, key=lambda f: f[1]["merged_at"])


def notes_of(pr: dict, sha: str) -> str:
    """The PR's own notes; when staging moved after they were written, a list
    made from the commits that really went out."""
    head = pr["head"]["sha"]
    if release.notes_match(pr, head):
        return release.release_body(pr).replace(MARK, "").strip()
    subjects = sh("git", "log", "--first-parent", "--format=%s", f"{sha}^1..{head}").splitlines()
    return f"## What's in it ({len(subjects)} commits)\n\n{release.group_notes(subjects)}"


def register(now: dt.datetime, *, dry: bool = False) -> list[str]:
    """Publish what is missing. Returns the problems."""
    problems = []
    merged = merged_releases(now)
    if not merged:
        print(f"no release was merged in the last {DAYS} days")
        return problems
    published = {r["tag_name"] for r in gh(f"repos/{REPO}/releases?per_page=100") if not r["draft"]}
    newest, last = merged[-1]
    for version, pr in merged:
        if version in published:
            continue
        sha = pr["merge_commit_sha"]
        if dry:
            print(f"would publish {version} at {sha[:10]} (#{pr['number']})")
            continue
        try:
            if sh("git", "merge-base", sha, "origin/main") != sha:
                sys.exit("error: its merge commit is not on main")
            release.publish(pr, version, sha, notes_of(pr, sha), newest=version == newest)
        except SystemExit as exc:  # one refused release must not hide the next one
            problems.append(f"{version} (#{pr['number']}): {exc}")
    if sh("git", "rev-parse", "origin/main") != last["merge_commit_sha"]:
        print("main has commits after the newest release, so its back-merge is left to whoever put them there")
    elif not dry:
        problems += open_back_merge(newest)
    return problems


def open_back_merge(version: str) -> list[str]:
    """Once per release: a back-merge PR that was closed is a person's decision."""
    past = gh(f"repos/{REPO}/pulls?state=closed&base=staging&head=levismadar80-ship-it:main&per_page=20") or []
    if any(p["title"].endswith(f" {version}") for p in past):
        print(f"already handled: the back-merge of {version}")
        return []
    token = os.environ.get("BACK_MERGE_TOKEN")
    own = os.environ.get("GH_TOKEN")
    if token:
        os.environ["GH_TOKEN"] = token
    try:
        release.back_merge(version)
    except SystemExit as exc:
        return [f"back-merge of {version}: {exc}"]
    finally:
        if token and own is not None:
            os.environ["GH_TOKEN"] = own
    return []


def main() -> int:
    ap = argparse.ArgumentParser(description="publish every merged release that has no GitHub Release")
    ap.add_argument("--dry-run", action="store_true", help="say what is missing, create nothing")
    dry = ap.parse_args().dry_run
    sh("git", "fetch", "-q", "origin", "main", "staging", "--tags")
    problems = register(dt.datetime.now(dt.timezone.utc), dry=dry)
    for p in problems:
        print(f"NOT REGISTERED {p}")
    if not problems and not dry:
        print("every merged release is registered")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
