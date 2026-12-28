"""check_tracker_changes.py: which checked rows went stale, and what was checked but never recorded.

Purpose:  Four questions the rows cannot answer about themselves (Sapir
          25/12/2026: «האם שרשורים אחרים מתעדים»):
          1. changed_since: a page, a shared part or a window was marked as checked and its own code changed after.
          2. pr_notes: a PR changed a checked page, says its screens were
             reviewed, and did not renew the page's row.
          3. claim: a PR says everything was checked and gives no count
             (Sapir 28/12/2026: never from memory).
          4. unrecorded: a report folder in the project files that no row names.
Touches:  nothing; reads the tree, git history and one listing of the audits folder.
Does NOT: see a page change that comes from a part shared by more than
          MAX_PAGES pages, from the text files or from the server: counting
          those, one day of merges marks 142 of 157 pages (measured 25/12/2026)
          and the list says nothing. States and site-wide rows have no file of
          their own, so they only expire by date.
Related:  check_tracker.py (report, view), checks-tracker-guard.sh (pr_notes),
          docs/checks/README.md, docs/checks/not-checks.tsv.
"""

from __future__ import annotations

import re
import subprocess
from collections import Counter
from pathlib import Path

CODE = {".js", ".jsx", ".ts", ".tsx"}
IMPORT = re.compile(r"""(?:from|import)\s*\(?\s*["']((?:@/|\.)[^"']+)["']""")
MAX_PAGES = 3
# A window draws the shared Dialog, a sheet on a phone (Popover), the shared
# «are you sure?» question, or is a dialog itself. Not a mention in a comment.
WINDOW = re.compile(
    r"""<[Dd]ialog\b|(?<!\[)role=\{?["'](?:alert)?dialog["']|\bsheetOnMobile\b|\buseAskFirst\("""
)
# «I checked everything», as a PR body writes it, and the line that backs it with numbers.
_DONE = r"(?:\b(?:checked|reviewed|opened|photographed|looked at)\b|נבדקו|נבדק|בדקתי|צילמתי)"
_WHOLE = (
    r"(?:\b(?:all|every)(?: of)?(?: the)?(?: \d+)?(?: shared)? (?:page|screen|component|part|window|button)s?\b"
    r"|\beverything\b|\bthe whole site\b"
    r"|(?<!\w)(?:הכל|הכול)(?!\w)|כל (?:\d+ )?(?:העמודים|הדפים|המסכים|הרכיבים|החלונות|הכפתורים|האתר))"
)
CLAIM = re.compile(rf"(?i){_DONE}[^.\n]{{0,40}}{_WHOLE}|{_WHOLE}[^.\n]{{0,40}}{_DONE}")
# «not all pages were checked», or a rule about checking: no claim that it was done.
NO_CLAIM = re.compile(
    r"(?i)\b(?:not|never|must|should|need|needs|will|when|if|before|unless|whether|that)\b|n't\b|(?<!\w)(?:לא|צריך|צריכים|חייב|אם|לפני|כש\w+)(?!\w)"
)
COUNTED = re.compile(
    r"(?im)^[>\s\-\[\]x]*checked:\W*(?:\d+ ?(?:of|/|מתוך) ?\d+\b.*\bnot checked:[ \t]*\S|n/a\W+\w.{9,})"
)
# A quoted text is kept whole, so accept="image/*" opens no comment.
COMMENT = re.compile(
    r"""("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|/\*.*?\*/|(?<![:\w])//[^\n]*""",
    re.DOTALL,
)
UI = "frontend/components/ui"
AUDITS = Path("/mnt/project-files/audits")
# A review that was done, as the PR bodies here write it: a heading or a line.
REVIEWED = re.compile(r"(?im)^[#>*\s-]*screenshot review\b(?!\W*(?:n/a|none|not ))")
TRACKED = re.compile(r"(?im)^[>*\s-]*tracked:\W*(?:\w.{9,})$")


def route_of(app: Path, page: Path) -> str:
    segs = page.parent.relative_to(app).parts
    return "/" + "/".join(s for s in segs if not re.fullmatch(r"\(.*\)", s))


def resolve(front: Path, source: Path, spec: str) -> Path | None:
    base = front / spec[2:] if spec.startswith("@/") else source.parent / spec
    names = [base, *(base.with_name(base.name + e) for e in sorted(CODE))]
    names += [base / f"index{e}" for e in sorted(CODE)]
    for name in names:
        if name.is_file() and name.suffix in CODE:
            return name.resolve()
    return None


def page_files(base: Path) -> dict[str, set[str]]:
    """Per route: its folder's code and every part it imports, at any depth,
    that at most MAX_PAGES pages use. Paths are relative to the repo."""
    base = base.resolve()
    front = base / "frontend"
    app = front / "app/[locale]"
    links: dict[Path, set[Path]] = {}

    def reach(start: set[Path]) -> set[Path]:
        seen, todo = set(start), list(start)
        while todo:
            f = todo.pop()
            if f not in links:
                specs = IMPORT.findall(f.read_text(encoding="utf-8"))
                links[f] = {r for s in specs if (r := resolve(front, f, s))}
            new = links[f] - seen
            seen |= new
            todo += new
        return seen

    pages = {}
    for page in app.rglob("page.*"):
        if page.suffix in CODE:
            near = {
                f.resolve()
                for f in page.parent.iterdir()
                if f.is_file() and f.suffix in CODE
            }
            pages[route_of(app, page)] = (near, reach(near))
    used = Counter(f for _, files in pages.values() for f in files)
    return {
        route: {
            str(f.relative_to(base)) for f in files if f in near or used[f] <= MAX_PAGES
        }
        for route, (near, files) in pages.items()
    }


def parts_on_disk(base: Path) -> dict[str, str]:
    """Each shared part (components/ui) and the file it lives in."""
    return {
        f"ui/{f.stem}": f"{UI}/{f.name}" for f in sorted((base / UI).glob("*.[jt]sx"))
    }


def windows_on_disk(base: Path) -> dict[str, str]:
    """Each file that opens a window over the page: one row per file, whatever
    the number of windows in it. The files of components/ui are parts, not windows."""
    out = {}
    front = base / "frontend"
    found = (
        f for top in ("app", "components", "lib") for f in (front / top).rglob("*")
    )
    for f in sorted(found):
        path = str(f.relative_to(base))
        if f.suffix not in CODE or path.startswith(UI):
            continue
        if WINDOW.search(COMMENT.sub(r"\1", f.read_text(encoding="utf-8"))):
            out[path.removeprefix("frontend/").rsplit(".", 1)[0]] = path
    return out


def git(base: Path, *args: str) -> str | None:
    got = subprocess.run(
        ["git", "-c", "core.quotepath=off", *args],
        cwd=base,
        capture_output=True,
        text=True,
    )
    return got.stdout.strip() if got.returncode == 0 else None


def seen_at(base: Path, row: dict) -> str | None:
    """The commit that was looked at. A branch commit is gone after a squash
    merge; then the commit that brought the row in is the nearest one, and only
    a full clone knows it."""
    if git(base, "cat-file", "-e", f"{row['commit']}^{{commit}}") is not None:
        return row["commit"]
    if git(base, "rev-parse", "--is-shallow-repository") != "false":
        return None
    line = f"{row['_line']},{row['_line']}"
    path = str(row["_path"].relative_to(base))
    blame = git(base, "blame", "--porcelain", "-L", line, "HEAD", "--", path)
    return blame.split()[0] if blame else None


def changed_since(base: Path, rows: list[dict]) -> tuple[list[dict], int]:
    """(checked page, part and window rows whose own code changed after the check, how many rows
    this clone could not compare: «not measured» is not «unchanged»)."""
    files = page_files(base)
    for named in (parts_on_disk(base), windows_on_disk(base)):
        files |= {item: {path} for item, path in named.items()}
    diffs: dict[str, set[str]] = {}
    out, unread = [], 0
    for row in rows:
        if row["kind"] not in {"page", "part", "window"} or row["result"] not in {
            "passed",
            "found",
        }:
            continue
        sha = seen_at(base, row)
        if sha is None:
            unread += 1
            continue
        if sha not in diffs:
            names = git(base, "diff", "--name-only", sha, "HEAD", "--", "frontend")
            diffs[sha] = set((names or "").splitlines())
        if files.get(row["item"], set()) & diffs[sha]:
            out.append(row)
    return out, unread


def pr_notes(base: Path, rows: list[dict], body: str, changed: set[str]) -> list[str]:
    """The «look» rows a PR should renew: it changed a checked page and its
    body says the screens were reviewed. A PR that edits any row, or carries a
    `Tracked:` line, has answered."""
    if any(c.startswith(("docs/checks/rows/", "docs/checks/marks/")) for c in changed):
        return []
    if not REVIEWED.search(body) or TRACKED.search(body):
        return []
    files = page_files(base)
    return sorted(
        r["item"]
        for r in rows
        if r["kind"] == "page"
        and r["check"] == "look"
        and r["result"] in {"passed", "found"}
        and files.get(r["item"], set()) & changed
    )


def claim(body: str) -> str:
    """The sentence that says everything was checked, when no
    `Checked: N of M, not checked: …` (or `Checked: n/a, <why>`) line backs it;
    empty otherwise."""
    plain = re.sub(r"[*_`]", "", body)
    if COUNTED.search(plain):
        return ""
    # A sentence wrapped over two lines is one sentence; a list item starts a new one.
    joined = re.sub(r"(?<=[^\n.])\n(?=[^\n#>|\-\s])", " ", plain)
    for sentence in re.split(r"\n|\.(?=\s|$)", joined):
        if CLAIM.search(sentence) and not NO_CLAIM.search(sentence):
            return sentence.strip()[:120]
    return ""


def unrecorded(
    rows: list[dict], known: set[str], folder: Path = AUDITS
) -> list[str] | None:
    """Reports in the project files that no row gives as evidence and that
    not-checks.tsv does not explain. None where the folder is not mounted (CI)."""
    if not folder.is_dir():
        return None
    named = {
        m.group(1)
        for r in rows
        if (m := re.match(r"project-files:audits/([^/]+)", r["evidence"]))
    }
    return sorted(p.name for p in folder.iterdir() if p.name not in named | known)
