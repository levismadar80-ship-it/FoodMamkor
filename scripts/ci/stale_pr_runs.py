"""Reclaim queued PR jobs only. Never check out a PR or execute its content."""
import argparse
import json
import os
import subprocess
import time
from datetime import datetime, timezone
from urllib.parse import urlencode

REPO = "levismadar80-ship-it/FoodMamkor"
PATHS = {".github/workflows/pr-checks.yml", ".github/workflows/e2e.yml"}
LIMIT = 15


def api(path, *, post=False, pages=False):
    args = ["gh", "api", f"repos/{REPO}/{path}"]
    if pages:
        args += ["--paginate", "--slurp"]
    if post:
        args += ["--method", "POST"]
    raw = subprocess.check_output(args, text=True, timeout=45)
    return json.loads(raw) if raw.strip() else None


def runs(**params):
    query = urlencode(dict(event="pull_request", per_page=100, **params))
    return [r for page in api("actions/runs?" + query, pages=True)
            for r in page["workflow_runs"]]


def candidate(r):
    return (
        r["event"] == "pull_request" and r["status"] == "queued"
        and r["path"] in PATHS and r["run_attempt"] == 1
        and r["head_branch"].startswith(("feature/", "codex/"))
        and (r.get("head_repository") or {}).get("full_name") == REPO
        and r["repository"]["full_name"] == REPO
    )


def reason(r, pr, replacements):
    if not candidate(r):
        return None
    head = pr["head"]
    if (pr["base"]["ref"] != "staging" or pr["base"]["repo"]["full_name"] != REPO
            or (head.get("repo") or {}).get("full_name") != REPO
            or head["ref"] != r["head_branch"]):
        return None
    numbers = {p["number"] for p in r["pull_requests"]}
    if numbers and numbers != {pr["number"]}:
        return None
    if pr["state"] == "closed":
        return "merged" if pr.get("merged_at") and head["sha"] == r["head_sha"] else None
    if pr["state"] != "open" or numbers != {pr["number"]}:
        return None
    if head["sha"] == r["head_sha"]:
        return None  # even if a draft turns ready between the GET and the POST
    if pr["draft"] is True:
        return "draft"
    for new in replacements:
        if (new["event"] == "pull_request" and new["path"] == r["path"]
                and new["workflow_id"] == r["workflow_id"] and new["id"] > r["id"]
                and new["head_sha"] == head["sha"] and new["head_branch"] == head["ref"]
                and (new.get("head_repository") or {}).get("full_name") == REPO
                and {p["number"] for p in new["pull_requests"]} == numbers
                and (new["status"] in {"queued", "pending", "in_progress"}
                     or new.get("conclusion") == "success")):
            return "superseded"
    return None


def eligible(r, pr):
    newer = []
    if (pr["state"] == "open" and not pr["draft"]
            and pr["head"]["sha"] != r["head_sha"]):
        newer = runs(head_sha=pr["head"]["sha"])
    return reason(r, pr, newer)


def cancel(r, pr, why, *, force=False):
    path = f"actions/runs/{r['id']}"
    current = api(path)
    if not candidate(current) or current["head_sha"] != r["head_sha"]:
        return False
    fresh = api(f"pulls/{pr['number']}")
    if eligible(current, fresh) != why:
        return False
    verb = "force-cancel" if force else "cancel"
    api(path + "/" + verb, post=True)
    print(f"{verb} requested for {r['id']} (#{pr['number']}, {why})")
    return True


def sweep(apply=False):
    queue = {r["id"]: r for r in runs(status="queued") if candidate(r)}
    if not queue:
        return
    # Most queued runs are current. Reject these with one paginated read
    # before making any per-branch requests. This snapshot never authorizes a write.
    active = {p["head"]["ref"]: p for page in api("pulls?state=open&per_page=100", pages=True)
              for p in page if (p["head"].get("repo") or {}).get("full_name") == REPO}
    failures = []
    pending = []
    for r in sorted(queue.values(), key=lambda item: item["id"]):
        created = datetime.fromisoformat(r["created_at"].replace("Z", "+00:00"))
        if (datetime.now(timezone.utc) - created).total_seconds() < 600:
            continue
        try:
            live = active.get(r["head_branch"])
            if live and live["head"]["sha"] == r["head_sha"]:
                continue
            query = urlencode({"state": "all", "per_page": 100,
                               "head": REPO.split("/")[0] + ":" + r["head_branch"]})
            matches = [p for page in api("pulls?" + query, pages=True) for p in page]
            if len(matches) != 1:  # reused branch or missing PR
                continue
            pr = matches[0]
            why = eligible(r, pr)
            if not why:
                continue
            print(f"candidate {r['id']} (#{pr['number']}, {why})")
            if apply and cancel(r, pr, why):
                pending.append((r, pr, why))
                if len(pending) >= LIMIT:
                    break
        except (subprocess.SubprocessError, ValueError, KeyError, TypeError) as error:
            failures.append(r["id"])
            print(f"::warning::Skipped {r['id']} ({type(error).__name__})")
    if pending:
        # A run from before 25/12 (MEH-4440) or to main keeps its gate after a normal cancel.
        time.sleep(30)
        for r, pr, why in pending:
            # Stop here if a job has already started. Never interrupt active work.
            try:
                cancel(r, pr, why, force=True)
            except (subprocess.SubprocessError, ValueError, KeyError, TypeError) as error:
                failures.append(r["id"])
                print(f"::warning::Skipped fallback for {r['id']} ({type(error).__name__})")
    print(f"Inspected {len(queue)} queued PR checks. Requested {len(pending)} cancellations.")
    if failures:
        raise SystemExit(f"Check API errors for run IDs {failures}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.apply and (os.getenv("GITHUB_EVENT_NAME") != "schedule"
                       or os.getenv("GITHUB_REF") != "refs/heads/staging"
                       or os.getenv("GITHUB_REPOSITORY") != REPO):
        parser.error("writes require the staging schedule")
    sweep(args.apply)
