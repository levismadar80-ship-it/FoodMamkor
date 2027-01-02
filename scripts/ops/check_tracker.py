#!/usr/bin/env python3
"""check_tracker.py: what was checked on the site, when, and what was not.

    python scripts/ops/check_tracker.py report [--runs] [--next 10]
    python scripts/ops/check_tracker.py view [--area orders]
    python scripts/ops/check_tracker.py mark "<item>" <check> passed|found --evidence <url> --commit sha [--note t] [--skills arrange,critique]
    python scripts/ops/check_tracker.py add <area> page|part|window|state|site "<item>" <check> [--value table.column=value] [--prio 2]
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
import contextlib
import csv
import datetime as dt
import hashlib
import io
import json
import re
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

import check_tracker_changes as changes
import check_tracker_derived as derived
import check_tracker_skills as skills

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
KINDS = {"page", "part", "window", "state", "site"}
RESULTS = {"unchecked", "passed", "found", "na"}
EVIDENCE = re.compile(r"^(https://\S+|project-files:\S+|docs/\S+)$")
# The repo is public: these rows say that the check was done, never what it found.
NAME_ONLY = {"security", "legal"}
# Until this date a page, a shared part or a window with no row warns; from it on, the guard blocks.
BLOCK_FROM = "2026-12-31"
# The same for a PR that reviewed a page and did not renew its row.
PR_BLOCK_FROM = "2026-12-31"
# A «found» from this day on says in its note what is still wrong; 99 of 168 older ones say nothing.
NOTE_FROM = "2026-12-29"


def read_tsv(path: Path) -> tuple[list[str], list[dict]]:
    with path.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh, delimiter="\t", quoting=csv.QUOTE_NONE)
        # line_num, not a counter: the reader drops blank lines, and mark() would
        # then write over the row of another page.
        rows = [{**row, "_line": reader.line_num} for row in reader]
    return list(reader.fieldnames or []), rows


def load(base: Path) -> list[dict]:
    """The rows, each with its newest mark laid over it."""
    rows = []
    for path in sorted((base / "docs/checks/rows").glob("*.tsv")):
        for row in read_tsv(path)[1]:
            rows.append({**row, "area": path.stem, "_path": path})
    newest = {(m["item"], m["check"]): m for m in sorted(marks(base), key=by_date)}
    return [
        {**m, "area": r["area"]}
        if (m := newest.get((r["item"], r["check"]))) and m["date"] >= r["date"]
        else r
        for r in rows
    ]


def marks(base: Path) -> list[dict]:
    """One small file per mark, so that two PRs that checked the same page
    never edit the same line (`/` was reviewed by 12 of 200 PRs, 25/12/2026)."""
    return [
        {**row, "_path": path}
        for path in sorted((base / "docs/checks/marks").glob("*.tsv"))
        for row in read_tsv(path)[1]
    ]


def by_date(row: dict) -> tuple[str, str]:
    return row["date"] or "", row["_path"].name


def fold(base: Path) -> int:
    """Write the marks into the rows and remove their files. For a quiet day:
    it edits shared lines."""
    paths = {m["_path"] for m in marks(base)}
    for row in load(base):
        if row["_path"] in paths:
            path = base / "docs/checks/rows" / f"{row['area']}.tsv"
            old = [
                r
                for r in read_tsv(path)[1]
                if (r["item"], r["check"]) == (row["item"], row["check"])
            ]
            write_row(path, old[0]["_line"], row)
    for path in paths:
        path.unlink()
    print(f"folded {len(paths)} marks")
    return 0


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
        if (
            row["result"] == "found"
            and row["date"] >= NOTE_FROM
            and row["check"] not in NAME_ONLY
            and len(row["note"].strip()) < 10
        ):
            bad.append("«found» needs a note: what is still wrong")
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
    """(faults in the files, pages, shared parts and windows with no row, and rows whose file is gone)."""
    checks, faults, pages = set(valid_days(base)), [], []
    seen: dict[tuple, str] = {}
    tables = sorted((base / "docs/checks/rows").glob("*.tsv"))
    tables += sorted((base / "docs/checks/marks").glob("*.tsv"))
    for path in tables:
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
    rows = [
        {**row, "_path": path}
        for path in tables
        if path.parent.name == "rows"
        for row in read_tsv(path)[1]
    ]
    for mark_row in marks(base):
        where = f"{mark_row['_path'].relative_to(base)}:{mark_row['_line']}"
        faults += [f"{where}: {f}" for f in row_faults(mark_row, checks, today)]
        key = (mark_row["item"], mark_row["check"])
        if key not in {(r["item"], r["check"]) for r in rows}:
            faults.append(f"{where}: «{key[0]}» {key[1]} has no row to mark")
    for row in rows:
        where = f"{row['_path'].relative_to(base)}:{row['_line']}"
        faults += [f"{where}: {f}" for f in row_faults(row, checks, today)]
        if (row["evidence"] or "").startswith("docs/") and not (
            base / row["evidence"]
        ).exists():
            faults.append(f"{where}: {row['evidence']} does not exist")
        key = (row["item"], row["check"])
        if key in seen:
            faults.append(f"{where}: «{key[0]}» {key[1]} is already at {seen[key]}")
        seen[key] = where
    faults += skills.faults(base)
    faults += derived.faults(base)
    disk = pages_on_disk(base)
    listed = {r["item"] for r in rows if r["kind"] == "page"}
    if not disk or not listed:
        return [*faults, "read no pages or no rows: the check itself is broken"], pages
    for kind, area, there in (
        ("page", "<area>", disk),
        ("part", "parts", changes.parts_on_disk(base)),
        ("window", "windows", changes.windows_on_disk(base)),
    ):
        have = {r["item"] for r in rows if r["kind"] == kind}
        pages += [
            f"{item} has no row. Add it: python scripts/ops/check_tracker.py"
            f' add {area} {kind} "{item}" look'
            for item in there
            if item not in have
        ]
        pages += [
            f"{item} has a row but no {kind}: remove the row"
            for item in sorted(have - set(there))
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
    a job, that job has to have executed. 30 runs: a weekly job shares its
    workflow with a daily one."""
    api = f"repos/{repo}/actions"
    runs = get(
        f"{api}/workflows/{wf['workflow']}/runs?event={wf['event']}&status=completed&per_page=30"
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


def stale_part(
    changed: list[dict], unread: int, missing: list[str] | None
) -> list[str]:
    """Checked, but the page changed since; and checked, but never written here."""
    out = ["## השתנו מאז שנבדקו", ""]
    out += [f"- {r['item']} ({r['check']}, {r['date']})" for r in changed[:30]]
    if len(changed) > 30:
        out.append(f"- ועוד {len(changed) - 30}")
    if unread:
        out.append(f"- {unread} שורות לא נמדדו: חסרה כאן היסטוריה של הקוד.")
    if not changed and not unread:
        out.append("אין.")
    if missing:
        out += ["", "## דוחות בקבצי הפרויקט שאין להם שורה", ""]
        out += [f"- audits/{name}" for name in missing]
    return [*out, ""]


def report(
    rows: list[dict],
    days: dict,
    today: str,
    runs: list | None,
    n: int,
    stale: list[str] | None = None,
    moved: set[tuple[str, str]] | None = None,
) -> str:
    """`moved`: (item, check) of the rows whose files changed since. Only a row
    that passed and did not move is fine today: on 28/12/2026 the old headline
    said 363 of 382 were checked, and 15 of 160 pages were fine and unchanged."""
    moved = moved or set()

    def fine(row: dict) -> bool:
        return (
            state_of(row, days, today) == "passed"
            and (row["item"], row["check"]) not in moved
        )

    by: dict[str, list[dict]] = {}
    for row in rows:
        by.setdefault(state_of(row, days, today), []).append(row)
    count = {
        k: len(by.get(k, [])) for k in ("passed", "found", "expired", "unchecked", "na")
    }
    out = [
        f"תקינים היום: {sum(map(fine, rows))} מתוך {len(rows) - count['na']}."
        f" נמצא בהם משהו לתקן: {count['found']}. השתנו מאז שנבדקו: {len(moved)}."
        f" עבר זמנם: {count['expired']}. לא נבדקו: {count['unchecked']}.",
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
    out += stale or []
    todo = sorted(by.get("unchecked", []), key=lambda r: r["prio"])
    out += [f"## {min(n, len(todo))} הבאות לבדיקה", ""]
    out += [f"- {r['item']} ({r['area']}, {r['check']})" for r in todo[:n]] or [
        "הכול נבדק."
    ]
    out += [
        "",
        "## לפי אזור",
        "",
        "| אזור | תקינים היום | נמצא משהו לתקן | עבר זמנם | לא נבדקו | ציון |",
        "|---|---|---|---|---|---|",
    ]
    for area in sorted({r["area"] for r in rows}):
        here = [r for r in rows if r["area"] == area]
        got = [state_of(r, days, today) for r in here]
        good, owed = sum(map(fine, here)), len(here) - got.count("na")
        grade = f"{round(100 * good / owed)}%" if owed else "אין מה לבדוק"
        out.append(
            f"| {area} | {good} | {got.count('found')} | {got.count('expired')}"
            f" | {got.count('unchecked')} | {grade} |"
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
    named = {n.strip() for n in (a.skills or "").split(",") if n.strip()}
    bad += [f"no skill named «{n}»" for n in skills.unknown(base, named)]
    if a.evidence.startswith("docs/") and not (base / a.evidence).exists():
        bad.append(f"{a.evidence} does not exist")
    if bad:
        print("\n".join(bad), file=sys.stderr)
        return 3
    # The name holds the item, so that two pages marked in one PR get two files.
    ident = hashlib.sha256(f"{a.item}\t{a.check}".encode()).hexdigest()[:8]
    path = base / "docs/checks/marks" / f"{row['date']}-{a.commit[:9]}-{ident}.tsv"
    path.parent.mkdir(exist_ok=True)
    path.write_text("\t".join(FIELDS) + "\n", encoding="utf-8")
    write_row(path, None, row)
    skills.record(base, a.evidence, named)
    if hits[0]["note"] and a.note is None:
        print(f"the old note was dropped: {hits[0]['note']}")
    print(f"{path.relative_to(base)}: {a.item} {a.check} = {a.result}")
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

    def tree(
        rows: list[str],
        pages: tuple[str, ...] = ("", "a", "(group)/b"),
        parts: tuple[str, ...] = (),
        files: dict[str, str] | None = None,
    ) -> Path:
        base = Path(tempfile.mkdtemp())
        for name, text in (files or {}).items():
            (base / "frontend" / name).parent.mkdir(parents=True, exist_ok=True)
            (base / "frontend" / name).write_text(text)
        ui = base / "frontend/components/ui"
        for name in parts:
            ui.mkdir(parents=True, exist_ok=True)
            (ui / f"{name}.jsx").write_text("")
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

    part = line("ui/Button", kind="part")
    expect("a part with its row", [*base_rows, part], parts=("Button",))
    expect("new shared part", base_rows, page="ui/Button has no row", parts=("Button",))
    drawn = {
        "components/Buy.jsx": "// a note\n<Dialog open />",
        "components/No.jsx": "// <Dialog\nlet a; // <Dialog\nq('[role=\"dialog\"]')",
        "components/ui/Dialog.jsx": '<div role="dialog" />',
    }
    ui = line("ui/Dialog", kind="part")
    expect(
        "new window", [*base_rows, ui], page="components/Buy has no row", files=drawn
    )
    for how in (
        '<div role="dialog" />',
        "<Popover sheetOnMobile />",
        '<div className="fixed inset-0 z-40" />',
        "const ask = useAskFirst();",
        '<input accept="image/*" />\n<Dialog open />\n{/* x */}',
    ):
        one = {"lib/ask.jsx": how}
        expect(f"window: {how}", base_rows, page="lib/ask has no row", files=one)
    window = line("components/Buy", kind="window")
    expect("a window with its row", [*base_rows, ui, window], files=drawn)
    fails += claim_faults()
    expect("part removed", [*base_rows, part], page="ui/Button has a row but no part")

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

    expect(
        "evidence in docs that is not there",
        [*base_rows[:2], line("/b", "passed", **(ok | {"evidence": "docs/no.md"}))],
        "does not exist",
    )
    open_row = secret | {"check": "look", "result": "found", "date": NOTE_FROM}
    for note, wrong in (("", 1), ("the title is cut at 320", 0)):
        got = row_faults(open_row | {"note": note}, {"look"}, NOTE_FROM)
        if len(got) != wrong:
            fails.append(f"found with the note «{note}»: {got}")
    fine = load(
        tree([line("/"), line("/a", "passed", **ok), line("/b", "found", **ok)])
    )
    for moved, head in ((set(), "1 מתוך 3"), ({("/a", "look")}, "0 מתוך 3")):
        got = report(fine, {"look": 90}, today, None, 5, moved=moved).split("\n")[0]
        if f"תקינים היום: {head}" not in got:
            fails.append(f"fine today, moved {moved}: {got}")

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

    # Marks: the newest wins, an older one than the row does not, fold keeps
    # what load said, and a mark of nothing is a fault.
    base = tree([line("/"), line("/a", "found", **ok), line("/b")])
    (base / "docs/checks/marks").mkdir()

    def put(name: str, text: str) -> None:
        (base / f"docs/checks/marks/{name}.tsv").write_text(
            "\t".join(FIELDS) + "\n" + text + "\n"
        )

    put("1", line("/", "found", **ok))
    put("2", line("/", "passed", **(ok | {"date": "2026-12-05"})))
    put("3", line("/a", "passed", **(ok | {"date": "2026-11-05"})))
    for when in ("before", "after"):
        got = [r["result"] for r in load(base)]
        if got != ["passed", "found", "unchecked"] or validate(base, today)[0]:
            fails.append(f"marks {when} fold: {got} {validate(base, today)}")
        if when == "before":
            fold(base)
    put("4", line("/gone", "passed", **ok))
    if not any("has no row to mark" in f for f in validate(base, today)[0]):
        fails.append("a mark of a page with no row is not caught")
    # Skills belong to the report: every page that points at it counts, a
    # screen nobody looked at does not, and a misspelled skill is a fault.
    base = tree([line("/", "found", **ok), line("/a", "found", **ok), line("/b")])
    (base / ".claude/skills/arrange").mkdir(parents=True)
    (base / ".claude/skills/arrange/SKILL.md").write_text("x")
    skills.record(base, ok["evidence"], {"arrange"})
    text = "\n".join(skills.part(base, load(base)))
    if "arrange: רשום שרץ על 2" not in text or "critique: רשום שרץ על 0" not in text:
        fails.append(f"skills part: {text}")
    if skills.faults(base):
        fails.append(f"skills faults on a good file: {skills.faults(base)}")
    skills.record(base, ok["evidence"], {"arange"})
    if not any("arange" in f for f in validate(base, today)[0]):
        fails.append("a misspelled skill is not caught")
    fails += changes_self_test(tree, line, ok)
    print("\n".join(fails) or "check_tracker self-test: PASS")
    return 1 if fails else 0


def changes_self_test(tree: Callable, line: Callable, ok: dict) -> list[str]:
    """A small repo: /a and its own part change after the check, /b does not,
    and a part shared by four pages changes too without marking anyone."""
    fails = []

    def want(name: str, expected: object, got: object) -> None:
        if got != expected:
            fails.append(f"{name}: wanted {expected}, got {got}")

    routes = ("a", "(group)/b", "c", "d")
    items = ["/a", "/b", "/c", "/d"]
    base = tree([line(i) for i in items], pages=routes).resolve()
    parts = base / "frontend/components"
    parts.mkdir()
    (parts / "Own.jsx").write_text('import "./Deep"\n')
    for name in ("Deep", "Shared"):
        (parts / f"{name}.jsx").write_text("1\n")
    for route in routes:
        text = 'import S from "@/components/Shared"\n'
        if route == "a":
            text += 'const O = dynamic(() => import("@/components/Own"))\n'
        (base / "frontend/app/[locale]" / route / "page.jsx").write_text(text)

    def commit() -> str:
        who = ["-c", "user.name=t", "-c", "user.email=t@t.test"]
        changes.git(base, "add", "-A")
        changes.git(base, *who, "-c", "commit.gpgsign=false", "commit", "-qm", "x")
        return changes.git(base, "rev-parse", "HEAD") or ""

    changes.git(base, "init", "-q")
    seen = commit()
    table = base / "docs/checks/rows/x.tsv"

    def mark_all(sha: str) -> None:
        rows = [line(i, "passed", **(ok | {"commit": sha})) for i in items]
        table.write_text("\n".join(["\t".join(FIELDS), *rows]) + "\n")
        commit()

    def stale() -> list[str]:
        return [r["item"] for r in changes.changed_since(base, load(base))[0]]

    mark_all(seen)
    want("nothing changed", [], stale())
    (parts / "Shared.jsx").write_text("2\n")
    commit()
    want("a part of four pages", [], stale())
    (parts / "Deep.jsx").write_text("2\n")
    commit()
    want("a page's own part", ["/a"], stale())
    # A branch commit is gone after a squash: the row's own commit is the base.
    mark_all("0123abc")
    want("squashed, not changed since", [], stale())
    (parts / "Deep.jsx").write_text("3\n")
    commit()
    want("squashed, changed since", ["/a"], stale())

    # Not known is not «unchanged»: a clone with no history, then a git that fails.
    everyone = "All pages checked.\nChecked: 4 of 4 pages, not checked: none"
    real = changes.git

    def told(broken: str, answer: str | None) -> list[str]:
        """What each row is worth, and whether the claim holds, when one git command answers this."""

        def fake(base: Path, *args: str) -> str | None:
            return answer if args[0] == broken else real(base, *args)

        changes.git = fake
        try:
            now = rows_now(base, load(base), ok["date"])
        finally:
            changes.git = real
        fault = "«unmeasured»" in changes.claim(everyone, now)
        return [*(r["result"] for r in now), "refused" if fault else "accepted"]

    lost = ["unmeasured"] * 4 + ["refused"]
    want("a shallow clone without the commit", lost, told("rev-parse", "true"))
    want("no blame for the row", lost, told("blame", None))
    want("a diff that fails", lost, told("diff", None))
    want("an empty diff", ["passed"] * 4 + ["accepted"], told("diff", ""))

    # A shared part and a window go stale with their own file.
    (parts / "ui").mkdir()
    (parts / "ui/Pill.jsx").write_text("1\n")
    (parts / "Ask.jsx").write_text("<Dialog />\n")
    seen = commit()
    more = [("part", "ui/Pill"), ("window", "components/Ask")]
    marked = [line(i, "passed", kind=k, **(ok | {"commit": seen})) for k, i in more]
    table.write_text("\n".join(["\t".join(FIELDS), *marked]) + "\n")
    commit()
    want("part and window, nothing changed", [], stale())
    (parts / "ui/Pill.jsx").write_text("2\n")
    (parts / "Ask.jsx").write_text("<Dialog open />\n")
    commit()
    want("part and window changed", ["ui/Pill", "components/Ask"], stale())
    mark_all("0123abc")

    said, none = base / "body.md", base / "changed.txt"
    none.write_text("")
    for text, day, code in (
        ("All pages were checked.", PR_BLOCK_FROM, 1),
        ("All pages were checked.", "2026-12-28", 0),
        ("One button changed.", PR_BLOCK_FROM, 0),
    ):
        said.write_text(text)
        with contextlib.redirect_stdout(io.StringIO()):
            want(f"exit code: {text} {day}", code, pr_check(base, said, none, day))

    rows, own = load(base), {"frontend/components/Deep.jsx"}
    reviewed = "## Screenshot review\n- 390 · /a"
    for name, body, files, expected in (
        ("reviewed, not renewed", reviewed, own, ["/a"]),
        ("reviewed, row renewed", reviewed, own | {"docs/checks/rows/x.tsv"}, []),
        ("answered", f"{reviewed}\nTracked: n/a, one button only", own, []),
        ("answered with nothing", f"{reviewed}\nTracked: n/a", own, ["/a"]),
        ("no review claimed", "Screenshot review: n/a, no screen", own, []),
        ("another page's part", reviewed, {"frontend/components/Shared.jsx"}, []),
    ):
        want(name, expected, changes.pr_notes(base, rows, body, files))

    audits = Path(tempfile.mkdtemp())
    for name in ("named", "explained", "forgotten"):
        (audits / name).mkdir()
    cited = [{"evidence": "project-files:audits/named/x.md"}, {"evidence": ""}]
    want("reports", ["forgotten"], changes.unrecorded(cited, {"explained"}, audits))
    want("not mounted", None, changes.unrecorded(cited, set(), audits / "gone"))
    return fails


def claim_faults() -> list[str]:
    """The claim check: each body, and the words its answer must hold («» = no fault)."""
    looks = [("page", i, "passed") for i in ("/", "/a")] + [
        ("page", "/dev", "unchecked"),
        ("part", "ui/A", "passed"),
        ("window", "lib/w", "unchecked"),
    ]
    rows = [{"kind": k, "item": i, "check": "look", "result": r} for k, i, r in looks]
    seen = [{**r, "result": "passed"} for r in rows]
    never = [{**r, "result": "unchecked"} for r in rows]
    old = [{**r, "result": "expired" if r["item"] == "/a" else "passed"} for r in rows]
    done, no = "All pages checked.\nChecked: ", "no count line"
    fails = []
    for body, want, data in (
        ("All pages were checked.", no, rows),
        ("בדקתי את כל העמודים", no, rows),
        ("Everything was checked.", no, rows),
        ("I checked all of the\npages on a phone.", no, rows),
        ("All shared parts checked", no, rows),
        ("צילמתי את כל 160 העמודים", no, rows),
        (done + "2 of 3", no, rows),
        ("Not all pages were checked.", "", rows),
        ("Every page must be reviewed before release.", "", rows),
        ("Checked that every button has a label.", "", rows),
        ("Every page has a row.", "", rows),
        ("Checked the login page.", "", rows),
        # The numbers alone.
        (done + "4 of 3, not checked: none", "more than there is", seen),
        (done + "2 of 3, not checked: —", "does not name", rows),
        (done + "2 of 3, not checked: none", "does not name", rows),
        (done + "2 of 3, not checked:", "does not name", rows),
        (done + "3 of 3, not checked: /dev", "all of them", seen),
        # Against the tracker.
        (done + "2 of 3 pages, not checked: /dev", "", rows),
        ("All pages checked.\n- **Checked:** 2/3, **not checked:** `/dev`", "", rows),
        (done + "3 of 3 pages, not checked: none", "", seen),
        (done + "3 of 3 pages, not checked: none", "«unchecked»", rows),
        (done + "3 of 3 pages, not checked: none", "«expired»", old),
        (done + "2 of 3 pages, not checked: /dev (no data here)", "", rows),
        # The numbers and the names say one thing.
        (done + "2 of 3 pages, not checked: /, /a, /dev", "names 3", never),
        (done + "0 of 3 pages, not checked: /, /a, /dev", "", never),
        (done + "1 of 3 pages, not checked: /dev, /dev", "names 1", rows),
        (done + "1 of 3 pages, not checked: /dev, /x", "called «/x»", rows),
        (done + "1 of 3 pages, not checked: /dev, /a", "says «passed»", rows),
        (done + "2 of 3 pages, not checked: a page", "called «a page»", rows),
        (done + "9 of 9 pages, not checked: none", "lists 3", seen),
        # A count of another list is no answer.
        (done + "1 of 1 parts, not checked: none", no, seen),
        (
            done + "3 of 3 pages, not checked: none\nAll windows checked.",
            no,
            seen,
        ),
        # A part of the site has its own total; its numbers still have to add up.
        (
            "All pages this PR changed were checked.\nChecked: 5 of 5 pages, not checked: none",
            "",
            rows,
        ),
        (
            "All pages this PR changed were checked.\nChecked: 6 of 5 pages, not checked: none",
            "more than there is",
            rows,
        ),
        # n/a answers for a quote only.
        (
            "The card says «all pages checked».\nChecked: n/a, a quote from the card",
            "",
            rows,
        ),
        (done + "n/a, a quote from the card", no, rows),
    ):
        got = changes.claim(body, data)
        if (want not in got) if want else got:
            fails.append(f"claim «{body}»: wanted «{want}», got «{got}»")
    return fails


def rows_now(base: Path, rows: list[dict], today: str) -> list[dict]:
    """The rows with what they are worth today: `expired` after their days,
    `changed` when their files changed since the check, `unmeasured` when this
    clone cannot tell (no such commit here, or git failed)."""
    days = valid_days(base)
    worth = {
        (r["item"], r["check"]): word
        for word, found in zip(
            ("changed", "unmeasured"), changes.changed_since(base, rows), strict=True
        )
        for r in found
    }
    return [
        {**r, "result": worth.get((r["item"], r["check"])) or state_of(r, days, today)}
        for r in rows
    ]


def pr_check(base: Path, body: Path, changed: Path, today: str) -> int:
    names = changes.pr_notes(
        base,
        load(base),
        body.read_text(encoding="utf-8"),
        set(changed.read_text(encoding="utf-8").splitlines()),
    )
    blocking = today >= PR_BLOCK_FROM
    for name in names:
        print(
            f"{'FAIL' if blocking else 'WARNING (blocks from ' + PR_BLOCK_FROM + ')'} this PR changed {name} and reviewed its screens, "
            f"but its row still tells about the older page. Renew it: python scripts/ops/check_tracker.py mark "
            f'"{name}" look passed|found --evidence <link> --commit <sha>. Not a check of the whole page? '
            "Add to the PR body: Tracked: n/a, <why>"
        )
    text = body.read_text(encoding="utf-8")
    # The git history is read only for a claim about the whole site.
    said = changes.claim(text, []) and changes.claim(
        text, rows_now(base, load(base), today)
    )
    if said:
        print(
            f"{'FAIL' if blocking else 'WARNING (blocks from ' + PR_BLOCK_FROM + ')'} the PR body says {said}. "
            "Take the list from the code (check_tracker.py view), mark what was looked at, and add: "
            "Checked: N of M pages|parts|windows, not checked: <names, or none>. "
            "Only a quote? Put it in quotation marks and add Checked: n/a, <why>"
        )
    return 1 if (names or said) and blocking else 0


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
    p.add_argument("--skills", help="the design skills that ran on it, comma separated")
    p = sub.add_parser("add")
    p.add_argument("area")
    p.add_argument("kind", choices=sorted(KINDS))
    p.add_argument("item")
    p.add_argument("check")
    p.add_argument("--value", default="")
    p.add_argument("--prio", default="2")
    sub.add_parser("fold")
    p = sub.add_parser("pr")
    p.add_argument("--body", type=Path, required=True)
    p.add_argument("--changed", type=Path, required=True)
    a = ap.parse_args(argv)
    if a.cmd == "mark":
        return mark(a.base, a, a.today)
    if a.cmd == "add":
        return add(a.base, a)
    if a.cmd == "fold":
        return fold(a.base)
    if a.cmd == "pr":
        return pr_check(a.base, a.body, a.changed, a.today)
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
    known = {r["name"] for r in read_tsv(a.base / "docs/checks/not-checks.tsv")[1]}
    changed, unread = changes.changed_since(a.base, rows)
    print("\n".join(derived.report(a.base)))
    print(f"עמודים שהשתנו מאז שנבדקו: {len(changed)}.")
    stale = stale_part(changed, len(unread), changes.unrecorded(rows, known))
    stale += skills.part(a.base, rows)
    if over := changes.over_the_page(a.base):
        stale += ["## מצויר מעל העמוד ולא ברשימת החלונות", ""]
        stale += [f"- {f}" for f in over] + [""]
    moved = {(r["item"], r["check"]) for r in changed}
    print(report(rows, days, a.today, runs, a.next, stale, moved), end="")
    return 4 if any(problem == "unread" for problem, _ in runs or []) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
