"""
Module:   sample (mutation)
Purpose:  Plant small faults in lines that reached staging lately, one at a
          time, run the tests related to each file, and list the faults no test
          noticed. Google shows such faults on the changed lines of a review;
          here a weekly job lists them in one issue.
Touches:  one source file at a time, always put back, and the local test
          database (TEST_DATABASE_URL). Refuses a file with uncommitted changes.
Does NOT: score the whole code, or repeat the money-and-permissions set:
          run.sh measures that one in full every month.
Related:  recurring-checks.yml (job mutation_sample), scripts/test_related.py,
          docs/research/mutation-testing.md «A weekly sample of new code».
History:  MEH-4467 (creation, Sapir 31/12/2026).

    python3 scripts/mutation/sample.py --since "8 days ago" --backend 15 --frontend 25

Exit: 0 every fault was noticed, 1 some were not, 2 there is no answer.
"""

from __future__ import annotations

import argparse
import datetime
import functools
import os
import random
import re
import signal
import subprocess
import sys
import time
import tomllib
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[2]
BACKEND, FRONTEND = "backend/app/", "frontend/"
SECONDS_PER_FAULT = 600
# The site's tests nearest to the file by import. `vitest related` loads the
# whole graph first: 7 GB and minutes for one file such as lib/errors.js.
SITE_TESTS = 60

SCRIPT_FILES = (".js", ".jsx", ".mjs", ".ts", ".tsx")
IMPORTED = re.compile(r"""(?:\bfrom|\bimport|\bimport\(|\bmock\()\s*["']([^"']+)["']""")

PYTHON = [
    (r" == ", " != "),
    (r" != ", " == "),
    (r" and ", " or "),
    (r" or ", " and "),
    (r" >= ", " > "),
    (r" <= ", " < "),
    (r" not in ", " in "),
    (r" is None", " is not None"),
    (r" is not None", " is None"),
    (r"\breturn True\b", "return False"),
    (r"\breturn False\b", "return True"),
]
SCRIPT = [
    (r" === ", " !== "),
    (r" !== ", " === "),
    (r" && ", " || "),
    (r" \|\| ", " && "),
    (r" >= ", " > "),
    (r" <= ", " < "),
    (r"\breturn true\b", "return false"),
    (r"\breturn false\b", "return true"),
]


class Fault(NamedTuple):
    file: str
    line: int  # from 1
    broken: str  # the whole line with the fault in it


class Answer(NamedTuple):
    result: str  # noticed | missed | no tests | no answer
    detail: str = ""


def _strings_and_comments_blanked(line: str, comment: str) -> str:
    """The same length, so a position found here holds in the real line."""
    quoted = r"\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`"
    line = re.sub(quoted, lambda m: "\0" * len(m[0]), line)
    return line.split(comment)[0]


def faults_in(file: str, source: str, lines: set[int]) -> list[Fault]:
    """One fault for every spot on these lines that can be broken in a small way."""
    python = file.endswith(".py")
    rows, found, in_text = source.splitlines(), [], False
    for number, row in enumerate(rows, 1):
        text = row.strip()
        if python and text.count('"""') == 1:
            in_text = not in_text
            continue
        after = rows[number].strip() if number < len(rows) else ""
        skip = in_text or text.startswith(("#", "//", "*", "/*", "import ", "from "))
        # A branch that only writes a log line changes nothing a test should hold.
        if (
            number not in lines
            or skip
            or "className" in row
            or after.startswith(("log", "console."))
        ):
            continue
        code = _strings_and_comments_blanked(row, "#" if python else "//")
        for pattern, new in PYTHON if python else SCRIPT:
            if m := re.search(pattern, code):
                found.append(
                    Fault(file, number, row[: m.start()] + new + row[m.end() :])
                )
    return found


def added_lines(diff: str) -> dict[str, set[int]]:
    """{file: line numbers} a `git diff -U0` adds."""
    added: dict[str, set[int]] = {}
    file = ""
    for row in diff.splitlines():
        if row.startswith("+++ "):
            file = row[6:].rstrip("\t") if row.startswith("+++ b/") else ""
        elif file and (m := re.match(r"@@ -\S+ \+(\d+)(?:,(\d+))? @@", row)):
            start, count = int(m[1]), int(m[2] or 1)
            added.setdefault(file, set()).update(range(start, start + count))
    return added


def _git(*args: str) -> str:
    out = subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, check=True
    )
    return out.stdout


def _measured_elsewhere() -> set[str]:
    config = tomllib.loads(
        (ROOT / "backend/pyproject.toml").read_text(encoding="utf-8")
    )
    return {f"backend/{f}" for f in config["tool"]["mutmut"]["only_mutate"]}


def _is_ours(file: str) -> bool:
    if file.startswith(BACKEND):
        return file.endswith(".py") and file not in _measured_elsewhere()
    part = file.removeprefix(FRONTEND).split("/")[0]
    return (
        file.startswith(FRONTEND)
        and part in {"app", "components", "hooks", "lib"}
        and "/generated/" not in file
        and bool(re.search(r"\.(js|jsx|ts|tsx)$", file))
    )


def pick(since: str, wanted: dict[str, int], seed: int) -> list[Fault]:
    """Faults in recent lines, one for each file, in a random order."""
    base = _git("log", "-1", "--format=%H", f"--before={since}").strip()
    if not base:
        print(f"no commit before «{since}»: fetch more history")
        sys.exit(2)
    diff = _git(
        "-c", "core.quotepath=off", "diff", "-U0", base, "HEAD", "--", BACKEND, FRONTEND
    )
    dice, chosen = random.Random(seed), []
    changed = {f: n for f, n in added_lines(diff).items() if _is_ours(f)}
    for side, count in wanted.items():
        files = sorted(f for f in changed if f.startswith(side))
        dice.shuffle(files)
        spots = (
            faults_in(f, (ROOT / f).read_text(encoding="utf-8"), changed[f])
            for f in files
        )
        chosen += [dice.choice(s) for s in spots if s][:count]
    return chosen


def _run(command: list[str], cwd: Path) -> tuple[int | None, str]:
    """(exit code, output); None when it ran out of time, its children stopped too."""
    p = subprocess.Popen(
        command,
        cwd=cwd,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    try:
        out = p.communicate(timeout=SECONDS_PER_FAULT)[0]
        return p.returncode, out
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL)
        return None, p.communicate()[0]


def _python_tests(file: str, deep: bool) -> list[str]:
    command = [
        sys.executable,
        "scripts/test_related.py",
        "--list",
        *(["--deep"] if deep else []),
        file,
    ]
    listed = subprocess.run(command, cwd=ROOT, capture_output=True, text=True).stdout
    return sorted(set(re.findall(r"tests/\S+?\.py", listed)))


@functools.cache
def _site_importers() -> dict[str, set[str]]:
    """file -> the site's files that import, or mock, it (paths under frontend/)."""
    site = ROOT / FRONTEND
    listed = _git("ls-files", "--", FRONTEND).splitlines()
    files = {f.removeprefix(FRONTEND) for f in listed}
    importers: dict[str, set[str]] = {}
    for file in files:
        if not file.endswith(SCRIPT_FILES) or file.startswith("e2e/"):
            continue
        for named in IMPORTED.findall((site / file).read_text(encoding="utf-8")):
            if named.startswith("@/"):
                path = named[2:]
            elif named.startswith("."):
                path = os.path.normpath(os.path.join(os.path.dirname(file), named))
            else:
                continue
            ends = ("", *SCRIPT_FILES, *(f"/index{end}" for end in SCRIPT_FILES))
            if found := next((path + end for end in ends if path + end in files), None):
                importers.setdefault(found, set()).add(file)
    return importers


def site_tests(file: str) -> list[str]:
    """The nearest tests to a file of the site: those that import it, then further."""
    seen, ring, tests = {file}, {file}, []
    while ring and len(tests) < SITE_TESTS:
        ring = {up for f in ring for up in _site_importers().get(f, ())} - seen
        seen |= ring
        tests += sorted(f for f in ring if re.search(r"\.test\.\w+$", f))
    return tests[:SITE_TESTS]


def read_pytest(code: int | None, out: str) -> Answer:
    last = re.findall(r"\d+ (?:failed|passed|error)[^\n]* in [^\n]*", out)
    if re.search(r"\b\d+ failed", last[-1] if last else ""):
        by = re.findall(r"^FAILED (\S+)", out, re.M)
        return Answer("noticed", " ".join([last[-1], *by[:3]]))
    return (
        Answer("missed", last[-1])
        if code == 0 and last
        else Answer("no answer", out[-300:])
    )


def read_vitest(code: int | None, out: str) -> Answer:
    plain = re.sub(r"\x1b\[[0-9;]*m", "", out)
    if "No test files found" in plain:
        return Answer("no tests")
    summary = re.search(r"^\s*(?:Tests|Test Files) .*(?:passed|failed).*$", plain, re.M)
    if not summary or code is None:
        return Answer("no answer", plain[-300:])
    return Answer("noticed" if code else "missed", summary[0].strip())


def ask_the_tests(file: str) -> Answer:
    """Do the tests of this file see it as it is on the disk now?"""
    if not file.startswith(BACKEND):
        relative = file.removeprefix(FRONTEND)
        tests = site_tests(relative)
        if not tests:
            return Answer("no tests")
        command = ["npx", "vitest", "run", "--bail", "1", *tests]
        return read_vitest(*_run(command, ROOT / "frontend"))
    direct = _python_tests(file, deep=False)
    answer = Answer("no tests")
    # The direct tests first; what they miss gets the whole import graph.
    for tests in (
        direct,
        lambda: sorted(set(_python_tests(file, deep=True)) - set(direct)),
    ):
        tests = tests() if callable(tests) else tests
        if not tests:
            continue
        python = str(ROOT / "backend/.venv/bin/python")
        flags = [
            "-x",
            "-q",
            "-n",
            "4",
            "-m",
            "not serial",
            "-p",
            "no:cacheprovider",
            "--timeout=90",
        ]
        latest = read_pytest(*_run([python, "-m", "pytest", *tests, *flags], ROOT))
        if latest.result != "missed":
            # «missed» by the direct tests stays the answer when the wide run gave none.
            return (
                latest
                if latest.result == "noticed" or answer.result == "no tests"
                else answer
            )
        answer = latest
    return answer


def try_fault(fault: Fault) -> Answer:
    path = ROOT / fault.file
    if _git("status", "--porcelain", "--", fault.file).strip():
        return Answer("no answer", "the file has uncommitted changes")
    before = path.read_bytes()
    rows = before.decode("utf-8").split("\n")
    rows[fault.line - 1] = fault.broken
    try:
        path.write_bytes("\n".join(rows).encode("utf-8"))
        return ask_the_tests(fault.file)
    finally:
        path.write_bytes(before)


def controls_hold(faults: list[Fault]) -> bool:
    """With nothing broken the tests must pass, or every «noticed» means nothing."""
    for side in (BACKEND, FRONTEND):
        for fault in faults:
            if not fault.file.startswith(side):
                continue
            answer = ask_the_tests(fault.file)
            if answer.result == "no tests":
                continue
            if answer.result == "missed":
                break
            print(
                f"CONTROL FAILED on the untouched {fault.file}: {answer.result} {answer.detail}"
            )
            return False
    return True


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--since", default="8 days ago")
    parser.add_argument("--backend", type=int, default=15, metavar="N")
    parser.add_argument("--frontend", type=int, default=25, metavar="N")
    parser.add_argument("--seed", type=int, default=datetime.date.today().toordinal())
    parser.add_argument(
        "--minutes", type=int, default=150, help="start no new fault after this"
    )
    args = parser.parse_args()
    # A stopped job still puts the file back: SystemExit runs the `finally`.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))

    faults = pick(
        args.since, {BACKEND: args.backend, FRONTEND: args.frontend}, args.seed
    )
    if not faults:
        print("No line that can be broken was added in this period.")
        return 0
    if not controls_hold(faults):
        return 2
    started, results = time.monotonic(), []
    for fault in faults:
        if time.monotonic() - started > args.minutes * 60:
            break
        answer = try_fault(fault)
        results.append(answer.result)
        print(
            f"{answer.result:9} {fault.file}:{fault.line}  {fault.broken.strip()[:140]}",
            flush=True,
        )
        if answer.result == "no answer":
            print(f"          {answer.detail}")
    count = {
        r: results.count(r) for r in ("noticed", "missed", "no tests", "no answer")
    }
    print(
        f"\nTOTAL | {len(results)} of {len(faults)} faults tried | "
        + " | ".join(f"{v} {k}" for k, v in count.items())
    )
    if count["missed"] or count["no tests"]:
        return 1
    return 2 if count["no answer"] or len(results) < len(faults) else 0


if __name__ == "__main__":
    sys.exit(main())
