"""Every route with its handler name and its dependencies in order, the rate limits, and the
OpenAPI document. Run from backend/ with PYTHONPATH=. before and after: must be identical
(handler modules are left out, since moving code changes them)."""
import json
from app.main import app
from app.rate_limit import limiter


def dep(d):
    return [getattr(d.call, "__qualname__", type(d.call).__name__), *[dep(x) for x in d.dependencies]]


def walk(routes, depth=0):
    for r in routes:
        if hasattr(r, "original_router"):
            c = r.include_context
            print("  " * depth, "INCLUDE", getattr(c, "prefix", ""), [getattr(x.dependency, "__qualname__", "") for x in getattr(c, "dependencies", None) or []])
            walk(r.original_router.routes, depth + 1)
        else:
            e, d = getattr(r, "endpoint", None), getattr(r, "dependant", None)
            print("  " * depth, getattr(r, "path", r), sorted(getattr(r, "methods", None) or []), getattr(e, "__qualname__", ""), dep(d) if d else "", getattr(r, "status_code", ""))


walk(app.routes)
rows = []
for k in ("_route_limits", "_dynamic_route_limits"):
    for n, v in getattr(limiter, k).items():
        rows.append(f"{k} {n.rsplit('.', 1)[-1]} {[(str(x.limit), x.key_func.__qualname__) if hasattr(x, 'limit') else type(x).__name__ for x in v]}")
print("\n".join(sorted(rows)))
print(json.dumps(app.openapi(), sort_keys=True, ensure_ascii=False, indent=1))
