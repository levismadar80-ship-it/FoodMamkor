"""Find one edit repeated by hand across many files (MEH-4467, script-first-guard.sh).

An edit is the words that left a line and the words that replaced it. The same
pair in many files is a change a script could have made in one run. Reads the
diff on stdin and the pull request body from the file named in argv[1]; prints
the finding, or nothing. `--self-test` runs the cases below.
"""
from __future__ import annotations

import re
import sys
from collections import defaultdict
from difflib import SequenceMatcher

MIN_FILES = 6
SOURCE = re.compile(r"^(frontend|backend|tests|scripts)/.*\.(jsx?|tsx?|mjs|py|css)$")
GENERATED = re.compile(r"/generated/|\.snap$|-snapshots/|^frontend/public/|^backend/alembic/")
WORDS = re.compile(r"[\w-]+|\S")
# The body says how the change was made: a codemod by path, or a line `Script: …` / `By hand: …`.
SAID = re.compile(r"scripts/codemods/[\w-]+\.\w+|^\W*(?:script|by hand):\W*\w", re.I | re.M)
COMMENT = re.compile(r"<!--.*?-->", re.S)  # the template's own hints are not an answer


def swaps(old: str, new: str) -> tuple[str, str]:
    """The words that left and the words that came, without what stayed."""
    a, b = WORDS.findall(old), WORDS.findall(new)
    gone, came = [], []
    for op, i1, i2, j1, j2 in SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op != "equal":
            gone += a[i1:i2]
            came += b[j1:j2]
    return " ".join(gone), " ".join(came)


def repeated(diff: str) -> list[tuple[str, str, list[str]]]:
    seen: dict[tuple[str, str], set[str]] = defaultdict(set)
    path, minus, plus, header = "", [], [], False

    def flush() -> None:
        if len(minus) == len(plus):
            for old, new in zip(minus, plus):
                gone, came = swaps(old, new)
                if re.search(r"\w", gone + came):
                    seen[gone, came].add(path)
        minus.clear()
        plus.clear()

    for line in diff.splitlines():
        if line.startswith("diff --git ") or line.startswith("@@"):
            flush()
            header = line.startswith("diff")
        elif header:
            if line.startswith("+++ "):
                path = line[6:] if line.startswith("+++ b/") else ""
        elif path and SOURCE.match(path) and not GENERATED.search(path):
            if line.startswith("-"):
                minus.append(line[1:])
            elif line.startswith("+"):
                plus.append(line[1:])
    flush()
    hits = [(gone, came, sorted(files)) for (gone, came), files in seen.items() if len(files) >= MIN_FILES]
    return sorted(hits, key=lambda h: -len(h[2]))


def finding(diff: str, body: str) -> str:
    # A script added or changed in the same diff is the script that did it.
    if SAID.search(COMMENT.sub("", body)) or re.search(r"^\+\+\+ b/scripts/codemods/", diff, re.M):
        return ""
    hits = repeated(diff)
    if not hits:
        return ""
    gone, came, files = hits[0]
    return f"the same edit is in {len(files)} files: «{gone[:80]}» became «{came[:80]}» ({files[0]}, {files[1]}, …)"


def self_test() -> int:
    def diff(n: int, old: str, new: str, name: str = "frontend/app/{}.jsx") -> str:
        out = []
        for i in range(n):
            f = name.format(i)
            out.append(f"diff --git a/{f} b/{f}\n--- a/{f}\n+++ b/{f}\n@@ -1 +1 @@\n-  <p className=\"{old}\">{i}</p>\n+  <p className=\"{new}\">{i}</p>")
        return "\n".join(out)

    six = diff(6, "rounded-md border", "rounded-lg border")
    cases = [
        ("one edit in six files", six, "Skills: none fit", True),
        ("five files", diff(5, "rounded-md", "rounded-lg"), "", False),
        ("the body names the codemod", six, "Reuse: scripts/codemods/card.mjs", False),
        ("the body says why by hand", six, "By hand: six files, each read", False),
        ("the body names another script", six, "- **Script:** sed over the six files", False),
        ("the word script alone is not an answer", six, "TypeScript checks pass, no codemod", True),
        ("another script in the body is not an answer", six, "Ran scripts/prepush.sh", True),
        ("the template's comment is not an answer", six, "<!-- By hand: say why\nscripts/codemods/x.mjs -->", True),
        ("a changed line that looks like a header", diff(6, "a", "b").replace("-  <p", "--- <p").replace("+  <p", "+++ <p"), "", True),
        ("the diff brings its codemod", six + "\n" + diff(1, "a", "b", "scripts/codemods/x{}.mjs"), "", False),
        ("generated files", diff(8, "a", "b", "frontend/lib/generated/{}.ts"), "", False),
        ("docs", diff(8, "a", "b", "docs/{}.md"), "", False),
        ("six different edits", "\n".join(diff(1, f"a{i}", f"b{i}", f"frontend/app/{i}-{{}}.jsx") for i in range(6)), "", False),
        ("spaces only", diff(8, "a  b", "a b"), "", False),
    ]
    bad = [name for name, d, body, want in cases if bool(finding(d, body)) != want]
    print(f"  same_edit: {len(cases) - len(bad)} of {len(cases)} cases passed" + "".join(f"\n  [XX] {b}" for b in bad))
    return 1 if bad else 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        sys.exit(self_test())
    with open(sys.argv[1], encoding="utf-8") as fh:
        print(finding(sys.stdin.read(), fh.read()), end="")
