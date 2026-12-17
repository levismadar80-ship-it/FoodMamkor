#!/usr/bin/env python3
"""landed-check.py — before a PR is closed without merging, show where its
remaining diff matches staging, another open PR, or neither.

Usage:
    python scripts/pr/landed-check.py <pr> [<pr> ...]
    python scripts/pr/landed-check.py --self-test

Why (Sapir 16/12/2026, «אל תסגור pr סתם תבדוק לעומק לפני»): a PR closed as
"superseded" was not superseded (#6464). A title or a comment that says
"replaced by #N" is a claim; this checks it against the code.

For each PR, compare the exact postimage of all paths changed since its
merge base with staging. A deletion, mode change, binary, symlink or gitlink
is part of that comparison. Only one open PR can match the remaining scope.
The current merge base can omit earlier PR changes, even reverted changes.

REMAINING MATCH: current merge-base-relative postimages match pinned staging.
REMAINING CARRIED: those postimages match one open PR, not necessarily staged.
Neither proves that the complete original reviewed scope is preserved.
REVIEW NEEDED: exact comparison is inconclusive; inspect the semantic diff.
An empty change is inconclusive, even if staging contains the head: an
ancestor may have been reverted and the current merge base hides that diff.
No verdict authorizes closure. Exit: 2 for matches requiring review,
1 if any result is inconclusive or on Git error. Needs git and gh (REST only).
"""
import json
import os
import subprocess
import sys
import tempfile
import uuid

REPO = os.environ.get("LANDED_REPO", "levismadar80-ship-it/foodmamkor")
BASE = os.environ.get("LANDED_BASE", "origin/staging")


def git(*a, check=True):
    r = subprocess.run(["git", "--no-replace-objects", *a], capture_output=True, text=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"git {' '.join(a)}: {r.stderr.strip()}")
    return r.stdout


def changed_paths(a, b):
    args = ["git", "--no-replace-objects", "diff", "--no-relative", "--no-ext-diff", "--no-textconv", "--name-only", "-z",
            "--no-renames", "--ignore-submodules=none", a, b, "--"]
    result = subprocess.run(args, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace").strip())
    return set(result.stdout.split(b"\0")) - {b""}


def judge(base, head, stage, others):
    touched = changed_paths(base, head)
    if not touched:
        return "REVIEW NEEDED", None, set()
    differs = touched & changed_paths(head, stage)
    if not differs:
        return "REMAINING MATCH", None, set()
    for label, ref in sorted(others.items(), key=lambda item: int(item[0][1:])):
        if not (touched & changed_paths(head, ref)):
            return "REMAINING CARRIED", label, differs
    return "REVIEW NEEDED", None, differs


def classify(head, stage, others):
    bases = git("merge-base", "--all", stage, head, check=False).splitlines()
    if len(bases) != 1:
        return "REVIEW NEEDED", None, set()
    return judge(bases[0], head, stage, others)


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


def main(nums):
    if not BASE.startswith("origin/"):
        raise RuntimeError("LANDED_BASE must name origin/<branch>")
    branch = "refs/heads/" + BASE.removeprefix("origin/")
    git("check-ref-format", branch)
    namespace = "refs/landed/check-" + uuid.uuid4().hex
    refs = []

    def pin(source, key):
        target = f"{namespace}/{key}"
        refs.append(target)
        git("fetch", "-q", "--no-tags", "--no-prune", "--no-prune-tags",
            "--no-write-fetch-head", "--refmap=", "origin", f"{source}:{target}")
        return git("rev-parse", "--verify", target + "^{commit}").strip()

    worst = 0
    try:
        nums = list(dict.fromkeys(nums))
        stage = pin(branch, "stage")
        print(f"Compared with {BASE} at {stage}")
        others = {f"#{n}": pin(f"refs/pull/{n}/head", f"pr{n}")
                  for n in open_prs(set(nums))}
        for n in nums:
            head = pin(f"refs/pull/{n}/head", f"pr{n}")
            verdict, carrier, differs = classify(head, stage, others)
            print(f"#{n}: {verdict}" + (f" {carrier}" if carrier else ""))
            for path in sorted(differs)[:6]:
                print(f"    staging postimage differs: {os.fsdecode(path)!r}")
            if verdict == "REMAINING CARRIED":
                print(f"    recheck staging after {carrier} lands; verify complete original scope separately")
            if verdict == "REMAINING MATCH":
                print("    verify complete original scope before closure; merge base can hide changes")
            worst = max(worst, {"REMAINING MATCH": 2, "REMAINING CARRIED": 2, "REVIEW NEEDED": 3}[verdict])
        return {0: 1, 2: 2, 3: 1}[worst]
    finally:
        for target in refs:
            git("update-ref", "-d", target, check=False)


def self_test():
    cwd = os.getcwd()
    env = {**os.environ, "GIT_AUTHOR_NAME": "test", "GIT_AUTHOR_EMAIL": "test@example.com",
           "GIT_COMMITTER_NAME": "test", "GIT_COMMITTER_EMAIL": "test@example.com"}

    def g(*args):
        return subprocess.run(["git", *args], check=True, capture_output=True,
                              env=env, text=True).stdout.strip()

    def write(name, data):
        with open(name, "wb") as f:
            f.write(data)

    def commit(label):
        g("add", "-A")
        g("commit", "--allow-empty", "-qm", label)
        return g("rev-parse", "HEAD")

    with tempfile.TemporaryDirectory() as d:
        os.chdir(d)
        try:
            g("init", "-q", "-b", "staging")
            g("config", "core.filemode", "true")
            write("a.txt", b"x\n")
            write("b.txt", b"b\n")
            root = commit("root")

            def branch(label, change):
                g("checkout", "--detach", "-q", root)
                change()
                return commit(label)

            remove = branch("delete", lambda: os.remove("a.txt"))
            exact_remove = branch("squash delete", lambda: os.remove("a.txt"))
            binary = branch("binary", lambda: write("binary.raw", b"\0bytes"))
            mode = branch("mode only", lambda: os.chmod("a.txt", 0o755))
            target = branch("exact added", lambda: write("a.txt", b"target\n"))
            exact_target = branch("squash added", lambda: write("a.txt", b"target\n"))
            substring = branch("substring", lambda: write("a.txt", b"longer-target-suffix\n"))
            same_file = branch("same-file edit", lambda: write("a.txt", b"target\nextra\n"))
            odd = branch("newline path", lambda: write("line\nbreak.txt", b"added\n"))

            def both_changes():
                write("a.txt", b"target\n")
                write("b.txt", b"changed\n")

            both = branch("two paths", both_changes)
            right = branch("second path", lambda: write("b.txt", b"changed\n"))
            g("checkout", "--detach", "-q", target)
            write("a.txt", b"x\n")
            reverted = commit("revert")

            g("checkout", "--detach", "-q", target)
            write("b.txt", b"later\n")
            partial_head = commit("PR second change")
            g("checkout", "--detach", "-q", target)
            write("a.txt", b"x\n")
            write("b.txt", b"later\n")
            partial_staging = commit("revert first PR change, independently add second")

            assert changed_paths(target, partial_head) == {b"b.txt"}
            assert changed_paths(partial_head, partial_staging) == {b"a.txt"}

            cases = [
                ("whole-file deletion not staged", remove, root, {}, "REVIEW NEEDED"),
                ("whole-file deletion staged", remove, exact_remove, {}, "REMAINING MATCH"),
                ("binary diff", binary, root, {}, "REVIEW NEEDED"),
                ("mode diff", mode, root, {}, "REVIEW NEEDED"),
                ("substring is no proof", target, substring, {}, "REVIEW NEEDED"),
                ("same-file follow-up needs review", target, same_file, {}, "REVIEW NEEDED"),
                ("newlines in a path", odd, root, {}, "REVIEW NEEDED"),
                ("exact squash", target, exact_target, {}, "REMAINING MATCH"),
                ("partial ancestor then reverted is only a remaining match", partial_head, partial_staging, {},
                 "REMAINING MATCH"),
                ("true ancestor then reverted", target, reverted, {}, "REVIEW NEEDED"),
                ("ancestor with empty current diff", target, target, {}, "REVIEW NEEDED"),
                ("single full carrier", both, root, {"#8": both}, "REMAINING CARRIED"),
                ("split carriers are no proof", both, root, {"#8": target, "#9": right},
                 "REVIEW NEEDED"),
            ]
            failures = []
            for name, head, stage, others, want in cases:
                got = classify(head, stage, others)[0]
                print(f"{'ok' if got == want else 'FAIL'}: {name} ({got})")
                if got != want:
                    failures.append(name)
            return bool(failures)
        finally:
            os.chdir(cwd)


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
