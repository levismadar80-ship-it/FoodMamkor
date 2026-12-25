#!/usr/bin/env python3
"""check_tracker.py: what was checked on the site, when, and what was not.

    python scripts/ops/check_tracker.py report [--runs] [--next 10]
    python scripts/ops/check_tracker.py view [--area orders]
    python scripts/ops/check_tracker.py mark "<item>" <check> passed|found --evidence <url> [--note t] [--commit sha]
    python scripts/ops/check_tracker.py add <area> page|state|site "<item>" <check> [--value table.column=value] [--prio 2]
    python scripts/ops/check_tracker.py validate
    python scripts/ops/check_tracker.py --self-test

Why (Sapir 24/12/2026, «שלא נפספס כלום»): each sweep kept its own list, so
nobody could say which page, state or kind of check was never done. The rows
are in docs/checks/rows/<area>.tsv, one small file per area so that parallel
PRs rarely touch the same one. A row starts as `unchecked` and moves only with
evidence, and what passed expires (docs/checks/check-types.tsv).

The full picture is printed, never committed: a generated file would conflict
in every PR. Automated checks have no result here either: `report --runs`
reads the date and the result from the runs themselves.

Exit: 0, 1 when validate finds a fault, 2 bad arguments, 3 a refused mark or
add, 4 when --runs could not read a workflow.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import re
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIELDS = [
    "kind",
    "item",
    "check",
    "prio",
    "result",
    "date",
    "commit",
    "evidence",
    "value",
    "note",
]
KINDS = {"page", "state", "site"}
RESULTS = {"unchecked", "passed", "found", "na"}
EVIDENCE = re.compile(r"^(https://\S+|project-files:\S+|docs/\S+)$")
# The repo is public: these rows say that the check was done, never what it found.
NAME_ONLY = {"security", "legal"}
# Until this date a page with no row warns; from it on, the guard blocks.
BLOCK_FROM = "2027-01-03"


def read_tsv(path: Path) -> tuple[list[str], list[dict]]:
    with path.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh, delimiter="\t", quoting=csv.QUOTE_NONE)
        # line_num, not a counter: the reader drops blank lines, and mark() would
        # then write over the row of another page.
        rows = [{**row, "_line": reader.line_num} for row in reader]
    return list(reader.fieldnames or []), rows


def load(base: Path) -> list[dict]:
    rows = []
    for path in sorted((base / "docs/checks/rows").glob("*.tsv")):
        for row in read_tsv(path)[1]:
            rows.append({**row, "area": path.stem, "_path": path})
    return rows


def valid_days(base: Path) -> dict[str, int]:
    return {
        r["check"]: int(r["valid_days"])
        for r in read_tsv(base / "docs/checks/check-types.tsv")[1]
    }


def pages_on_disk(base: Path) -> list[str]:
    """Routes under app/[locale], without route groups. Same rule as AxeRouteCoverage.test.js."""
    app = base / "frontend/app/[locale]"
    out = set()
    for page in app.rglob("page.*"):
        if page.suffix in {".js", ".jsx", ".ts", ".tsx"}:
            segs = [
                s
                for s in page.parent.relative_to(app).parts
                if not re.fullmatch(r"\(.*\)", s)
            ]
            out.add("/" + "/".join(segs))
    return sorted(out)


def row_faults(row: dict, checks: set[str], today: str) -> list[str]:
    """What is wrong with one row on its own."""
    bad = []
    if None in row or any(row.get(f) is None for f in FIELDS):
        return [f"needs exactly {len(FIELDS)} tab-separated fields"]
    if row["kind"] not in KINDS:
        bad.append(f"kind «{row['kind']}» is not one of {sorted(KINDS)}")
    if row["check"] not in checks:
        bad.append(f"check «{row['check']}» is not in docs/checks/check-types.tsv")
    if row["result"] not in RESULTS:
        bad.append(f"result «{row['result']}» is not one of {sorted(RESULTS)}")
    if row["prio"] not in {"1", "2", "3"}:
        bad.append("prio is 1, 2 or 3")
    if not row["item"].strip():
        bad.append("item is empty")
    if row["result"] in {"passed", "found"}:
        if not re.fullmatch(r"20\d\d-\d\d-\d\d", row["date"]) or not _is_date(
            row["date"]
        ):
            bad.append("a checked row needs its date, YYYY-MM-DD")
        elif row["date"] > today:
            bad.append(f"date {row['date']} is in the future")
        if not re.fullmatch(r"[0-9a-f]{7,40}", row["commit"]):
            bad.append("a checked row needs the commit that was looked at")
        if not EVIDENCE.match(row["evidence"]):
            bad.append(
                "a checked row needs evidence: https://…, project-files:… or docs/…"
            )
        if row["result"] == "found" and row["check"] in NAME_ONLY:
            bad.append(
                f"a {row['check']} row is public: write «passed» for «was done»; what was found stays in the report"
            )
    elif row["date"] or row["commit"] or row["evidence"]:
        bad.append(f"«{row['result']}» carries no date, commit or evidence")
    if row["result"] == "na" and len(row["note"].strip()) < 10:
        bad.append("«na» needs its reason in note")
    return bad


def _is_date(text: str) -> bool:
    try:
        dt.date.fromisoformat(text)
    except ValueError:
        return False
    return True


def validate(base: Path, today: str) -> tuple[list[str], list[str]]:
    """(faults in the files, pages whose row is missing or whose page is gone)."""
    checks, faults, pages = set(valid_days(base)), [], []
    seen: dict[tuple, str] = {}
    for path in sorted((base / "docs/checks/rows").glob("*.tsv")):
        header, _ = read_tsv(path)
        if header != FIELDS:
            faults.append(
                f"{path.relative_to(base)}:1: the header must be: {' '.join(FIELDS)}"
            )
        for n, text in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if not text.strip():
                faults.append(f"{path.relative_to(base)}:{n}: blank line")
    if faults:
        return faults, pages
    rows = load(base)
    for row in rows:
        where = f"{row['_path'].relative_to(base)}:{row['_line']}"
        faults += [f"{where}: {f}" for f in row_faults(row, checks, today)]
        key = (row["item"], row["check"])
        if key in seen:
            faults.append(f"{where}: «{key[0]}» {key[1]} is already at {seen[key]}")
        seen[key] = where
    disk = pages_on_disk(base)
    listed = {r["item"] for r in rows if r["kind"] == "page"}
    if not disk or not listed:
        return [*faults, "read no pages or no rows: the check itself is broken"], pages
    for route in disk:
        if route not in listed:
            pages.append(
                f'{route} has no row. Add it: python scripts/ops/check_tracker.py add <area> page "{route}" look'
            )
    pages += [
        f"{r} has a row but no page: remove the row" for r in sorted(listed - set(disk))
    ]
    return faults, pages


def state_of(row: dict, days: dict[str, int], today: str) -> str:
    """unchecked, na, found, passed, or expired once its days are over."""
    if row["result"] not in {"passed", "found"}:
        return row["result"]
    age = (dt.date.fromisoformat(today) - dt.date.fromisoformat(row["date"])).days
    return "expired" if age > days[row["check"]] else row["result"]


def gh_json(path: str) -> dict:
    got = subprocess.run(
        ["gh", "api", path], capture_output=True, text=True, timeout=60
    )
    if got.returncode:
        raise RuntimeError(got.stderr.strip()[:200])
    return json.loads(got.stdout)


def last_real_run(wf: dict, repo: str, get: Callable[[str], dict]) -> dict | None:
    """The newest run that did the work. A run can end green with its suite
    skipped (the nightly on an unchanged commit), so where automated.tsv names
    a job, that job has to have executed."""
    api = f"repos/{repo}/actions"
    runs = get(
        f"{api}/workflows/{wf['workflow']}/runs?event={wf['event']}&status=completed&per_page=10"
    )["workflow_runs"]
    for run in runs:
        if run["conclusion"] in {"skipped", "cancelled"}:
            continue
        if not wf["job"]:
            return run
        jobs = get(f"{api}/runs/{run['id']}/jobs?per_page=100")["jobs"]
        if any(
            j["name"].startswith(wf["job"])
            and j["conclusion"] not in {"skipped", "cancelled"}
            for j in jobs
        ):
            return run
    return None


def last_runs(
    base: Path, repo: str, today: str, get: Callable[[str], dict] = gh_json
) -> list[tuple[str, str]]:
    """(problem or "", line) per automated check, read from GitHub. One that
    cannot be read is a line of its own; the others are still reported."""
    out = []
    for wf in read_tsv(base / "docs/checks/automated.tsv")[1]:
        try:
            out.append(run_line(wf, last_real_run(wf, repo, get), today))
        except (
            RuntimeError,
            OSError,
            subprocess.TimeoutExpired,
            ValueError,
            KeyError,
        ) as exc:
            out.append(
                (
                    "unread",
                    f"{wf['what_it_checks']} (`{wf['workflow']}`): לא הצלחתי לקרוא מ-GitHub ({exc})",
                )
            )
    return out


def run_line(wf: dict, run: dict | None, today: str) -> tuple[str, str]:
    name = f"{wf['what_it_checks']} (`{wf['workflow']}`)"
    if run is None:
        return "never", f"{name}: לא רצה באף אחת מ-10 הריצות האחרונות"
    day = run["created_at"][:10]
    age = (dt.date.fromisoformat(today) - dt.date.fromisoformat(day)).days
    if run["conclusion"] != "success":
        return "failed", f"{name}: נכשלה ב-{day}, {run['html_url']}"
    if age > int(wf["max_age_days"]):
        return "late", f"{name}: רצה לאחרונה ב-{day}"
    return "", f"{name}: עברה ב-{day}"


def report(rows: list[dict], days: dict, today: str, runs: list | None, n: int) -> str:
    by: dict[str, list[dict]] = {}
    for row in rows:
        by.setdefault(state_of(row, days, today), []).append(row)
    count = {
        k: len(by.get(k, [])) for k in ("passed", "found", "expired", "unchecked", "na")
    }
    out = [
        f"נבדקו {count['passed'] + count['found']} מתוך {len(rows) - count['na']}"
        f" (מהם ב-{count['found']} נמצא משהו לתקן). עבר זמנם: {count['expired']}. לא נבדקו: {count['unchecked']}.",
        "",
    ]
    if runs is not None:
        bad = [line for problem, line in runs if problem]
        out += [
            "## בדיקות אוטומטיות שנכשלו או לא רצו",
            "",
            *([f"- {b}" for b in bad] or ["אין."]),
            "",
        ]
    if by.get("expired"):
        out += ["## עבר זמנן", ""]
        out += [
            f"- {r['item']} ({r['check']}, {r['date']})" for r in by["expired"][:30]
        ]
        if len(by["expired"]) > 30:
            out.append(f"- ועוד {len(by['expired']) - 30}")
        out.append("")
    todo = sorted(by.get("unchecked", []), key=lambda r: r["prio"])
    out += [f"## {min(n, len(todo))} הבאות לבדיקה", ""]
    out += [f"- {r['item']} ({r['area']}, {r['check']})" for r in todo[:n]] or [
        "הכול נבדק."
    ]
    out += [
        "",
        "## לפי אזור",
        "",
        "| אזור | נבדקו | עבר זמנם | לא נבדקו |",
        "|---|---|---|---|",
    ]
    for area in sorted({r["area"] for r in rows}):
        got = [state_of(r, days, today) for r in rows if r["area"] == area]
        done = got.count("passed") + got.count("found")
        out.append(
            f"| {area} | {done} | {got.count('expired')} | {got.count('unchecked')} |"
        )
    return "\n".join(out) + "\n"


def view(rows: list[dict], days: dict, today: str) -> str:
    out = [
        "| אזור | מה | בדיקה | מצב | תאריך | ראיה | הערה |",
        "|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        cells = [
            r["area"],
            r["item"],
            r["check"],
            state_of(r, days, today),
            r["date"],
            r["evidence"],
            r["note"],
        ]
        out.append("| " + " | ".join(c.replace("|", "\\|") for c in cells) + " |")
    return "\n".join(out) + "\n"


def write_row(path: Path, line_no: int | None, row: dict) -> None:
    text = "\t".join(re.sub(r"[\t\n]+", " ", row[f]).strip() for f in FIELDS)
    lines = path.read_text(encoding="utf-8").rstrip("\n").split("\n")
    if line_no is None:
        lines.append(text)
    else:
        lines[line_no - 1] = text
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def commit_exists(base: Path, sha: str) -> bool:
    got = subprocess.run(
        ["git", "cat-file", "-e", f"{sha}^{{commit}}"], cwd=base, capture_output=True
    )
    return got.returncode == 0


def mark(base: Path, a: argparse.Namespace, today: str) -> int:
    hits = [r for r in load(base) if r["item"] == a.item and r["check"] == a.check]
    if len(hits) != 1:
        print(f"no single row for «{a.item}» {a.check}; add it first", file=sys.stderr)
        return 3
    row = {
        **hits[0],
        "result": a.result,
        "date": a.date or today,
        "commit": a.commit,
    }
    row["evidence"] = a.evidence
    row["note"] = a.note if a.note is not None else ""
    bad = row_faults(row, set(valid_days(base)), today)
    if not commit_exists(base, a.commit):
        bad.append(f"commit {a.commit} is not in this clone (git fetch origin?)")
    if a.evidence.startswith("docs/") and not (base / a.evidence).exists():
        bad.append(f"{a.evidence} does not exist")
    if bad:
        print("\n".join(bad), file=sys.stderr)
        return 3
    write_row(row["_path"], row["_line"], row)
    if hits[0]["note"] and a.note is None:
        print(f"the old note was dropped: {hits[0]['note']}")
    print(
        f"{row['_path'].relative_to(base)}:{row['_line']}: {a.item} {a.check} = {a.result}"
    )
    return 0


def add(base: Path, a: argparse.Namespace) -> int:
    path = base / "docs/checks/rows" / f"{a.area}.tsv"
    if not path.exists():
        areas = sorted(p.stem for p in path.parent.glob("*.tsv"))
        print(f"no area «{a.area}»; the areas are {areas}", file=sys.stderr)
        return 3
    if any(r["item"] == a.item and r["check"] == a.check for r in load(base)):
        print("already there")
        return 0
    row = dict.fromkeys(FIELDS, "")
    row.update(
        kind=a.kind,
        item=a.item,
        check=a.check,
        prio=a.prio,
        result="unchecked",
        value=a.value,
    )
    bad = row_faults(row, set(valid_days(base)), "9999-12-31")
    if bad:
        print("\n".join(bad), file=sys.stderr)
        return 3
    write_row(path, None, row)
    print(f"added to {path.relative_to(base)}")
    return 0


def self_test() -> int:
    """Each fault is shown to be caught on a small copy, and a clean copy passes."""
    today, fails = "2026-12-24", []

    def tree(rows: list[str], pages: tuple[str, ...] = ("", "a", "(group)/b")) -> Path:
        base = Path(tempfile.mkdtemp())
        (base / "docs/checks/rows").mkdir(parents=True)
        for p in pages:
            (base / "frontend/app/[locale]" / p).mkdir(parents=True, exist_ok=True)
            (base / "frontend/app/[locale]" / p / "page.jsx").write_text("")
        (base / "docs/checks/check-types.tsv").write_text(
            "check\tvalid_days\twhat_it_is\tevidence\nlook\t30\tx\ty\n"
        )
        (base / "docs/checks/rows/x.tsv").write_text(
            "\n".join(["\t".join(FIELDS), *rows]) + "\n"
        )
        return base

    def line(item: str, result: str = "unchecked", **kw: str) -> str:
        row = dict.fromkeys(FIELDS, "") | {
            "kind": "page",
            "item": item,
            "check": "look",
            "prio": "2",
            "result": result,
        }
        return "\t".join((row | kw)[f] for f in FIELDS)

    ok = {"date": "2026-12-01", "commit": "abc1234", "evidence": "https://x.test/1"}
    base_rows = [line("/"), line("/a", "passed", **ok), line("/b")]

    def expect(
        name: str, rows: list[str], fault: str = "", page: str = "", **kw
    ) -> None:
        faults, pages = validate(tree(rows, **kw), today)
        for want, got in ((fault, faults), (page, pages)):
            if (want and not any(want in g for g in got)) or (not want and got):
                fails.append(f"{name}: wanted «{want}», got {got}")

    expect("clean", base_rows)
    expect("new page", base_rows[:2], page="/b has no row")
    expect(
        "page removed", [*base_rows, line("/gone")], page="/gone has a row but no page"
    )
    expect(
        "passed with no evidence",
        [*base_rows[:2], line("/b", "passed", **(ok | {"evidence": ""}))],
        "needs evidence",
    )
    expect(
        "evidence is only words",
        [*base_rows[:2], line("/b", "passed", **(ok | {"evidence": "looked"}))],
        "needs evidence",
    )
    expect(
        "passed with no commit",
        [*base_rows[:2], line("/b", "passed", **(ok | {"commit": ""}))],
        "needs the commit",
    )
    expect(
        "a date that does not exist",
        [*base_rows[:2], line("/b", "passed", **(ok | {"date": "2026-02-30"}))],
        "needs its date",
    )
    expect(
        "future date",
        [*base_rows[:2], line("/b", "passed", **(ok | {"date": "2027-01-01"}))],
        "in the future",
    )
    expect(
        "unchecked with a date",
        [*base_rows[:2], line("/b", date="2026-12-01")],
        "carries no date",
    )
    expect("twice", [*base_rows, line("/a")], "is already at")
    expect(
        "unknown check", [*base_rows[:2], line("/b", check="glance")], "check-types.tsv"
    )
    expect("na with no reason", [*base_rows[:2], line("/b", "na")], "needs its reason")
    expect(
        "a field too few", [*base_rows[:2], "page\t/b\tlook"], "tab-separated fields"
    )
    expect(
        "a field too many",
        [*base_rows[:2], line("/b") + "\textra"],
        "tab-separated fields",
    )

    expect("blank line", [base_rows[0], "", *base_rows[1:]], "blank line")
    gap = load(tree([base_rows[0], "", *base_rows[1:]]))
    if [r["_line"] for r in gap] != [2, 4, 5]:
        fails.append(f"a blank line shifts the rows: {[r['_line'] for r in gap]}")
    secret = dict.fromkeys(FIELDS, "") | ok
    secret |= {"kind": "site", "item": "x", "check": "security", "prio": "1"}
    for result, wrong in (("found", 1), ("passed", 0)):
        got = row_faults(secret | {"result": result}, {"security"}, today)
        if len(got) != wrong:
            fails.append(f"security {result}: {got}")

    rows = load(
        tree(
            [
                line("/"),
                line("/a", "passed", **(ok | {"date": "2026-11-01"})),
                line("/b", "found", **ok),
            ]
        )
    )
    states = [state_of(r, {"look": 30}, today) for r in rows]
    if states != ["unchecked", "expired", "found"]:
        fails.append(f"states: {states}")
    wf = {
        "workflow": "w.yml",
        "event": "schedule",
        "max_age_days": "8",
        "what_it_checks": "x",
    }
    run = {
        "created_at": "2026-12-23T00:00:00Z",
        "conclusion": "success",
        "html_url": "u",
    }
    got = [
        run_line(wf, r, today)[0]
        for r in (
            run,
            run | {"conclusion": "failure"},
            run | {"created_at": "2026-12-01T00:00:00Z"},
            None,
        )
    ]
    if got != ["", "failed", "late", "never"]:
        fails.append(f"runs: {got}")

    # The newest run skipped its suite, so the older failure is the answer; a
    # workflow that cannot be read does not hide the others.
    def fake(path: str) -> dict:
        if "/broken.yml/" in path:
            raise RuntimeError("503")
        if "/jobs" in path:
            done = "failure" if "/runs/1/" in path else "skipped"
            return {"jobs": [{"name": "Suite 1/2", "conclusion": done}]}
        return {
            "workflow_runs": [
                run | {"id": 2},
                run | {"id": 1, "conclusion": "failure"},
            ]
        }

    base = tree([line("/")])
    (base / "docs/checks/automated.tsv").write_text(
        "workflow\tevent\tjob\tmax_age_days\twhat_it_checks\n"
        "w.yml\tschedule\tSuite\t8\tx\nbroken.yml\tschedule\t\t8\ty\nw.yml\tschedule\t\t8\tz\n"
    )
    got = [p for p, _ in last_runs(base, "o/r", today, fake)]
    if got != ["failed", "unread", ""]:
        fails.append(f"last_runs: {got}")
    print("\n".join(fails) or "check_tracker self-test: PASS")
    return 1 if fails else 0


def main(argv: list[str]) -> int:
    if argv == ["--self-test"]:
        return self_test()
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--base", type=Path, default=ROOT, help=argparse.SUPPRESS)
    ap.add_argument(
        "--today",
        default=dt.datetime.now(dt.timezone.utc).date().isoformat(),
        help=argparse.SUPPRESS,
    )
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("validate")
    p = sub.add_parser("report")
    p.add_argument("--runs", action="store_true")
    p.add_argument("--repo", default="levismadar80-ship-it/foodmamkor")
    p.add_argument("--next", type=int, default=10)
    p = sub.add_parser("view")
    p.add_argument("--area")
    p = sub.add_parser("mark")
    p.add_argument("item")
    p.add_argument("check")
    p.add_argument("result", choices=["passed", "found"])
    p.add_argument("--evidence", required=True)
    p.add_argument("--note")
    p.add_argument(
        "--commit", required=True, help="the commit the site ran when you looked"
    )
    p.add_argument("--date")
    p = sub.add_parser("add")
    p.add_argument("area")
    p.add_argument("kind", choices=sorted(KINDS))
    p.add_argument("item")
    p.add_argument("check")
    p.add_argument("--value", default="")
    p.add_argument("--prio", default="2")
    a = ap.parse_args(argv)
    if a.cmd == "mark":
        return mark(a.base, a, a.today)
    if a.cmd == "add":
        return add(a.base, a)
    faults, pages = validate(a.base, a.today)
    if a.cmd == "validate":
        blocking = a.today >= BLOCK_FROM
        for f in faults:
            print(f"FAIL {f}")
        for m in pages:
            print(
                f"{'FAIL' if blocking else 'WARNING (blocks from ' + BLOCK_FROM + ')'} {m}"
            )
        if not faults and not pages:
            print(f"checks tracker: OK, {len(load(a.base))} rows")
        return 1 if faults or (pages and blocking) else 0
    if faults:
        print("\n".join(faults), file=sys.stderr)
        return 1
    rows, days = load(a.base), valid_days(a.base)
    if a.cmd == "view":
        areas = sorted({r["area"] for r in rows})
        if a.area and a.area not in areas:
            print(f"no area «{a.area}»; the areas are {areas}", file=sys.stderr)
            return 3
        print(
            view([r for r in rows if a.area in (None, r["area"])], days, a.today),
            end="",
        )
        return 0
    runs = last_runs(a.base, a.repo, a.today) if a.runs else None
    print(report(rows, days, a.today, runs, a.next), end="")
    return 4 if any(problem == "unread" for problem, _ in runs or []) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
