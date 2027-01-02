#!/usr/bin/env python3
"""
Module:   move-module
Purpose:  Move a frontend file and rewrite every import of it, relative or
          `@/`, in the app, the tests and the e2e files. The file's own
          relative imports become `@/` ones, so they keep pointing at the same
          place. Paths written in feature docs and check lists follow.
Touches:  the working tree (git mv + the files that name the old path).
Does NOT: commit, change what a file exports, or touch old logs (CHANGELOG,
          archives, audits) and the generated baselines.
Related:  scripts/checks/import-direction.sh (why a file moves).
History:  MEH-4467 (creation: 24 imports pointed the wrong way).

Run:  python3 scripts/codemods/move-module.py <old path> <new path>
      (paths from the repo root, with the extension)
      Safe to run again on a branch that still has the old path.
"""
from __future__ import annotations

import posixpath
import re
import subprocess
import sys
from pathlib import Path

EXT = re.compile(r"\.(jsx?|tsx?|mjs)$")
SPEC = re.compile(r"""(\bfrom\s*|\bimport\s*\(?\s*(?:/\*.*?\*/\s*)?|\b(?:mock|doMock|unmock|importActual|importOriginal)(?:<[^>]*>)?\(\s*)(["'])((?:@/|\.{1,2}/)[^"']+)\2""", re.S)
OLD_LOGS = re.compile(r"CHANGELOG|HANDOFF|/archive/|docs/audits/|docs/qa/|docs/rules-history/|docs/bug-history|baseline|REFACTOR_PLAN")


def git(*args: str) -> str:
    return subprocess.run(["git", *args], capture_output=True, text=True, check=True).stdout


def resolve(spec: str, importer: str) -> str:
    """The repo path a specifier names, without its extension."""
    path = "frontend/" + spec[2:] if spec.startswith("@/") else posixpath.normpath(posixpath.join(posixpath.dirname(importer), spec))
    return EXT.sub("", path)


def rewrite(text: str, importer: str, old: str, new: str, moved: bool = False) -> str:
    def one(m: re.Match) -> str:
        lead, quote, spec = m.groups()
        target = resolve(spec, importer)
        ext = EXT.search(spec)
        tail = ext.group() if ext else ""
        if target == old:
            target = new
        elif not (moved and spec.startswith(".")):
            return m.group()
        elif not ext:
            tail = posixpath.splitext(spec)[1] if posixpath.splitext(spec)[1] in (".json", ".css") else ""
            target = target[: -len(tail)] if tail and target.endswith(tail) else target
        return f"{lead}{quote}@/{target[len('frontend/'):]}{tail}{quote}"
    return SPEC.sub(one, text)


def self_test() -> int:
    old, new = "frontend/components/A", "frontend/components/ui/A"
    cases = [
        ('import A from "@/components/A";', "frontend/app/x.js", False, 'import A from "@/components/ui/A";'),
        ('import A from "./A";', "frontend/components/B.jsx", False, 'import A from "@/components/ui/A";'),
        ('import AB from "@/components/AB";', "frontend/app/x.js", False, 'import AB from "@/components/AB";'),
        ('vi.mock("@/components/A", () => 1);', "frontend/__tests__/x.js", False, 'vi.mock("@/components/ui/A", () => 1);'),
        ('dynamic(() => import("../A.jsx"))', "frontend/components/y/x.js", False, 'dynamic(() => import("@/components/ui/A.jsx"))'),
        ('import B from "./B";\nimport j from "../lib/j.json";', "frontend/components/A.jsx", True,
         'import B from "@/components/B";\nimport j from "@/lib/j.json";'),
    ]
    bad = [(t, got) for t, f, moved, want in cases if (got := rewrite(t, f, old, new, moved)) != want]
    for text, got in bad:
        print(f"self-test: {text!r} became {got!r}")
    print("move-module self-test " + ("FAILED" if bad else f"OK ({len(cases)} cases)"))
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    if len(argv) != 2 or not all(a.startswith("frontend/") and EXT.search(a) for a in argv):
        print(__doc__)
        return 2
    old, new = argv
    if Path(new).exists() or not Path(old).exists():
        print(f"move-module: need {old} to exist and {new} not to.")
        return 1
    source = Path(old).read_text(encoding="utf-8")
    Path(new).parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "mv", old, new], check=True)
    Path(new).write_text(rewrite(source, old, EXT.sub("", old), EXT.sub("", new), moved=True), encoding="utf-8")
    changed = 0
    for name in git("ls-files", "-z").split("\0"):
        p = Path(name)
        if not name or name == new or not p.is_file() or p.is_symlink() or OLD_LOGS.search(name):
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        after = rewrite(text, name, EXT.sub("", old), EXT.sub("", new)) if name.startswith("frontend/") and EXT.search(name) else text
        # A path written in words: with or without the leading `frontend/`.
        after = re.sub(r"(?<![\w/\]-])(frontend/)?" + re.escape(old[len("frontend/"):]) + r"(?![\w])",
                       lambda m: (m.group(1) or "") + new[len("frontend/"):], after)
        if after != text:
            p.write_text(after, encoding="utf-8")
            changed += 1
    print(f"move-module: {old} -> {new}, {changed} file(s) follow.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
