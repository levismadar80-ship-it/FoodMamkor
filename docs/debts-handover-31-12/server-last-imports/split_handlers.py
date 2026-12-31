"""
Module:   split_handlers
Purpose:  A route handler that other code calls as a function becomes two: a plain function with the
          same body (the mover then takes it to a service), and a handler that only calls it.
Does NOT: change the body, the route's path, its answer or who may call it.
Run:      from the repo root: python split_handlers.py <file>:<handler>:<new name> ...
"""
import ast, pathlib, sys

for spec in sys.argv[1:]:
    file, name, new = spec.split(":")
    p = pathlib.Path(file); s = p.read_text("utf-8"); L = s.splitlines(keepends=True)
    n = next(x for x in ast.parse(s).body if getattr(x, "name", "") == name)
    a = n.args; args = a.args; assert not (a.kwonlyargs or a.vararg or a.kwarg or a.posonlyargs)
    body = n.body; doc = ast.get_docstring(n) is not None; first = body[1 if doc else 0]
    used = {x.id for b in body for x in ast.walk(b) if isinstance(x, ast.Name)}
    pas = [x.arg for x in args if x.arg in used]
    sig = ", ".join(f"{x.arg}: {ast.unparse(x.annotation)}" for x in args if x.arg in used)
    # comments between the docstring (or the signature) and the first statement move with the body
    cut = (body[0].end_lineno if doc else first.lineno - 1)
    if not doc:
        while L[cut - 1].lstrip().startswith("#"): cut -= 1
    ret = ast.unparse(n.returns)
    text = "".join(L[cut : n.end_lineno])
    top = min([n.lineno, *[d.lineno for d in n.decorator_list]]) - 1
    while L[top - 1].startswith("#"): top -= 1
    L[cut : n.end_lineno] = [f"    return {new}({', '.join(f'{x}={x}' for x in pas)})\n"]
    L[top:top] = [f"def {new}({sig}) -> {ret}:\n", *text.splitlines(keepends=True), "\n\n"]
    p.write_text("".join(L), "utf-8"); print(new, "<-", name, pas)
