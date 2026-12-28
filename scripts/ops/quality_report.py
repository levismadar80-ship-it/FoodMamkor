#!/usr/bin/env python3
"""The monthly code-quality report: today's numbers next to last month's, no AI.

Sapir, 23/12/2026, approved it with the rest of the missing pieces (MEH-4467).
Every number here is already guarded per PR somewhere; what no guard shows is
the direction over a month, which files are both big and changed all the time,
which test files repeat each other (the monthly clean-up, Sapir 25/12/2026), and
which files change together with no import between them (Sapir 26/12/2026). It reads git only: the baselines the ratchets keep, and the source, at
two commits. It blocks nothing and writes nothing.

    python3 scripts/ops/quality_report.py [--days 30] [--today YYYY-MM-DD]

Needs the full history (actions/checkout with fetch-depth: 0). Exit 0 = the
report was printed, 2 = it could not be made (said on stderr).
"""
from __future__ import annotations

import argparse
import ast
import datetime as dt
import io
import json
import re
import subprocess
import sys
import tarfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = re.compile(r"^(backend/app/.*\.py|frontend/(app|components|lib|hooks)/.*\.(jsx?|tsx?|mjs))$")
TEST = re.compile(r"^(tests/(.*/)?(test_|_.*__p\d+)[^/]*\.py|frontend/.*\.(test|spec)\.(jsx?|tsx?))$")
GENERATED = "frontend/lib/generated/"
BASELINES = "scripts/checks"
COGNITIVE = "sonarjs/cognitive-complexity"
BIG = 1000
COMPLEX = 20
CHURN_DAYS = 90
TOP = 10
ALIKE = 0.5
TOGETHER_TIMES = 6
TOGETHER_MAX = 20

PATHS = ["backend/app", "frontend/app", "frontend/components", "frontend/lib", "frontend/hooks", "tests", "frontend/__tests__", "frontend/e2e", BASELINES, ".github/workflows/pr-checks.yml"]

Snapshot = dict[str, str]


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def is_source(path: str) -> bool:
    return bool(SOURCE.match(path)) and not path.startswith(GENERATED)


def snapshot(commit: str) -> Snapshot:
    """path -> text of the product source, the tests and the ratchet baselines at `commit`."""
    there = [p for p in PATHS if git("ls-tree", "--name-only", commit, "--", p)]
    out: Snapshot = {}
    with tarfile.open(fileobj=io.BytesIO(git("archive", commit, "--", *there))) as tar:
        for member in tar:
            name = member.name
            if member.isfile() and (is_source(name) or TEST.match(name) or name.startswith(BASELINES + "/") or name.endswith("pr-checks.yml")):
                out[name] = tar.extractfile(member).read().decode("utf-8", "replace")
    return out


def rows(snap: Snapshot, name: str) -> list[str] | None:
    """The data lines of a baseline, or None when that baseline did not exist yet."""
    text = snap.get(f"{BASELINES}/{name}")
    return None if text is None else [ln for ln in text.splitlines() if ln.strip() and not ln.startswith("#")]


def by_rule(snap: Snapshot, name: str) -> dict[str, int] | None:
    """rule -> total in product source, from a `file<TAB>rule<TAB>count` baseline.

    Tests and generated files are left out: both joined or left a baseline when
    its settings changed, which read as debt rising (tests, 401 lint rows) or
    falling (a generated file, 1,494 unused exports)."""
    data = rows(snap, name)
    if data is None:
        return None
    totals: Counter[str] = Counter()
    for line in data:
        path, rule, count = line.split("\t")
        if is_source(path):
            totals[rule] += int(count)
    return dict(totals)


def complexity(tree: ast.AST) -> list[int]:
    """Cyclomatic complexity per function, counted as radon does."""
    scores = []
    for fn in ast.walk(tree):
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        score = 1
        for node in ast.walk(fn):
            if isinstance(node, (ast.If, ast.For, ast.AsyncFor, ast.While, ast.IfExp, ast.ExceptHandler, ast.Assert, ast.match_case)):
                score += 1
            elif isinstance(node, ast.BoolOp):
                score += len(node.values) - 1
            elif isinstance(node, ast.comprehension):
                score += 1 + len(node.ifs)
        scores.append(score)
    return scores


def metrics(snap: Snapshot, rules: set[str]) -> dict[str, float | None]:
    """`rules`: the ESLint rules the older snapshot already counted. A rule that
    joined the ratchet since then brings its old debt with it, which is not a
    rise (November to December 2026: 375 to 5,751, nearly all of it new rules)."""
    source = {p: t for p, t in snap.items() if is_source(p)}
    tests = [t for p, t in snap.items() if TEST.match(p)]
    lines = sum(t.count("\n") for t in source.values())
    functions = [s for p, t in source.items() if p.endswith(".py") for s in complexity(ast.parse(t))]
    clones = rows(snap, "clone-baseline.txt")
    coverage = snap.get(f"{BASELINES}/coverage-ratchet-baseline.json")
    floor = re.search(r"coverage report --fail-under=(\d+)", snap.get(".github/workflows/pr-checks.yml", ""))
    eslint = by_rule(snap, "eslint-ratchet-baseline.tsv")
    dead = by_rule(snap, "lint-ratchet-baseline.tsv")
    return {
        "lines": lines,
        "test_files": len(tests),
        "test_ratio": round(100 * sum(t.count("\n") for t in tests) / lines) if lines else None,
        "big": sum(t.count("\n") > BIG for t in source.values()),
        "backend_complex": sum(s > COMPLEX for s in functions),
        "frontend_complex": (eslint or {}).get(COGNITIVE),
        "clones": None if clones is None else len(clones),
        "eslint": None if eslint is None or not rules else sum(n for rule, n in eslint.items() if rule in rules),
        "dead": None if dead is None else sum(dead.values()),
        "frontend_coverage": json.loads(coverage)["globalPct"] if coverage else None,
        "backend_coverage": int(floor.group(1)) if floor else None,
    }


# key, label, which direction is good (-1 down, +1 up, 0 neither)
LABELS = [
    ("lines", "שורות קוד באתר ובשרת", 0),
    ("test_files", "קבצי בדיקה", 0),
    ("test_ratio", "שורות בדיקה על כל 100 שורות קוד", 0),
    ("big", f"קבצים מעל {BIG:,} שורות", -1),
    ("backend_complex", f"פונקציות מסובכות מאוד בשרת (מעל {COMPLEX} הסתעפויות)", -1),
    ("frontend_complex", "נקודות סיבוך מעל המותר באתר", -1),
    ("clones", "זוגות קבצים עם קוד מועתק", -1),
    ("eslint", "חריגות ישנות מכללי הקוד באתר (רק כללים שנמדדו גם אז)", -1),
    ("dead", "קוד שאף אחד לא משתמש בו באתר", -1),
    ("frontend_coverage", "רף הכיסוי באתר, באחוזים", 1),
    ("backend_coverage", "רף הכיסוי בשרת, באחוזים", 1),
]


def show(value: float | None) -> str:
    return "אין נתון" if value is None else f"{value:,}"


def verdict(before: float | None, now: float | None, good: int) -> str:
    if before is None or now is None:
        return "אין למה להשוות"
    diff = round(now - before, 2)
    if not diff:
        return "בלי שינוי"
    size = f"{abs(diff):,}"
    word = f"עלה ב-{size}" if diff > 0 else f"ירד ב-{size}"
    if not good:
        return word
    return f"{word}, {'השתפר' if (diff > 0) == (good > 0) else 'הורע'}"


def churn(head: str, since: str) -> Counter[str]:
    """How many changes merged since `since` touched each file."""
    log = git("-c", "core.quotePath=false", "log", "--first-parent", "-m", "--no-renames", f"--since={since}T00:00:00Z", "--format=", "--name-only", head)
    return Counter(p for p in log.decode().splitlines() if is_source(p))


def hot_files(snap: Snapshot, changes: Counter[str]) -> list[tuple[str, int, int]]:
    """Files that still exist, by changes x lines: where a split pays back first."""
    scored = [(p, n, snap[p].count("\n")) for p, n in changes.items() if p in snap]
    return sorted(scored, key=lambda r: (-r[1] * r[2], r[0]))[:TOP]


def mentions(path: str, text: str) -> bool:
    """Does `text` import the file at `path`, by its name?"""
    name = Path(path).stem
    if name in ("page", "index", "route", "__init__"):
        name = Path(path).parent.name
    return bool(re.search(rf"\b(import|from|require)\b[^\n]*\b{re.escape(name)}\b", text))


def moving_together(snap: Snapshot, head: str, since: str) -> list[tuple[int, int, str, str]]:
    """(percent, times, file, file): files that change in the same commits though
    neither imports the other. Often one rule written in two places: a copy no
    text comparison sees. A place to look, not a verdict. A commit of more than
    TOGETHER_MAX source files says nothing about two of them and is left out."""
    log = git("-c", "core.quotePath=false", "log", "--no-merges", "--no-renames", f"--since={since}T00:00:00Z", "--format=%x00", "--name-only", head).decode()
    alone: Counter[str] = Counter()
    both: Counter[tuple[str, str]] = Counter()
    for commit in log.split("\0"):
        files = sorted({p for p in commit.splitlines() if is_source(p) and p in snap})
        if files and len(files) <= TOGETHER_MAX:
            alone.update(files)
            both.update((a, b) for i, a in enumerate(files) for b in files[i + 1:])
    found = []
    for (a, b), n in both.items():
        share = n / min(alone[a], alone[b])
        if n >= TOGETHER_TIMES and share >= ALIKE and not mentions(a, snap[b]) and not mentions(b, snap[a]):
            found.append((round(100 * share), n, a, b))
    return sorted(found, key=lambda r: (-r[0] * r[1], r[2], r[3]))


def render_together(pairs: list[tuple[int, int, str, str]]) -> str:
    out = ["", f"### קבצים שמשתנים יחד בלי קשר ביניהם ({CHURN_DAYS} ימים)", "", f"נמצאו {len(pairs)}. לפעמים זה אותו כלל שכתוב בשני מקומות, ואז כדאי שיהיה לו מקום אחד."]
    if pairs:
        out += ["", "| יחד | פעמים | קובץ | קובץ |", "|---|---|---|---|"]
        out += [f"| {share}% | {n} | `{a}` | `{b}` |" for share, n, a, b in pairs[:TOP]]
    return "\n".join(out)


def test_changes(old: str, head: str) -> tuple[int, int]:
    """(new test files, deleted test files); a renamed file is neither."""
    log = git("-c", "core.quotePath=false", "diff", "-M", "--diff-filter=AD", "--name-status", old, head, "--", "tests", "frontend").decode()
    kinds = Counter(line.split("\t")[0] for line in log.splitlines() if TEST.match(line.split("\t")[1]))
    return kinds["A"], kinds["D"]


def alike_tests(snap: Snapshot) -> list[tuple[int, str, str]]:
    """(percent, file, file): test files where at least ALIKE of the shorter one's lines are also in the other.

    A place to look and not a verdict: shared set-up counts too, so two files may
    look alike and check different things. Imports, comments and short lines are
    left out, and so is a line that more than 20 files share."""
    lines = {}
    for path, text in snap.items():
        if TEST.match(path):
            kept = {ln.strip() for ln in text.splitlines()}
            kept = {ln for ln in kept if len(ln) >= 20 and not ln.startswith(("import ", "from ", "//", "*", "#", "/*"))}
            if len(kept) >= 10:
                lines[path] = kept
    where: defaultdict[str, list[str]] = defaultdict(list)
    for path in sorted(lines):
        for line in lines[path]:
            where[line].append(path)
    shared = Counter((a, b) for paths in where.values() if len(paths) <= 20 for i, a in enumerate(paths) for b in paths[i + 1:])
    pairs = [(round(100 * n / min(len(lines[a]), len(lines[b]))), a, b) for (a, b), n in shared.items()]
    return sorted((p for p in pairs if p[0] >= 100 * ALIKE), key=lambda p: (-p[0], p[1], p[2]))


def render_tests(changes: tuple[int, int], alike: list[tuple[int, str, str]]) -> str:
    out = ["", "### ניקוי הבדיקות", "", f"נוספו {changes[0]:,} קבצי בדיקה ונמחקו {changes[1]:,}. זוגות דומים (לפחות {ALIKE:.0%} מהשורות של הקצר מביניהם): {len(alike)}."]
    if alike:
        out += ["", "מאחדים או מוחקים רק אחרי הוכחה ששום תקלה לא תחמוק (`.claude/rules/testing-specs.md`, «Monthly clean-up of tests»). קבצים דומים יכולים לבדוק דברים שונים.", "", "| דומים | קובץ | קובץ |", "|---|---|---|"]
        out += [f"| {n}% | `{a}` | `{b}` |" for n, a, b in alike[:TOP]]
    return "\n".join(out)


def releases(since: str) -> tuple[int, int] | None:
    """(releases, of them hotfixes) on main. A hotfix is counted by its title only."""
    if subprocess.run(["git", "rev-parse", "--verify", "--quiet", "origin/main"], cwd=ROOT, capture_output=True, check=False).returncode:
        return None
    log = git("log", "--first-parent", f"--since={since}T00:00:00Z", "--format=%s%x00", "origin/main").decode()
    entries = [e for e in log.split("\0") if e.strip()]
    return len(entries), sum("hotfix" in e.lower() for e in entries)


def render(now: dict, before: dict, hot: list, rel: tuple[int, int] | None, days: int) -> str:
    out = [f"דוח איכות קוד אוטומטי, בלי AI. ההשוואה היא למצב לפני {days} ימים.", "", "| מדד | לפני | עכשיו | שינוי |", "|---|---|---|---|"]
    out += [f"| {label} | {show(before[key])} | {show(now[key])} | {verdict(before[key], now[key], good)} |" for key, label, good in LABELS]
    out += ["", f"### קבצים גדולים שמשתנים הרבה ({CHURN_DAYS} ימים)", "", "כאן פיצול של קובץ חוסך הכי הרבה עבודה.", "", "| קובץ | שינויים | שורות |", "|---|---|---|"]
    out += [f"| `{path}` | {n} | {lines:,} |" for path, n, lines in hot]
    if rel:
        out += ["", f"עליות לאוויר ב-{days} הימים האחרונים: {rel[0]}, מתוכן {rel[1]} שהכותרת שלהן אומרת שהן תיקון דחוף."]
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--today", type=dt.date.fromisoformat, default=dt.datetime.now(dt.timezone.utc).date())
    args = ap.parse_args()
    if git("rev-parse", "--is-shallow-repository").strip() == b"true":
        print("quality report: this checkout is shallow, so last month cannot be read (use fetch-depth: 0)", file=sys.stderr)
        return 2
    since = (args.today - dt.timedelta(days=args.days)).isoformat()
    head = git("rev-parse", "HEAD").decode().strip()
    old = git("rev-list", "-1", "--first-parent", f"--before={since}T00:00:00Z", head).decode().strip()
    if not old:
        print(f"quality report: no commit older than {since}", file=sys.stderr)
        return 2
    gone = [p for p in PATHS if not git("ls-tree", "--name-only", head, "--", p)]
    if gone:  # a moved folder would otherwise read as code that shrank
        print(f"quality report: {', '.join(gone)} is not there any more; fix PATHS and SOURCE in this script", file=sys.stderr)
        return 2
    now = snapshot(head)
    quarter = (args.today - dt.timedelta(days=CHURN_DAYS)).isoformat()
    hot = hot_files(now, churn(head, quarter))
    before = snapshot(old)
    rules = set(by_rule(before, "eslint-ratchet-baseline.tsv") or {}) - {COGNITIVE}
    print(render(metrics(now, rules), metrics(before, rules), hot, releases(since), args.days))
    print(render_together(moving_together(now, head, quarter)))
    print(render_tests(test_changes(old, head), alike_tests(now)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
