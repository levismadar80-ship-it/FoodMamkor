"""
Module:   move_to_services
Purpose:  Move shared functions out of route files into app/services, text unchanged, and
          point every importer and every test patch at the new home.
Touches:  the files in MOVES, their importers under backend/ and tests/.
Does NOT: change a body, move a route, move a global that the route file still rebinds,
          or leave the old name importable (a stale test patch must fail, not pass).
Run:      from the repo root:  python move_to_services.py [move-name ...]
          Then ruff --fix --select F401 and ruff format on the files it names.
"""

import ast
import collections
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).parent
ROOT = pathlib.Path(".")
APP = ROOT / "backend/app"
MOVES = json.loads((HERE / "moves.json").read_text("utf-8"))
GUARD = "# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 import direction)\n"
FN = (ast.FunctionDef, ast.AsyncFunctionDef)


def top_level(tree):
    found = {}
    for n in tree.body:
        if isinstance(n, (*FN, ast.ClassDef)):
            found[n.name] = n
        elif isinstance(n, ast.Assign):
            for t in n.targets:
                if isinstance(t, ast.Name):
                    found[t.id] = n
        elif isinstance(n, ast.AnnAssign) and isinstance(n.target, ast.Name):
            found[n.target.id] = n
    return found


def names_in(node):
    return {x.id for x in ast.walk(node) if isinstance(x, ast.Name)}


def is_route(node):
    return isinstance(node, FN) and any("router" in ast.unparse(d) for d in node.decorator_list)


def is_logger(node):
    return isinstance(node, ast.Assign) and "getLogger" in ast.unparse(node.value)


def imported(tree):
    """name -> the top-level import statement that brings it."""
    out = {}
    for n in tree.body:
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            for a in n.names:
                out[(a.asname or a.name).split(".")[0]] = n
    return out


def span(node, lines):
    """0-based [start, end) with decorators and the comment lines that touch it."""
    start = min([node.lineno, *[d.lineno for d in getattr(node, "decorator_list", [])]]) - 1
    while start and lines[start - 1].startswith("#") and not re.match(r"#\s*(──|==|--)", lines[start - 1]):
        start -= 1
    return start, node.end_lineno


def last_import(tree):
    return max((n.end_lineno for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom))), default=0)


def stop(msg):
    sys.exit("STOP " + msg)


def move(name, cfg):
    fp, tp = cfg.get("from_pkg", "routers"), cfg.get("to_pkg", "services")
    old_mod, new_mod = f"app.{fp}." + cfg["from"], f"app.{tp}." + cfg["to"]
    src = APP / fp / (cfg["from"] + ".py")
    dst = APP / tp / (cfg["to"] + ".py")
    text = src.read_text("utf-8")
    lines, tree = text.splitlines(keepends=True), ast.parse(text)
    tops = top_level(tree)
    keep = set(cfg.get("import_back", []))

    # what moves: the asked names and everything of this file they stand on
    moved, todo = set(), list(cfg["names"])
    while todo:
        x = todo.pop()
        if x in moved:
            continue
        if x not in tops:
            stop(f"{name}: {x} is not defined in {src}")
        if x == "router" or is_route(tops[x]):
            stop(f"{name}: {x} is a route")
        if is_logger(tops[x]):
            continue
        moved.add(x)
        todo += [y for y in names_in(tops[x]) if y in tops]
    nodes = sorted({id(tops[x]): tops[x] for x in moved}.values(), key=lambda n: n.lineno)
    rest = [n for n in tree.body if n not in nodes and not isinstance(n, (ast.Import, ast.ImportFrom))]
    used_moved = set().union(*[names_in(n) for n in nodes])
    used_rest = set().union(*[names_in(n) for n in rest])
    for n in ast.walk(tree):
        if isinstance(n, ast.Global) and moved & set(n.names) & used_rest:
            stop(f"{name}: {n.names} is rebound and still used by {src}")
    loggers = {x for x, n in tops.items() if is_logger(n) and x in used_moved}

    # the new home
    new_text = dst.read_text("utf-8") if dst.exists() else None
    imports = "".join(
        "".join(lines[n.lineno - 1 : n.end_lineno])
        for n in tree.body
        if isinstance(n, (ast.Import, ast.ImportFrom)) and getattr(n, "module", "") != new_mod
        and any((a.asname or a.name).split(".")[0] in used_moved or getattr(n, "module", "") == "__future__" for a in n.names)
    )
    bodies = "\n\n".join("".join(lines[slice(*span(n, lines))]) for n in nodes)
    if new_text is None:
        head = GUARD + '"""\n' + f"Module:   {cfg['to']}\nPurpose:  {cfg['purpose']}\nTouches:  {cfg['touches']}\nDoes NOT: {cfg['does_not']}\nRelated:  backend/app/{fp}/{cfg['from']}.py ({'its routes' if fp == 'routers' else 'reads it'})\nHistory:  MEH-4467 (moved out of {cfg['from']}.py, text unchanged)\n" + '"""\n\n'
        if loggers and "import logging\n" not in imports:
            imports += "import logging\n"
        logs = "".join("".join(lines[tops[x].lineno - 1 : tops[x].end_lineno]) for x in sorted(loggers))
        dst.write_text(head + imports + "\n" + logs + "\n\n" + bodies, "utf-8")
    else:
        t2 = ast.parse(new_text)
        have, has = top_level(t2), imported(t2)
        for x in moved & (set(have) | set(has)):
            stop(f"{name}: {x} already exists in {dst}")
        if loggers - set(have):
            stop(f"{name}: {dst} has no {loggers - set(have)}")
        clash = [x for x, n in imported(tree).items() if x in used_moved and x in has and ast.unparse(n).split(" import")[0] != ast.unparse(has[x]).split(" import")[0]]
        clash += [x for x in imported(tree) if x in used_moved and x in have]
        # a function the route file already imports from here needs no import at home
        clash = [x for x in clash if getattr(imported(tree)[x], "module", "") != new_mod]
        if clash:
            stop(f"{name}: {clash} mean something else in {dst}")
        l2 = new_text.splitlines(keepends=True)
        at = last_import(t2)
        add = "".join(
            f"from {n.module} import {', '.join(want)}\n"
            for n in tree.body
            if isinstance(n, ast.ImportFrom) and n.module not in ("__future__", new_mod)
            and (want := [a.name + (f" as {a.asname}" if a.asname else "") for a in n.names if (a.asname or a.name) in used_moved and (a.asname or a.name) not in has])
        ) + "".join(
            ast.unparse(n) + "\n" for n in tree.body
            if isinstance(n, ast.Import) and any((a.asname or a.name).split(".")[0] in used_moved and (a.asname or a.name).split(".")[0] not in has for a in n.names)
        )
        dst.write_text("".join(l2[:at]) + add + "".join(l2[at:]) + "\n\n" + bodies, "utf-8")

    # the route file
    cut = set()
    for n in nodes:
        cut |= set(range(*span(n, lines)))
    for x in loggers - used_rest:
        cut |= set(range(*span(tops[x], lines)))
    at = last_import(tree)
    back = sorted((moved & used_rest) | keep)
    out = [l for i, l in enumerate(lines[:at]) if i not in cut]
    if back:
        out.append(f"from {new_mod} import {', '.join(back)}\n")
    out += [l for i, l in enumerate(lines[at:], at) if i not in cut]
    src.write_text("".join(out), "utf-8")

    # importers and test patches
    for f, a, b in cfg.get("text_edits", []):
        t = (ROOT / f).read_text("utf-8")
        if a not in t:
            stop(f"{name}: {f} has no {a!r}")
        (ROOT / f).write_text(t.replace(a, b), "utf-8")
    seen_by_moved = {x for x in imported(tree) if x in used_moved}
    touched = {src, dst}
    for p in [*ROOT.glob("backend/**/*.py"), *ROOT.glob("tests/**/*.py")]:
        if p in (src,) or "versions" in p.parts:
            continue
        s = p.read_text("utf-8")
        if cfg["from"] not in s:
            continue
        new = retarget(s, p, cfg, old_mod, new_mod, moved, seen_by_moved, used_rest)
        if new != s:
            p.write_text(new, "utf-8")
            touched.add(p)
    print(f"{name}: {len(moved)} names, {sum(len(range(*span(n, lines))) for n in nodes)} lines -> {dst}; back in the route: {len(back)}; files {len(touched)}")
    return touched


def retarget(s, p, cfg, old_mod, new_mod, moved, seen, used_rest):
    tree, lines = ast.parse(s), s.splitlines(keepends=True)
    edits, aliases = [], {}
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom) and n.module == old_mod:
            go = [a for a in n.names if a.name in moved]
            stay = [a for a in n.names if a.name not in moved]
            if not go:
                continue
            pad = re.match(r"\s*", lines[n.lineno - 1]).group()
            txt = lambda mod, xs: f"{pad}from {mod} import {', '.join(a.name + (f' as {a.asname}' if a.asname else '') for a in xs)}"
            block = "".join(lines[n.lineno - 1 : n.end_lineno])
            note = re.search(r"#.*", block)
            tail = "  " + note.group().rstrip() if note else ""
            parts = [txt(old_mod, stay) + tail] if stay else []
            parts.append(txt(new_mod, go) + tail)
            edits.append((n.lineno - 1, n.end_lineno, "\n".join(parts) + "\n"))
        elif isinstance(n, ast.ImportFrom) and n.module == "app." + cfg.get("from_pkg", "routers"):
            for a in n.names:
                if a.name == cfg["from"]:
                    aliases[a.asname or a.name] = n
        elif isinstance(n, ast.Import):
            for a in n.names:
                if a.name == old_mod:
                    aliases[a.asname or a.name] = n
    for a, b, t in sorted(edits, reverse=True):
        lines[a:b] = [t]
    s = "".join(lines)
    new_alias = cfg["to"] + "_mod" if re.search(rf"\b{cfg['to']}\b", s) else cfg["to"]
    hit = False

    def warn(x):
        if x in used_rest:
            print(f"  LOOK {p}: patches {x}, used by the route file too")

    # "app.routers.x.name" in a string
    def dotted(m):
        x = m.group(1)
        if x in moved or x in seen:
            warn(x)
            if x not in used_rest:
                return f"{new_mod}.{x}"
        return m.group()

    s = re.sub(re.escape(old_mod) + r"\.(\w+)", dotted, s)
    for al, node in aliases.items():
        q = re.escape(al)

        def obj(m):
            nonlocal hit
            x = m.group(3)
            if (x in moved or x in seen) and x not in used_rest:
                hit = True
                return m.group(1) + new_alias + m.group(2) + x
            return m.group()

        # a name that both files now hold: the same patch goes on both, as one global had it
        ls = s.splitlines(keepends=True)
        for n in sorted((n for n in ast.walk(ast.parse(s)) if isinstance(n, ast.Expr) and isinstance(n.value, ast.Call)), key=lambda n: -n.lineno):
            c = n.value
            if (
                isinstance(c.func, ast.Attribute) and c.func.attr == "setattr" and len(c.args) > 1
                and isinstance(c.args[0], ast.Name) and c.args[0].id == al
                and isinstance(c.args[1], ast.Constant) and c.args[1].value in (moved | seen) & used_rest
            ):
                part = "".join(ls[n.lineno - 1 : n.end_lineno])
                ls.insert(n.end_lineno, re.sub(rf"(setattr\(\s*){q}\b", rf"\g<1>{new_alias}", part, count=1))
                hit = True
                print(f"  BOTH {p}: {c.args[1].value}")
        s = "".join(ls)
        s = re.sub(rf"((?:setattr|patch\.object|delattr)\(\s*){q}(,\s*[\"'])(\w+)", obj, s)

        def attr(m):
            nonlocal hit
            if m.group(1) in moved:
                hit = True
                return f"{new_alias}.{m.group(1)}"
            return m.group()

        s = re.sub(rf"(?<![\w.\"']){q}\.(\w+)", attr, s)
        if hit:
            ls, t = s.splitlines(keepends=True), ast.parse(s)
            found = [n for n in ast.walk(t) if isinstance(n, (ast.Import, ast.ImportFrom)) and any((a.asname or a.name) == al for a in n.names)]
            as_ = f" as {new_alias}" if new_alias != cfg["to"] else ""
            for n in sorted(found, key=lambda n: -n.lineno):
                pad = re.match(r"\s*", ls[n.lineno - 1]).group()
                ls.insert(n.end_lineno, f"{pad}from app.{cfg.get('to_pkg', 'services')} import {cfg['to']}{as_}\n")
            s = "".join(ls)
            hit = False
    return s


def repoint(name, cfg):
    """Importers of a name that the route file only passes on read it from its owner."""
    old_mod, src, touched = "app.routers." + cfg["from"], APP / "routers" / (cfg["from"] + ".py"), set()
    for p in [*ROOT.glob("backend/**/*.py"), *ROOT.glob("tests/**/*.py")]:
        s = p.read_text("utf-8")
        if old_mod not in s or p == src:
            continue
        lines, edits = s.splitlines(keepends=True), []
        for n in ast.walk(ast.parse(s)):
            if not (isinstance(n, ast.ImportFrom) and n.module == old_mod):
                continue
            to = collections.defaultdict(list)
            for a in n.names:
                to[cfg["repoint"].get(a.name, old_mod)].append(a.name + (f" as {a.asname}" if a.asname else ""))
            if set(to) == {old_mod}:
                continue
            block = "".join(lines[n.lineno - 1 : n.end_lineno])
            pad, note = re.match(r"\s*", block).group(), re.search(r"#.*", block)
            tail = "  " + note.group().rstrip() if note else ""
            edits.append((n.lineno - 1, n.end_lineno, "".join(f"{pad}from {m} import {', '.join(x)}{tail}\n" for m, x in to.items())))
        for a, b, t in sorted(edits, reverse=True):
            lines[a:b] = [t]
        if edits:
            p.write_text("".join(lines), "utf-8")
            touched.add(p)
    print(f"{name}: {len(touched)} files")
    return touched


if __name__ == "__main__":
    want = sys.argv[1:] or list(MOVES)
    files = set()
    for n in want:
        files |= (repoint if "repoint" in MOVES[n] else move)(n, MOVES[n])
    (HERE / "moved_files.txt").write_text("\n".join(sorted(map(str, files))) + "\n")
