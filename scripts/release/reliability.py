#!/usr/bin/env python3
"""Error budget and before/after check of a release (MEH-4448, docs/SLO.md).

  python scripts/release/reliability.py queries [--new <sha> --old <sha>]
      The Sentry searches to run by hand, through the Sentry connector.
      release_check.py asks the before/after ones every hour from GitHub.

  python scripts/release/reliability.py after \\
      --before REQUESTS,ERRORS,SLOW --after REQUESTS,ERRORS,SLOW
      Compares the release with the one before it. Prints the rule that decided:
      KEEP (exit 0), WATCH (3), ROLL BACK (1), NOT ENOUGH DATA (4).
      Exit 2 is a wrong argument, a release that matched no requests included.

  python scripts/release/reliability.py budget --last28 REQUESTS,ERRORS,SLOW
      How much of the four-week budget is spent: OK (0), LOW (3), SPENT (1).

  python scripts/release/reliability.py vitals --last28 LCPS,LCP,CLSS,CLS,INPS,INP
      Speed in the visitor's own browser over four weeks, against Google's
      «good» limits: MET (0), MISSED (3), NOT ENOUGH DATA (4). Each number comes
      after how many times it was read: not every browser reports every one.

  python scripts/release/reliability.py --self-test

Why a script: the numbers are read by whoever releases, and «looks fine» is not
a rule. The limits below are the only place they live; docs/SLO.md explains them.
Counts are Sentry's weighted counts: production samples 1 request in 10, so 50
here is about 5 requests that were really recorded.
"""

from __future__ import annotations

import argparse
import sys
from typing import NamedTuple

MAX_ERROR_RATE = 0.005  # target: 99.5% of visitor requests do not fail (5xx)
MAX_SLOW_RATE = 0.01  # target: 99% of visitor requests answer within 2 s
LOW_AT = 0.75  # share of the budget spent at which reliability work goes first

MIN_REQUESTS = 500  # fewer after a release and one request swings the rates
ROLLBACK_ERROR_RATE = 0.02
ROLLBACK_SLOW_RATE = 0.05
ROLLBACK_MIN = 50  # failures or slow answers; below it the rate is a few samples
WATCH_MIN = 30  # errors or slow answers below this are single samples
TIMES_WORSE = 3  # a release is blamed only for what it made this much worse

# Google's «good» limits for three quarters of visits (Core Web Vitals).
MAX_LCP_MS = 2500  # the main content is on the screen
MAX_CLS = 0.1  # how much the page jumps while it loads
MAX_INP_MS = 200  # a tap shows something
MIN_READINGS = 200  # of each number; Sentry's estimate, about 20 recorded

VISITOR = "environment:production !browser.name:HeadlessChrome !transaction:*admin*"

BASE = (
    "is_transaction:true environment:production project:mehamakor-backend span.op:http.server "
    "!transaction:*mcp* !transaction:*health* !transaction:*admin*"
)
FIELDS = '["count()", "count_if(http.status_code,greaterOrEquals,500)", "count_if(span.duration,greater,2000)"]'
EXIT = {"KEEP": 0, "OK": 0, "ROLL BACK": 1, "SPENT": 1, "NOT ENOUGH DATA": 4, "WATCH": 3, "LOW": 3, "MET": 0, "MISSED": 3}


class Counts(NamedTuple):
    requests: int
    errors: int
    slow: int

    @property
    def error_rate(self) -> float:
        return self.errors / self.requests

    @property
    def slow_rate(self) -> float:
        return self.slow / self.requests


def parse(text: str) -> Counts:
    """`5190,0,null` -> Counts. Sentry prints null for a count_if that matched nothing."""
    parts = [p.strip() for p in text.split(",")]
    if len(parts) != 3:
        raise argparse.ArgumentTypeError("expected REQUESTS,ERRORS,SLOW")
    if parts[0] == "null":
        raise argparse.ArgumentTypeError("REQUESTS is null: the search matched nothing, check the release and dates")
    try:
        c = Counts(*(0 if p == "null" else int(p) for p in parts))
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"not whole numbers: {text}") from exc
    if c.requests <= 0 or min(c) < 0 or max(c.errors, c.slow) > c.requests:
        raise argparse.ArgumentTypeError(f"impossible counts: {text}")
    return c


VITALS_ORDER = "LCPS,LCP,CLSS,CLS,INPS,INP"


class Vitals(NamedTuple):
    lcps: int
    lcp: float
    clss: int
    cls: float
    inps: int
    inp: float


def parse_vitals(text: str) -> Vitals:
    """`2470,1806,2230,0.013,1310,120` -> Vitals. A number read 0 times may be null; any other null is an error."""
    parts = [p.strip() for p in text.split(",")]
    if len(parts) != 6:
        raise argparse.ArgumentTypeError(f"expected {VITALS_ORDER}")
    for i in (0, 2, 4):
        if parts[i] in ("0", "null") and parts[i + 1] == "null":
            parts[i] = parts[i + 1] = "0"
    try:
        v = Vitals(int(parts[0]), float(parts[1]), int(parts[2]), float(parts[3]), int(parts[4]), float(parts[5]))
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"not numbers: {text}") from exc
    if not all(0 <= n < float("inf") for n in v):
        raise argparse.ArgumentTypeError(f"impossible values: {text}")
    if not (v.lcps or v.clss or v.inps):
        raise argparse.ArgumentTypeError(f"the searches matched nothing: {text}")
    if v.cls > 10:  # CLS is a small fraction; a value like 1943 means swapped columns
        raise argparse.ArgumentTypeError(f"CLS {v.cls} is impossible, check the order: {VITALS_ORDER}")
    if (v.lcps and v.lcp < 50) or (v.inps and v.inp < 1):  # no page paints in under 50 ms: these are seconds
        raise argparse.ArgumentTypeError(f"LCP and INP are in milliseconds: {text}")
    return v


def vitals(v: Vitals) -> tuple[str, str]:
    rows = (
        ("main content", v.lcps, v.lcp, MAX_LCP_MS, f"{v.lcp / 1000:.1f} s"),
        ("jumps", v.clss, v.cls, MAX_CLS, f"{v.cls:.3f}"),
        ("tap response", v.inps, v.inp, MAX_INP_MS, f"{v.inp:.0f} ms"),
    )
    seen = ", ".join(f"{name} {shown if n else 'not read'} ({n} readings)" for name, n, _, _, shown in rows)
    missed = [name for name, n, now, limit, _ in rows if n >= MIN_READINGS and now > limit]
    if missed:
        return "MISSED", f"{', '.join(missed)} over the limit. {seen}. The next speed task is this one"
    few = [name for name, n, *_ in rows if n < MIN_READINGS]
    if few:
        return "NOT ENOUGH DATA", f"{', '.join(few)}: under {MIN_READINGS} readings, so not judged. {seen}"
    return "MET", seen


def after_release(before: Counts, after: Counts) -> tuple[str, str]:
    seen = (f"errors {before.error_rate:.2%} -> {after.error_rate:.2%}, "
            f"over 2 s {before.slow_rate:.2%} -> {after.slow_rate:.2%}")
    checks = (
        ("errors", before.error_rate, after.error_rate, after.errors, ROLLBACK_ERROR_RATE, MAX_ERROR_RATE),
        ("slow answers", before.slow_rate, after.slow_rate, after.slow, ROLLBACK_SLOW_RATE, MAX_SLOW_RATE),
    )
    # Before the traffic floor: 50 failures out of 300 requests is already a verdict.
    for name, was, now, n, limit, _ in checks:
        if now >= limit and n >= ROLLBACK_MIN and now >= TIMES_WORSE * was:
            return "ROLL BACK", f"{name} at {now:.2%} (limit {limit:.0%}), {TIMES_WORSE}+ times the release before. {seen}"
    if after.requests < MIN_REQUESTS:
        return "NOT ENOUGH DATA", f"{after.requests} requests since the release, {MIN_REQUESTS} needed. {seen}"
    for name, was, now, n, limit, target in checks:
        if now >= limit:
            why = (f"only {n} recorded, {ROLLBACK_MIN} needed for a verdict" if n < ROLLBACK_MIN
                   else f"less than {TIMES_WORSE} times the release before, so going back would not fix it")
            return "WATCH", f"{name} at {now:.2%}: {why}. {seen}"
        if now > target and n >= WATCH_MIN and now > was:
            return "WATCH", f"{name} above the target and worse than before; check again in an hour. {seen}"
    return "KEEP", seen


def budget(c: Counts) -> tuple[str, str]:
    errors, slow = c.error_rate / MAX_ERROR_RATE, c.slow_rate / MAX_SLOW_RATE
    text = f"error budget spent {errors:.0%}, speed budget spent {slow:.0%}"
    worst = max(errors, slow)
    if worst >= 1:
        return "SPENT", f"{text}. Only reliability and security fixes are released"
    if worst >= LOW_AT:
        return "LOW", f"{text}. Features may ship; the next task is a reliability fix"
    return "OK", text


def queries(new: str, old: str) -> str:
    return "\n".join([
        "Sentry connector, search_traces, fields:", f"  {FIELDS}",
        "--after (period 24h):", f"  {BASE} release:{new}",
        "--before (period 14d):", f"  {BASE} release:{old}",
        "--last28 (period 28d):", f"  {BASE}",
        "Order in the result: requests, errors, slow.",
        "",
        "vitals --last28 (project javascript-nextjs, period 28d), one search over all spans:",
        f"  {VISITOR} (has:measurements.lcp OR has:measurements.cls OR has:measurements.inp)",
        '    fields ["count(measurements.lcp)", "p75(measurements.lcp)", "count(measurements.cls)",',
        '            "p75(measurements.cls)", "count(measurements.inp)", "p75(measurements.inp)"]',
        "Do not count page loads instead: many of them carry no reading.",
        'Then again with browser.name:"Mobile Safari" added: the iPhone reads worse than the total.',
        "",
        "No rows for a release: search the last 14 days with fields [\"release\", \"count()\", \"max(timestamp)\"]",
        "and take the two newest names. Sentry names a release after the commit Railway built.",
    ])


def self_test() -> int:
    quiet = Counts(35760, 0, 10)
    cases = [
        # Real releases, production, first hour or whole life.
        (after_release(quiet, Counts(1920, 50, 130))[0], "ROLL BACK", "06/12 release, its first hour"),
        (after_release(Counts(40983, 0, 20), Counts(5190, 0, 0))[0], "KEEP", "22/12 release"),
        (after_release(Counts(7620, 0, 60), Counts(18650, 0, 670))[0], "WATCH", "08/12 release, 3.6% slow"),
        (budget(Counts(508260, 960, 4500))[0], "LOW", "28 days to 22/12"),
        # Each limit, on it and just below it.
        (after_release(quiet, Counts(10000, 200, 0))[0], "ROLL BACK", "2% failed"),
        (after_release(quiet, Counts(10000, 199, 0))[0], "WATCH", "under 2% failed"),
        (after_release(quiet, Counts(10000, 0, 500))[0], "ROLL BACK", "5% slow"),
        (after_release(quiet, Counts(10000, 0, 499))[0], "WATCH", "under 5% slow"),
        (after_release(quiet, Counts(500, 50, 0))[0], "ROLL BACK", "50 failures"),
        (after_release(quiet, Counts(500, 49, 0))[0], "WATCH", "49 failures, 9.8%"),
        (after_release(Counts(10000, 100, 0), Counts(10000, 300, 0))[0], "ROLL BACK", "3 times worse"),
        (after_release(Counts(10000, 101, 0), Counts(10000, 300, 0))[0], "WATCH", "under 3 times worse"),
        (after_release(quiet, Counts(500, 0, 0))[0], "KEEP", "500 requests"),
        (after_release(quiet, Counts(499, 0, 0))[0], "NOT ENOUGH DATA", "499 requests"),
        (after_release(quiet, Counts(300, 60, 0))[0], "ROLL BACK", "failing hard before the traffic floor"),
        (after_release(quiet, Counts(5000, 30, 0))[0], "WATCH", "30 failures over the target"),
        (after_release(quiet, Counts(5000, 29, 0))[0], "KEEP", "29 failures over the target"),
        (budget(Counts(100000, 500, 0))[0], "SPENT", "error budget exactly spent"),
        (budget(Counts(100000, 499, 0))[0], "LOW", "error budget just inside"),
        (budget(Counts(100000, 0, 1000))[0], "SPENT", "speed budget exactly spent"),
        (budget(Counts(100000, 0, 999))[0], "LOW", "speed budget just inside"),
        (budget(Counts(100000, 375, 0))[0], "LOW", "75% spent"),
        (budget(Counts(100000, 374, 0))[0], "OK", "under 75% spent"),
    ]
    cases += [
        (vitals(Vitals(2470, 1806, 2230, 0.013, 1310, 120))[0], "MET", "28 days to 23/12, everyone"),
        (vitals(Vitals(390, 1289, 50, 0.003, 400, 476))[0], "MISSED", "28 days to 23/12, Safari on iPhone"),
        (vitals(Vitals(200, 2500, 200, 0.1, 200, 200))[0], "MET", "on every limit"),
        (vitals(Vitals(200, 2501, 200, 0.1, 200, 200))[0], "MISSED", "main content over"),
        (vitals(Vitals(200, 2500, 200, 0.101, 200, 200))[0], "MISSED", "jumps over"),
        (vitals(Vitals(200, 2500, 200, 0.1, 200, 201))[0], "MISSED", "tap response over"),
        (vitals(Vitals(199, 9000, 200, 0.1, 200, 200))[0], "NOT ENOUGH DATA", "199 main content readings"),
        (vitals(Vitals(200, 2500, 199, 9, 200, 200))[0], "NOT ENOUGH DATA", "199 jump readings"),
        (vitals(Vitals(200, 2500, 200, 0.1, 199, 900))[0], "NOT ENOUGH DATA", "199 tap readings"),
        (vitals(parse_vitals("200,2500,0,null,200,200"))[0], "NOT ENOUGH DATA", "a browser that reports no jumps"),
        (vitals(Vitals(199, 2500, 0, 0, 200, 201))[0], "MISSED", "missing numbers do not hide slow taps"),
    ]
    bad = [f"FAIL {why}: got {got}, expected {want}" for got, want, why in cases if got != want]
    for text in ("null,0,0", "0,0,0", "10,11,0", "1,2", "a,b,c", "10,-1,0"):
        try:
            parse(text)
            bad.append(f"FAIL parse accepted {text!r}")
        except argparse.ArgumentTypeError:
            pass
    for text in ("null,100,1,0,1,1", "5,null,1,0,1,1", "1,2,3", "3911,1943,0.025,1320,120",
                 "0,null,0,null,0,null", "5,0.02,5,1943,5,120", "1,nan,1,0,1,1", "1,100,1,0,1,-5",
                 "5,1.9,5,0.02,5,120", "5,1943,5,0.02,5,0.476"):
        try:
            parse_vitals(text)
            bad.append(f"FAIL parse_vitals accepted {text!r}")
        except argparse.ArgumentTypeError:
            pass
    if parse("5190, null, null") != Counts(5190, 0, 0):
        bad.append("FAIL null counts are not read as 0")
    print("\n".join(bad) or f"self-test OK ({len(cases) + 17} cases)")
    return 1 if bad else 0


def main() -> int:
    if sys.argv[1:] == ["--self-test"]:
        return self_test()
    ap = argparse.ArgumentParser(description=(__doc__ or "").split("\n", maxsplit=1)[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    q = sub.add_parser("queries")
    q.add_argument("--new", default="<new sha>")
    q.add_argument("--old", default="<old sha>")
    a = sub.add_parser("after")
    a.add_argument("--before", type=parse, required=True)
    a.add_argument("--after", type=parse, required=True)
    b = sub.add_parser("budget")
    b.add_argument("--last28", type=parse, required=True)
    v = sub.add_parser("vitals")
    v.add_argument("--last28", type=parse_vitals, required=True)
    args = ap.parse_args()
    if args.cmd == "queries":
        print(queries(args.new, args.old))
        return 0
    if args.cmd == "after":
        verdict, why = after_release(args.before, args.after)
    else:
        verdict, why = (vitals if args.cmd == "vitals" else budget)(args.last28)
    print(f"{verdict}: {why}")
    return EXIT[verdict]


if __name__ == "__main__":
    sys.exit(main())
