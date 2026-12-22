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

PROVEN      the tests pass with the fix, at least one fails without it, and
            all pass again once the fix is back (so it was not a flaky test)
NOT PROVEN  the tests pass without the fix too: they do not hold it
UNMEASURED  nothing to run, only e2e specs, the tests do not pass to begin
            with, a suite did not load, or every failure is only a function
            the fix added; never read this as a pass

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


# A test of a function the fix itself added fails without it whatever the
# function does, so such a failure says nothing about the bug.
MISSING = re.compile(
    r"__vite_ssr_\w+\.\w+\) is not a function|Element type is invalid|cannot import name|module '[\w.]+' has no attribute"
)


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
    """Each side is (passed, [(failed test, its error)], loaded). Returns (word, reason)."""
    passed, failed, loaded = with_fix
    if not loaded or failed or not passed:
        return "UNMEASURED", "the tests do not pass with the fix in place"
    _, failed, loaded = without_fix
    real = [name for name, error in failed if not MISSING.search(error)]
    if real:
        return "PROVEN", f"{len(real)} test(s) fail without the fix: {real[0]}"
    if failed:
        return "UNMEASURED", "the tests fail only because a function the fix added is missing"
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
        bad = [(r["fullName"], " ".join(r["failureMessages"] or [])) for r in results if r["status"] == "failed"]
        failed += bad
        passed += sum(r["status"] == "passed" for r in results)
        loaded &= suite["status"] != "failed" or bool(bad)
    return passed, failed, loaded and bool(passed or failed)


def run_pytest(tree, files):
    if not files:
        return 0, [], True
    cmd = [sys.executable, "-m", "pytest", "-q", "-rfE", "-p", "no:cacheprovider", "--tb=line", *files]
    r = run(cmd, tree)
    failed = re.findall(r"^FAILED (\S+)(.*)", r.stdout, re.M)
    count = re.search(r"(\d+) passed", r.stdout)
    broken = re.search(r"^ERROR ", r.stdout, re.M)
    # No test ran at all (pytest missing, everything skipped) is not a result.
    passed = int(count[1]) if count else 0
    return passed, failed, r.returncode in (0, 1) and not broken and bool(passed or failed)


def measure(root, base, head):
    back, vitest, pytest = split_changes(git(root, "-c", "core.quotepath=false", "diff", "--no-renames", "--name-status", base, head))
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

        def tests():
            return merge(run_vitest(tree, vitest), run_pytest(tree, pytest))

        with_fix = tests()
        git(tree, "checkout", "--quiet", base, "--", *back)
        word, reason = verdict(with_fix, tests())
        if word == "PROVEN":
            git(tree, "checkout", "--quiet", "--force", "--detach", head)
            _, failed, loaded = tests()
            if failed or not loaded:
                return "UNMEASURED", "a test failed with the fix back in place too, so it is flaky"
        return word, reason
    finally:
        run(["git", "worktree", "remove", "--force", str(tree)], root)
        shutil.rmtree(tmp, ignore_errors=True)


def self_test():
    ok = (5, [], True)
    cases = [
        ("a test fails without the fix", verdict(ok, (4, [("t", "expected 1 to be 2")], True))[0], "PROVEN"),
        (
            "only a function the fix added is missing (vitest)",
            verdict(ok, (4, [("t", "TypeError: (0 , __vite_ssr_import_1__.dayTile) is not a function")], True))[0],
            "UNMEASURED",
        ),
        (
            "only a function the fix added is missing (pytest)",
            verdict(ok, (4, [("t", " - AttributeError: module 'app.m' has no attribute 'g'")], True))[0],
            "UNMEASURED",
        ),
        ("nothing fails without the fix", verdict(ok, ok)[0], "NOT PROVEN"),
        ("already red with the fix", verdict((4, [("t", "x")], True), (3, [("t", "x")], True))[0], "UNMEASURED"),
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
