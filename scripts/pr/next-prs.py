#!/usr/bin/env python3
"""next-prs.py — which open PR can move forward now, in one read-only command.

Usage:
    python3 scripts/pr/next-prs.py
    python3 scripts/pr/next-prs.py --self-test

Why (Sapir 29/12/2026, «למה לא ידעת לעשות את זה לבד אוטומטית»): while a big
branch waited for its checks, two finished PRs lay outside the queue until she
asked. The merge-train skill runs this at every wait and after every landing.

One line per open PR to staging, by what it needs next. Members of an open merge
train (the `## Members` of its body) are counted, not listed. Whether a PR
conflicts is GitHub's answer, not a local merge: a local merge settles
docs/CHANGELOG.md by `.gitattributes`, GitHub does not (#8119).

Two PRs whose new migrations stand on the same revision, or one whose migration
stands on a revision staging has already built on, are named at the end: each is
green alone, and together they fail a whole batch (30/12/2026, #8438 with #8467).
So are two PRs of the queue that conflict with each other: one goes in, and the
other takes its label back after that landing (merge-train, «The order»).
And a rules file that the waiting PRs, joined, push over its size cap: each fits
alone, and together they failed two batches on 30/12/2026 (#8590 with #8543,
#8583 with #8614).

A PR that a red staging put out of the queue does not return when staging turns
green. BRING BACK names those: on 30/12/2026 sixteen finished PRs lay outside for
two hours, listed as HELD beside PRs that really wait for somebody.

Reads only: it changes no label and merges nothing; it fetches the heads it compares. GitHub works out
`mergeable` on demand, so a PR it has not answered for says so; run it again.
Needs gh (REST only). Exit 0, or 1 when GitHub could not be read.
"""
import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from itertools import combinations

REPO = "levismadar80-ship-it/FoodMamkor"
GATE = "CI gate (required)"
HEALTH = "Staging health"
QUEUE_CHECK = "Mergify Merge Queue"
# What the queue's first door reads on every PR (.mergify.yml, queue_conditions).
# Missing or cancelled is not green. `Full checks` starts only with the label.
DOOR = (GATE, "Deploy gate (required)", "Repo guards")
EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
CAPS = "scripts/checks/rules-size-caps.tsv"
VERSIONS = "backend/alembic/versions/"
GREEN = {"success", "skipped", "neutral"}
ORDER = ["QUEUE NOW", "BRING BACK", "FIX CONFLICT", "FIX RED", "ASK GITHUB AGAIN", "CHECKS RUNNING",
         "DRAFT", "IN QUEUE", "NOT QUEUED YET", "STAGING RED", "HELD"]


def api(path):
    r = subprocess.run(["gh", "api", f"repos/{REPO}/{path}"], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"{path}: {r.stderr.strip()[:200]}")
    return json.loads(r.stdout)


def pages(path):
    out, n = [], 1
    while True:
        got = api(f"{path}{'&' if '?' in path else '?'}per_page=100&page={n}")
        got = got["check_runs"] if isinstance(got, dict) else got
        out += got
        if len(got) < 100:
            return out
        n += 1


def members(body):
    part = re.search(r"^## Members\s*$(.*?)(?=^## |\Z)", body or "", re.M | re.S)
    return {int(n) for n in re.findall(r"#(\d+)\b", part.group(1))} if part else set()


def latest(runs):
    """The last run of each check: an older failure that was run again is not red."""
    last = {}
    for r in sorted(runs, key=lambda r: r.get("started_at") or ""):
        last[r["name"]] = r
    return last


def as_runs(statuses):
    """Commit statuses (Staging health, Visual review) in the shape of check runs."""
    return [{"name": s["context"], "started_at": s["updated_at"], "conclusion": s["state"],
             "status": "in_progress" if s["state"] == "pending" else "completed"} for s in statuses]


def put_out_by(runs):
    """The checks Mergify names for a PR that left the queue, from its own check run.
    Empty when any part of the reason is not one we know: a text half understood
    must not bring a PR back."""
    text = ((latest(runs).get(QUEUE_CHECK) or {}).get("output") or {}).get("summary") or ""
    known = re.search(r"^\*\*Reason\*\*\s+The checks failed\s+((?:- \[`[^`]+`\]\([^)\s]*\)\s+)+)"
                      r"\*\*To get back in the queue\*\*", text, re.M)
    return set(re.findall(r"`([^`]+)`", known.group(1))) if known else set()


def judge(pr, runs):
    """(bucket, why) for one PR."""
    labels = {x["name"] for x in pr["labels"]}
    if "do-not-merge" in labels or "do not merge" in pr["title"].lower():
        return "HELD", "do-not-merge, Sapir's to clear"
    if pr["title"].startswith("merge queue: "):
        return "IN QUEUE", "the queue's own check of the PRs it names"
    if pr["mergeable"] is False:
        return "FIX CONFLICT", "merge staging into it"
    last = latest(runs)
    health = last.pop(HEALTH, None)
    red = sorted(n for n, r in last.items() if r["status"] == "completed"
                 and r["conclusion"] not in GREEN | {"cancelled"})
    if pr["draft"]:
        return "DRAFT", "finished? then mark it ready; its session still works on it? leave it"
    if any(r["status"] != "completed" for r in last.values()):
        return "CHECKS RUNNING", "labelled for the queue" if "merge-queue" in labels else "no merge-queue label yet"
    if red:
        return "FIX RED", ", ".join(red)[:120]
    door = [*DOOR, *(["Full checks"] if "merge-queue" in labels else [])]
    shut = [n for n in door if last.get(n, {}).get("conclusion") != "success"]
    if shut:
        return "FIX RED", "not green on this head: " + ", ".join(shut)
    if pr["mergeable"] is None:
        return "ASK GITHUB AGAIN", "it has not worked out yet whether this conflicts"
    # Pending: staging's fix is being checked, and the queue already takes PRs (.mergify.yml).
    if not health or health["conclusion"] not in ("success", "pending"):
        out = ", and it left the queue: find out why, and put it back when staging is green" if "dequeued" in labels else ""
        return "STAGING RED", f"«{HEALTH}» is not green on this head{out}"
    if {"dequeued", "merge-queue"} <= labels and put_out_by(runs) == {HEALTH}:
        return "BRING BACK", ("only a red staging put it out. A label does not bring it back, a new commit does: "
                              f"gh api -X PUT repos/{REPO}/pulls/{pr.get('number', 'N')}/update-branch")
    if "dequeued" in labels:
        return "HELD", "it was in the queue and left: find out why before it returns"
    if "queued" in labels:
        return "IN QUEUE", ""
    if "merge-queue" in labels:
        return "NOT QUEUED YET", "labelled and green, but the queue did not take it (no `queued` label)"
    return "QUEUE NOW", "green and no conflict: check rule 38, then the merge-queue label"


def migration(patch):
    """(revision, the revisions it stands on) of a new migration file's diff."""
    rev = re.search(r'^\+revision\b[^=]*=\s*"([0-9a-z_]+)"', patch or "", re.M)
    down = re.search(r"^\+down_revision\b[^=]*=\s*(.+)$", patch or "", re.M)
    return (rev.group(1), re.findall(r'"([0-9a-z_]+)"', down.group(1))) if rev and down else None


def clashes(chains, merged):
    """One line per revision that more than one migration stands on.

    chains: {PR: [(revision, parents)]}. merged: [(revision, parents)] on staging.
    """
    on = {}
    for n, chain in sorted(chains.items()):
        for _, parents in chain:
            for p in parents:
                on.setdefault(p, []).append(f"#{n}")
    taken = {p for _, parents in merged for p in parents}
    return [f"{p}: {', '.join(who)}{' and staging itself' if p in taken else ''}"
            for p, who in on.items() if len(who) > 1 or p in taken]


def new_migrations(files):
    return [m for f in files if f["status"] == "added" and f["filename"].startswith(VERSIONS)
            if (m := migration(f.get("patch")))]


def merged_migrations():
    """The migrations of the checked-out staging, read from origin/staging."""
    r = subprocess.run(["git", "grep", "-hE", "^(down_)?revision\\b.*=", "origin/staging", "--", VERSIONS],
                       capture_output=True, text=True)
    return [(None, re.findall(r'"([0-9a-z_]+)"', x)) for x in r.stdout.splitlines() if x.startswith("down_")]


def pairs_sharing_a_file(files):
    """{PR: its files} -> the pairs worth a trial merge."""
    return [(a, b) for a, b in combinations(sorted(files), 2) if files[a] & files[b]]


def fight(pair, heads):
    """The files two PRs conflict in, as GitHub sees it: without .gitattributes, whose
    merge drivers GitHub does not run (hence the empty tree as their source)."""
    r = subprocess.run(["git", f"--attr-source={EMPTY_TREE}", "merge-tree", "--write-tree", "--name-only",
                        "--no-messages", *(heads[n] for n in pair)], capture_output=True, text=True)
    if r.returncode not in (0, 1):
        raise RuntimeError(f"trial merge of #{pair[0]} and #{pair[1]}: {r.stderr.strip()[:200]}")
    return sorted(set(r.stdout.split("\n")[1:]) - {""}) if r.returncode else []


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, check=True).stdout


def sizes(commit, names):
    """{file: its bytes at this commit}; a file that is not there is left out."""
    lines = git("ls-tree", "-l", commit, "--", *sorted(names)).decode().splitlines()
    return {path: int(meta.split()[3]) for meta, path in (x.split("\t", 1) for x in lines)}


def growth(files, heads, caps):
    """{rules file: [(PR, bytes it adds)]}, each PR against where it left staging."""
    out = {}
    for n, names in sorted(files.items()):
        if touched := names & set(caps):
            base = git("merge-base", "origin/staging", heads[n]).decode().strip()
            before, after = sizes(base, touched), sizes(heads[n], touched)
            for f in sorted(touched):
                out.setdefault(f, []).append((n, after.get(f, 0) - before.get(f, 0)))
    return out


def over_cap(grown, caps, now):
    """One line per rules file that fits its cap with each PR and not with all of them."""
    return [f"{f}: {now[f] + sum(b for _, b in who) - caps[f]} bytes over with "
            + ", ".join(f"#{n} ({b:+})" for n, b in who)
            for f, who in sorted(grown.items()) if now[f] + sum(b for _, b in who) > caps[f]]


def look(number):
    full = api(f"pulls/{number}")
    sha = full["head"]["sha"]
    statuses = as_runs(api(f"commits/{sha}/status?per_page=100")["statuses"])
    return (*judge(full, pages(f"commits/{sha}/check-runs") + statuses), full)


def main():
    listed = pages("pulls?state=open&base=staging")
    inside = set().union(*(members(p["body"]) for p in listed)) if listed else set()
    outside = [p["number"] for p in listed if p["number"] not in inside]
    with ThreadPoolExecutor(8) as pool:
        rows = list(pool.map(look, outside))
    for bucket in ORDER:
        for b, why, p in rows:
            if b == bucket:
                print(f"{b:17} #{p['number']}  {p['title'][:70]}  | {why}")
    waiting = [p["number"] for b, _, p in rows
               if b == "QUEUE NOW" or b != "HELD" and "merge-queue" in {x["name"] for x in p["labels"]}]
    with ThreadPoolExecutor(8) as pool:
        files = dict(zip(waiting, pool.map(lambda n: pages(f"pulls/{n}/files"), waiting)))
    chains = {n: c for n, fs in files.items() if (c := new_migrations(fs))}
    heads = {p["number"]: p["head"]["sha"] for _, _, p in rows if p["number"] in files}
    if heads:
        got = subprocess.run(["git", "fetch", "-q", "origin", "staging", *heads.values()], capture_output=True, text=True)
        if got.returncode:
            raise RuntimeError(f"git fetch of the waiting heads: {got.stderr.strip()[:200]}")
    pairs = pairs_sharing_a_file({n: {f["filename"] for f in fs} for n, fs in files.items()})
    with ThreadPoolExecutor(4) as pool:
        for (a, b), where in zip(pairs, pool.map(lambda pair: fight(pair, heads), pairs)):
            if where:
                print(f"CONFLICT PAIR     #{a} and #{b}  | {', '.join(where)[:120]}")
    for line in clashes(chains, merged_migrations()):
        print(f"MIGRATION CLASH   {line}  | put them in one after the other, each on the last one's revision")
    caps = {f: int(n) for n, f in (x.split("\t") for x in git("show", f"origin/staging:{CAPS}").decode().splitlines()
                                   if x and x[0] != "#")}
    grown = growth({n: {f["filename"] for f in fs} for n, fs in files.items()}, heads, caps)
    for line in over_cap(grown, caps, sizes("origin/staging", caps)):
        print(f"RULES OVER CAP    {line}  | shorten a line in one that is not being tested now")
    print(f"{len(rows)} PRs, and {len(listed) - len(rows)} more inside an open train")


def self_test():
    def run(name, end, at="2026-12-29T10:00", status="completed"):
        return {"name": name, "conclusion": end, "status": status, "started_at": at}

    def pr(**kw):
        return {"labels": [], "title": "t", "mergeable": True, "draft": False, **kw}

    def status(name, state):
        return as_runs([{"context": name, "state": state, "updated_at": "2026-12-29T10:30"}])

    ci = [run(n, "success") for n in (*DOOR, "Full checks")]
    ok = [*ci, *status(HEALTH, "success")]
    def out(*names, more=""):
        lines = "".join(f"- [`{n}`](https://x/1)\n" for n in names) + more
        return {**run(QUEUE_CHECK, "neutral"), "output": {
            "summary": f"**Reason**\n\nThe checks failed\n\n{lines}\n**To get back in the queue**\n\n- [`other`](https://x/2)\n"}}

    queue, taken = [{"name": "merge-queue"}], [{"name": "merge-queue"}, {"name": "queued"}]
    cases = [
        ("green, clean, no label", pr(), ok, "QUEUE NOW"),
        ("the queue took it", pr(labels=taken), ok, "IN QUEUE"),
        ("labelled, but the queue did not take it", pr(labels=queue), ok, "NOT QUEUED YET"),
        ("green CI, staging red", pr(labels=queue), [*ci, *status(HEALTH, "failure")], "STAGING RED"),
        ("put out by a red staging (#8337)", pr(labels=[*queue, {"name": "dequeued"}]),
         [*ci, *status(HEALTH, "failure")], "STAGING RED"),
        ("green CI, staging's fix being checked", pr(), [*ci, *status(HEALTH, "pending")], "QUEUE NOW"),
        ("no staging health on this head", pr(), ci, "STAGING RED"),
        ("a red status beside green CI", pr(), [*ok, *status("Visual review", "failure")], "FIX RED"),
        ("a status still pending", pr(), [*ok, *status("Visual review", "pending")], "CHECKS RUNNING"),
        ("no deploy gate", pr(), [r for r in ok if not r["name"].startswith("Deploy")], "FIX RED"),
        ("labelled, no Full checks", pr(labels=queue), [r for r in ok if r["name"] != "Full checks"], "FIX RED"),
        ("not labelled, no Full checks", pr(), [r for r in ok if r["name"] != "Full checks"], "QUEUE NOW"),
        ("labelled, but in conflict", pr(labels=queue, mergeable=False), ok, "FIX CONFLICT"),
        ("left the queue", pr(labels=[{"name": "dequeued"}]), ok, "HELD"),
        ("GitHub has not answered", pr(mergeable=None), ok, "ASK GITHUB AGAIN"),
        ("held beats green", pr(labels=[{"name": "do-not-merge"}]), ok, "HELD"),
        ("held in the title", pr(title="[superseded, do not merge] x"), ok, "HELD"),
        ("a draft", pr(draft=True), ok, "DRAFT"),
        ("the queue's own draft", pr(title="merge queue: batch x checking #1 on staging", draft=True), ok, "IN QUEUE"),
        ("still labelled, but the queue put it out", pr(labels=[{"name": "merge-queue"}, {"name": "dequeued"}]), ok, "HELD"),
        ("a red staging put it out, and it is green now", pr(labels=[*queue, {"name": "dequeued"}]),
         [*ok, out(HEALTH)], "BRING BACK"),
        ("its own test put it out, beside a red staging", pr(labels=[*queue, {"name": "dequeued"}]),
         [*ok, out(HEALTH, "E2E gate")], "HELD"),
        ("a red staging put it out, and its owner took the queue label off", pr(labels=[{"name": "dequeued"}]),
         [*ok, out(HEALTH)], "HELD"),
        ("a line of the reason in a form we don't know", pr(labels=[*queue, {"name": "dequeued"}]),
         [*ok, out(HEALTH, more="- `E2E gate`\n")], "HELD"),
        ("a sentence beside the reason", pr(labels=[*queue, {"name": "dequeued"}]),
         [*ok, out(HEALTH, more="\nThe batch also timed out\n")], "HELD"),
        ("a red staging put it out, and staging is still red", pr(labels=[*queue, {"name": "dequeued"}]),
         [*ci, *status(HEALTH, "failure"), out(HEALTH)], "STAGING RED"),
        ("put out, and since then in conflict", pr(labels=[*queue, {"name": "dequeued"}], mergeable=False),
         [*ok, out(HEALTH)], "FIX CONFLICT"),
        ("a red check beside a green gate", pr(), [*ok, run("Visual", "failure")], "FIX RED"),
        ("red, then green when run again", pr(),
         [run(GATE, "failure", "2026-12-29T09:00"), *ok], "QUEUE NOW"),
        ("green, then red when run again", pr(),
         [*ok, run(GATE, "failure", "2026-12-29T11:00")], "FIX RED"),
        ("still running", pr(), [*ok, run("e2e", None, status="in_progress")], "CHECKS RUNNING"),
        ("a draft's red gate, the ready run going", pr(),
         [run(GATE, "failure"), run("pytest", None, status="in_progress")], "CHECKS RUNNING"),
        ("no gate on this head", pr(), [], "FIX RED"),
        ("a cancelled gate is not green", pr(), [*ok, run(GATE, "cancelled", "2026-12-29T11:00")], "FIX RED"),
    ]
    bad = [f"{n}: {judge(p, r)[0]}, expected {want}" for n, p, r, want in cases if judge(p, r)[0] != want]
    body = "x #1\n## Members\n- #22 @abc\n- #33 @def\n\n## Mutation\n#44"
    if members(body) != {22, 33} or members(None) != set():
        bad.append(f"members: {members(body)}")
    patch = '+revision: str = "b1"\n+down_revision: Union[str, None] = "a0"\n'
    chains = {8: [("b1", ["a0"]), ("c2", ["b1"])], 9: [("d3", ["a0"])]}
    for name, got, want in [
        ("a migration's diff", migration(patch), ("b1", ["a0"])),
        ("no migration", migration("+x = 1"), None),
        ("two on one revision", clashes(chains, []), ["a0: #8, #9"]),
        ("staging built on it first", clashes({9: chains[9]}, [(None, ["a0"])]), ["a0: #9 and staging itself"]),
        ("one chain of its own", clashes({8: chains[8]}, []), []),
        ("only pairs with a common file", pairs_sharing_a_file({1: {"a"}, 2: {"b"}, 3: {"a", "c"}}), [(1, 3)]),
        ("each fits, together too long", over_cap({"r.md": [(1, 13), (2, 22)]}, {"r.md": 100}, {"r.md": 70}),
         ["r.md: 5 bytes over with #1 (+13), #2 (+22)"]),
        ("together exactly at the cap", over_cap({"r.md": [(1, 10), (2, 20)]}, {"r.md": 100}, {"r.md": 70}), []),
        ("one makes room for the other", over_cap({"r.md": [(1, -20), (2, 40)]}, {"r.md": 100}, {"r.md": 70}), []),
        ("no migration at all", clashes({}, [(None, ["a0"])]), []),
    ]:
        if got != want:
            bad.append(f"{name}: {got}, expected {want}")
    print("\n".join(bad) or f"next-prs self-test OK ({len(cases) + 12} cases)")
    return bool(bad)


if __name__ == "__main__":
    if "--self-test" in sys.argv[1:]:
        sys.exit(self_test())
    try:
        main()
    except (RuntimeError, ValueError) as e:
        sys.exit(f"next-prs: GitHub could not be read: {e}")
