#!/usr/bin/env python3
"""
Module:   staging_health
Purpose:  Rule 41 as a status check: «nothing merges to staging while staging
          is red». Decides whether staging is red the way the rule says to —
          walk back through the staging E2E runs to the last one whose
          Playwright jobs actually EXECUTED, and use that conclusion — and
          posts a `Staging health` commit status on open PRs into staging.
Touches:  GitHub REST API only: reads Actions runs/jobs and open PRs, writes
          commit statuses (needs `statuses: write`). Nothing in the repo.
Does NOT: run anything, re-run E2E, or decide whether a flake may be passed
          (rule 39 — that is the PR's own E2E result). It only answers «is the
          base red right now».
Related:  .claude/rules/workflow.md rule 41; docs/ci/staging-health.patch.md
          (the workflow that calls this — `.github/**` is Sapir's to commit);
          .github/workflows/e2e.yml:126 (the Playwright job name matched here).
History:  MEH-3176 follow-up, 18/11/2026 — the memory-only rules inventory.
          Pattern: the «stop merging when main is red» gate (Uber Submit Queue,
          the stop-merging GitHub Action), as a required status.

USAGE
  staging_health.py decide             # print the verdict, exit 0 green / 1 not
  staging_health.py post --sha <sha> --labels "<a,b>"   # one PR (pull_request event)
  staging_health.py post-all           # every open PR into staging (workflow_run)
  staging_health.py post-all --started # the same, when a staging run starts; nothing to post on a green staging
  staging_health.py last-green         # the commit staging's suite last passed on
  staging_health.py after-landing      # which browser specs a push to staging runs, as job outputs
Env: GITHUB_TOKEN, GITHUB_REPOSITORY.
"""
from __future__ import annotations

import contextlib
import io
import http.client
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass

API = "https://api.github.com"
E2E_WORKFLOW = "e2e.yml"
BASE = "staging"
# e2e.yml `e2e` job — `Playwright E2E (Vercel preview) <shard>/<total>` (total 4 on a
# public-mode PR, 2 otherwise, MEH-3453; matched by prefix). The
# WebKit shadow job is "Playwright E2E (WebKit — shadow, non-blocking)" and is
# deliberately NOT matched: it carries no vote.
PLAYWRIGHT_PREFIX = "Playwright E2E (Vercel preview)"
# MEH-3153: the blocking WebKit core job — "Playwright E2E (WebKit core —
# blocking)". It votes on its own: the newest run in which IT executed decides
# its half, and a red there makes staging red. A green there never clears a
# Chromium red (each half walks back on its own). No such run in the window =
# no vote, so the window before the job existed reads exactly as before.
WEBKIT_CORE_PREFIX = "Playwright E2E (WebKit core"
# MEH-4467 (Sapir 30/12/2026): a push to staging runs only the main paths
# (AFTER_LANDING_LIST). e2e.yml writes this into the name of both jobs then.
SHORT_MARK = " main paths"
AFTER_LANDING_LIST = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "e2e", "after-landing.txt")
CONTEXT = "Staging health"
FIX_LABEL = "fixes-staging-red"
QUEUE_LABEL = "merge-queue"
# The draft PR Mergify opens to test a batch. It carries no labels of its own,
# so its members' labels are read instead (`effective_labels`).
QUEUE_BRANCH = "mergify/merge-queue/"
QUEUE_BOT = "mergify[bot]"
RUN_WINDOW = 50  # one full window, never paged with varying sizes (CLAUDE.md)
# MEH-4175: only runs of staging itself count. A release PR (staging → main)
# also has head_branch=staging, so `?branch=staging` returns its pull_request
# runs too; those run with --fail-on-flaky-tests on a merge ref with main and
# said nothing new about staging (02/12: a PR run with one passed retry kept
# every PR red while the push run on the same commit was green). A push run
# skips Playwright on a docs- or backend-only diff (and starts no job in private
# mode), so such a commit is measured by the next nightly or manual run, not by
# the release-PR run (a merge ref with main, not staging itself).
# MEH-4467 (30/12/2026): a push run tests a backend of its own, not the staging
# server, and its green still clears a nightly red here, as before. Chosen: a
# Chromium shard of the nightly failed on 4 of the 5 nights 26-30/12, so waiting
# for a green nightly would stop merges most mornings. A server-only fault keeps the
# nightly's own alert issue open (scheduled-failure-alert.yml).
STAGING_EVENTS = ("push", "schedule", "workflow_dispatch")


@dataclass
class Verdict:
    state: str  # "green" | "red" | "unknown"
    detail: str
    url: str = ""
    # Not green, and a newer staging run with no failure so far is still going.
    rechecking: bool = False


def decide(runs: list[dict], jobs_of) -> Verdict:
    """Chromium verdict, then WebKit core can only turn it red (MEH-3153)."""
    jobs_cache: dict = {}

    def cached(run):
        key = run.get("id")
        if key not in jobs_cache:
            jobs_cache[key] = jobs_of(run)
        return jobs_cache[key]

    chromium = _decide_prefix(runs, cached, PLAYWRIGHT_PREFIX)
    webkit = _decide_prefix(runs, cached, WEBKIT_CORE_PREFIX)
    if webkit.state == "red" and chromium.state != "red":
        return webkit
    return chromium


def _decide_prefix(runs: list[dict], jobs_of, prefix: str) -> Verdict:
    """runs: newest first, as the API returns them. jobs_of(run) -> job list.

    The first run whose Playwright jobs executed decides. A run whose
    Playwright jobs all skipped, or that was cancelled/superseded, or that is
    still running, says nothing and is passed over — «a gap of skips does not
    clear an earlier failure».

    A short run is let start only while the last verdict is green, so its red is
    a red, and its green speaks for the whole suite, with one gap: the whole runs
    that were going when the short one started (a nightly and a manual one can
    overlap). If any of them ended red, it decides, whatever the others say.
    """
    short_green: tuple[dict, Verdict] | None = None
    for run in runs:
        if short_green and not _was_going_at(run, short_green[0]):
            continue
        if run.get("status") != "completed" or run.get("event") not in STAGING_EVENTS:
            continue
        pw = [j for j in jobs_of(run) if (j.get("name") or "").startswith(prefix)]
        ran = [j for j in pw if j.get("conclusion") not in (None, "skipped", "cancelled")]
        bad = [j for j in ran if j.get("conclusion") != "success"]
        # A cancelled shard means part of the suite never ran: with the rest
        # green the run is not a green and not a red, so it says nothing (fresh
        # review, #4796). A shard that failed is a red whatever became of the
        # others: one cut at its time limit must not hide it (MEH-4467).
        if not ran or (not bad and any(j.get("conclusion") == "cancelled" for j in pw)):
            continue
        sha = (run.get("head_sha") or "")[:7]
        url = run.get("html_url") or ""
        if bad:
            names = ", ".join(f"{j['name']}={j['conclusion']}" for j in bad)
            return Verdict("red", f"staging {sha}: {names}", url)
        green = Verdict("green", f"staging {sha}: {len(ran)} Playwright job(s) passed", url)
        if short_green:
            continue
        if not any(_is_short(j) for j in ran):
            return green
        short_green = run, green
    if short_green:
        return short_green[1]
    return Verdict("unknown", f"no staging E2E run in the last {len(runs)} executed Playwright")


def _is_short(job: dict) -> bool:
    return SHORT_MARK in (job.get("name") or "")


def _was_going_at(run: dict, short: dict) -> bool:
    """An older nightly or manual run that ended after the short run started.

    Pushes never overlap (e2e.yml, group e2e-staging-push), so only these two
    are asked for their jobs: the walk stays a call or two long.
    """
    return run.get("event") != "push" and (run.get("updated_at") or "") > (short.get("created_at") or "")


def last_whole_run_unfinished(runs: list[dict], jobs_of) -> bool:
    """The newest whole run was cut: part of it passed or failed, part never ran.

    The verdict passes over such a run, and a short green after it would leave
    what failed in it untested until the next night.
    """
    for run in runs:
        if run.get("status") != "completed" or run.get("event") not in STAGING_EVENTS:
            continue
        votes = [j for j in jobs_of(run)
                 if (j.get("name") or "").startswith((PLAYWRIGHT_PREFIX, WEBKIT_CORE_PREFIX))]
        ends = {j.get("conclusion") for j in votes} - {None, "skipped"}
        if any(_is_short(j) for j in votes) or not ends or (run.get("event") == "push" and ends == {"cancelled"}):
            continue
        return "cancelled" in ends
    return False


def after_landing(verdict: Verdict, listed: str, *, unfinished: bool = False) -> str:
    """The outputs of e2e.yml's `landing` step: which specs a push runs.

    The main paths only while staging is green and its last whole run ended.
    Otherwise the whole suite, so that what turns staging green again has run
    what was red.
    """
    specs = [line.strip() for line in listed.splitlines() if line.strip() and not line.strip().startswith("#")]
    if verdict.state != "green" or unfinished or not specs:
        return "mode=full"
    return f"mode=selected\nspecs={' '.join(specs)}\nshards=[1]\nshard_total=1"


def being_rechecked(runs: list[dict], jobs_of, verdict: Verdict) -> bool:
    """A staging run newer than the one that decided is still going, and none of
    its voting jobs failed so far: usually the fix, on its way to a green."""
    for run in runs:
        if verdict.url and run.get("html_url") == verdict.url:
            return False
        if run.get("status") == "completed" or run.get("event") not in STAGING_EVENTS:
            continue
        votes = [j for j in jobs_of(run)
                 if (j.get("name") or "").startswith((PLAYWRIGHT_PREFIX, WEBKIT_CORE_PREFIX))]
        if all(j.get("conclusion") in (None, "success", "skipped") for j in votes):
            return True
    return False


def _suite_passed_whole(jobs: list[dict]) -> bool:
    """Every Chromium shard and every WebKit core shard ran and passed, on all specs.

    Stricter than the verdict: a verdict may rest on the jobs that ran, a
    baseline says «nothing before this commit needs testing again», so a shard
    that is missing or skipped, or a red WebKit, rejects the run. Each suite
    counts its own shards: WebKit's 2/2 does not stand in for Chromium's.
    """
    for prefix in (PLAYWRIGHT_PREFIX, WEBKIT_CORE_PREFIX):
        suite = [j for j in jobs if (j.get("name") or "").startswith(prefix)]
        if not suite or any(j.get("conclusion") != "success" or _is_short(j) for j in suite):
            return False
        parts = [m for j in suite if (m := re.search(r" (\d+)/(\d+)$", j["name"]))]
        if not parts:
            # Only the WebKit job of a run before MEH-4467 had no shard number.
            if prefix == PLAYWRIGHT_PREFIX:
                return False
            continue
        if {int(m[1]) for m in parts} != set(range(1, int(parts[0][2]) + 1)):
            return False
    return True


def last_green(runs: list[dict], jobs_of, is_ancestor) -> str:
    """The newest commit behind this checkout that the whole suite passed on, or "".

    e2e.yml asks this on a push to staging. The merge queue pushes a batch one
    commit at a time and each push replaces the run before it, so the one run
    that stays looked at the last commit alone: on 28/12 that was a backend fix,
    the suite skipped, and the 13 PRs before it left an old red standing for an
    hour. Measured from the last green, the last push answers for all of them.
    "" makes e2e.yml run the whole suite.
    """
    for run in runs:
        if run.get("status") != "completed" or run.get("event") not in STAGING_EVENTS:
            continue
        sha = run.get("head_sha") or ""
        if sha and _suite_passed_whole(jobs_of(run)) and is_ancestor(sha):
            return sha
    return ""


def is_ancestor_of_head(sha: str) -> bool:
    return subprocess.run(
        ["git", "merge-base", "--is-ancestor", sha, "HEAD"], capture_output=True, check=False).returncode == 0


def status_for(verdict: Verdict, labels: list[str], *, batch: bool = False) -> tuple[str, str]:
    """`success` is the only state that merges (.mergify.yml, merge_conditions).

    `pending` (Sapir 30/12/2026) lets the tests run ahead: a PR may enter the
    queue while staging's own run on the fix is going, and a Mergify batch waits
    for the green instead of being thrown out with everything in it.
    """
    if verdict.state == "green":
        return "success", verdict.detail
    if FIX_LABEL in labels:
        return "success", f"staging is {verdict.state}; this PR carries {FIX_LABEL} (rule 41)"
    if batch or verdict.rechecking:
        return "pending", f"staging is {verdict.state}: tests go on, the merge waits for a green (rule 41)"
    if verdict.state == "red":
        return "failure", f"staging is red — {verdict.detail}. Merge waits (rule 41)"
    return "failure", f"staging state unknown — {verdict.detail}. Not a green (rule 41)"


def batch_members(body: str) -> list[int]:
    """PR numbers in a queue draft's metadata block, [] when it is missing.

    Only the YAML block's `pull_requests:` list is read. The prose above it also
    links the PRs queued AHEAD of the batch, and those are not members.
    Mergify drops the block on 2027-06-30 (then: the git note
    `refs/notes/mergify/<branch>`). Without it the answer is [], so a fix PR
    waits as it did before MEH-4440's 22/12 change; nothing passes by mistake.
    """
    block = re.search(r"^pull_requests:[ \t]*\n((?:[ \t]*-[ \t]+number:.*\n|[ \t]+.*\n)+)",
                      (body or "").replace("\r\n", "\n"), re.M)
    return [int(n) for n in re.findall(r"-[ \t]+number:[ \t]*(\d+)", block.group(1))] if block else []


def is_batch(pr: dict) -> bool:
    """A draft PR that Mergify opened to test a batch."""
    return ((pr.get("user") or {}).get("login") == QUEUE_BOT
            and ((pr.get("head") or {}).get("ref") or "").startswith(QUEUE_BRANCH))


def effective_labels(pr: dict, labels_of) -> list[str]:
    """The PR's own labels; on a Mergify batch draft, FIX_LABEL when EVERY member has it.

    21/12: #7116, the fix for a red staging, was thrown out of the queue because
    its draft (#7123) had no label and so read «staging is red». It got in only
    after someone labelled the next draft (#7124) by hand. Every member, not any:
    a batch that mixes the fix with ordinary PRs would carry them into a red
    staging (rule 41); Mergify splits such a batch and the fix passes alone.
    labels_of(number) -> label names. An unreadable member means no label.
    """
    own = [l["name"] for l in pr.get("labels") or []]
    if not is_batch(pr) or FIX_LABEL in own:
        return own
    members = batch_members(pr.get("body") or "")
    try:
        inherits = bool(members) and all(FIX_LABEL in labels_of(n) for n in members)
    except Exception as exc:  # noqa: BLE001 — unreadable is not a pass
        print(f"batch members {members}: labels unreadable ({type(exc).__name__}), none inherited")
        return own
    return [*own, FIX_LABEL] if inherits else own


def event_pr() -> dict | None:
    """The pull_request of the event that started this run, if there is one."""
    path = os.environ.get("GITHUB_EVENT_PATH", "")
    if not path or not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f).get("pull_request")


# ---------------------------------------------------------------- GitHub I/O
def _req(method: str, path: str, body: dict | None = None):
    req = urllib.request.Request(
        API + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            # The repo is public, so `decide` also works without a token (60
            # requests/hour) — that is how it was checked from a dev machine.
            **({"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}"}
               if os.environ.get("GITHUB_TOKEN") else {}),
        },
    )
    # GitHub answers 502 now and then on /actions/runs/<id>/jobs (04/12: 8 of 25
    # runs on one read, the same call fine a few seconds later). One failed read
    # turns the whole verdict into «unknown» and reds every PR, so a GET is
    # tried again on a 5xx or a network error. A POST is sent once.
    attempts = GET_ATTEMPTS if method == "GET" else 1
    for attempt in range(1, attempts + 1):
        try:
            with _urlopen(req, timeout=30) as r:  # noqa: S310 — fixed https host
                return json.loads(r.read() or b"null")
        except urllib.error.HTTPError as exc:
            if exc.code < 500 or attempt == attempts:
                raise
        except (OSError, http.client.HTTPException):
            # OSError covers URLError; a connection GitHub drops before it answers
            # is raised bare (25/12: RemoteDisconnected, 92 PRs red at once).
            if attempt == attempts:
                raise
        _sleep(2 ** attempt)


GET_ATTEMPTS = 4
_urlopen = urllib.request.urlopen  # replaced in self_test
_sleep = time.sleep


def staging_runs(repo: str) -> list[dict]:
    """Staging's own E2E runs, newest first."""
    # One window per event: with one window for all, runs of PRs whose branch is
    # also called staging (a release PR, MEH-4175) could fill it.
    # A full window ends somewhere; what is older than that end is dropped from
    # the others too, or an old green of one kind would hide a red of another.
    runs, since = [], ""
    for event in STAGING_EVENTS:
        window = _req("GET", f"/repos/{repo}/actions/workflows/{E2E_WORKFLOW}/runs"
                             f"?branch={BASE}&event={event}&per_page={RUN_WINDOW}")["workflow_runs"]
        if len(window) >= RUN_WINDOW:
            since = max(since, min(run.get("created_at") or "" for run in window))
        runs += window
    runs = [run for run in runs if (run.get("created_at") or "") >= since]
    runs.sort(key=lambda run: run.get("created_at") or "", reverse=True)
    return runs


def live_jobs(repo: str):
    return lambda run: _req(
        "GET", f"/repos/{repo}/actions/runs/{run['id']}/jobs?filter=latest&per_page=100")["jobs"]


def live_verdict(repo: str) -> Verdict:
    runs, jobs_of = staging_runs(repo), live_jobs(repo)
    verdict = decide(runs, jobs_of)
    if verdict.state != "green":
        verdict.rechecking = being_rechecked(runs, jobs_of, verdict)
    return verdict


def pr_labels(repo: str, number: int) -> list[str]:
    return [l["name"] for l in _req("GET", f"/repos/{repo}/issues/{number}/labels?per_page=100")]


def open_prs(repo: str) -> list[dict]:
    """Every open PR into staging, the ones waiting to merge first.

    25/12: one page of 100 was read while 204 were open, so when staging went
    green the 104 oldest PRs, most of the ready ones, kept a red status. The
    label order matters when GitHub stops the writes midway (its limit on many
    POSTs a minute): the PRs that wait for the status are done by then.
    """
    prs: list[dict] = []
    page = 1
    while True:
        batch = _req("GET", f"/repos/{repo}/pulls?state=open&base={BASE}&per_page=100&page={page}")
        prs += batch
        if len(batch) < 100:
            break
        page += 1
    # Two reads can overlap when a PR opens between them: keep one of each.
    unique = list({pr["number"]: pr for pr in prs}.values())
    return sorted(unique, key=lambda pr: QUEUE_LABEL not in [l["name"] for l in pr.get("labels") or []])


def post(repo: str, sha: str, verdict: Verdict, labels: list[str], *, batch: bool = False) -> None:
    state, desc = status_for(verdict, labels, batch=batch)
    _req("POST", f"/repos/{repo}/statuses/{sha}", {
        "state": state, "context": CONTEXT, "description": desc[:140],
        "target_url": verdict.url or None,
    })
    print(f"{sha[:7]} → {state}: {desc}")


def read_verdict(repo: str) -> Verdict:
    try:
        return live_verdict(repo)
    except Exception as exc:  # noqa: BLE001 — any API failure must still post
        # A failed read must not leave an older green standing on the PR.
        return Verdict("unknown", f"could not read staging runs: {type(exc).__name__}")


PUBLISH_ROUNDS = 4
PUBLISH_WAIT_S = 15  # then 30 and 60: a refused write is usually GitHub's limit on writes


def publish_all(verdict: Verdict, read, prs_of, write) -> int:
    """Write the verdict on every open PR, until it is still the verdict when done.

    Two runs of this overlap: «a staging run started» can still be writing
    `pending` when «it finished» has written its green, and would leave the PRs
    after it on an answer that is over. So each writer reads the verdict again
    after its last write, and writes again if it moved: whoever writes last has
    checked last. That holds only for a writer that is let finish, so the workflow
    never cancels one. A refused write is tried again in the next round.
    read() -> Verdict; prs_of() -> open PRs; write(pr, verdict) raises URLError.
    """
    left = prs = prs_of()
    for attempt in range(1, PUBLISH_ROUNDS + 1):
        failed = []
        for pr in left:
            # One refused write must not leave every later PR on its old status.
            try:
                write(pr, verdict)
            except urllib.error.URLError as exc:
                failed.append(pr)
                print(f"#{pr['number']}: status not posted ({exc})", file=sys.stderr)
        print(f"posted on {len(left) - len(failed)} of {len(left)} open PR(s)")
        now = read()
        # An unreadable second look is no news: the first one was read and posted.
        moved = now.state != "unknown" and now != verdict
        if not moved and not failed:
            return 0
        if attempt < PUBLISH_ROUNDS:
            _sleep(PUBLISH_WAIT_S * 2 ** (attempt - 1) if failed else 0)
        if moved:
            print(f"the verdict moved to {now.state} while posting, posting again")
            verdict, left = now, prs
        else:
            left = failed
    print("the last verdict is not on every PR: run this job again", file=sys.stderr)
    return 1


def main(argv: list[str]) -> int:
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    cmd = argv[1] if len(argv) > 1 else "decide"
    if cmd == "--self-test":
        return self_test()
    if cmd == "last-green":
        # Empty on any doubt: the caller then runs the whole suite.
        try:
            print(last_green(staging_runs(repo), live_jobs(repo), is_ancestor_of_head))
        except Exception as exc:  # noqa: BLE001
            print(f"staging runs unreadable: {type(exc).__name__}", file=sys.stderr)
            print()
        return 0
    verdict = read_verdict(repo)
    if cmd == "after-landing":
        with open(AFTER_LANDING_LIST, encoding="utf-8") as f:
            unfinished = verdict.state == "green" and last_whole_run_unfinished(staging_runs(repo), live_jobs(repo))
            print(after_landing(verdict, f.read(), unfinished=unfinished))
        print(f"staging was {verdict.state} before this push: {verdict.detail}", file=sys.stderr)
        return 0
    print(f"staging health: {verdict.state} — {verdict.detail} {verdict.url}")
    if cmd == "decide":
        return 0 if verdict.state == "green" else 1
    if cmd == "post":
        sha = argv[argv.index("--sha") + 1]
        labels = argv[argv.index("--labels") + 1].split(",") if "--labels" in argv else []
        labels = [l.strip() for l in labels if l.strip()]
        batch = False
        pr = event_pr()
        if pr and (pr.get("head") or {}).get("sha") == sha:
            if (pr["head"].get("ref") or "").startswith(QUEUE_BRANCH):
                # The live body: the event may predate Mergify writing the block.
                try:
                    pr = _req("GET", f"/repos/{repo}/pulls/{pr['number']}")
                except Exception as exc:  # noqa: BLE001 — keep the event's copy
                    print(f"draft body unreadable ({type(exc).__name__}), using the event's")
            labels, batch = effective_labels(pr, lambda n: pr_labels(repo, n)), is_batch(pr)
        pr_now = pr or {"number": 0}
        return publish_all(verdict, lambda: verdict if verdict.state == "green" else read_verdict(repo),
                           lambda: [pr_now], lambda _pr, v: post(repo, sha, v, labels, batch=batch))
    if cmd == "post-all":
        # A run of staging that only started changes nothing on a green staging.
        # Run again by hand it does write: that is how a broken-off post is mended.
        if "--started" in argv and verdict.state == "green" and os.environ.get("GITHUB_RUN_ATTEMPT", "1") == "1":
            return 0

        def write(pr: dict, v: Verdict) -> None:
            labels = effective_labels(pr, lambda n: pr_labels(repo, n))
            post(repo, pr["head"]["sha"], v, labels, batch=is_batch(pr))
        return publish_all(verdict, lambda: read_verdict(repo), lambda: open_prs(repo), write)
    print(f"unknown command {cmd}", file=sys.stderr)
    return 2


# ---------------------------------------------------------------- self-test
def _last_green_self_test() -> int:
    def run(i: int, status: str = "completed") -> dict:
        return {"id": i, "status": status, "event": "push", "head_sha": f"c{i}"}

    def suite(shards=("success",) * 3, webkit: str | None = "success", halves=()) -> list[dict]:
        jobs = [{"name": f"{PLAYWRIGHT_PREFIX} {n}/3", "conclusion": c} for n, c in enumerate(shards, 1)]
        jobs += [{"name": f"{WEBKIT_CORE_PREFIX} — blocking) {n}/2", "conclusion": "success"} for n in halves]
        return jobs + ([{"name": f"{WEBKIT_CORE_PREFIX} — blocking)", "conclusion": webkit}] if webkit else [])

    ok3 = "success"
    status = 0
    # c1 is the older whole green in every case; c2 is the newer run under test.
    for name, newer, state, behind, want in [
        ("a whole green", suite(), "completed", True, "c2"),
        ("frontend change A cancelled by backend-only B: measured from before A",
         suite(("cancelled",) * 3, "cancelled"), "completed", True, "c1"),
        ("suite skipped", suite(("skipped",) * 3, "skipped"), "completed", True, "c1"),
        ("one shard red", suite((ok3, "failure", ok3)), "completed", True, "c1"),
        ("one shard skipped", suite((ok3, "skipped", ok3)), "completed", True, "c1"),
        ("one shard missing", suite((ok3, ok3)), "completed", True, "c1"),
        ("the short run after a landing", [{**j, "name": j["name"].replace(" 1/3", f"{SHORT_MARK} 1/1")}
                                            for j in suite() if " 2/3" not in j["name"] and " 3/3" not in j["name"]],
         "completed", True, "c1"),
        ("WebKit red", suite(webkit="failure"), "completed", True, "c1"),
        ("WebKit missing", suite(webkit=None), "completed", True, "c1"),
        ("both WebKit halves green", suite(webkit=None, halves=(1, 2)), "completed", True, "c2"),
        ("one WebKit half missing", suite(webkit=None, halves=(1,)), "completed", True, "c1"),
        ("a WebKit half does not stand in for a Chromium shard",
         suite(("success",) * 1, webkit=None, halves=(1, 2)), "completed", True, "c1"),
        ("still running", suite(), "in_progress", True, "c1"),
        ("green on a commit that is not behind this one", suite(), "completed", False, "c1"),
    ]:
        jobs = {2: newer, 1: suite()}
        got = last_green([run(2, state), run(1)], lambda r, jobs=jobs: jobs[r["id"]],
                         lambda sha, behind=behind: sha == "c1" or behind)
        ok = got == want
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] last green: {name} → {got or 'none'}")
    ok = last_green([run(1)], lambda r: suite(("failure",) * 3), lambda sha: True) == "" and last_green(
        [], lambda r: [], lambda sha: True) == ""
    status |= not ok
    print(f"  [{'ok' if ok else 'XX'}] last green: none in the window → the whole suite runs")
    # The workflow half: no baseline must start the suite, not compare with the parent.
    text = open(os.path.join(os.path.dirname(__file__), "..", "..", ".github", "workflows", E2E_WORKFLOW),
                encoding="utf-8").read()
    ok = ("(github.event_name == 'push' && (steps.last_green.outputs.sha == ''"
          " || steps.landing.outputs.mode == 'full') && 'true')") in text
    status |= not ok
    print(f"  [{'ok' if ok else 'XX'}] {E2E_WORKFLOW} runs the suite on a push with no baseline, or on a staging that is not green")
    return status


def self_test() -> int:
    def run(i, status="completed", event="push"):
        return {"id": i, "status": status, "head_sha": f"{i:07d}", "html_url": f"u{i}", "event": event}

    def pw(c, shard=1):
        return {"name": f"{PLAYWRIGHT_PREFIX} {shard}/2", "conclusion": c}

    def core(c):
        return {"name": "Playwright E2E (WebKit core — blocking)", "conclusion": c}

    webkit_red = {"name": "Playwright E2E (WebKit — shadow, non-blocking)", "conclusion": "failure"}
    cases = [
        # name, runs, jobs by run id, expected state
        ("newest executed run green", [run(1)], {1: [pw("success"), pw("success", 2)]}, "green"),
        ("newest executed run red", [run(1)], {1: [pw("success"), pw("failure", 2)]}, "red"),
        ("skipped run does not clear an older red", [run(2), run(1)],
         {2: [pw("skipped"), pw("skipped", 2)], 1: [pw("failure")]}, "red"),
        ("cancelled run passed over", [run(2), run(1)],
         {2: [pw("cancelled")], 1: [pw("success")]}, "green"),
        ("in-progress run passed over", [run(2, "in_progress"), run(1)],
         {2: [], 1: [pw("failure")]}, "red"),
        ("newer green after a red decides", [run(2), run(1)],
         {2: [pw("success")], 1: [pw("failure")]}, "green"),
        ("run with a cancelled shard passed over", [run(2), run(1)],
         {2: [pw("success"), pw("cancelled", 2)], 1: [pw("failure")]}, "red"),
        ("a failed shard is red beside a cancelled one", [run(2), run(1)],
         {2: [pw("failure"), pw("cancelled", 2)], 1: [pw("success")]}, "red"),
        ("a failed WebKit half is red beside a cancelled one", [run(2), run(1)],
         {2: [pw("success"), core("failure"), core("cancelled")], 1: [pw("success"), core("success")]}, "red"),
        ("WebKit shadow red carries no vote", [run(1)], {1: [pw("success"), webkit_red]}, "green"),
        ("only skips in the window = unknown", [run(1)], {1: [pw("skipped")]}, "unknown"),
        # MEH-3153 — the blocking WebKit core job votes on its own half.
        ("WebKit core red makes staging red", [run(1)], {1: [pw("success"), core("failure")]}, "red"),
        ("WebKit core red on a push where Chromium skipped", [run(2), run(1)],
         {2: [pw("skipped"), core("failure")], 1: [pw("success")]}, "red"),
        ("WebKit core green does not clear a Chromium red", [run(2), run(1)],
         {2: [pw("skipped"), core("success")], 1: [pw("failure"), core("success")]}, "red"),
        ("newer WebKit core green clears its older red", [run(2), run(1)],
         {2: [pw("skipped"), core("success")], 1: [pw("success"), core("failure")]}, "green"),
        ("no WebKit core run in the window = no vote", [run(1)], {1: [pw("success")]}, "green"),
        ("no runs at all = unknown", [], {}, "unknown"),
        # MEH-4175 — a release PR's pull_request run is not a staging run.
        ("release-PR red newer than a push green is ignored", [run(2, event="pull_request"), run(1)],
         {2: [pw("failure")], 1: [pw("success")]}, "green"),
        ("release-PR green does not clear a push red", [run(2, event="pull_request"), run(1)],
         {2: [pw("success")], 1: [pw("failure")]}, "red"),
        ("only release-PR runs in the window = unknown", [run(1, event="pull_request")],
         {1: [pw("success")]}, "unknown"),
        ("schedule run counts", [run(1, event="schedule")], {1: [pw("failure")]}, "red"),
    ]
    status = 0
    for name, runs, jobs, want in cases:
        got = decide(runs, lambda r, jobs=jobs: jobs.get(r["id"], [])).state
        ok = got == want
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] {name} → {got}" + ("" if ok else f", expected {want}"))
    for (state, labels, want) in [("green", [], "success"), ("red", [], "failure"),
                                  ("unknown", [], "failure"), ("red", [FIX_LABEL], "success")]:
        got = status_for(Verdict(state, "x"), labels)[0]
        ok = got == want
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] status {state} labels={labels} → {got}")
    status |= _short_run_self_test()
    status |= _pending_self_test()
    status |= _last_green_self_test()
    status |= _batch_self_test()
    status |= _publish_self_test()
    status |= _retry_self_test()
    # Anchor to the real workflow: the job-name prefix must exist in e2e.yml,
    # or every run would look like «nothing executed» and the gate reads unknown.
    wf = os.path.join(os.path.dirname(__file__), "..", "..", ".github", "workflows", E2E_WORKFLOW)
    text = open(wf, encoding="utf-8").read() if os.path.exists(wf) else ""
    for prefix in (PLAYWRIGHT_PREFIX, WEBKIT_CORE_PREFIX):
        anchored = prefix in text
        status |= not anchored
        print(f"  [{'ok' if anchored else 'XX'}] job-name prefix «{prefix}» present in .github/workflows/{E2E_WORKFLOW}")
    return status


def _short_run_self_test() -> int:
    """After a landing only the main paths run; what their green may say, and when."""
    status = 0

    def run(i, event="push", created="10:00", updated="10:20"):
        return {"id": i, "status": "completed", "event": event, "head_sha": f"c{i}", "html_url": f"u{i}",
                "created_at": created, "updated_at": updated}

    def jobs(chromium, short, webkit="success"):
        mark, total = (SHORT_MARK, 1) if short else ("", 3)
        return [*({"name": f"{PLAYWRIGHT_PREFIX}{mark} {n}/{total}", "conclusion": chromium} for n in range(1, total + 1)),
                {"name": f"{WEBKIT_CORE_PREFIX} — blocking){mark}", "conclusion": webkit}]

    night = run(1, "schedule", "01:30", "02:30")
    for name, newer, older, older_jobs, newer_jobs, want in [
        ("a short green after a green night", run(2), night, jobs("success", False), jobs("success", True), "green"),
        ("a short red", run(2), night, jobs("success", False), jobs("failure", True), "red"),
        ("a short red in WebKit only", run(2), night, jobs("success", False), jobs("success", True, "failure"), "red"),
        ("a short green that ran beside a night that ended red", run(2, created="01:40", updated="01:50"), night,
         jobs("failure", False), jobs("success", True), "red"),
        ("a short green beside a night whose WebKit ended red", run(2, created="01:40", updated="01:50"), night,
         jobs("success", False, "failure"), jobs("success", True), "red"),
        ("a short green beside a green night", run(2, created="01:40", updated="01:50"), night,
         jobs("success", False), jobs("success", True), "green"),
        ("the whole suite on a push after a red night", run(2), night, jobs("failure", False), jobs("success", False),
         "green"),
        ("a cancelled short run says nothing", run(2), night, jobs("failure", False), jobs("cancelled", True), "red"),
    ]:
        by_id = {2: newer_jobs, 1: older_jobs}
        got = decide([newer, older], lambda r, by_id=by_id: by_id[r["id"]]).state
        status |= got != want
        print(f"  [{'ok' if got == want else 'XX'}] after a landing: {name} → {got}")
    # A nightly and a manual run overlap, and a short run starts beside both.
    beside = run(3, created="01:40", updated="01:50")
    manual = run(2, "workflow_dispatch", "01:35", "02:20")
    cut = [{"name": f"{PLAYWRIGHT_PREFIX} 1/3", "conclusion": "success"},
           {"name": f"{PLAYWRIGHT_PREFIX} 2/3", "conclusion": "cancelled"}]
    for name, manual_jobs, night_jobs, want, whole_next in [
        ("the manual run green, the night red later", jobs("success", False), jobs("failure", False), "red", True),
        ("the manual run red, the night green later", jobs("failure", False), jobs("success", False), "red", True),
        ("both green", jobs("success", False), jobs("success", False), "green", False),
        ("the manual run cut, the night red later", cut, jobs("failure", False), "red", True),
        ("the manual run cut, the night green", cut, jobs("success", False), "green", True),
    ]:
        by_id = {3: jobs("success", True), 2: manual_jobs, 1: night_jobs}
        runs, read = [beside, manual, night], lambda r, by_id=by_id: by_id[r["id"]]
        verdict = decide(runs, read)
        next_push = after_landing(verdict, "a.spec.ts", unfinished=last_whole_run_unfinished(runs, read))
        ok = verdict.state == want and (next_push == "mode=full") == whole_next
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] a short green beside two whole runs: {name} → {verdict.state}, "
              f"next push {next_push.splitlines()[0]}")
    asked: list[int] = []
    decide([run(9), *(run(i) for i in range(8, 0, -1))], lambda r: asked.append(r["id"]) or jobs("success", True))
    ok = asked == [9]
    status |= not ok
    print(f"  [{'ok' if ok else 'XX'}] after a landing: older pushes are not read again → asked {asked}")

    listed = "# a comment\n\ne2e/flows/a.spec.ts\n e2e/flows/b.spec.ts \n"
    short = "mode=selected\nspecs=e2e/flows/a.spec.ts e2e/flows/b.spec.ts\nshards=[1]\nshard_total=1"
    for name, state, text, want in [
        ("green → the main paths", "green", listed, short),
        ("red → the whole suite", "red", listed, "mode=full"),
        ("unreadable → the whole suite", "unknown", listed, "mode=full"),
        ("an empty list → the whole suite", "green", "# nothing\n", "mode=full"),
    ]:
        ok = after_landing(Verdict(state, "x"), text) == want
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] a push on a staging that is {name}")
    cut = [{"name": f"{PLAYWRIGHT_PREFIX} 1/3", "conclusion": "failure"},
           {"name": f"{PLAYWRIGHT_PREFIX} 2/3", "conclusion": "cancelled"}]
    for name, newer_jobs, older_jobs, want in [
        ("a night cut in the middle, then a short green", jobs("success", True), cut, True),
        ("a whole night, then a short green", jobs("success", True), jobs("success", False), False),
        ("a whole push after a cut night", jobs("success", False), cut, False),
        ("a push replaced before it began", jobs("cancelled", False, "cancelled"), jobs("success", False), False),
    ]:
        by_id = {2: newer_jobs, 1: older_jobs}
        got = last_whole_run_unfinished([run(2), night], lambda r, by_id=by_id: by_id[r["id"]])
        status |= got != want
        print(f"  [{'ok' if got == want else 'XX'}] whole suite next because the last one was cut: {name} → {got}")
    ok = after_landing(Verdict("green", "x"), listed, unfinished=True) == "mode=full"
    status |= not ok
    print(f"  [{'ok' if ok else 'XX'}] a push on a green staging whose last whole run was cut runs everything")
    # The workflow half: both voting jobs carry the mark, and only on a push.
    with open(os.path.join(os.path.dirname(__file__), "..", "..", ".github", "workflows", E2E_WORKFLOW),
              encoding="utf-8") as f:
        names = [line for line in f if line.strip().startswith("name: Playwright E2E (")]
    mark = f"${{{{ github.event_name == 'push' && needs.filter.outputs.e2e_mode == 'selected' && '{SHORT_MARK}' || '' }}}}"
    ok = [any(p in line and mark in line for line in names) for p in (PLAYWRIGHT_PREFIX, WEBKIT_CORE_PREFIX)] == [True] * 2
    status |= not ok
    print(f"  [{'ok' if ok else 'XX'}] both voting jobs of {E2E_WORKFLOW} mark their short run")
    return status


def _pending_self_test() -> int:
    """Tests may run ahead of a green staging; only `success` ever merges."""
    status = 0
    red = Verdict("red", "x")
    going = Verdict("red", "x", rechecking=True)
    for name, verdict, labels, batch, want in [
        ("a PR on a red staging", red, [], False, "failure"),
        ("a PR while the fix is being checked", going, [], False, "pending"),
        ("a batch on a red staging waits, it is not thrown out", red, [], True, "pending"),
        ("a batch when the runs can't be read", Verdict("unknown", "x"), [], True, "pending"),
        ("a batch of the fix", red, [FIX_LABEL], True, "success"),
        ("a batch on a green staging", Verdict("green", "x"), [], True, "success"),
    ]:
        got = status_for(verdict, labels, batch=batch)[0]
        status |= got != want
        print(f"  [{'ok' if got == want else 'XX'}] pending: {name} → {got}")

    def run(i, status="completed", event="push"):
        return {"id": i, "status": status, "event": event, "html_url": f"u{i}"}

    def job(conclusion, name=PLAYWRIGHT_PREFIX):
        return {"name": f"{name} 1/3", "conclusion": conclusion}

    for name, runs, jobs, want in [
        ("the fix's run is going", [run(2, "in_progress"), run(1)], [job(None), job("success")], True),
        ("it is queued, no job yet", [run(2, "queued"), run(1)], [], True),
        ("one of its shards already failed", [run(2, "in_progress"), run(1)], [job("failure"), job(None)], False),
        ("its WebKit core already failed", [run(2, "in_progress"), run(1)], [job("failure", WEBKIT_CORE_PREFIX)], False),
        ("no newer run", [run(1)], [], False),
        ("only an older run is going", [run(1), run(0, "in_progress")], [], False),
        ("a release PR's run is not staging's", [run(2, "in_progress", "pull_request"), run(1)], [], False),
    ]:
        got = being_rechecked(runs, lambda r, jobs=jobs: jobs, Verdict("red", "x", "u1"))
        status |= got != want
        print(f"  [{'ok' if got == want else 'XX'}] being rechecked: {name} → {got}")
    return status


def _publish_self_test() -> int:
    """Overlapping runs of `post-all`, with made-up events and writes."""
    prs = [{"number": n} for n in range(1, 7)]
    red = Verdict("red", "shard 2", "run/1", rechecking=True)
    green = Verdict("green", "ok", "run/2")
    status = 0

    def case(name: str, scenario, want_rc: int = 0, want: str = "success") -> None:
        nonlocal status
        board: dict[int, str] = {}
        rc = scenario(board)
        ok = rc == want_rc and board == {pr["number"]: want for pr in prs}
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] publish: {name} → {sorted(set(board.values()))}")

    def writer(board, first, live, at=None, then=None, refuse=()):
        """One run: it read `first`; after its write number `at`, `then` happens."""
        writes, refused = [0], list(refuse)

        def write(pr, verdict):
            writes[0] += 1
            if pr["number"] in refused:
                refused.remove(pr["number"])
                raise urllib.error.URLError("refused")
            board[pr["number"]] = status_for(verdict, [])[0]
            if writes[0] == at:
                then()
        return publish_all(first, lambda: live[0], lambda: prs, write)

    def finish_during_start(board):
        live = [red]

        def finished():
            live[0] = green
            writer(board, green, live)
        return writer(board, red, live, at=2, then=finished)

    def finish_then_late_start(board):
        # Delivered in reverse: the start's run read red before, and writes after.
        live = [green]
        writer(board, green, live)
        return writer(board, red, live)

    def start_during_finish(board):
        live = [green]
        return writer(board, green, live, at=3, then=lambda: writer(board, red, live))

    def partial_then_again(board):
        board.update({1: "pending", 2: "pending"})  # a run that was killed midway
        return writer(board, green, [green])

    def never_settles(board):
        flips = iter([green, red] * PUBLISH_ROUNDS)
        return publish_all(red, lambda: next(flips), lambda: prs,
                           lambda pr, v: board.__setitem__(pr["number"], status_for(v, [])[0]))

    global _sleep
    real, _sleep = _sleep, lambda _s: None
    try:
        case("it finished while the start was still writing", finish_during_start)
        case("the start arrives after the finish, with an old answer", finish_then_late_start)
        case("a late start writes in the middle of the finish", start_during_finish)
        case("two refused writes are tried again", lambda b: writer(b, green, [green], refuse=(2, 5)))
        case("run again after a post that broke off", partial_then_again)
        case("still checking: pending stays", lambda b: writer(b, red, [red]), want="pending")
        case("an unreadable second look keeps the first",
             lambda b: writer(b, green, [Verdict("unknown", "read failed")]))
        case("a write refused every time fails the job", lambda b: (
            b.update({3: "success"}), writer(b, green, [green], refuse=(3,) * PUBLISH_ROUNDS))[1], want_rc=1)
        case("a verdict that never settles fails the job", never_settles, want_rc=1)
    finally:
        _sleep = real
    # The workflow half: a writer that is cancelled midway never looks again.
    text = open(os.path.join(os.path.dirname(__file__), "..", "..", ".github", "workflows", "staging-health.yml"),
                encoding="utf-8").read()
    ok = ("group: staging-health-${{ github.event.pull_request.number || github.run_id }}" in text)
    status |= not ok
    print(f"  [{'ok' if ok else 'XX'}] publish: no run of post-all cancels another")
    return status


def _batch_self_test() -> int:
    """A queue draft inherits FIX_LABEL only when every member carries it."""
    def draft(*numbers, login=QUEUE_BOT, ref=QUEUE_BRANCH + "a-1", labels=(), block=True):
        # Shape copied from #7128: the PR queued ahead (#9) is only in the prose.
        yaml = ("```yaml\n---\nprevious_failed_batches: []\npull_requests:\n"
                + "".join(f"  - number: {n}\n    scopes: []\n" for n in numbers)
                + "queue_base_sha: 16472d7\nscopes: []\n...\n\n```\n")
        return {"user": {"login": login}, "head": {"ref": ref}, "labels": [{"name": l} for l in labels],
                "body": "### Queued ahead of this batch\n- [#9](/o/r/pull/9)\n" + (yaml if block else "")}

    def labels_of(n):
        if n == 500:
            raise urllib.error.URLError("down")
        return {1: [FIX_LABEL, "merge-queue"], 2: ["merge-queue"], 3: [FIX_LABEL]}[n]

    status = 0
    for name, pr, want in [
        ("batch of the fix alone (#7123)", draft(1), True),
        ("batch of two fixes", draft(1, 3), True),
        ("batch mixing a fix with an ordinary PR", draft(1, 2), False),
        ("batch with no fix", draft(2), False),
        ("draft with no metadata block", draft(1, block=False), False),
        ("member labels unreadable", draft(1, 500), False),
        ("label put on the draft by hand (#7124)", draft(2, labels=[FIX_LABEL]), True),
        ("a person's PR that copies the metadata block", draft(1, login="someone"), False),
        ("Mergify's own PR outside the queue", draft(1, ref="mergify/configuration"), False),
        ("CRLF body", {**draft(1), "body": draft(1)["body"].replace("\n", "\r\n")}, True),
    ]:
        ok = (FIX_LABEL in effective_labels(pr, labels_of)) == want
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] batch: {name} → {'passes' if want else 'waits'}")
    return status


def _retry_self_test() -> int:
    """_req tries a GET again on a 5xx, not on a 4xx, and sends a POST once."""
    global _urlopen, _sleep
    saved = (_urlopen, _sleep)

    class _Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b'{"ok": true}'

    DROPPED = -1

    def opener(codes):
        calls = []

        def _open(req, timeout=None):
            calls.append(req.get_method())
            code = codes[len(calls) - 1] if len(calls) <= len(codes) else None
            if code == DROPPED:
                raise http.client.RemoteDisconnected("closed without a response")
            if code:
                raise urllib.error.HTTPError(req.full_url, code, "x", {}, None)
            return _Resp()
        return _open, calls

    status = 0
    try:
        _sleep = lambda s: None
        for name, method, codes, want_ok, want_calls in [
            ("GET 502 then 200 → read succeeds", "GET", [502], True, 2),
            ("GET dropped then 200 → read succeeds", "GET", [DROPPED], True, 2),
            ("GET 502 ×4 → raises after 4 tries", "GET", [502] * 4, False, 4),
            ("GET 404 → raises at once", "GET", [404], False, 1),
            ("POST 502 → sent once", "POST", [502], False, 1),
        ]:
            _urlopen, calls = opener(codes)
            try:
                _req(method, "/x", {} if method == "POST" else None)
                got_ok = True
            except (OSError, http.client.HTTPException):
                got_ok = False
            ok = got_ok == want_ok and len(calls) == want_calls
            status |= not ok
            print(f"  [{'ok' if ok else 'XX'}] retry: {name} (ok={got_ok}, calls={len(calls)})")
    finally:
        _urlopen, _sleep = saved
    return status | _paging_self_test()


def _paging_self_test() -> int:
    """post-all reaches every open PR, not only the first page (25/12)."""
    global _urlopen
    saved = _urlopen
    status = 0

    class _Page:
        def __init__(self, rows):
            self.rows = rows

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return json.dumps(self.rows).encode()

    try:
        for total, want_calls in ((0, 1), (1, 1), (100, 2), (204, 3)):
            rows = [{"number": n, "labels": [{"name": QUEUE_LABEL}] if n == total else []}
                    for n in range(1, total + 1)]
            calls = []

            def _open(req, timeout=None, rows=rows, calls=calls):
                calls.append(req.full_url)
                page = int(re.search(r"[?&]page=(\d+)", req.full_url + "&page=1").group(1))
                return _Page(rows[(page - 1) * 100:page * 100])

            _urlopen = _open
            got = open_prs("o/r")
            ok = (sorted(p["number"] for p in got) == list(range(1, total + 1))
                  and len(calls) == want_calls and (not total or got[0]["number"] == total))
            status |= not ok
            print(f"  [{'ok' if ok else 'XX'}] paging: {total} open PRs → {len(got)} read, waiting ones first")

        # The whole command: 204 PRs, the second write refused → tried again, all 204 posted.
        rows = [{"number": n, "labels": [], "head": {"sha": f"{n:040d}"}} for n in range(1, 205)]
        posted = []

        def _site(req, timeout=None):
            if req.get_method() == "POST":
                posted.append(req.full_url)
                if len(posted) == 2:
                    raise urllib.error.HTTPError(req.full_url, 403, "x", {}, None)
                return _Page({})
            if "/pulls?" in req.full_url:
                page = int(re.search(r"[?&]page=(\d+)", req.full_url + "&page=1").group(1))
                return _Page(rows[(page - 1) * 100:page * 100])
            return _Page({"workflow_runs": []})

        # 50 pull request runs from a branch called staging, then one real run.
        crowd = [{"id": n, "event": "pull_request", "status": "completed",
                  "created_at": f"2026-12-27T10:{n:02d}:00Z"} for n in range(50)]
        real = {"id": 99, "event": "push", "status": "completed",
                "created_at": "2026-12-27T09:00:00Z", "head_sha": "abc1234"}

        def _crowded(req, timeout=None):
            if "/jobs?" in req.full_url:
                return _Page({"jobs": [{"name": PLAYWRIGHT_PREFIX, "conclusion": "success"}]})
            event = re.search(r"[?&]event=(\w+)", req.full_url)
            rows = [r for r in [*crowd, real] if not event or r["event"] == event.group(1)]
            return _Page({"workflow_runs": rows[:RUN_WINDOW]})

        _urlopen = _crowded
        seen = live_verdict("o/r").state
        status |= seen != "green"
        print(f"  [{'ok' if seen == 'green' else 'XX'}] 50 newer runs of other branches called staging: {seen}")

        # An old nightly green, then 50 pushes that ran nothing: not a green.
        crowd = [{**r, "event": "push"} for r in crowd]
        real = {**real, "event": "schedule"}

        def _silent(req, timeout=None):
            if "/runs/99/jobs?" not in req.full_url and "/jobs?" in req.full_url:
                return _Page({"jobs": [{"name": PLAYWRIGHT_PREFIX, "conclusion": "skipped"}]})
            return _crowded(req, timeout)

        _urlopen = _silent
        seen = live_verdict("o/r").state
        status |= seen != "unknown"
        print(f"  [{'ok' if seen == 'unknown' else 'XX'}] an old nightly behind 50 pushes that ran nothing: {seen}")

        _urlopen = _site
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            code = main(["x", "post-all"])
        ok = code == 0 and len(set(posted)) == 204 and len(posted) == 205
        status |= not ok
        print(f"  [{'ok' if ok else 'XX'}] post-all: {len(set(posted))} of 204 posted, the refused one on its second try")
    finally:
        _urlopen = saved
    return status


if __name__ == "__main__":
    sys.exit(main(sys.argv))
