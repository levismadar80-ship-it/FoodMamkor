#!/usr/bin/env python3
"""
Module:   email_copy_files
Purpose:  Moves the Hebrew wording of an email out of the function that sends
          it into named constants in <module>_copy.py, the way
          product_order_copy.py already works, and proves no word changed.
How:      Every string of 3 Hebrew words or more that a function of the module
          builds becomes a constant; what the string filled in is passed to
          .format() by name. Then each constant is put back in its place and
          the result is compared with the original code, node by node: one
          difference and nothing is written.
Leaves:   log lines, errors the API answers, comparisons and single words
          that a condition picks («היום» / «מחר»).
Usage:    python3 scripts/codemods/email_copy_files.py [--write] [FILE...]
          With no FILE: every module that sends or titles an email. Without
          --write it only reports. Run ruff format afterwards.
History:  MEH-4467 (Sapir 31/12/2026)
"""

import argparse
import ast
import copy
import io
import re
import sys
import tokenize
from pathlib import Path

WORD = re.compile(r"[א-ת][א-ת\"'׳״-]*")
MIN_WORDS = 3
ALIAS = "texts"
# auth_email_copy.py has a twin in every language, name for name; these letters
# go to owners and to the admin, in Hebrew only.
HOMES = {"auth_emails": "auth_hebrew_only_copy"}
SKIPPED_CALLS = {"HTTPException", "debug", "info", "warning", "error", "exception"}
SENDERS = {"send_email", "enqueue_email", "send_email_result", "_mail"}
# A test reads these functions' own source, so their wording stays inside:
# the consent texts are pinned by hash (test_meh4210), and every value put into
# the approval email's HTML must be escaped (test_meh2151). Moved, both tests
# would stay green whatever the text says.
KEPT = {
    "_send_newsletter_confirm",
    "_send_newsletter_welcome",
    "_producer_approved_html",
}
PREFIXES = ("notify_", "send_", "build_", "queue_", "render_", "compose_")


def words_of(node):
    """The Hebrew words a literal holds itself, not those of what it fills in."""
    parts = [node] if isinstance(node, ast.Constant) else node.values
    text = " ".join(
        p.value
        for p in parts
        if isinstance(p, ast.Constant) and isinstance(p.value, str)
    )
    return len(WORD.findall(text))


def is_text(node):
    return isinstance(node, ast.JoinedStr) or (
        isinstance(node, ast.Constant) and isinstance(node.value, str)
    )


def role(node, old):
    if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
        return node.targets[0].id
    if isinstance(node, ast.AnnAssign | ast.AugAssign) and isinstance(
        node.target, ast.Name
    ):
        return node.target.id
    if isinstance(node, ast.keyword) and node.arg:
        return node.arg
    return old


def not_wording(node):
    if isinstance(node, ast.Call):
        called = getattr(node.func, "attr", getattr(node.func, "id", ""))
        return called in SKIPPED_CALLS
    return isinstance(node, ast.Raise | ast.Compare | ast.Assert)


def found_in(tree):
    """[(literal, function name, role)] of the wordings built in functions."""
    out = []

    def walk_function(node, function):
        if function in KEPT:
            return
        body = node.body[1:] if ast.get_docstring(node, False) else node.body
        for child in body:
            walk(child, function, "")

    def walk(node, function, name):
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            return walk_function(node, function or node.name)
        if not_wording(node):
            return None
        name = role(node, name)
        if function and is_text(node) and words_of(node) >= MIN_WORDS:
            out.append((node, function, name))
            return None
        for child in ast.iter_child_nodes(node):
            walk(child, function, name)
        return None

    walk(tree, "", "")
    return out


def builds_emails(tree):
    """Does the module send an email, or write the subject of one?"""
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            called = getattr(node.func, "attr", getattr(node.func, "id", ""))
            if called in SENDERS:
                return True
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            if node.id.strip("_").lower().split("_")[-1] == "subject":
                return True
    return False


def email_modules(root):
    """Every router or service whose wording belongs in a copy file."""
    app = root / "backend/app"
    for path in sorted([*app.glob("routers/**/*.py"), *app.glob("services/**/*.py")]):
        if path.stem.endswith(("_copy", "_copy_en")):
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"))
        if "email" in path.stem or builds_emails(tree):
            yield path, tree


def argument_name(value):
    while isinstance(value, ast.Call):
        # _link("/producer/dashboard") is {link}, _one_line(title) is {title}.
        if value.args and not isinstance(value.args[0], ast.Constant):
            value = value.args[0]
        else:
            value = value.func
    if isinstance(value, ast.Subscript):
        return argument_name(value.value)
    if isinstance(value, ast.Attribute):
        return value.attr.strip("_").lower()
    if isinstance(value, ast.Name):
        return value.id.strip("_").lower()
    return "value"


def template_of(node, source):
    """(the constant's text, [(name, source of the expression)])."""
    if isinstance(node, ast.Constant):
        return node.value, []
    if not any(isinstance(p, ast.FormattedValue) for p in node.values):
        return "".join(p.value for p in node.values), []
    text, args = "", {}
    for part in node.values:
        if isinstance(part, ast.Constant):
            text += part.value.replace("{", "{{").replace("}", "}}")
            continue
        expression = ast.get_source_segment(source, part.value)
        if expression not in args:
            base = argument_name(part.value)
            taken, name, n = set(args.values()), base, 2
            while name in taken:
                name, n = f"{base}_{n}", n + 1
            args[expression] = name
        text += "{" + args[expression]
        if part.conversion != -1:
            text += "!" + chr(part.conversion)
        if part.format_spec is not None:
            if any(not isinstance(p, ast.Constant) for p in part.format_spec.values):
                raise ValueError(f"line {node.lineno}: a computed format")
            text += ":" + "".join(p.value for p in part.format_spec.values)
        text += "}"
    return text, [(name, expression) for expression, name in args.items()]


def constant_name(function, role, taken):
    base = function.strip("_")
    for prefix in PREFIXES:
        base = base.removeprefix(prefix)
    role = role.strip("_")
    base = "_".join(p for p in (base.removesuffix("_email"), role) if p).upper()
    name, n = base, 2
    while name in taken:
        name, n = f"{base}_{n}", n + 1
    taken.add(name)
    return name


def written(name, text, comments):
    """The constant as source: one line of the email a line, long ones split."""
    lines = []
    for line in text.splitlines(keepends=True) or [""]:
        while len(line) > 72:
            cut = line.rfind(" ", 0, 72) + 1 or 72
            lines.append(line[:cut])
            line = line[cut:]
        lines.append(line)
    quoted = [
        '"' + s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'
        if '"' not in s or "'" in s
        else "'" + s.replace("\\", "\\\\").replace("\n", "\\n") + "'"
        for s in lines
    ]
    head = "".join(f"{c}\n" for c in comments)
    if len(quoted) == 1:
        return f"{head}{name} = {quoted[0]}\n"
    return head + f"{name} = (\n" + "".join(f"    {q}\n" for q in quoted) + ")\n"


def comments_in(source, node):
    span = range(node.lineno, node.end_lineno)
    return [
        t.string
        for t in tokenize.generate_tokens(io.StringIO(source).readline)
        if t.type == tokenize.COMMENT and t.start[0] in span
    ]


class PutBack(ast.NodeTransformer):
    """texts.NAME.format(a=x) -> the f-string it was made from."""

    def __init__(self, constants):
        self.constants = constants

    def _text(self, node):
        if (
            isinstance(node, ast.Attribute)
            and isinstance(node.value, ast.Name)
            and node.value.id == ALIAS
        ):
            return self.constants.get(node.attr)
        return None

    def visit_Call(self, node):
        text = None
        if isinstance(node.func, ast.Attribute) and node.func.attr == "format":
            text = self._text(node.func.value)
        if text is None:
            return self.generic_visit(node)
        args = {k.arg: self.visit(k.value) for k in node.keywords}
        made = ast.parse("f" + repr(text), mode="eval").body
        for part in ast.walk(made):
            if isinstance(part, ast.FormattedValue):
                part.value = args[part.value.id]
        return made

    def visit_Attribute(self, node):
        text = self._text(node)
        return ast.Constant(text) if text is not None else self.generic_visit(node)


class Plain(ast.NodeTransformer):
    """One spelling for equal strings: an f-string that fills nothing in is a
    string, and pieces that touch are one piece."""

    def visit_JoinedStr(self, node):
        self.generic_visit(node)
        joined = []
        for part in node.values:
            if (
                joined
                and isinstance(part, ast.Constant)
                and isinstance(joined[-1], ast.Constant)
            ):
                joined[-1] = ast.Constant(joined[-1].value + part.value)
            else:
                joined.append(part)
        if all(isinstance(p, ast.Constant) for p in joined):
            return ast.Constant("".join(p.value for p in joined))
        return ast.JoinedStr(joined)


def shape(tree):
    """The code as text for comparing, without the import this script adds."""
    tree = Plain().visit(copy.deepcopy(tree))
    tree.body = [
        n
        for n in tree.body
        if not (
            isinstance(n, ast.ImportFrom) and any(a.asname == ALIAS for a in n.names)
        )
    ]
    return ast.dump(tree)


def constants_of(source):
    return {
        n.targets[0].id: ast.literal_eval(n.value)
        for n in ast.parse(source).body
        if isinstance(n, ast.Assign)
        and isinstance(n.targets[0], ast.Name)
        and isinstance(n.value, ast.Constant)
    }


def convert(path):
    """(new source, copy file path, its new source, how many) or None."""
    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source)
    found = found_in(tree)
    if not found:
        return None
    if any(isinstance(n, ast.Name) and n.id == ALIAS for n in ast.walk(tree)):
        raise ValueError(f"{path}: the name «{ALIAS}» is taken")
    services = (
        path.parent
        if path.parent.name == "services"
        else path.parent.parent / "services"
    )
    stem = HOMES.get(path.stem, f"{path.stem}_copy")
    home = services / f"{stem}.py"
    if home.exists():
        words = home.read_text(encoding="utf-8")
    else:
        words = (
            "# guard-ok: wording only; the file's [tool.mypy].files line waits for Sapir "
            "(backend/pyproject.toml is closed to threads)\n"
            f'"""\nModule:   {stem}\nPurpose:  The Hebrew wording of the emails that '
            f"{path.stem}.py builds.\nDoes NOT: decide what is sent, when or to whom.\n"
            f'Related:  app/{path.parent.name}/{path.name}\nHistory:  MEH-4467\n"""\n'
        )
    taken = {
        t.id
        for n in ast.parse(words).body
        if isinstance(n, ast.Assign)
        for t in n.targets
        if isinstance(t, ast.Name)
    }
    raw = source.encode("utf-8")
    starts = [0]
    for line in raw.splitlines(keepends=True):
        starts.append(starts[-1] + len(line))
    edits, added = [], []
    for node, function, role in found:
        text, args = template_of(node, source)
        name = constant_name(function, role, taken)
        added.append(written(name, text, comments_in(source, node)))
        call = f"{ALIAS}.{name}"
        if args:
            call += ".format(" + ", ".join(f"{a}={e}" for a, e in args) + ")"
        begin = starts[node.lineno - 1] + node.col_offset
        end = starts[node.end_lineno - 1] + node.end_col_offset
        edits.append((begin, end, call))
    for begin, end, call in sorted(edits, reverse=True):
        raw = raw[:begin] + call.encode("utf-8") + raw[end:]
    new = raw.decode("utf-8")
    last = max(
        n.end_lineno
        for n in ast.parse(new).body
        if isinstance(n, ast.Import | ast.ImportFrom)
    )
    lines = new.splitlines(keepends=True)
    lines.insert(last, f"from app.services import {stem} as {ALIAS}\n")
    new = "".join(lines)
    words += "\n" + "".join(added)
    back = PutBack(constants_of(words)).visit(ast.parse(new))
    if shape(back) != shape(tree):
        raise ValueError(f"{path}: the wording would change; nothing was written")
    return new, home, words, len(found)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    parser.add_argument("files", nargs="*", type=Path)
    options = parser.parse_args()
    failed = 0
    root = Path(__file__).resolve().parents[2]
    files = options.files or [path for path, _ in email_modules(root)]
    for path in files:
        try:
            result = convert(path)
        except ValueError as error:
            print(f"SKIPPED  {error}")
            failed = 1
            continue
        if result is None:
            continue
        new, home, words, count = result
        print(f"{count:4}  {path} -> {home.name}")
        if options.write:
            home.write_text(words, encoding="utf-8")
            path.write_text(new, encoding="utf-8")
    return failed


if __name__ == "__main__":
    sys.exit(main())
