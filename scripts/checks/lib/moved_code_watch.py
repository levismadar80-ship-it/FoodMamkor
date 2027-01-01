"""
Module:   moved_code_watch
Purpose:  Find code that a branch moved out of a file some check reads by name,
          into a file the check does not read. The check then stays green and
          covers nothing. Also a check that names a file the branch deletes.
Touches:  nothing. Reads git objects and the working tree, prints.
Does NOT: see a check that reads a list built at run time, a move inside a
          function body, or whether the moved code is what the check looks for.
Related:  scripts/checks/moved-code-watch-guard.sh (the guard),
          scripts/checks/moved-code-watch-ok.txt (moves a check need not follow).
History:  MEH-4467 (creation: a refactor left eight checks reading the old file).
"""
from __future__ import annotations

import ast
import re
import subprocess
import sys
from fnmatch import fnmatch
from pathlib import Path

OK_LIST = "scripts/checks/moved-code-watch-ok.txt"
SOURCES = ("backend/app", "frontend/app", "frontend/components", "frontend/lib", "frontend/hooks")
# What reads files by name: the guards and their lists, and the rules files that
# load by path. Baselines list debt and docs describe, neither of them watches.
WATCHERS = re.compile(r"^(scripts/checks/.+\.(sh|py|mjs|json|tsv|txt)|\.claude/rules/.+\.md)$")
NOT_WATCHERS = re.compile(r"baseline|moved-code-watch|moved_code_watch|/README\.md$|selftest")
CODE = re.compile(r"\.(py|jsx?|tsx?|mjs)$")
TEST = re.compile(r"(^|/)(__tests__|tests?)/|\.test\.|\.spec\.|^frontend/lib/generated/")
JS_TOP = re.compile(r"^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let)\s+([A-Za-z_$][\w$]*)", re.M)
# A pattern must start at a source folder: `*i*` or `[a-z_]*` is a regex or
# markdown, and it would "follow" every new file.
GLOB = re.compile(r"(?:backend/app|frontend)/[\w./\[\]-]*\*[\w./*\[\]-]*")
ROOTS = ("backend/app/", "backend/", "frontend/")
# Made-up cases and notes name a file without watching it.
NOT_A_WATCH = re.compile(r"^\s*(#|//|\*|(run_case|expect|check_case|t|assert_\w+)\b)")
EVERYWHERE = {"logger", "log", "router"}  # every route file defines its own, so it never moved


def git(root: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=True).stdout


def read_at(root: Path, commit: str, files: list[str]) -> dict[str, str]:
    """Each file's text at `commit`, in one git call instead of one per file."""
    if not files:
        return {}
    out = subprocess.run(["git", "cat-file", "--batch"], cwd=root, capture_output=True, check=True,
                         input="".join(f"{commit}:{f}\n" for f in files).encode()).stdout
    texts, at = {}, 0
    for f in files:
        end = out.index(b"\n", at)
        size = int(out[at:end].split()[-1])
        texts[f] = out[end + 1:end + 1 + size].decode("utf-8", "replace")
        at = end + size + 2
    return texts


def names(path: str, text: str) -> set[str]:
    """What a file defines at its top level."""
    if not path.endswith(".py"):
        found = set(JS_TOP.findall(text))
    else:
        found = set()
        for node in ast.parse(text).body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                found.add(node.name)
            elif isinstance(node, (ast.Assign, ast.AnnAssign)):
                targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                found |= {t.id for t in targets if isinstance(t, ast.Name)}
    return found - EVERYWHERE


def moves(before: dict[str, str], after: dict[str, str]) -> dict[tuple[str, str], list[str]]:
    """{(from, to): names} over the changed files. A name counts as moved when
    one file lost it and another, which did not have it, gained it."""
    was = {p: names(p, t) for p, t in before.items()}
    now = {p: names(p, t) for p, t in after.items()}
    out: dict[tuple[str, str], list[str]] = {}
    for src, had in was.items():
        for name in sorted(had - now.get(src, set())):
            for dst, has in now.items():
                if dst != src and name in has and name not in was.get(dst, set()):
                    out.setdefault((src, dst), []).append(name)
    return out


def watched_part(path: str, text: str) -> str:
    """What of a check really watches. In a rules file: the list it loads by
    (`paths:`). In a script: the code, without comments and self-test cases."""
    if path.endswith(".md"):
        head = re.match(r"---\n(.*?)\n---\n", text, re.S)
        return head.group(1) if head else ""
    if path.endswith((".json", ".tsv", ".txt")):
        return text
    return "\n".join(line for line in text.splitlines() if not NOT_A_WATCH.match(line))


def names_it(text: str, path: str) -> bool:
    """By its full path, or from its folder on (`services/a.py`)."""
    forms = {path} | {path[len(r):] for r in ROOTS if path.startswith(r) and "/" in path[len(r):]}
    return any(f in text and re.search(r"(?<![\w/])" + re.escape(f) + r"(?![\w/])", text) for f in forms)


def follows(text: str, path: str) -> bool:
    """The check names this file, or a group of files by part of their name
    (`auth_*.py`). A whole folder (`services/*`) does not count: a check can
    scan a folder for one thing and keep a short list for another."""
    return names_it(text, path) or any(
        fnmatch(path, g) for g in GLOB.findall(text)
        if re.search(r"\w", g.rsplit("/", 1)[-1].rsplit(".", 1)[0]))


def missed(moved: dict[tuple[str, str], list[str]], watchers: dict[str, str]) -> list[tuple[str, str, str, list[str]]]:
    return [(w, src, dst, moved[src, dst]) for (src, dst) in sorted(moved) for w, text in sorted(watchers.items())
            if names_it(text, src) and not follows(text, dst)]


def load_ok(text: str) -> set[tuple[str, str]]:
    """`<check> <new file> <reason>` per line. A line with no reason is refused."""
    out = set()
    for raw in text.splitlines():
        if raw.strip() and not raw.startswith("#"):
            parts = raw.split(None, 2)
            if len(parts) < 3:
                raise SystemExit(f"{OK_LIST}: no reason given: {raw}")
            out.add((parts[0], parts[1]))
    return out


def dead_names(deleted: list[str], watchers: dict[str, str]) -> list[tuple[str, str]]:
    return [(w, f) for w, text in sorted(watchers.items()) for f in deleted if names_it(text, f)]


def check(root: Path, base: str) -> tuple[list[tuple[str, str, str, list[str]]], list[tuple[str, str]]]:
    changed = [f for f in git(root, "diff", "--name-only", "--no-renames", "-z", base, "--", *SOURCES).split("\0")
               if CODE.search(f) and not TEST.search(f)]
    there = set(git(root, "ls-tree", "-r", "-z", "--name-only", base, "--", *SOURCES).split("\0"))
    before = read_at(root, base, [f for f in changed if f in there])
    after = {f: (root / f).read_text(encoding="utf-8") for f in changed if (root / f).is_file()}
    watchers = {f: watched_part(f, (root / f).read_text(encoding="utf-8", errors="replace"))
                for f in git(root, "ls-files", "-z", "scripts/checks", ".claude/rules").split("\0")
                if WATCHERS.match(f) and not NOT_WATCHERS.search(f) and (root / f).is_file()}
    ok = load_ok((root / OK_LIST).read_text(encoding="utf-8")) if (root / OK_LIST).is_file() else set()
    return ([m for m in missed(moves(before, after), watchers) if (m[0], m[2]) not in ok],
            dead_names([f for f in before if f not in after], watchers))


def self_test() -> int:
    bad = 0

    def expect(label: str, ok: bool) -> None:
        nonlocal bad
        bad += not ok
        print(f"  {'ok  ' if ok else 'FAIL'} {label}")

    old, new, other = "backend/app/routers/a.py", "backend/app/services/a_send.py", "backend/app/services/b.py"
    before = {old: "def send_code():\n    pass\nLIMIT_X = 3\nlogger = 1\n", other: "def helper():\n    pass\n"}
    after = {old: "LIMIT_X = 3\n", new: "def send_code():\n    pass\nlogger = 1\n", other: before[other]}
    moved = moves(before, after)
    expect("a function that changed files is a move, a logger is not", moved == {(old, new): ["send_code"]})
    expect("control: nothing moved, nothing found", moves(before, before) == {})
    expect("a copy is not a move", moves(before, {**after, old: before[old]}) == {})
    js = {"frontend/lib/a.js": "export function readAll() {}\n"}
    expect("JavaScript too", moves(js, {"frontend/lib/b.js": js["frontend/lib/a.js"]}) != {})
    folder = "scans backend/app/services/*\n"
    expect("a check that names only the old file is caught, also when it scans the new folder for something else",
           len(missed(moved, {"c.sh": folder + old})) == 1)
    expect("naming the new file settles it", missed(moved, {"c.sh": f"{old}|{new}"}) == [])
    expect("so does a name pattern", missed(moved, {"c.sh": f"{old} backend/app/services/a_*.py"}) == [])
    expect("a check that never named the old file is left alone", missed(moved, {"c.sh": folder}) == [])
    expect("a regex that only looks like a pattern follows nothing",
           len(missed(moved, {"c.sh": old + " [A-Za-z_][A-Za-z0-9_]* *i* **n**"})) == 1)
    expect("a name from its folder on counts", len(missed(moved, {"c.sh": "grep x routers/a.py"})) == 1)
    expect("a comment and a self-test case do not watch",
           watched_part("c.sh", f"# {old}\n  run_case x {old}\ngrep {old}") == f"grep {old}")
    expect("in a rules file only the list it loads by does",
           watched_part("r.md", f"---\npaths:\n  - {old}\n---\nsee {new}") == f"paths:\n  - {old}")
    expect("a check that names a deleted file is caught", dead_names([old], {"c.sh": old, "d.sh": new}) == [("c.sh", old)])
    expect("an exception needs a reason", load_ok("c.sh b.py it skips admin\n") == {("c.sh", "b.py")})
    try:
        load_ok("c.sh b.py\n")
        expect("and is refused without one", False)
    except SystemExit:
        expect("and is refused without one", True)
    expect("git reads this tree", bool(git(Path("."), "ls-files", "scripts/checks")))
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if argv == ["--self-test"]:
        return self_test()
    found, dead = check(Path("."), argv[0])
    for watcher, gone in dead:
        print(f"{watcher}:1: names {gone}, which this branch deletes")
    if dead:
        print("moved-code-watch: FAIL. Take the deleted file out of each check above, or name the file that took its place.")
    for watcher, src, dst, what in found:
        shown = ", ".join(what[:4]) + (f" and {len(what) - 4} more" if len(what) > 4 else "")
        print(f"{watcher}:1: names {src}, but {shown} moved to {dst}, which it does not name")
    if found:
        print(f"moved-code-watch: FAIL. Add the new file to each check above, or write why it need not be there in {OK_LIST}.")
        return 1
    if dead:
        return 1
    print("moved-code-watch: ok, every check that names a file still names the code that left it.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
