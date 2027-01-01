"""docs/CI_CATALOG.md — one page that says every automated check: what it is
for, when it runs, and who acts on a red.

Three generated tables: the workflows, the test layers in the code
(docs/ci/test-layers.tsv), and every guard in scripts/checks/ with the
`Purpose:` line of its own header. A guard with no such line is an error, so is one
whose header does not say what it cannot see (`Does NOT:`), and so
is a table that was not regenerated (scripts/merge-staging.sh does it).

The workflows table joins two sources per file:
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
  python scripts/ci/ci_catalog.py --counts   # print how many test files per layer
  python scripts/ci/ci_catalog.py --live     # compare the `state` column with
                                             # GitHub (needs `gh`, network)

The workflow files are parsed line by line, not with a YAML library: the repo
has none as a direct dependency, and the handful of keys read here sit at
fixed indents in every file (checked 03/12/2026 on all 21).
"""

from __future__ import annotations

import csv
import json
import os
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
TEST_LAYERS = REPO / "docs" / "ci" / "test-layers.tsv"
TL_BEGIN = "<!-- BEGIN GENERATED: test-layers (scripts/ci/ci_catalog.py) -->"
TL_END = "<!-- END GENERATED: test-layers -->"
GUARDS = REPO / "scripts" / "checks"
G_BEGIN = "<!-- BEGIN GENERATED: guards (scripts/ci/ci_catalog.py) -->"
G_END = "<!-- END GENERATED: guards -->"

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

# MEH-4248: test levels after Microsoft's L0-L3 (what a test may depend on).
LEVELS = {
    "L0": "בלי שרת ובלי רשת, שניות",
    "L1": "עם מסד נתונים של בדיקות",
    "L2": "דפדפן מול אתר שרץ",
    "L3": "מול staging או ריצה ארוכה, לא בכל PR",
}
TEST_LAYER_COLUMNS = ["level", "layer", "glob", "catches", "job", "when"]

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
    # No totals line, for the reason in render_test_layers.
    by_file = {w.file: w for w in wfs}
    out: list[str] = []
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


def generated_block(text: str, begin: str = BEGIN, end: str = END) -> str:
    start = text.index(begin) + len(begin)
    return text[start : text.index(end, start)].strip("\n")


def _replace_block(text: str, begin: str, end: str, body: str) -> str:
    start = text.index(begin) + len(begin)
    return f"{text[:start]}\n{body}\n{text[text.index(end, start):]}"


def write() -> None:
    text = DOC.read_text(encoding="utf-8")
    text = _replace_block(text, BEGIN, END, build())
    text = _replace_block(text, TL_BEGIN, TL_END, build_test_layers())
    text = _replace_block(text, G_BEGIN, G_END, render_guards(guards()))
    DOC.write_text(text, encoding="utf-8")


# ── test layers (MEH-4248) ──────────────────────────────────────────────────


def layer_rows(path: Path = TEST_LAYERS) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh, delimiter="\t"))


def _jobs_of(row: dict[str, str]) -> list[str]:
    return [j.strip() for j in row["job"].split("·") if j.strip() not in ("", "—")]


def layer_files(row: dict[str, str], repo: Path = REPO) -> int | None:
    glob = (row.get("glob") or "").strip()
    if not glob:
        return None
    paths = [p for p in repo.glob(glob) if p.is_file()]
    if "*" not in glob and not glob.endswith(".txt"):  # one tool, not a set of tests
        return None
    if glob.endswith(".txt") and len(paths) == 1:  # a list of specs, one per line
        lines = paths[0].read_text(encoding="utf-8").splitlines()
        return sum(1 for ln in lines if ln.strip() and not ln.lstrip().startswith("#"))
    return len(paths)


def job_names(workflows_dir: Path = WORKFLOWS) -> set[str]:
    """Job display names (indent 4 under `jobs:`), with `${{ … }}` shard
    suffixes dropped: «Backend tests (pytest ${{ a }}/${{ b }})» → «Backend
    tests (pytest)». Step and artifact names sit deeper and are not read."""
    names = set()
    for p in workflows_dir.glob("*.y*ml"):
        for m in re.finditer(r"^    name:\s*(.+)$", p.read_text(encoding="utf-8"), re.M):
            raw = _unquote(_strip_comment(m.group(1)).strip())
            names.add(re.sub(r"\s*\$\{\{.*?\}\}(/\$\{\{.*?\}\})?", "", raw).strip())
    return names


def layer_problems(
    rows: list[dict[str, str]], repo: Path = REPO, workflows_dir: Path = WORKFLOWS
) -> list[str]:
    names = job_names(workflows_dir)
    problems: list[str] = []
    for row in rows:
        label = f"docs/ci/test-layers.tsv: {row.get('layer')!r}"
        if row.get("level") not in LEVELS:
            problems.append(f"{label} level {row.get('level')!r} not in {list(LEVELS)}")
        for col in ("layer", "catches", "job", "when"):
            if not (row.get(col) or "").strip():
                problems.append(f"{label} has empty {col}")
        glob = (row.get("glob") or "").strip()
        if glob and (not any(repo.glob(glob)) or layer_files(row, repo) == 0):
            problems.append(f"{label} glob {row['glob']!r} matches no file")
        for job in _jobs_of(row):
            if job not in names:
                problems.append(f"{label} job {job!r} is in no workflow")
    return problems


def render_test_layers(rows: list[dict[str, str]]) -> str:
    """No file counts here: every PR that added a test rewrote the same lines, so
    each landing knocked the others out of the merge queue. `--counts` prints them."""
    out = [
        "כמה קבצים בכל רמה: `python scripts/ci/ci_catalog.py --counts`.",
        "",
        "| רמה | שכבה | מה היא תופסת | איפה בקוד | איזה job מריץ | מתי |",
        "|---|---|---|---|---|---|",
    ]
    for r in rows:
        where = f"`{r['glob']}`" if r["glob"].strip() else "—"
        jobs = " · ".join(f"`{j}`" for j in _jobs_of(r)) or "—"
        out.append(
            f"| {r['level']} | {_cell(r['layer'])} | {_cell(r['catches'])} | {where} | "
            f"{jobs} | {_cell(r['when'])} |"
        )
    return "\n".join(out)


def layer_counts(rows: list[dict[str, str]], repo: Path = REPO) -> str:
    counts = [(r, layer_files(r, repo)) for r in rows]
    total = sum(n or 0 for _, n in counts) or 1
    out = [f"{r['level']} {r['layer']}: {'—' if n is None else n}" for r, n in counts]
    for lv in LEVELS:
        n = sum(k or 0 for r, k in counts if r["level"] == lv)
        out.append(f"{lv}: {n} ({round(100 * n / total)}%)")
    return "\n".join(out)


def build_test_layers() -> str:
    return render_test_layers(layer_rows())


# ── repo guards (scripts/checks/) ───────────────────────────────────────────


@dataclass
class Guard:
    file: str
    purpose: str  # "" when the header line is missing
    run_by: str
    runs: bool = True  # False for an .sh without +x, which run-all.sh skips
    limits: bool = True  # False when the header does not say what it cannot see


_COMMENT = re.compile(r"^\s*(?:#|//|\*) ?")
_COMMENT_LINE = re.compile(r"^\s*(?:#|//|/?\*)")
MAX_PURPOSE = 260
_FIELD = re.compile(r"^[A-Z][A-Za-z ]{2,20}:(\s|$)")


def purpose_of(text: str) -> str:
    """The first sentence of the `Purpose:` header (two when the first is only
    a few words, cut at MAX_PURPOSE characters), from a #, // or /** */
    comment or a docstring. "" when the first 40 lines have none."""
    lines = [_COMMENT.sub("", ln, count=1).rstrip() for ln in text.splitlines()[:60]]
    for i, line in enumerate(lines[:40]):
        m = re.match(r"\s*Purpose:\s*(.*)$", line)
        if not m:
            continue
        words = [m.group(1)]
        for nxt in lines[i + 1 :]:
            if not nxt.strip() or not nxt.startswith("  ") or _FIELD.match(nxt.strip()):
                break
            words.append(nxt.strip())
        full = " ".join(w for w in words if w)
        # «WARN until BLOCK_FROM, BLOCKING from that date.» says when, not what.
        full = re.sub(r"^(WARN|BLOCKING|FAIL)\b[^.]*\b(BLOCK_FROM|BLOCKING|design)\b[^.]*\.\s+", "", full)
        sentences = re.split(r"(?<=[a-zA-Z0-9)»`\"’'])\.\s+(?=[A-Z(«`])", full.strip())
        said = sentences[0]
        if len(said) < 70 and len(sentences) > 1:
            said += ". " + sentences[1]
        if len(said) > MAX_PURPOSE:
            return said[:MAX_PURPOSE].rsplit(" ", 1)[0] + "…"
        return said.rstrip(".") + "." if said else ""
    return ""


# MEH-4821 (Sapir 01/01/2027): the bugs that came back had a check that read only
# the places already listed in it, and nobody knew. What a check cannot see stands
# in its header, where whoever trusts its green reads it.
_LIMITS = re.compile(r"^(?:#|//| *\*)? *(?:Does NOT|KNOWN (?:GAP|LIMIT)S?|Blind spots?|LIMITS?)\b", re.I | re.M)


def says_its_limits(text: str) -> bool:
    return bool(_LIMITS.search(text))


def guards(
    root: Path = GUARDS, workflows_dir: Path = WORKFLOWS, package_json: Path = REPO / "frontend" / "package.json"
) -> list[Guard]:
    """Every check script in scripts/checks/. An *.sh runs in the Repo guards
    job (run-all.sh finds it). Any other script is listed with the workflow
    that calls it, or as manual; one that only a guard calls is that guard's
    own helper and gets no row."""
    yml = {
        p.name: "\n".join(_strip_comment(ln) for ln in p.read_text(encoding="utf-8").splitlines())
        for p in sorted(workflows_dir.glob("*.y*ml"))
    }
    npm = json.loads(package_json.read_text(encoding="utf-8")).get("scripts", {}) if package_json.is_file() else {}
    scripts = {
        p: p.read_text(encoding="utf-8", errors="replace")
        for p in sorted(root.iterdir())
        if p.suffix in (".sh", ".mjs", ".py", ".cjs") and ".test." not in p.name
    }
    code = {
        p: "\n".join(
            ln
            for ln in re.sub(r'"""[\s\S]*?"""', "", body, count=1).splitlines()  # the module docstring
            if not _COMMENT_LINE.match(ln)
        )
        for p, body in scripts.items()
    }
    out: list[Guard] = []
    for path, text in scripts.items():
        if path.name == "run-all.sh":
            continue
        if path.suffix == ".sh":
            out.append(Guard(path.name, purpose_of(text), "Repo guards", os.access(path, os.X_OK), says_its_limits(text)))
            continue
        aliases = [path.name, *(f"npm run {n}" for n, cmd in npm.items() if path.name in cmd)]
        callers = [
            f for f, body in yml.items()
            if any(re.search(rf"{re.escape(a)}(?![\w:.-])", body) for a in aliases)
        ]
        used = re.compile(
            rf"^(?!\s*(?:echo|printf|print)\b).*(?:\b(?:python3?|node|bash|source)\b.*{re.escape(path.name)}"
            rf"|\b(?:import|from) {re.escape(path.stem)}\b)",
            re.M,
        )
        if not callers and any(p != path and used.search(body) for p, body in code.items()):
            continue
        out.append(Guard(path.name, purpose_of(text), ", ".join(f"`{c}`" for c in callers) or "ידני", limits=says_its_limits(text)))
    return out


def guard_problems(rows: list[Guard]) -> list[str]:
    if not rows:
        return ["scripts/checks/: no guard found, so the guards table would be empty"]
    return [
        f"scripts/checks/{g.file}: not executable, so run-all.sh skips it (chmod +x)"
        for g in rows
        if not g.runs
    ] + [
        f"scripts/checks/{g.file}: no `Purpose:` line in its first 40 lines (scripts/checks/README.md)"
        for g in rows
        if not g.purpose
    ] + [
        f"scripts/checks/{g.file}: no `Does NOT:` line, so nobody knows which places or cases it "
        "never looks at; write them in the header (scripts/checks/README.md)"
        for g in rows
        if not g.limits
    ]


def render_guards(rows: list[Guard]) -> str:
    out = ["| סקריפט | מה הוא תופס | מי מריץ |", "|---|---|---|"]
    out += [
        f"| [`{g.file}`](../scripts/checks/{g.file}) | {_cell(g.purpose)} | {g.run_by} |" for g in rows
    ]
    return "\n".join(out)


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
    if "--counts" in argv:
        print(layer_counts(layer_rows()))
        return 0
    wfs, rows = workflows(), registry()
    guard_rows = guards()
    problems = registry_problems(wfs, rows) + layer_problems(layer_rows()) + guard_problems(guard_rows)
    if "--live" in argv:
        problems += live_state_problems()
    if problems:
        print("\n".join(problems))
        return 1
    if "--check" in argv or "--live" in argv:
        text = DOC.read_text(encoding="utf-8")
        stale = generated_block(text) != render(wfs, rows) or (
            generated_block(text, TL_BEGIN, TL_END) != build_test_layers()
        ) or generated_block(text, G_BEGIN, G_END) != render_guards(guard_rows)
        if stale:
            print("docs/CI_CATALOG.md is stale: python scripts/ci/ci_catalog.py")
        return int(stale)
    write()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
