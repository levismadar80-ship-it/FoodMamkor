#!/usr/bin/env python3
"""
Module:   move-to-service
Purpose:  Move functions, classes and constants that several files share out of
          a route file into app/services, unchanged, with everything of the
          file's own that they use, and point every import and every test patch
          at the new place.
Touches:  the working tree: the route file, the service, the files that import
          the names, and the tests that patch them.
Does NOT: commit, change a moved line, or move a route (it stops when a moved
          function needs one). What it cannot decide it prints as BY HAND.
Related:  scripts/checks/import-direction.sh (why code moves) ·
          scripts/codemods/move-module.py (the same for a frontend file).
History:  MEH-4467 (creation).

Run:  python3 scripts/codemods/move-to-service.py <route module> <service module> <name> [<name> …] [--purpose "<text>"]
      Safe to run again on a branch that still has the old shape.
"""
from __future__ import annotations

import ast
import re
import subprocess
import sys
from pathlib import Path

ROUTERS, SERVICES = Path("backend/app/routers"), Path("backend/app/services")
Def = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)


def rows(text: str) -> list[str]:
    """Lines as `ast` counts them: str.splitlines() also cuts inside a text that holds a form feed or U+2028."""
    return text.removesuffix("\n").split("\n")


def bound(node: ast.stmt) -> list[str]:
    if isinstance(node, Def):
        return [node.name]
    if isinstance(node, ast.Assign):
        return [n.id for t in node.targets for n in ast.walk(t) if isinstance(n, ast.Name)]
    if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
        return [node.target.id]
    if isinstance(node, (ast.Import, ast.ImportFrom)):
        return [(a.asname or a.name).split(".")[0] for a in node.names]
    return []


def used(node: ast.AST) -> set[str]:
    names = {n.id for n in ast.walk(node) if isinstance(n, ast.Name)}
    # A type written as text: "Producer | None".
    for n in ast.walk(node):
        for note in (getattr(n, "annotation", None), getattr(n, "returns", None)):
            if isinstance(note, ast.Constant) and isinstance(note.value, str):
                names |= set(re.findall(r"[A-Za-z_]\w*", note.value))
    return names


def is_route(node: ast.stmt) -> bool:
    return isinstance(node, Def) and any(re.match(r"\w*router\.", ast.unparse(d)) for d in node.decorator_list)


def first_line(node: ast.stmt, lines: list[str]) -> int:
    """0-based first line of a definition, its decorators and the comment right above it."""
    start = min([node.lineno, *(d.lineno for d in getattr(node, "decorator_list", []))]) - 1
    while start and lines[start - 1].startswith("#"):
        start -= 1
    return start


def import_lines(tree: ast.Module, names: set[str]) -> list[str]:
    out = []
    for node in tree.body:
        if not isinstance(node, (ast.Import, ast.ImportFrom)) or getattr(node, "module", "") == "__future__":
            continue
        keep = [a for a in node.names if (a.asname or a.name).split(".")[0] in names]
        if keep:
            out.append(ast.unparse(type(node)(**{**{f: getattr(node, f) for f in node._fields}, "names": keep})))
    return out


def after_imports(tree: ast.Module) -> int:
    imports = [n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom))]
    return (imports[-1].end_lineno if imports else tree.body[0].end_lineno) or 0


def split_service_file(src: Path, dst: Path, wanted: list[str], purpose: str) -> tuple[set[str], set[str], set[str]]:
    text = src.read_text(encoding="utf-8")
    lines, tree = rows(text), ast.parse(text)
    home = {n: node for node in tree.body if not isinstance(node, (ast.Import, ast.ImportFrom)) for n in bound(node)}
    move, todo = set(), list(wanted)
    while todo:
        name = todo.pop()
        if name in move:
            continue
        if name not in home:
            sys.exit(f"move-to-service: {src} does not define {name}.")
        if is_route(home[name]) or name == "router":
            sys.exit(f"move-to-service: {name} is a route (or the router); the shared part has to come out of it by hand first.")
        move.add(name)
        todo += [d for d in used(home[name]) if d in home]
    nodes = [n for n in tree.body if not isinstance(n, (ast.Import, ast.ImportFrom)) and set(bound(n)) & move]
    stay = [n for n in tree.body if n not in nodes and not isinstance(n, (ast.Import, ast.ImportFrom))]
    needs = set().union(*(used(n) for n in nodes))
    still = set().union(set(), *(used(n) for n in stay))
    blocks, gone = [], set()
    for n in nodes:
        a, b = first_line(n, lines), n.end_lineno or 0
        blocks.append("\n".join(lines[a:b]))
        gone |= set(range(a, b))
    imported = {n for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom)) for n in bound(node)}
    if dst.exists():
        old = dst.read_text(encoding="utf-8")
        otree = ast.parse(old)
        have = {n for node in otree.body for n in bound(node)}
        if have & move:
            sys.exit(f"move-to-service: {dst} already has {sorted(have & move)}.")
        olines, at = rows(old), after_imports(otree)
        olines[at:at] = import_lines(tree, needs - have)
        body = "\n".join(olines).rstrip()
    else:
        head = (f'# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)\n'
                f'"""\nModule:   {dst.stem}\nPurpose:  {purpose}\n'
                f"Does NOT: hold a route; routers/{src.name} does.\nRelated:  backend/app/routers/{src.name}.\n"
                f'History:  Moved out of routers/{src.name}, unchanged, because other files use it too (MEH-4467).\n"""\n\n')
        future = "from __future__ import annotations\n\n" if "from __future__ import annotations" in text else ""
        body = head + future + "\n".join(import_lines(tree, needs))
    dst.write_text(body + "\n\n\n" + "\n\n\n".join(blocks) + "\n", encoding="utf-8")
    at = after_imports(tree)
    back = sorted(move & still)
    new = [*lines[:at], *([f"from app.services.{dst.stem} import {', '.join(back)}"] if back else []),
           *(x for i, x in enumerate(lines) if i >= at and i not in gone)]
    src.write_text("\n".join(new) + "\n", encoding="utf-8")
    seen_there = {n for n in imported if n in needs}
    return move, seen_there - still, seen_there & still


def follow(path: Path, src: str, dst: str, move: set[str], only_there: set[str], both: set[str]) -> bool:
    text = path.read_text(encoding="utf-8")
    if src not in text:
        return False
    tree, lines, edits, aliases = ast.parse(text), rows(text), [], {}
    for node in ast.walk(tree):
        if not isinstance(node, ast.ImportFrom):
            continue
        pad = " " * node.col_offset
        note = re.search(r"  #.*$", lines[(node.end_lineno or 1) - 1])
        tail = note.group() if note else ""
        if node.module == f"app.routers.{src}" and not node.level:
            goes = [a for a in node.names if a.name in move]
            rest = [a for a in node.names if a.name not in move]
            if goes:
                new = [f"{pad}{ast.unparse(ast.ImportFrom(m, names, 0))}{tail}"
                       for m, names in ((f"app.routers.{src}", rest), (f"app.services.{dst}", goes)) if names]
                edits.append((node.lineno - 1, node.end_lineno, new))
        elif node.module == "app.routers" and any(a.name == src for a in node.names):
            aliases.setdefault(next(a.asname or a.name for a in node.names if a.name == src), []).append(node)
    follows, spots = move | only_there, []
    for alias, nodes in aliases.items():
        # `routes.name` and `monkeypatch.setattr(routes, "name", …)` go to the service module.
        attrs = [n.value for n in ast.walk(tree) if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name)
                 and n.value.id == alias and n.attr in follows]
        for call in (n for n in ast.walk(tree) if isinstance(n, ast.Call) and len(n.args) > 1):
            target, name = call.args[0], call.args[1]
            if isinstance(target, ast.Name) and target.id == alias and isinstance(name, ast.Constant):
                if name.value in follows:
                    attrs.append(target)
                elif name.value in both:
                    print(f"  BY HAND {path}:{call.lineno}: patches {src}.{name.value}, which both files now use")
        if attrs:
            spots += [(n.lineno - 1, n.col_offset, len(alias.encode())) for n in attrs]
            # One import can sit inside each test; ruff drops the ones nothing uses.
            edits += [(n.lineno - 1, n.end_lineno, [*lines[n.lineno - 1:n.end_lineno], f"{' ' * n.col_offset}from app.services import {dst}"]) for n in nodes]
    for row, col, size in sorted(spots, reverse=True):
        raw = lines[row].encode()  # ast counts columns in bytes, and Hebrew takes two
        lines[row] = (raw[:col] + dst.encode() + raw[col + size:]).decode()
    for a, b, new in sorted(edits, reverse=True):
        lines[a:b] = new
    after = "\n".join(lines) + ("\n" if text.endswith("\n") else "")

    def patch(m: re.Match) -> str:
        if m.group(1) in both:
            print(f"  BY HAND {path}: patches app.routers.{src}.{m.group(1)}, which both files now use")
        return f"app.services.{dst}.{m.group(1)}" if m.group(1) in follows else m.group()
    after = re.sub(rf"(?<=[\"'])app\.routers\.{src}\.(\w+)", patch, after)
    if after == text:
        return False
    path.write_text(after, encoding="utf-8")
    return True


def main(argv: list[str]) -> int:
    purpose = "FILL IN"
    if "--purpose" in argv:
        i = argv.index("--purpose")
        purpose = argv[i + 1]
        del argv[i:i + 2]
    if len(argv) < 3:
        print(__doc__)
        return 2
    src, dst, *names = argv
    move, only_there, both = split_service_file(ROUTERS / f"{src}.py", SERVICES / f"{dst}.py", names, purpose)
    files = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "backend/app", "backend/scripts", "tests", "scripts"], capture_output=True, text=True, check=True).stdout.split("\n")
    changed = [f for f in files if f.endswith(".py") and f != f"{ROUTERS}/{src}.py" and Path(f).is_file()
               and not f.startswith("scripts/codemods/") and follow(Path(f), src, dst, move, only_there, both)]
    print(f"move-to-service: {src} -> services/{dst}: {len(move)} moved ({', '.join(sorted(move))}); {len(changed)} file(s) follow.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
