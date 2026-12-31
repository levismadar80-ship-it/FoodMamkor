"""
Module:   move_classes
Purpose:  Moves whole model classes, word for word, out of the three model files that
          pass the size limits once every column carries its type. The old file imports
          them back at the same spot, so every import path and the table order stay.
Touches:  the source files in MOVES, and creates their new modules.
Does NOT: change a line inside a class. Stops when a moved class needs a name that is
          defined in the file it leaves.
Run:      from backend/, after models_to_mapped.py; then ruff check --fix --select F401.
"""

from __future__ import annotations

import ast
import builtins
from pathlib import Path

M = Path("app/models")
GUARD = "# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 size split)\n"
MOVES = [
    ("models.py", "users.py", ["User"], '''"""
Module:    models/users
Purpose:   User: an account on the site (customer, business owner or admin).
Touches:   DB table users. No other side effects.
Does NOT:  Hold the business (models.py) or the staff links (producer_staff.py).
Related:   app/models/models.py imports User back, so `from app.models.models
           import User` still works.
History:   MEH-4467, moved word for word out of models.py for its size.
"""
'''),
    ("catalog.py", "places.py", ["DeliveryArea", "ProducerLocation"], '''"""
Module:    models/places
Purpose:   Where a business hands its products over: delivery areas, and its
           branches, pickup points and market stands.
Touches:   DB tables delivery_areas, producer_locations. No other side effects.
Does NOT:  Hold what is sold there (catalog.py) or the order hours
           (product_orders.py).
Related:   app/models/catalog.py imports both back, so the old paths work.
History:   MEH-4467, moved word for word out of catalog.py for its size.
"""
'''),
    ("product_orders.py", "product_order_messages.py",
     ["ProductOrderPhoneCode", "OutboxRowColumns"], '''"""
Module:    models/product_order_messages
Purpose:   Around the messages of an order: the one-time phone code before it,
           and the delivery columns every outbox row shares.
Touches:   DB table product_order_phone_codes. No other side effects.
Does NOT:  Send anything (services/product_order_outbox.py) or hold the order
           (product_orders.py).
Related:   app/models/product_orders.py imports both back, so the old
           paths work; order_destinations.py shares OutboxRowColumns.
History:   MEH-4467, moved word for word out of product_orders.py for its size.
"""
'''),
]


def defined(tree: ast.Module) -> tuple[set[str], set[str]]:
    """Names the module imports, and names it defines itself."""
    imported, own = set(), set()
    for n in tree.body:
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            imported |= {(a.asname or a.name).split(".")[0] for a in n.names}
        elif isinstance(n, (ast.ClassDef, ast.FunctionDef)):
            own.add(n.name)
        elif isinstance(n, (ast.Assign, ast.AnnAssign)):
            for t in n.targets if isinstance(n, ast.Assign) else [n.target]:
                own |= {x.id for x in ast.walk(t) if isinstance(x, ast.Name)}
    return imported, own


def main() -> None:
    for source, target, names, header in MOVES:
        text = (M / source).read_text("utf-8")
        lines, tree = text.split("\n"), ast.parse(text)
        body = tree.body
        first = next(i for i, n in enumerate(body) if getattr(n, "name", "") == names[0])
        block = body[first : first + len(names)]
        if [getattr(n, "name", "") for n in block] != names:
            raise SystemExit(f"{source}: {names} are not next to each other")
        start = body[first - 1].end_lineno
        end = block[-1].end_lineno
        moved = "\n".join(lines[start:end]).strip("\n")
        imported, own = defined(tree)
        used = {n.id for c in block for n in ast.walk(c) if isinstance(n, ast.Name)}
        stuck = (used & own) - set(names)
        if stuck:
            raise SystemExit(f"{source}: {names} need {sorted(stuck)}")
        imports = [
            "\n".join(lines[n.lineno - 1 : n.end_lineno])
            for n in body[:first]
            if isinstance(n, (ast.Import, ast.ImportFrom))
            # not the ones kept only so an old import path works
            and "noqa: F401" not in lines[n.lineno - 1]
        ]
        (M / target).write_text(
            GUARD + header + "\n" + "\n".join(imports) + "\n\n\n" + moved + "\n", "utf-8"
        )
        note = "  # noqa: E402  (moved MEH-4467; old import path kept)"
        module = f"from app.models.{target[:-3]} import "
        if len(names) == 1:
            line = f"{module}{names[0]} as {names[0]}{note}"
        else:
            back = "".join(f"    {n} as {n},\n" for n in names)
            line = f"{module}({note}\n{back})"
        rest = lines[:start] + ["", "", line, "", ""] + "\n".join(lines[end:]).strip("\n").split("\n")
        (M / source).write_text("\n".join(rest).rstrip("\n") + "\n", "utf-8")
        print(f"{source} -> {target}: {', '.join(names)}")


if __name__ == "__main__":
    main()
