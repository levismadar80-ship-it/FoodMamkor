#!/usr/bin/env python3
"""landed-check.py — before a PR is closed without merging, show where its
content is: already on staging, carried by another open PR, or nowhere.

Usage:
    python scripts/pr/landed-check.py <pr> [<pr> ...]
    python scripts/pr/landed-check.py --self-test

Why (Sapir 16/12/2026, «אל תסגור pr סתם תבדוק לעומק לפני»): a PR closed as
"superseded" was not superseded (#6464). A title or a comment that says
"replaced by #N" is a claim; this checks it against the code.

How, for each PR (diff = merge-base with origin/staging .. PR head):
  0. If an open PR's head holds every non-merge commit of this PR (a train
     merged the branch), that PR carries it, even where the train edited a
     line later. A conflict resolved inside the PR's own merge commit is not
     checked by this step.
  1. Commits: each commit is on origin/staging, or inside the head of an open
     PR (every open PR's head is fetched, so a train that carries it counts).
  2. Added lines: each added non-blank line is in the same file on staging,
     or in that file at the head of one open PR.
  3. Removed lines (20+ characters): each is gone from that file on staging.
     A removed line that is still there means the removal did not land.
Verdict per PR, by the weakest part:
  LANDED      every added line is on staging and no removed line is left
  CARRIED #N  what is not on staging is in open PR #N (one PR that holds all
              of it when there is one, else every PR that holds a part)
  NOT FOUND   some added lines are on neither; the first ones are printed
Exit: 0 all LANDED, 2 some CARRIED (close only after #N merges), 1 any NOT
FOUND or an error. A line found elsewhere in the file is counted as present,
so a moved line passes; this errs toward «present», so read the examples of
a CARRIED or NOT FOUND verdict yourself. The PR's own comments are not read.
Needs git and gh (gh api, REST only), run from the repo root.
"""
import json
import os
import subprocess
import sys
import tempfile

REPO = os.environ.get("LANDED_REPO", "levismadar80-ship-it/foodmamkor")
BASE = os.environ.get("LANDED_BASE", "origin/staging")


def git(*a, check=True):
    r = subprocess.run(["git", *a], capture_output=True, text=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"git {' '.join(a)}: {r.stderr.strip()}")
    return r.stdout


def show(ref, path):
    r = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, text=True)
    return r.stdout if r.returncode == 0 else ""


def changes(base, head):
    """{path: (added_lines, removed_lines)} for base..head, text files only."""
    out = {}
    cur = None
    for l in git("diff", "-U0", "--no-renames", base, head).splitlines():
        if l.startswith("+++ "):
            cur = None if l.endswith("/dev/null") else l[6:]
            if cur is not None:
                out.setdefault(cur, ([], []))
        elif l.startswith("--- "):
            pass
        elif cur is not None and l.startswith("+") and l[1:].strip():
            out[cur][0].append(l[1:].strip())
        elif l.startswith("-") and l[1:].strip() and len(l[1:].strip()) >= 20:
            # a removed line of a file that still exists on the head
            if cur is not None:
                out[cur][1].append(l[1:].strip())
    return out


def judge(base, head, base_ref, others):
    """others: {label: ref}. Returns (verdict, carriers, missing, left).

    carriers: one open PR that holds everything not on staging when there is
    one, else every PR that holds a part of it."""
    missing, left, needs = [], [], []
    cache = {}
    def at(ref, path):
        if (ref, path) not in cache:
            cache[(ref, path)] = show(ref, path)
        return cache[(ref, path)]
    def has_line(text, line):
        return any(line == x.strip() for x in text.splitlines())
    for path, (added, removed) in changes(base, head).items():
        on_base = at(base_ref, path)
        for a in added:
            if a in on_base:
                continue
            hits = {lab for lab, ref in others.items() if a in at(ref, path)}
            if hits:
                needs.append(hits)
            else:
                missing.append(f"{path}: {a[:100]}")
        for r in removed:
            if not has_line(on_base, r):
                continue
            # a carrier still has the file but no longer this line
            hits = {lab for lab, ref in others.items()
                    if (t := at(ref, path)) and not has_line(t, r)}
            if hits:
                needs.append(hits)
            else:
                left.append(f"{path}: still has «{r[:90]}»")
    if missing or left:
        return "NOT FOUND", set().union(*needs) if needs else set(), missing, left
    if needs:
        whole = set.intersection(*needs)
        return "CARRIED", ({sorted(whole)[0]} if whole else set().union(*needs)), missing, left
    return "LANDED", set(), missing, left


def open_prs(skip):
    prs, page = [], 1
    while True:
        r = subprocess.run(["gh", "api", f"repos/{REPO}/pulls?state=open&per_page=100&page={page}"],
                           capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError(f"gh api pulls: {r.stderr.strip()}")
        batch = json.loads(r.stdout)
        prs += [p["number"] for p in batch if p["number"] not in skip]
        if len(batch) < 100:
            return prs
        page += 1


def fetch(n):
    git("fetch", "-q", "origin", f"+pull/{n}/head:refs/landed/pr{n}")
    return f"refs/landed/pr{n}"


def main(nums):
    git("fetch", "-q", "origin", BASE.split("/", 1)[1])
    others = {f"#{n}": fetch(n) for n in open_prs(set(nums))}
    worst = 0
    for n in nums:
        head = fetch(n)
        base = git("merge-base", BASE, head).strip()
        commits = git("rev-list", f"{base}..{head}").split()
        # merge commits are left out of step 0: a train re-merges the members
        # itself, so the PR's own merge commit is never in it.
        own = git("rev-list", "--no-merges", f"{base}..{head}").split()
        on_base = sum(1 for c in commits
                      if subprocess.run(["git", "merge-base", "--is-ancestor", c, BASE]).returncode == 0)
        verdict, carriers, missing, left = judge(base, head, BASE, others)
        if verdict != "LANDED":
            # Stronger than lines: an open PR whose head holds every commit
            # (a train that merged this branch, even if it edited a line later).
            whole = [lab for lab, ref in others.items()
                     if own and all(subprocess.run(["git", "merge-base", "--is-ancestor", c, ref]).returncode == 0
                                    for c in own)]
            if whole:
                verdict, carriers, missing, left = "CARRIED", {sorted(whole, key=lambda x: int(x[1:]))[-1]}, [], []
        label = verdict + (" " + " ".join(sorted(carriers)) if verdict == "CARRIED" else "")
        print(f"#{n}: {label} — {len(commits)} commits, {on_base} on staging")
        for m in (missing + left)[:6]:
            print(f"    {m}")
        if verdict == "CARRIED":
            print(f"    close only after {', '.join(sorted(carriers))} merges")
        worst = max(worst, {"LANDED": 0, "CARRIED": 2, "NOT FOUND": 3}[verdict])
    return {0: 0, 2: 2, 3: 1}[worst]


def self_test():
    """Builds a small repo with one case per verdict and runs judge() on it."""
    d = tempfile.mkdtemp()
    def g(*a):
        subprocess.run(["git", "-C", d, *a], check=True, capture_output=True,
                       env={**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
                            "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"})
    def write(name, text):
        with open(os.path.join(d, name), "w") as f:
            f.write(text)
    def commit(msg):
        g("add", "-A"); g("commit", "-qm", msg)
        return subprocess.run(["git", "-C", d, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    g("init", "-q", "-b", "staging")
    write("a.txt", "one\nan old line that is long enough to count\n")
    root = commit("root")
    g("checkout", "-q", "-b", "pr"); write("a.txt", "one\ntwo\n"); pr = commit("pr: add two, drop old")
    g("checkout", "-q", "-b", "train", root); write("a.txt", "one\ntwo\n"); train = commit("train carries it")
    g("checkout", "-q", "-b", "landed", root); write("a.txt", "zero\none\ntwo\n"); landed = commit("staging got it")
    cwd = os.getcwd(); os.chdir(d)
    cases = [
        ("content on staging → LANDED", landed, {}, "LANDED"),
        ("content only in an open PR → CARRIED", root, {"#9": train}, "CARRIED"),
        ("content nowhere → NOT FOUND", root, {}, "NOT FOUND"),
    ]
    bad = 0
    try:
        for name, base_ref, others, want in cases:
            got = judge(root, pr, base_ref, others)[0]
            ok = got == want
            bad += not ok
            print(f"  {'ok  ' if ok else 'FAIL'} {name} (got {got})")
    finally:
        os.chdir(cwd)
    print("landed-check self-test:", "OK" if not bad else "FAIL")
    return 1 if bad else 0


if __name__ == "__main__":
    args = sys.argv[1:]
    if args == ["--self-test"]:
        sys.exit(self_test())
    if not args or not all(a.isdigit() for a in args):
        print(__doc__.split("\n\n")[1], file=sys.stderr)
        sys.exit(1)
    try:
        sys.exit(main([int(a) for a in args]))
    except RuntimeError as e:
        print(f"landed-check: could not check — {e}", file=sys.stderr)
        sys.exit(1)
