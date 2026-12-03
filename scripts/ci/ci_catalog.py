"""docs/CI_CATALOG.md — one page that says every automated check: what it is
for, when it runs, and who acts on a red.

Two sources, joined per workflow file:
  1. `.github/workflows/*.yml` (read only, never written): the name, the
     events that start it, its crons, its job count, and whether a newer run
     cancels an older one. These are facts the file states, so they are read,
     not written by hand.
  2. `docs/ci/catalog.tsv` (hand-written): the layer, what it checks in plain
     Hebrew, who acts on a red, whether it can block a merge, and its state in
     GitHub (a workflow can be switched off in the Actions tab, which no file
     in the repo shows).

`tests/test_ci_catalog.py` fails when a workflow has no catalog row, a row
names a file that is gone, or the generated block is stale.

  python scripts/ci/ci_catalog.py            # rewrite the generated block
  python scripts/ci/ci_catalog.py --check    # exit 1 if stale (what the test does)
  python scripts/ci/ci_catalog.py --live     # compare the `state` column with
                                             # GitHub (needs `gh`, network)

The workflow files are parsed line by line, not with a YAML library: the repo
has none as a direct dependency, and the handful of keys read here sit at
fixed indents in every file (checked 03/12/2026 on all 21).
"""

from __future__ import annotations

import csv
import json
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
WORKFLOWS = REPO / ".github" / "workflows"
REGISTRY = REPO / "docs" / "ci" / "catalog.tsv"
DOC = REPO / "docs" / "CI_CATALOG.md"
BEGIN = "<!-- BEGIN GENERATED: ci-catalog (scripts/ci/ci_catalog.py) -->"
END = "<!-- END GENERATED -->"

LAYERS = [
    "שער מיזוג",
    "בדיקה ב-PR",
    "אחרי מיזוג",
    "ניטור מתוזמן",
    "תחזוקה",
    "כלי ידני",
]
STATES = {"active": "פעיל", "disabled_manually": "כבוי ב-GitHub"}
REGISTRY_COLUMNS = ["file", "layer", "checks", "on_red", "blocks_merge", "state"]

EVENT_HE = {
    "pull_request": "PR",
    "pull_request_target": "PR (target)",
    "push": "push",
    "schedule": "תזמון",
    "workflow_dispatch": "ידני",
    "workflow_run": "אחרי workflow אחר",
    "deployment_status": "סטטוס פריסה",
    "issue_comment": "תגובה",
}


@dataclass
class Event:
    name: str
    branches: list[str] = field(default_factory=list)
    types: list[str] = field(default_factory=list)
    paths: bool = False
    crons: list[str] = field(default_factory=list)
    workflows: list[str] = field(default_factory=list)


@dataclass
class Workflow:
    file: str
    name: str
    events: list[Event]
    jobs: int
    cancels_older: str  # "כן" / "לא" / "רק ב-PR" / "—"


# ── parsing ─────────────────────────────────────────────────────────────────


def _strip_comment(line: str) -> str:
    out, quote = [], None
    for ch in line:
        if quote:
            if ch == quote:
                quote = None
        elif ch in "'\"":
            quote = ch
        elif ch == "#":
            break
        out.append(ch)
    return "".join(out).rstrip()


def _unquote(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        return value[1:-1]
    return value


def _inline_list(value: str) -> list[str]:
    value = value.strip()
    if value.startswith("[") and value.endswith("]"):
        return [_unquote(v) for v in value[1:-1].split(",") if v.strip()]
    return [_unquote(value)] if value else []


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def _top_block(lines: list[str], key: str) -> list[str]:
    """The lines under a top-level `key:` (quoted or not), comments removed."""
    pattern = re.compile(rf"^[\"']?{re.escape(key)}[\"']?:(.*)$")
    out: list[str] = []
    inside = False
    for raw in lines:
        line = _strip_comment(raw)
        if not line.strip():
            continue
        if _indent(line) == 0:
            if inside:
                break
            m = pattern.match(line)
            if m:
                inside = True
                if m.group(1).strip():
                    out.append(" " + m.group(1).strip())  # `on: push`
            continue
        if inside:
            out.append(line)
    return out


class UnknownShape(ValueError):
    """A trigger written in a shape this parser does not read. Raised, not
    skipped: a silently dropped trigger would leave the page wrong and the
    drift test green, because both sides come from this parser."""


KNOWN_SUBKEYS = {"branches", "types", "paths", "paths-ignore", "workflows", "inputs"}


def _events(block: list[str]) -> list[Event]:
    if len(block) == 1 and _indent(block[0]) == 1:  # `on: push` / `on: [push, pull_request]`
        if block[0].strip().startswith("{"):
            raise UnknownShape(f"flow mapping under on: {block[0].strip()}")
        return [Event(e) for e in _inline_list(block[0])]
    events: list[Event] = []
    current: Event | None = None
    sub: str | None = None
    for line in block:
        ind, text = _indent(line), line.strip()
        if ind == 2 and not text.startswith("- "):
            key = text.partition(":")[0]
            current = Event(key.strip())
            events.append(current)
            sub = None
            continue
        if current is None:
            raise UnknownShape(f"indent {ind} before the first event: {text}")
        if ind == 4 and not text.startswith("- "):
            key, _, rest = text.partition(":")
            sub = key.strip()
            if sub not in KNOWN_SUBKEYS:
                raise UnknownShape(f"{current.name}: {sub}")
            if rest.strip().startswith("[") and not rest.strip().endswith("]"):
                raise UnknownShape(f"{current.name}: multi-line list under {sub}")
            if sub in ("paths", "paths-ignore"):
                current.paths = True
            if rest.strip():
                values = _inline_list(rest)
                if sub == "branches":
                    current.branches += values
                elif sub == "types":
                    current.types += values
                elif sub == "workflows":
                    current.workflows += values
            continue
        if ind not in (2, 4) and sub != "inputs" and not text.startswith("- "):
            raise UnknownShape(f"{current.name}: indent {ind}: {text}")
        if ind >= 4 and text.startswith("- "):
            item = text[2:].strip()
            if item.startswith("cron:"):
                current.crons.append(_unquote(item[len("cron:"):]))
            elif sub == "branches":
                current.branches.append(_unquote(item))
            elif sub == "types":
                current.types.append(_unquote(item))
            elif sub == "workflows":
                current.workflows.append(_unquote(item))
    return events


def _jobs(lines: list[str]) -> int:
    return sum(
        1
        for line in _top_block(lines, "jobs")
        if _indent(line) == 2 and line.strip().endswith(":")
    )


def _cancels_older(lines: list[str]) -> str:
    block = _top_block(lines, "concurrency")
    if not block:
        jobs = _top_block(lines, "jobs")
        if any(_indent(line) == 4 and line.strip() == "concurrency:" for line in jobs):
            return "ברמת job"
        return "—"
    for line in block:
        text = line.strip()
        if text.startswith("cancel-in-progress:"):
            value = text.split(":", 1)[1].strip()
            if value == "true":
                return "כן"
            if "labeled" in value:
                return "רק ריצת קוד"
            if value == "false":
                return "לא"
            if "pull_request" in value:
                return "רק ב-PR"
            return "לפי תנאי"
    return "לא"


def parse_workflow(path: Path) -> Workflow:
    lines = path.read_text(encoding="utf-8").splitlines()
    name = path.name
    for raw in lines:
        m = re.match(r"^name:\s*(.+)$", _strip_comment(raw))
        if m:
            name = _unquote(m.group(1))
            break
    return Workflow(
        file=path.name,
        name=name,
        events=_events(_top_block(lines, "on")),
        jobs=_jobs(lines),
        cancels_older=_cancels_older(lines),
    )


def workflows(root: Path = WORKFLOWS) -> list[Workflow]:
    files = sorted([*root.glob("*.yml"), *root.glob("*.yaml")])
    return [parse_workflow(p) for p in files]


# ── registry ────────────────────────────────────────────────────────────────


def registry(path: Path = REGISTRY) -> dict[str, dict[str, str]]:
    rows: dict[str, dict[str, str]] = {}
    with path.open(encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh, delimiter="\t"):
            if row["file"] in rows:
                raise ValueError(f"{path.name}: {row['file']} appears twice")
            rows[row["file"]] = row
    return rows


def registry_problems(wfs: list[Workflow], rows: dict[str, dict[str, str]]) -> list[str]:
    problems: list[str] = []
    files = {w.file for w in wfs}
    for f in sorted(files - rows.keys()):
        problems.append(f"{f}: no row in docs/ci/catalog.tsv")
    for f in sorted(rows.keys() - files):
        problems.append(f"docs/ci/catalog.tsv: {f} names a workflow that is gone")
    for f, row in sorted(rows.items()):
        missing = [c for c in REGISTRY_COLUMNS if not (row.get(c) or "").strip()]
        if missing:
            problems.append(f"docs/ci/catalog.tsv: {f} has empty {', '.join(missing)}")
        if row.get("layer") not in LAYERS:
            problems.append(f"docs/ci/catalog.tsv: {f} layer {row.get('layer')!r} not in {LAYERS}")
        if row.get("state") not in STATES:
            problems.append(f"docs/ci/catalog.tsv: {f} state {row.get('state')!r} not in {list(STATES)}")
    return problems


# ── rendering ───────────────────────────────────────────────────────────────


def _event_text(e: Event) -> str:
    label = EVENT_HE.get(e.name, e.name)
    bits: list[str] = []
    if e.crons:
        bits.append(", ".join(f"`{c}`" for c in e.crons) + " UTC")
    if e.branches:
        bits.append("→ " + "/".join(e.branches))
    if e.types:
        bits.append("(" + ", ".join(e.types) + ")")
    if e.workflows:
        bits.append("אחרי " + ", ".join(e.workflows))
    if e.paths:
        bits.append("רק כשקבצים מסוימים השתנו")
    return label + (" " + " ".join(bits) if bits else "")


def _cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ").strip()


def render(wfs: list[Workflow], rows: dict[str, dict[str, str]]) -> str:
    by_file = {w.file: w for w in wfs}
    active = [f for f in by_file if rows.get(f, {}).get("state") == "active"]
    on_pr = [f for f in active if any(e.name.startswith("pull_request") for e in by_file[f].events)]
    scheduled = [f for f in active if any(e.crons for e in by_file[f].events)]
    manual_only = [
        f for f in active if {e.name for e in by_file[f].events} == {"workflow_dispatch"}
    ]
    off = [f for f in by_file if rows.get(f, {}).get("state") == "disabled_manually"]
    out = [
        f"{len(wfs)} workflows · {len(active)} פעילים · {len(off)} כבויים ב-GitHub · "
        f"{len(on_pr)} רצים על PR · {len(scheduled)} מתוזמנים · {len(manual_only)} ידניים בלבד.",
        "",
    ]
    for layer in LAYERS:
        files = [f for f in sorted(by_file) if rows.get(f, {}).get("layer") == layer]
        out.append(f"### {layer}")
        out.append("")
        if not files:
            out.append("אין.")
            out.append("")
            continue
        out.append("| קובץ | שם | מה זה בודק | מתי רץ | jobs | ריצה חדשה מבטלת ישנה | חוסם מיזוג | מי מטפלת באדום | מצב |")
        out.append("|---|---|---|---|---|---|---|---|---|")
        for f in files:
            w, r = by_file[f], rows[f]
            when = "<br>".join(_cell(_event_text(e)) for e in w.events) or "—"
            out.append(
                f"| `{f}` | {_cell(w.name)} | {_cell(r['checks'])} | {when} | {w.jobs} | "
                f"{w.cancels_older} | {_cell(r['blocks_merge'])} | {_cell(r['on_red'])} | "
                f"{STATES.get(r['state'], r['state'])} |"
            )
        out.append("")
    return "\n".join(out).strip("\n")


def build() -> str:
    return render(workflows(), registry())


def generated_block(text: str) -> str:
    return text[text.index(BEGIN) + len(BEGIN) : text.index(END)].strip("\n")


def write() -> None:
    current = DOC.read_text(encoding="utf-8")
    head = current[: current.index(BEGIN) + len(BEGIN)]
    DOC.write_text(f"{head}\n{build()}\n{current[current.index(END):]}", encoding="utf-8")


def live_state_problems() -> list[str]:
    raw = subprocess.run(
        ["gh", "api", "repos/{owner}/{repo}/actions/workflows?per_page=100"],
        check=True, capture_output=True, text=True, cwd=REPO,
    ).stdout
    live = {
        Path(w["path"]).name: w["state"]
        for w in json.loads(raw)["workflows"]
        if w["path"].startswith(".github/workflows/")
    }
    rows = registry()
    return [
        f"{f}: catalog says {rows[f]['state']}, GitHub says {state}"
        for f, state in sorted(live.items())
        if f in rows and rows[f]["state"] != state
    ]


def main(argv: list[str]) -> int:
    wfs, rows = workflows(), registry()
    problems = registry_problems(wfs, rows)
    if "--live" in argv:
        problems += live_state_problems()
    if problems:
        print("\n".join(problems))
        return 1
    if "--check" in argv or "--live" in argv:
        stale = generated_block(DOC.read_text(encoding="utf-8")) != render(wfs, rows)
        if stale:
            print("docs/CI_CATALOG.md is stale: python scripts/ci/ci_catalog.py")
        return int(stale)
    write()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
