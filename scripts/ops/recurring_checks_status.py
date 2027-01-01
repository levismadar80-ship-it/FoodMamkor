#!/usr/bin/env python3
"""
Module:   recurring_checks_status
Purpose:  The state of each check in docs/ops/recurring-checks.md, read from its
          last run on GitHub instead of typed by hand (Sapir, 01/01/2027).
Touches:  reads the register, .github/workflows and, online only, the GitHub
          Actions API through `gh` and our public status page. Writes nothing.
Does NOT: read checks that run in Apps Script, Sentry, our server or a Claude
          task: their row says where to look. Does not replace the
          weekly tracker (check_tracker.py, docs/checks/automated.tsv): the
          reader of a run is its own, and --weekly leaves its rows to it.
Related:  scripts/ops/check_tracker.py (last_real_run),
          scripts/ops/recurring_checks_drift.py (calls typed_states on each PR),
          .github/workflows/scheduled-failure-alert.yml (a red run's issue).
History:  MEH-4821 (creation).

  python3 scripts/ops/recurring_checks_status.py            every row, its last run
  python3 scripts/ops/recurring_checks_status.py --weekly   only what nobody else reports

Exit 0 = every check ran on time and passed, 1 = a problem was printed,
2 = the register has no row to read.
"""
from __future__ import annotations

import argparse
import datetime as dt
import re
import subprocess
import sys
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_tracker import gh_json, last_real_run, read_tsv  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
REPO = "levismadar80-ship-it/FoodMamkor"
FROM_RUN = "לפי הריצה"
FROM_PAGE = "לפי עמוד המצב"
PROBE = "infra/cloudflare/uptime-probe/"  # the one check whose last run is public
PAGE = "https://status.mehamakor.co.il/"
PAGE_LATE = dt.timedelta(minutes=90)  # it runs every 30, so three were missed
ELSEWHERE = "לא נקרא מכאן: "  # and then where to look
DECIDED = ("מושהית", "כובתה", "ידנית")  # a person's decision, no run to read
DATE = re.compile(r"\d{1,2}/\d{1,2}|\d{4}-\d{2}|#\d{3,}|מהמיזוג|מהעלייה")
MAX_PAGES = 5


class Row(NamedTuple):
    line: int
    name: str
    where: str
    state: str


class Target(NamedTuple):
    workflow: str
    event: str
    job: str  # the display name the API gives, "" for the whole workflow
    max_age: int | None  # days; None = no schedule, so it is never late


def rows(text: str) -> list[Row]:
    out, on = [], False
    for n, line in enumerate(text.splitlines(), 1):
        cells = [c.strip() for c in re.split(r"(?<!\\)\|", line)]
        if not line.startswith("|") or len(cells) != 8:
            on = False
        elif cells[5] == "מצב":
            on = True
        elif on and set(cells[1]) - set("-: "):
            out.append(Row(n, cells[1].strip("*"), cells[3], cells[5]))
    return out


def days_between(cron: str) -> int:
    """The longest wait between two runs of this cron, in days."""
    _, _, dom, month, dow = cron.split()
    if dow != "*":
        return 7
    if dom != "*":
        return 31 if month == "*" else 31 * 12 // len(month.split(","))
    return 1


def target(row: Row, folder: Path) -> Target | None:
    """What to ask GitHub for this row; None when it names no workflow or job."""
    named = re.search(r"`(?:\.github/workflows/)?([\w-]+\.yml)`", row.where)
    if not named or not (folder / named[1]).is_file():
        return None
    text = (folder / named[1]).read_text(encoding="utf-8")
    crons = re.findall(r"^\s*- cron:\s*[\"']([^\"']+)[\"']", text, re.M)
    job = ""
    by_id = re.search(r"\(job (\w+)\)", row.where)
    by_name = re.search(r"משימה «([^»]+)»", row.where)
    if by_id:
        block = re.search(rf"^  {by_id[1]}:\n((?:    .*\n|\s*\n|  #.*\n)*)", text, re.M)
        if not block:
            return None
        title = re.search(r"^    name:\s*(.+)$", block[1], re.M)
        job = title[1].strip().strip("\"'") if title else by_id[1]
        own = re.findall(r"github\.event\.schedule == '([^']+)'", block[1])
        crons = own or crons
    elif by_name:
        job = by_name[1]
        if job not in text:
            return None
    if not crons:
        return Target(named[1], "pull_request", job, None)
    wait = min(days_between(c) for c in crons)
    return Target(named[1], "schedule", job, wait + 1)


def typed_states(text: str, folder: Path) -> list[str]:
    """Rows whose state was typed: offline, for the guard on every PR."""
    out = []
    for r in rows(text):
        readable = target(r, folder) is not None
        decided = r.state.strip("*").startswith(DECIDED)
        if DATE.search(r.state):
            why = "a typed date or PR number"
        elif r.state == FROM_RUN:
            why = "" if readable else "it names no workflow file and job that exist"
        elif r.state == FROM_PAGE:
            why = "" if PROBE in r.where else f"only the check in `{PROBE}` has a page"
        elif readable and not decided:
            why = f"it runs on GitHub, so write «{FROM_RUN}»"
        elif decided or (r.state.startswith(ELSEWHERE) and r.state != ELSEWHERE.strip()):
            why = ""
        else:
            why = f"write «{ELSEWHERE}<where to look>», or the decision: {', '.join(DECIDED)}"
        if why:
            out.append(f"line {r.line}, {r.name}: «{r.state}»: {why}")
    return out


def reader(since: Callable[[], str], get: Callable[[str], dict] = gh_json) -> Callable[[str], dict]:
    """check_tracker reads 30 runs; recurring-checks.yml has more than that in a
    month. This reads back to `since`, and asks for each address once."""
    seen: dict[str, dict] = {}

    def read(path: str) -> dict:
        if "/runs?" in path:
            path = path.replace("per_page=30", "per_page=100") + f"&created=%3E%3D{since()}"
        if path not in seen:
            got = get(path)
            runs = got.get("workflow_runs")
            page = 2
            while runs is not None and len(runs) < got["total_count"] and page <= MAX_PAGES:
                more = get(f"{path}&page={page}")["workflow_runs"]
                if not more:
                    break
                runs += more
                page += 1
            seen[path] = got
        return seen[path]

    return read


def is_new(t: Target, born: str, today: dt.date, get: Callable[[str], dict], api: str) -> bool:
    """The workflow or the job is younger than one wait, so it was not due yet."""
    if t.max_age and (today - dt.date.fromisoformat(born[:10])).days <= t.max_age:
        return True
    runs = get(f"{api}/workflows/{t.workflow}/runs?event={t.event}&status=completed&per_page=30")["workflow_runs"]
    if not runs or not t.job:
        return False
    oldest = get(f"{api}/runs/{runs[-1]['id']}/jobs?per_page=100")["jobs"]
    return not any(j["name"].startswith(t.job) for j in oldest)


def state(t: Target, known: dict[str, dict], today: dt.date, get: Callable[[str], dict]) -> tuple[str, str]:
    """(kind, sentence). Kinds: ok, failed, late, never, new, off, unread."""
    api = f"repos/{REPO}/actions"
    wf = known.get(t.workflow)
    if not wf or wf["state"] != "active":
        return "off", f"ה-workflow כבוי ב-GitHub ({wf['state'] if wf else 'לא נמצא'})"
    try:
        run = last_real_run({"workflow": t.workflow, "event": t.event, "job": t.job}, REPO, get)
        if run is None:
            return ("new", "חדשה, עוד לא הגיע זמנה") if is_new(t, wf["created_at"], today, get, api) else ("never", "לא רצה")
        result = run["conclusion"]
        if t.job:
            jobs = get(f"{api}/runs/{run['id']}/jobs?per_page=100")["jobs"]
            done = {j["conclusion"] for j in jobs if j["name"].startswith(t.job)} - {"skipped", "cancelled"}
            result = "success" if done == {"success"} else "failure"
    except (RuntimeError, OSError, subprocess.TimeoutExpired, ValueError, KeyError) as exc:
        return "unread", f"לא הצלחתי לקרוא מ-GitHub ({exc})"
    day = run["created_at"][:10]
    if result != "success":
        return "failed", f"נכשלה ב-{day}, {run['html_url']}"
    if t.max_age and (today - dt.date.fromisoformat(day)).days > t.max_age:
        return "late", f"רצה לאחרונה ב-{day}, וצריכה לרוץ לפחות פעם ב-{t.max_age} ימים"
    return "ok", f"עברה ב-{day}"


def read_page() -> str:
    request = urllib.request.Request(PAGE, headers={"User-Agent": "recurring-checks-status"})
    with urllib.request.urlopen(request, timeout=20) as answer:  # a constant https address
        return answer.read().decode("utf-8")


def page_state(now: dt.datetime, read: Callable[[], str] = read_page) -> tuple[str, str]:
    """When the Cloudflare check last ran. A part that is down has its own issue."""
    try:
        html = read()
        box = re.search(r'<div class="now">.*?</div>', html, re.S)
        at = re.search(r'<time datetime="([^"]+)"', box[0]) if box else None
        if not box or not at:
            return "unread", f"אין בעמוד {PAGE} שעה של בדיקה אחרונה"
        ran = dt.datetime.fromisoformat(at[1].replace("Z", "+00:00"))
        late = now - ran > PAGE_LATE
    except (OSError, ValueError, TypeError) as exc:
        return "unread", f"לא הצלחתי לקרוא את {PAGE} ({exc})"
    when = f"{ran:%Y-%m-%d %H:%M} UTC"
    return ("late", f"רצה לאחרונה ב-{when}, וצריכה לרוץ כל חצי שעה") if late else ("ok", f"רצה ב-{when}")


def reported_elsewhere(t: Target, kind: str, root: Path) -> bool:
    """The weekly tracker covers its own list; a red run of a watched workflow
    has its own issue (scheduled-failure-alert.yml)."""
    for wf in read_tsv(root / "docs/checks/automated.tsv")[1]:
        if wf["workflow"] == t.workflow and wf["job"] == t.job:
            return True
    if kind != "failed":
        return False
    title = re.search(r"^name:\s*(.+)$", (root / ".github/workflows" / t.workflow).read_text(encoding="utf-8"), re.M)
    watched = (root / ".github/workflows/scheduled-failure-alert.yml").read_text(encoding="utf-8")
    return bool(title) and f'- "{title[1].strip().strip(chr(34))}"' in watched


def main() -> int:
    ap = argparse.ArgumentParser(description="last run of every check in the register")
    ap.add_argument("--weekly", action="store_true", help="only problems nobody else reports")
    weekly = ap.parse_args().weekly
    folder = ROOT / ".github/workflows"
    listed = rows((ROOT / "docs/ops/recurring-checks.md").read_text(encoding="utf-8"))
    wanted = [(r, t) for r in listed if r.state == FROM_RUN and (t := target(r, folder))]
    if not wanted:
        print("recurring checks: no row to read, so nothing was checked")
        return 2
    today = dt.datetime.now(dt.timezone.utc).date()
    try:
        found = gh_json(f"repos/{REPO}/actions/workflows?per_page=100")["workflows"]
    except (RuntimeError, OSError, subprocess.TimeoutExpired, ValueError, KeyError) as exc:
        print(f"CHECK unread: GitHub did not answer ({exc})")
        return 1
    known = {w["path"].rsplit("/", 1)[-1]: w for w in found if w["path"].startswith(".github/")}
    wait = [1]
    get = reader(lambda: (today - dt.timedelta(days=wait[0])).isoformat())
    bad = 0
    for row, t in wanted:
        # One window per length of wait, so a daily check does not read a quarter.
        wait[0] = (t.max_age or 60) + 7
        kind, text = state(t, known, today, get)
        problem = kind not in ("ok", "new")
        if weekly and (not problem or reported_elsewhere(t, kind, ROOT)):
            continue
        bad += problem
        print(f"CHECK {kind}: {row.name} (`{t.workflow}`): {text}")
    for row in listed:
        if row.state == FROM_PAGE:
            kind, text = page_state(dt.datetime.now(dt.timezone.utc))
            bad += kind != "ok"
            if kind != "ok" or not weekly:
                print(f"CHECK {kind}: {row.name}: {text}")
    if not weekly:
        for row in listed:
            if row.state not in (FROM_RUN, FROM_PAGE):
                print(f"NOT READ: {row.name}: {row.state}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
