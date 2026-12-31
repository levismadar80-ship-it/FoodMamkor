#!/usr/bin/env python3
"""Module:   real_clock_tests.py
Purpose:  Find test files that read the real clock and do not freeze it, and
          compare them with real-clock-test-baseline.txt.
Touches:  reads tests/ and frontend/__tests__/; --update-baseline rewrites the list.
Does NOT: judge a whole file line by line. One real freeze excuses the file, and
          a file on the list may gain reads. It does not flag israel_today() or
          israel_days_ago(): testing-specs.md tells tests to seed from them. A
          line added to the list by hand shows only in the PR's diff.
Related:  scripts/checks/real-clock-test-guard.sh (the caller).
History:  MEH-4467, 31/12/2026. The guard of 19/12 (#6909) looked for the server
          tests in backend/tests, a folder that never existed, and its OK line
          gave one total, so nobody saw that it had read none of them.

Usage:  real_clock_tests.py [--root <dir>] [--update-baseline | --self-test]
        --update-baseline only removes lines. A new file is fixed, or excused in
        the file itself; it is not added here.
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
BASELINE = "scripts/checks/real-clock-test-baseline.txt"
NAME = "real-clock-test-guard"

PY_READ = re.compile(
    r"datetime\.now\(|datetime\.utcnow\(|\butc_now\(\)|date\.today\(|\btime\.time\("
)
# The name that is replaced must be a clock. A bare «now» anywhere in the call
# used to do, so `setattr(indexnow, ...)` and a timedelta counted as a freeze.
CLOCK = r"_?(?:utc_?now|israel_now|\w*today|now|datetime|date|time|monotonic)"
PY_FREEZE = re.compile(
    r"freezegun|freeze_time|time_machine"
    rf"|\bsetattr\(\s*(?:[\w.]+\s*,\s*[\"']|[\"'][\w.]+\.){CLOCK}[\"']"
    rf"|\bpatch\(\s*[\"'][\w.]+\.{CLOCK}[\"']"
    rf"|\bpatch\.object\(\s*[\w.]+\s*,\s*[\"']{CLOCK}[\"']"
)
JS_READ = re.compile(r"Date\.now\(|new Date\(\)")
JS_FREEZE = re.compile(
    r'useFakeTimers|setSystemTime|spyOn\(Date|spyOn\(globalThis, "Date"'
)
OK = re.compile(r"guard-ok:\s*\S")

# label, folder, suffixes, look below the folder, read, freeze, how to fix
HALVES = (
    (
        "server",
        "tests",
        (".py",),
        True,
        PY_READ,
        PY_FREEZE,
        "Freeze it (monkeypatch utc_now / israel_today in the module under test), "
        + "or seed from israel_today() / israel_days_ago(N)",
    ),
    (
        "screen",
        "frontend/__tests__",
        (".js", ".jsx", ".ts", ".tsx"),
        False,
        JS_READ,
        JS_FREEZE,
        "Freeze it (vi.useFakeTimers + vi.setSystemTime)",
    ),
)


def first_read(text: str, read: re.Pattern, freeze: re.Pattern) -> int:
    """The line of the first unexcused clock read, 0 when there is none."""
    if not read.search(text) or freeze.search(text):
        return 0
    lines = text.splitlines()
    for i, line in enumerate(lines):
        # guard-ok belongs to the line it sits on or next to (README): many test
        # files carry one about a made-up password.
        if read.search(line) and not any(
            OK.search(near) for near in lines[max(0, i - 1) : i + 2]
        ):
            return i + 1
    return 0


def scan(root: Path) -> tuple[dict[str, tuple[int, str]], dict[str, int]]:
    """Offending files (path -> line, fix) and how many files each half looked at."""
    found: dict[str, tuple[int, str]] = {}
    seen: dict[str, int] = {}
    for label, folder, suffixes, deep, read, freeze, fix in HALVES:
        paths = (root / folder).glob("**/*" if deep else "*")
        files = [p for p in paths if p.suffix in suffixes and p.is_file()]
        seen[label] = len(files)
        for path in files:
            line = first_read(path.read_text(encoding="utf-8"), read, freeze)
            if line:
                found[path.relative_to(root).as_posix()] = (line, fix)
    return found, seen


def check(root: Path, update: bool) -> int:
    found, seen = scan(root)
    # Before anything else, the rewrite included: an empty scan is a broken guard.
    empty = [h for h in HALVES if not seen[h[0]]]
    for label, folder, *_ in empty:
        print(f"{folder}:1: no {label} test files found here, so none was checked")
    if empty:
        print(f"{NAME}: FAIL: a folder with no tests in it. Did the tests move?")
        return 1
    path = root / BASELINE
    if not path.is_file():
        print(f"{NAME}: FAIL: {BASELINE} is missing")
        return 1
    listed = {ln for ln in path.read_text(encoding="utf-8").splitlines() if ln}
    if update:
        kept = sorted(listed & found.keys())
        path.write_text("".join(f"{ln}\n" for ln in kept), encoding="utf-8")
        print(f"{NAME}: {len(listed) - len(kept)} line(s) removed, {len(kept)} left")
        listed = set(kept)
    new, stale = sorted(found.keys() - listed), sorted(listed - found.keys())
    for name in new:
        line, fix = found[name]
        print(
            f"{name}:{line}: reads the real clock without freezing it. {fix}, or put "
            "'guard-ok: <reason>' on that line or the one next to it."
        )
    for name in stale:
        print(f"{BASELINE}:1: no longer reads the real clock, or is gone: {name}")
    if new or stale:
        print(
            f"{NAME}: FAIL: {len(new)} new file(s) that depend on the time of day, "
            f"{len(stale)} stale line(s) (--update-baseline removes those)"
        )
        return 1
    parts = [
        f"{seen[label]} {label} test files checked, "
        f"{sum(f.startswith(folder + '/') for f in listed)} on the list"
        for label, folder, *_ in HALVES
    ]
    print(f"{NAME}: OK: " + "; ".join(parts))
    return 0


READS = "from datetime import datetime\nNOW = datetime.now()\n"
FREEZES = 'def test_a(monkeypatch):\n    monkeypatch.setattr(\n        mod, "utc_now", lambda: 1\n    )\n'
NOT_A_FREEZE = (
    'def test_a(monkeypatch):\n    monkeypatch.setattr(indexnow, "send", 1)\n'
)
JS_READS = "const now = Date.now();\n"


def self_test() -> int:
    good = {
        "tests/test_old.py": READS,
        "frontend/__tests__/Old.test.jsx": JS_READS,
        BASELINE: "frontend/__tests__/Old.test.jsx\ntests/test_old.py\n",
    }
    new = "tests/test_new.py"
    no_server = {k: v for k, v in good.items() if not k.startswith("tests/")}
    no_screen = {k: v for k, v in good.items() if not k.endswith(".jsx")}
    # name, files, exit code, text the output must hold
    cases = [
        ("clean", good, 0, "1 server test files checked, 1 on the list"),
        (
            "server tests only in backend/tests",
            {**no_server, "backend/tests/test_old.py": READS},
            1,
            "tests:1: no server test files",
        ),
        ("no screen tests", no_screen, 1, "no screen test files"),
        ("new server file", {**good, new: READS}, 1, f"{new}:2:"),
        ("below a folder", {**good, "tests/a/test_b.py": READS}, 1, "tests/a/test_b"),
        (
            "new screen file",
            {**good, "frontend/__tests__/New.test.js": JS_READS},
            1,
            "New.test.js:1:",
        ),
        ("frozen, over three lines", {**good, new: READS + FREEZES}, 0, "OK"),
        ("a freeze of something else", {**good, new: READS + NOT_A_FREEZE}, 1, new),
        ("excused", {**good, new: "# guard-ok: a log stamp\n" + READS[30:]}, 0, "OK"),
        (
            "guard-ok about a password",
            {**good, new: 'P = "x"  # guard-ok: fake password\n\n\n' + READS},
            1,
            new,
        ),
        ("stale line", {**good, "tests/test_old.py": "X = 1\n"}, 1, "no longer reads"),
    ]
    bad = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, (name, files, code, text) in enumerate(cases):
            root = Path(tmp) / str(i)
            write(root, files)
            res = run(root)
            if res.returncode != code or text not in res.stdout:
                bad.append(
                    f"{name}: exit {res.returncode}, wanted {code}: {res.stdout}"
                )
        # Rewriting the list must not let a new file in, or empty it when blind.
        root = Path(tmp) / "update"
        write(root, {**good, new: READS, "tests/test_old.py": "X = 1\n"})
        res = run(root, "--update-baseline")
        left = (root / BASELINE).read_text(encoding="utf-8")
        if res.returncode != 1 or left != "frontend/__tests__/Old.test.jsx\n":
            bad.append(f"--update-baseline: exit {res.returncode}, left {left!r}")
        root = Path(tmp) / "blind"
        write(root, no_server)
        run(root, "--update-baseline")
        if (root / BASELINE).read_text(encoding="utf-8") != good[BASELINE]:
            bad.append("--update-baseline changed the list after an empty scan")
    # The real tree: conftest.py seeds rows from the clock and is a server file.
    if not scan(REPO)[1]["server"] or not (REPO / "tests/conftest.py").is_file():
        bad.append("the real tests/ folder was not read")
    for line in bad:
        print(f"{NAME} self-test: {line}")
    return 1 if bad else 0


def write(root: Path, files: dict[str, str]) -> None:
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text, encoding="utf-8")


def run(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    cmd = [sys.executable, __file__, "--root", str(root), *args]
    return subprocess.run(cmd, capture_output=True, text=True, check=False)


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    root = Path(argv[argv.index("--root") + 1]) if "--root" in argv else REPO
    return check(root, "--update-baseline" in argv)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
