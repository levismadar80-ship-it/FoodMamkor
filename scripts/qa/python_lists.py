"""
Module:   python_lists
Purpose:  The closed lists of strings in the backend, for similar-lists.mjs: a
          list, tuple or set of strings, a Literal, an Enum, and the keys of a
          constant's dict. Prints JSON: [{file, line, name, map, values}].
Touches:  nothing. Files come on stdin, one path a line.
Does NOT: compare anything; see a list built in code or spread from another.
Related:  scripts/qa/similar-lists.mjs.
History:  MEH-4821 (creation, 01/01/2027).
"""

from __future__ import annotations

import ast
import json
import sys
from pathlib import Path

GROUPS = (ast.List, ast.Tuple, ast.Set)
WRAPPERS = {"frozenset", "set", "tuple", "list"}


def texts(nodes: list) -> list[str]:
    """The strings, or nothing when one of the nodes is something else."""
    values = [n.value for n in nodes if isinstance(n, ast.Constant) and isinstance(n.value, str)]
    return values if len(values) == len(nodes) else []


def lists_in(source: str) -> list[dict]:
    """Every list of one file. A row inside another list or dict is not one."""
    tree = ast.parse(source)
    parents = {id(child): node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    found = []
    for node in ast.walk(tree):
        if isinstance(node, GROUPS):
            values = texts(node.elts)
        elif isinstance(node, ast.Dict):
            values = texts(node.keys)
        elif isinstance(node, ast.ClassDef) and any("Enum" in ast.dump(b) for b in node.bases):
            values = [
                s.value.value
                for s in node.body
                if isinstance(s, ast.Assign) and texts([s.value])
            ]
        else:
            continue
        if not values:
            continue
        up = parents.get(id(node))
        while isinstance(up, ast.Call) and getattr(up.func, "id", "") in WRAPPERS:
            up = parents.get(id(up))
        constant = isinstance(up, (ast.Assign, ast.AnnAssign)) and up in tree.body
        if isinstance(up, (*GROUPS, ast.Dict)) or (isinstance(node, ast.Dict) and not constant):
            continue
        name = getattr(node, "name", "")
        while up is not None and not name:
            if isinstance(up, (ast.Assign, ast.AnnAssign)):
                target = up.targets[0] if isinstance(up, ast.Assign) else up.target
                name = getattr(target, "id", "")
            up = parents.get(id(up))
        found.append({"line": node.lineno, "name": name, "map": isinstance(node, ast.Dict), "values": values})
    return found


if __name__ == "__main__":
    rows = [
        {"file": file, **row}
        for file in sys.stdin.read().split()
        for row in lists_in(Path(file).read_text(encoding="utf-8"))
    ]
    json.dump(rows, sys.stdout, ensure_ascii=False)
