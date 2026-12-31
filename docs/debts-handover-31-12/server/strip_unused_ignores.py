"""
Module:   strip_unused_ignores
Purpose:  Removes what mypy itself reports as needless: `# type: ignore[...]` comments
          that silence nothing, and cast() calls to the type the value already has.
          Runs mypy again until neither is reported.
Touches:  rewrites only the lines mypy names. A second comment on the line stays,
          except one that explains the old Column typing (STALE).
Does NOT: add an ignore, change one that still silences something, or fix any
          other error: those are printed at the end.
Run:      from backend/: python <this>; then ruff check --fix --select F401; ruff format
"""

from __future__ import annotations

import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import libcst as cst
from libcst.metadata import MetadataWrapper, PositionProvider

ERROR = re.compile(r"^(\S+?):(\d+): error: (.*?)\s+\[([a-z-]+)\]$")
IGNORE = re.compile(r"\s*#\s*type: ignore(?:\[([^\]]*)\])?")
STALE = re.compile(r"\s*#\s*(legacy Column annotation|Column at type level.*)$")
ATOMS = (cst.Name, cst.Attribute, cst.Call, cst.Subscript, cst.BaseString, cst.BaseNumber)


def mypy(cache: str) -> list[tuple[str, int, str, str]]:
    out = subprocess.run(["mypy", "--cache-dir", cache], capture_output=True, text=True).stdout
    return [(m[1], int(m[2]), m[3], m[4]) for m in map(ERROR.match, out.splitlines()) if m]


def strip_line(line: str, message: str) -> str:
    m = IGNORE.search(line)
    if not m:
        raise SystemExit(f"no ignore on: {line}")
    have = [c.strip() for c in (m[1] or "").split(",") if c.strip()]
    named = re.search(r'ignore\[([^\]]*)\]"', message)
    gone = {c.strip() for c in named[1].split(",")} if named else set(have)
    keep = [c for c in have if c not in gone]
    rest = line[m.end():]
    if keep:
        return f"{line[:m.start()]}  # type: ignore[{', '.join(keep)}]{rest}"
    return (line[:m.start()] + STALE.sub("", rest)).rstrip()


class DropCasts(cst.CSTTransformer):
    METADATA_DEPENDENCIES = (PositionProvider,)

    def __init__(self, lines: set[int]):
        self.lines, self.done = lines, 0

    def leave_Call(self, old, new):
        if isinstance(old.func, cst.Name) and old.func.value == "cast" and len(new.args) == 2:
            pos = self.get_metadata(PositionProvider, old)
            if pos.start.line in self.lines:
                self.done += 1
                value = new.args[1].value
                if isinstance(value, ATOMS) or value.lpar:
                    return value
                return value.with_changes(lpar=[cst.LeftParen()], rpar=[cst.RightParen()])
        return new


def main() -> None:
    cache = sys.argv[1] if len(sys.argv) > 1 else ".mypy_cache"
    ignores = casts = 0
    while True:
        errors = mypy(cache)
        by_file: dict[str, dict[int, str]] = defaultdict(dict)
        cast_lines: dict[str, set[int]] = defaultdict(set)
        for file, n, message, code in errors:
            if code == "unused-ignore":
                by_file[file][n] = message
            elif code == "redundant-cast":
                cast_lines[file].add(n)
        before = ignores + casts
        for file, lines in by_file.items():
            text = Path(file).read_text("utf-8").split("\n")
            for n, message in lines.items():
                text[n - 1] = strip_line(text[n - 1], message)
                ignores += 1
            Path(file).write_text("\n".join(text), "utf-8")
        for file, wanted in cast_lines.items():
            v = DropCasts(wanted)
            out = MetadataWrapper(cst.parse_module(Path(file).read_text("utf-8"))).visit(v)
            Path(file).write_text(out.code, "utf-8")
            casts += v.done
        if ignores + casts == before:
            break
    print(f"{ignores} ignores and {casts} casts removed; {len(errors)} errors left:")
    for file, n, message, code in errors:
        print(f"{file}:{n}: {message}  [{code}]")


if __name__ == "__main__":
    main()
