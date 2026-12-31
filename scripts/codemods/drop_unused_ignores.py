"""
Module:   drop_unused_ignores
Purpose:  Remove what mypy itself reports as no longer needed: an unused
          `# type: ignore[...]` (or the unused codes inside one) and a
          redundant `cast(T, x)` (becomes `x`). Run after a change that makes
          types precise, such as the Mapped columns (mapped_columns.py).
Touches:  the backend files named in the mypy output given on the command line.
Does NOT: decide anything itself. It acts only on the lines mypy names, with
          `[unused-ignore]` or `[redundant-cast]`, and prints any it could not
          edit. A reason comment after a removed ignore goes with it, since it
          explained that ignore; a `# noqa` or `# pragma` after it stays.
Safe to run twice: a second mypy run names no removed line again.
History:  MEH-4467 (creation, 31/12/2026).

USAGE (from backend/)
  uv run --frozen mypy [FILES] > mypy.txt
  python3 ../scripts/codemods/drop_unused_ignores.py mypy.txt
"""
from __future__ import annotations

import ast
import re
import sys
from collections import defaultdict
from pathlib import Path

LINE = re.compile(r"^(?P<f>[^:]+\.py):(?P<l>\d+): error: (?P<msg>.*)\s+\[(?P<code>unused-ignore|redundant-cast)\]$")
CODES = re.compile(r'Unused "type: ignore\[(?P<codes>[^\]]+)\]" comment')
IGNORE = re.compile(r"\s*#\s*type:\s*ignore(?:\[(?P<codes>[^\]]*)\])?(?P<tail>\s*#.*)?$")
ATOMIC = (ast.Name, ast.Attribute, ast.Call, ast.Subscript, ast.Constant)


def drop_ignore(line: str, unused: set[str] | None) -> str | None:
    m = IGNORE.search(line)
    if m is None:
        return None
    tail = m.group("tail") or ""
    keep_tail = tail if re.search(r"noqa|pragma", tail) else ""
    have = [c.strip() for c in (m.group("codes") or "").split(",") if c.strip()]
    left = [c for c in have if unused is not None and c not in unused]
    if left:
        return line[: m.start()] + f"  # type: ignore[{', '.join(left)}]" + tail + "\n"
    return line[: m.start()].rstrip() + keep_tail + "\n"


def drop_casts(src: str, lines_wanted: set[int]) -> tuple[str, set[int]]:
    tree = ast.parse(src)
    spans = []
    for n in ast.walk(tree):
        if (
            isinstance(n, ast.Call)
            and isinstance(n.func, ast.Name)
            and n.func.id == "cast"
            and len(n.args) == 2
            and n.lineno in lines_wanted
        ):
            spans.append(n)
    lines = src.splitlines(keepends=True)
    offs = [0]
    for s in lines:
        offs.append(offs[-1] + len(s))
    done = set()
    # innermost / last first, so earlier offsets stay valid
    for n in sorted(spans, key=lambda n: (n.lineno, n.col_offset), reverse=True):
        start = offs[n.lineno - 1] + n.col_offset
        end = offs[n.end_lineno - 1] + n.end_col_offset
        inner = ast.get_source_segment(src, n.args[1])
        if inner is None:
            continue
        if not isinstance(n.args[1], ATOMIC):
            inner = f"({inner})"
        src = src[:start] + inner + src[end:]
        done.add(n.lineno)
    return src, done


def main() -> int:
    ignores: dict[str, dict[int, set[str] | None]] = defaultdict(dict)
    casts: dict[str, set[int]] = defaultdict(set)
    for raw in Path(sys.argv[1]).read_text().splitlines():
        m = LINE.match(raw.strip())
        if not m:
            continue
        f, ln = m.group("f"), int(m.group("l"))
        if m.group("code") == "redundant-cast":
            casts[f].add(ln)
            continue
        c = CODES.search(m.group("msg"))
        ignores[f][ln] = {x.strip() for x in c.group("codes").split(",")} if c else None
    n_ign = n_cast = 0
    for f in sorted(set(ignores) | set(casts)):
        p = Path(f)
        lines = p.read_text().splitlines(keepends=True)
        for ln, unused in ignores.get(f, {}).items():
            new = drop_ignore(lines[ln - 1], unused)
            if new is None:
                print(f"LEFT {f}:{ln}: no type: ignore on this line")
                continue
            lines[ln - 1] = new
            n_ign += 1
        src = "".join(lines)
        if casts.get(f):
            src, done = drop_casts(src, casts[f])
            n_cast += len(done)
            for ln in sorted(casts[f] - done):
                print(f"LEFT {f}:{ln}: cast not found")
        p.write_text(src)
    print(f"ignores removed or narrowed: {n_ign}; casts removed: {n_cast}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
