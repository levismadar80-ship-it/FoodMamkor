"""
Module:   meh1943_error_codes
Purpose:  MEH-1943 codemod. Turns raw Hebrew `HTTPException(detail=...)` in
          backend/app into `api_error_detail("<code>", <same text>, **params)`
          and adds `error.api.<code>` to frontend/messages/he.json + en.json,
          so the copy a person reads has one home (he.json) and the backend
          sends a stable code plus a plain fallback.
Touches:  the backend files named on the command line, he.json, en.json.
Does NOT: rewrite helpers that wrap HTTPException (`_conflict(X)`), custom
          exception classes, or tests. It prints every site it skipped.
Input:    a codes file (JSON list of {text, code, en, params, sites?}); a
          `sites` list pins a code to those file:line sites (one text, two
          meanings). Line numbers are those of the original file.
Safe to run twice: a site already wrapped is no longer a raw detail, and a
          key already in he.json is left as is.

USAGE
  python3 scripts/codemods/meh1943_error_codes.py --codes codes.json FILE...
"""
from __future__ import annotations

import argparse
import ast
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/checks/lib"))
import backend_error_copy as guard  # noqa: E402

IMPORT = "from app.api_errors import api_error_detail\n"
HE = ROOT / "frontend/messages/he.json"
EN = ROOT / "frontend/messages/en.json"


def load_codes(path: Path) -> tuple[dict[str, dict], dict[str, dict]]:
    by_text: dict[str, dict] = {}
    by_site: dict[str, dict] = {}
    for entry in json.loads(path.read_text()):
        for site in entry.get("sites") or []:
            by_site[site] = entry
        by_text.setdefault(entry["text"], entry)
    return by_text, by_site


def _offset(lines: list[str], lineno: int, col: int) -> int:
    return sum(len(x) for x in lines[: lineno - 1]) + len(lines[lineno - 1].encode()[:col].decode())


def rewrite_detail(source: str, node: ast.AST, entry: dict) -> tuple[str, str] | None:
    """(replacement source for `node`, Hebrew template) or None if unsafe."""
    seg = ast.get_source_segment(source, node)
    if seg is None:
        return None
    code = entry["code"]
    if isinstance(node, ast.JoinedStr):
        names = list(entry.get("params") or [])
        parts, kwargs = [], []
        values = [v for v in node.values if isinstance(v, ast.FormattedValue)]
        if len(values) != len(names):
            return None
        it = iter(names)
        for v in node.values:
            if isinstance(v, ast.Constant):
                parts.append(v.value.replace("{", "{{").replace("}", "}}"))
            else:
                if v.conversion != -1 or v.format_spec is not None:
                    return None
                name = next(it)
                parts.append("{" + name + "}")
                kwargs.append(f"{name}={ast.get_source_segment(source, v.value)}")
        template = "".join(parts)
        lit = json.dumps(template, ensure_ascii=False)
        return f'api_error_detail("{code}", {lit}, ' + ", ".join(kwargs) + ")", template
    if entry.get("params"):
        return None
    if isinstance(node, (ast.Constant, ast.Name, ast.Attribute)) or (
        isinstance(node, ast.BinOp) and guard._text(node) is not None
    ):
        text = guard._text(node) if not isinstance(node, (ast.Name, ast.Attribute)) else entry["text"]
        return f'api_error_detail("{code}", {seg})', text
    return None


def process(path: Path, by_text: dict, by_site: dict, added: dict) -> list[str]:
    source = path.read_text()
    tree = ast.parse(source)
    consts = guard._module_constants(tree)
    rel = path.relative_to(ROOT).as_posix()
    edits: list[tuple[int, int, str]] = []
    skipped: list[str] = []
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and getattr(node.func, "id", getattr(node.func, "attr", "")) == "HTTPException"):
            continue
        detail = guard._detail_of(node)
        if detail is None:
            continue
        resolved = consts.get(detail.id) if isinstance(detail, ast.Name) else detail
        text = guard._text(resolved) if resolved is not None else None
        if text is None or not guard.HEBREW.search(text):
            continue
        site = f"{rel}:{node.lineno}"
        entry = by_site.get(site) or by_text.get(text)
        if entry is None:
            skipped.append(f"{site}: no code for {text!r}")
            continue
        out = rewrite_detail(source, detail, entry)
        if out is None:
            skipped.append(f"{site}: unsafe shape for {entry['code']}")
            continue
        repl, template = out
        lines = source.splitlines(keepends=True)
        start = _offset(lines, detail.lineno, detail.col_offset)
        end = _offset(lines, detail.end_lineno, detail.end_col_offset)
        edits.append((start, end, repl))
        added.setdefault(entry["code"], (template, entry["en"]))
    if not edits:
        return skipped
    for start, end, repl in sorted(edits, reverse=True):
        source = source[:start] + repl + source[end:]
    if "import api_error_detail" not in source:
        tree = ast.parse(source)
        last = max((n.end_lineno for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom))), default=0)
        lines = source.splitlines(keepends=True)
        lines.insert(last, IMPORT)
        source = "".join(lines)
    ast.parse(source)
    path.write_text(source)
    print(f"{rel}: {len(edits)} details → codes")
    return skipped


def add_keys(path: Path, keys: dict[str, str]) -> int:
    """Insert `error.api.<code>` lines as text, so the file's layout stays."""
    text = path.read_text()
    api = json.loads(text)["error"]["api"]
    new = {k: v for k, v in keys.items() if k not in api}
    if not new:
        return 0
    m = re.search(r'\n  "error": \{.*?\n    "api": \{\n', text, re.S)
    if not m:
        raise SystemExit(f"{path}: no error.api block")
    block = "".join(f"      {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},\n" for k, v in sorted(new.items()))
    text = text[: m.end()] + block + text[m.end():]
    json.loads(text)
    path.write_text(text)
    return len(new)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--codes", required=True, type=Path)
    ap.add_argument("files", nargs="+", type=Path)
    args = ap.parse_args()
    by_text, by_site = load_codes(args.codes)
    added: dict[str, tuple[str, str]] = {}
    skipped: list[str] = []
    for f in args.files:
        skipped += process(f.resolve(), by_text, by_site, added)
    he = add_keys(HE, {k: v[0] for k, v in added.items()})
    en = add_keys(EN, {k: v[1] for k, v in added.items()})
    print(f"he.json +{he} keys, en.json +{en} keys")
    for line in skipped:
        print("SKIPPED", line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
