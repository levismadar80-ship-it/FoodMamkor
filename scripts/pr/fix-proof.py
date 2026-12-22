#!/usr/bin/env python3
"""fix-proof.py: does this fix's own test fail when the fix is taken out?

Usage:
    python scripts/pr/fix-proof.py                 # this branch against origin/staging
    python scripts/pr/fix-proof.py --commit <sha>  # one merged commit against its parent
    python scripts/pr/fix-proof.py --self-test

Why (Sapir 23/12/2026): "how do I know you fixed the root and did not put a
plaster on it?". A green test proves nothing about a fix until it has been seen
red without the fix. This does that by machine and prints one line for the PR
body; scripts/checks/fix-proof-guard.sh asks for it on every bug-fix PR
(.claude/rules/code-change.md, rule 50).

How: in a throw-away git worktree (your checkout is not touched) it runs the
test files the change added or edited twice: once as they are, once with every
MODIFIED or DELETED product file put back to its version before the change.
A product file the change ADDED stays, so a test does not fail only because an
import is missing. Backend tests need Postgres (TEST_DATABASE_URL, as pytest does).

PROVEN      the tests pass with the fix and at least one fails without it
NOT PROVEN  the tests pass without the fix too: they do not hold it
UNMEASURED  nothing to run, only e2e specs, the tests do not pass to begin
            with, or a suite did not load; never read this as a pass

What it cannot say: that the cause named is the right one, or that every part
of a large PR is held. Read the names of the tests it prints.
Exit: 0 PROVEN, 1 NOT PROVEN, 2 UNMEASURED, 3 usage or git error.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

PRODUCT = re.compile(r"^(frontend/(app|components|lib|hooks|messages)|backend/app)/")
TEST = re.compile(r"(__tests__|(^|/)tests/|\.spec\.|\.test\.|(^|/)e2e/)")
VITEST = re.compile(r"^frontend/.*\.test\.[jt]sx?$")
PYTEST = re.compile(r"^tests/(.*/)?test_\w+\.py$")


def split_changes(name_status):
    """(product files to put back, vitest files, pytest files) from --name-status text."""
    back, vitest, pytest = [], [], []
    for line in name_status.splitlines():
        if not line.strip():
            continue
        status, path = line.split("\t")[:2]
        if TEST.search(path):
            if status != "D" and VITEST.match(path):
                vitest.append(path)
            elif status != "D" and PYTEST.match(path):
                pytest.append(path)
        elif PRODUCT.match(path) and status != "A":
            back.append(path)
    return back, vitest, pytest


def verdict(with_fix, without_fix):
    """Each side is (passed, failed test names, loaded). Returns (word, reason)."""
    passed, failed, loaded = with_fix
    if not loaded or failed or not passed:
        return "UNMEASURED", "the tests do not pass with the fix in place"
    _, failed, loaded = without_fix
    if failed:
        return "PROVEN", f"{len(failed)} test(s) fail without the fix: {failed[0]}"
    if not loaded:
        return "UNMEASURED", "a test file did not load without the fix, which proves nothing"
    return "NOT PROVEN", "the tests pass without the fix too"


def merge(a, b):
    return a[0] + b[0], a[1] + b[1], a[2] and b[2]


def run(args, cwd, **kw):
    return subprocess.run(args, cwd=cwd, capture_output=True, text=True, errors="replace", **kw)


def git(root, *args):
    r = run(["git", *args], root)
    if r.returncode:
        print(r.stderr.strip()[:400], file=sys.stderr)
        raise SystemExit(3)
    return r.stdout


def run_vitest(tree, files):
    if not files:
        return 0, [], True
    out = tree / "fix-proof-vitest.json"
    out.write_text("")
    rel = [f.removeprefix("frontend/") for f in files]
    run(["npx", "vitest", "run", "--reporter=json", f"--outputFile={out}", *rel], tree / "frontend")
    try:
        data = json.loads(out.read_text())
    except ValueError:
        return 0, [], False
    failed, passed, loaded = [], 0, True
    for suite in data["testResults"]:
        results = suite["assertionResults"]
        bad = [r["fullName"] for r in results if r["status"] == "failed"]
        failed += bad
        passed += sum(r["status"] == "passed" for r in results)
        loaded &= suite["status"] != "failed" or bool(bad)
    return passed, failed, loaded


def run_pytest(tree, files):
    if not files:
        return 0, [], True
    cmd = [sys.executable, "-m", "pytest", "-q", "-rfE", "-p", "no:cacheprovider", "--tb=no", *files]
    r = run(cmd, tree)
    failed = re.findall(r"^FAILED (\S+)", r.stdout, re.M)
    count = re.search(r"(\d+) passed", r.stdout)
    broken = re.search(r"^ERROR ", r.stdout, re.M)
    return int(count[1]) if count else 0, failed, r.returncode in (0, 1) and not broken


def measure(root, base, head):
    back, vitest, pytest = split_changes(git(root, "diff", "--no-renames", "--name-status", base, head))
    if not back:
        return "UNMEASURED", "no existing product file changed"
    if not vitest and not pytest:
        return "UNMEASURED", "no unit test changed with it (an e2e spec is run by hand with the fix reverted)"
    tmp = Path(tempfile.mkdtemp(prefix="fix-proof-"))
    tree = tmp / "tree"
    try:
        git(root, "worktree", "add", "--quiet", "--detach", str(tree), head)
        if vitest:
            modules = root / "frontend/node_modules"
            if not modules.is_dir():
                return "UNMEASURED", "frontend/node_modules is missing: run npm ci in frontend/ first"
            (tree / "frontend/node_modules").symlink_to(modules)
            run(["node", "scripts/postinstall.mjs"], tree / "frontend")
        with_fix = merge(run_vitest(tree, vitest), run_pytest(tree, pytest))
        git(tree, "checkout", "--quiet", base, "--", *back)
        return verdict(with_fix, merge(run_vitest(tree, vitest), run_pytest(tree, pytest)))
    finally:
        run(["git", "worktree", "remove", "--force", str(tree)], root)
        shutil.rmtree(tmp, ignore_errors=True)


def self_test():
    ok = (5, [], True)
    cases = [
        ("a test fails without the fix", verdict(ok, (4, ["t"], True))[0], "PROVEN"),
        ("nothing fails without the fix", verdict(ok, ok)[0], "NOT PROVEN"),
        ("already red with the fix", verdict((4, ["t"], True), (3, ["t"], True))[0], "UNMEASURED"),
        ("no test ran", verdict((0, [], True), (0, [], True))[0], "UNMEASURED"),
        ("suite does not load without the fix", verdict(ok, (0, [], False))[0], "UNMEASURED"),
        (
            "added product file stays, modified and deleted go back",
            split_changes("A\tbackend/app/a.py\nM\tbackend/app/b.py\nD\tfrontend/lib/c.js\nM\ttests/test_b.py\n"
                          "M\tfrontend/__tests__/c.test.js\nM\tfrontend/e2e/flows/1.spec.ts\nD\ttests/test_x.py\nM\tdocs/x.md"),
            (["backend/app/b.py", "frontend/lib/c.js"], ["frontend/__tests__/c.test.js"], ["tests/test_b.py"]),
        ),
    ]
    bad = [name for name, got, want in cases if got != want]
    for name, got, want in cases:
        print(f"  [{'ok' if got == want else 'XX'}] {name} -> {got if got == want else f'{got}, expected {want}'}")
    return 1 if bad else 0


def main(argv):
    if argv == ["--self-test"]:
        return self_test()
    root = Path(run(["git", "rev-parse", "--show-toplevel"], os.getcwd()).stdout.strip() or ".")
    if len(argv) == 2 and argv[0] == "--commit":
        head = git(root, "rev-parse", "--verify", f"{argv[1]}^{{commit}}").strip()
        base = git(root, "rev-parse", "--verify", f"{head}^").strip()
    elif not argv:
        head = git(root, "rev-parse", "HEAD").strip()
        base = git(root, "merge-base", "origin/staging", head).strip()
        if git(root, "status", "--porcelain", "--untracked-files=no").strip():
            print("note: uncommitted changes are not measured, commit first", file=sys.stderr)
    else:
        print(__doc__, file=sys.stderr)
        return 3
    word, reason = measure(root, base, head)
    print(f"Fix proof: {word} at {head[:9]} - {reason}")
    return {"PROVEN": 0, "NOT PROVEN": 1}.get(word, 2)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
