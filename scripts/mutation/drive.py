"""Run mutmut's mutants without mutmut's forked runner (MEH-4448).

mutmut 3 runs each mutant in a child forked from one pytest process that has
already opened database connections and threads. Forking such a process can
deadlock (CPython issue 40379), and mutmut 3 has no per-mutant timeout, so one
stuck child stalls the whole run with no error. Measured 08/12/2026: three runs
stalled for tens of minutes on mutants that a plain pytest run kills in 1 s.

This driver keeps mutmut for what it does well (generating the mutants, the
test-to-function map in mutmut-stats.json, the trampoline that switches a
mutant on through MUTANT_UNDER_TEST, the .meta files that report.py reads) and
replaces only the runner: every mutant gets a fresh `python -m pytest`
subprocess (no fork of a warm process), with a timeout, and N workers run side
by side, each on its own database so the per-test TRUNCATE of one never wipes
another's rows.

Results go into mutmut's own .meta files after each mutant, so a run that is
stopped (a sandbox that restarts, a budget) resumes where it stopped.

Exit codes written, as report.py reads them: pytest's own (0 survived,
1 killed, 5 no test ran), 33 when the stats name no test for the function,
36 when the mutant ran past its timeout. A mutant that breaks the import of
tests/conftest.py (pytest exits 4, "ImportError while loading conftest") is
caught by every test it touches, so it is written as 1: killed. Any other 4
(a usage error, such as a test id that does not exist) stays 4, which
report.py counts as suspicious.

A dead database also makes pytest exit 1, so every mutant after it would read
as killed and the report would be clean. After the last mutant the driver runs
one test with no mutant on, on each worker's database; if one fails, the exit
is 2 and the run is void.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

NO_TESTS = 33
TIMED_OUT = 36
KILLED = 1
USAGE_ERROR = 4
CONFTEST_BROKEN = b"ImportError while loading conftest"


def worker_urls(base: str, n: int) -> list[str]:
    """One database per worker: <base>_w0 … <base>_w{n-1}, created if missing."""
    from sqlalchemy import create_engine, text  # backend dependency

    head, _, name = base.rpartition("/")
    urls = [f"{head}/{name}_w{i}" for i in range(n)]
    admin = create_engine(f"{head}/postgres", isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        have = {r[0] for r in conn.execute(text("SELECT datname FROM pg_database"))}
        for u in urls:
            db = u.rpartition("/")[2]
            if db not in have:
                conn.execute(text(f'CREATE DATABASE "{db}"'))
    admin.dispose()
    return urls


def pending(
    mutants: Path, only: set[str] | None
) -> tuple[dict[Path, dict], list[tuple[Path, str]]]:
    metas: dict[Path, dict] = {}
    todo: list[tuple[Path, str]] = []
    for meta in sorted(mutants.rglob("*.py.meta")):
        data = json.loads(meta.read_text(encoding="utf-8"))
        codes = data.get("exit_code_by_key", {})
        if not codes:
            continue
        metas[meta] = data
        todo += [
            (meta, k)
            for k, c in codes.items()
            if c is None and (only is None or k in only)
        ]
    return metas, todo


def control_fails(
    python: str,
    mutants: Path,
    root: Path,
    tests_by_fn: dict[str, list[str]],
    urls: list[str],
) -> list[str]:
    """The databases on which a test fails with no mutant switched on."""
    tests = min(
        ((len(t), fn, t) for fn, t in tests_by_fn.items() if t), default=(0, "", [])
    )[2]
    bad = []
    for url in urls:
        env = dict(
            os.environ,
            MUTANT_UNDER_TEST="",
            TEST_DATABASE_URL=url,
            PYTHONPATH=f"{mutants}{os.pathsep}{root}",
        )
        cmd = [python, "-m", "pytest", "-x", "-q", "-p", "no:cacheprovider", *tests]
        try:
            ok = (
                bool(tests)
                and not subprocess.run(
                    cmd,
                    cwd=mutants,
                    env=env,
                    timeout=600,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.STDOUT,
                ).returncode
            )
        except subprocess.TimeoutExpired:
            ok = False
        if not ok:
            bad.append(url.rpartition("/")[2])
    return bad


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--backend", type=Path, required=True)
    ap.add_argument(
        "--db",
        required=True,
        help="base test database URL; worker i gets <db>_w<i>",
    )
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--timeout", type=int, default=600, help="seconds per mutant")
    ap.add_argument(
        "--budget",
        type=float,
        default=0,
        help="stop starting new mutants after N seconds (0 = no limit)",
    )
    ap.add_argument(
        "--only",
        type=Path,
        help="file of mutant keys to run (default: every unchecked one)",
    )
    a = ap.parse_args(argv)

    mutants = a.backend / "mutants"
    stats = json.loads((mutants / "mutmut-stats.json").read_text(encoding="utf-8"))
    tests_by_fn: dict[str, list[str]] = stats["tests_by_mangled_function_name"]
    only = set(a.only.read_text().split()) if a.only else None
    metas, todo = pending(mutants, only)
    urls = worker_urls(a.db, a.workers)
    free = list(range(a.workers))
    lock = threading.Lock()
    start = time.monotonic()
    python = sys.executable
    root = a.backend.parent

    def run(key: str) -> int | None:
        if a.budget and time.monotonic() - start > a.budget:
            return None
        tests = tests_by_fn.get(key.rsplit("__mutmut_", 1)[0], [])
        if not tests:
            return NO_TESTS
        with lock:
            slot = free.pop()
        try:
            env = dict(
                os.environ,
                MUTANT_UNDER_TEST=key,
                TEST_DATABASE_URL=urls[slot],
                PYTHONPATH=f"{mutants}{os.pathsep}{root}",
            )
            cmd = [python, "-m", "pytest", "-x", "-q", "-p", "no:cacheprovider", *tests]
            try:
                r = subprocess.run(
                    cmd,
                    cwd=mutants,
                    env=env,
                    timeout=a.timeout,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                )
            except subprocess.TimeoutExpired:
                return TIMED_OUT
            if r.returncode == USAGE_ERROR and CONFTEST_BROKEN in r.stdout:
                return KILLED
            return r.returncode
        finally:
            with lock:
                free.append(slot)

    ran = 0
    with ThreadPoolExecutor(a.workers) as ex:
        futures = {ex.submit(run, key): (meta, key) for meta, key in todo}
        for f in as_completed(futures):
            meta, key = futures[f]
            code = f.result()
            if code is None:
                continue
            metas[meta]["exit_code_by_key"][key] = code
            meta.write_text(json.dumps(metas[meta]), encoding="utf-8")
            ran += 1
    left = len(pending(mutants, only)[1])
    print(f"mutation drive: ran {ran}, left {left}")
    if ran and (bad := control_fails(python, mutants, root, tests_by_fn, urls)):
        print(
            f"mutation drive: VOID, tests fail with no mutant on ({', '.join(bad)}). "
            "The kills above may be the environment; start again without --resume."
        )
        return 2
    return 0 if left == 0 else 3


if __name__ == "__main__":
    sys.exit(main())
