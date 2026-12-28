"""What a new backend/openapi.json takes away from the site that is live now.

Usage:  live_site_contract.py OLD.json NEW.json < words-the-old-site-uses
Prints one line per loss. Reads the two files and stdin; writes nothing.
Counts: a route that is gone, a field gone from a 2xx answer, a request field
or parameter that became required, a value gone from a request list.
Does NOT count: a route already marked deprecated in OLD, or an answer field
whose name the old site never writes. Caller: live-site-contract-guard.sh.
"""

from __future__ import annotations

import json
import sys
from typing import Any

METHODS = {"get", "post", "put", "patch", "delete"}


def _walk(spec: dict[str, Any], node: Any, at: str, out: dict, seen: tuple) -> None:
    """Collect every property under `node`: path -> (required, enum values)."""
    if not isinstance(node, dict):
        return
    ref = node.get("$ref")
    if ref:
        if ref in seen:
            return
        name = ref.rsplit("/", 1)[-1]
        node, seen = spec["components"]["schemas"].get(name, {}), (*seen, ref)
    if "enum" in node:
        out.setdefault(at, [False, set()])[1].update(map(str, node["enum"]))
    for part in ("anyOf", "oneOf", "allOf"):
        for option in node.get(part, []):
            _walk(spec, option, at, out, seen)
    _walk(spec, node.get("items"), at + "[]", out, seen)
    for prop, child in node.get("properties", {}).items():
        path = f"{at}.{prop}"
        entry = out.setdefault(path, [False, set()])
        entry[0] = entry[0] or prop in node.get("required", [])
        _walk(spec, child, path, out, seen)


def _shape(spec: dict[str, Any], op: dict[str, Any]) -> tuple[dict, dict]:
    asks: dict = {}
    answers: dict = {}
    for param in op.get("parameters", []):
        at = f"?{param['name']}"
        asks[at] = [param.get("required", False), set()]
        _walk(spec, param.get("schema"), at, asks, ())
    for media in op.get("requestBody", {}).get("content", {}).values():
        _walk(spec, media.get("schema"), "body", asks, ())
    for code, response in op.get("responses", {}).items():
        if code.startswith("2"):
            for media in response.get("content", {}).values():
                _walk(spec, media.get("schema"), "answer", answers, ())
    return asks, answers


def _parent_known(at: str, known: dict) -> bool:
    """A new required field inside an object the old site never sent is fine."""
    parent = at.rsplit(".", 1)[0].removesuffix("[]")
    return parent == "body" or at.startswith("?") or parent in known


def losses(old: dict, new: dict, words: set[str]) -> list[str]:
    found = []
    for path, item in old["paths"].items():
        for method, op in item.items():
            if method not in METHODS or op.get("deprecated"):
                continue
            name = f"{method.upper()} {path}"
            now = new["paths"].get(path, {}).get(method)
            if now is None:
                found.append(f"{name}: the route is gone")
                continue
            old_asks, old_answers = _shape(old, op)
            new_asks, new_answers = _shape(new, now)
            for at in old_answers.keys() - new_answers.keys():
                if at.rsplit(".", 1)[-1].removesuffix("[]") in words:
                    found.append(f"{name}: {at} is gone")
            for at, (required, values) in new_asks.items():
                was_required, old_values = old_asks.get(at, (False, set()))
                if required and not was_required and _parent_known(at, old_asks):
                    found.append(f"{name}: {at} is now required")
                gone = old_values - values if values else set()
                if gone:
                    found.append(f"{name}: {at} no longer takes {sorted(gone)}")
    return sorted(found)


def main() -> int:
    old, new = (json.load(open(p, encoding="utf-8")) for p in sys.argv[1:3])
    print("\n".join(losses(old, new, set(sys.stdin.read().split()))))
    return 0


if __name__ == "__main__":
    sys.exit(main())
