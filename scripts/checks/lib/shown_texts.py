#!/usr/bin/env python3
"""
Module:   shown_texts
Purpose:  The ONE list of places a person reads our Hebrew (MEH-4821): the site,
          and what the server writes by itself (refusals, emails, WhatsApp, the
          assistant and the files it answers from). A check of wording reads
          PLACES, so a text in an email is held to what a page is held to.
Related:  scripts/checks/text-checks.tsv: every check of wording, and why one
          reads less than all of it (text-checks-guard.sh).
History:  MEH-4821 (creation)
"""

from __future__ import annotations

import ast
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HE = "frontend/messages/he.json"
HEBREW = re.compile(r"[א-ת]")


def _json_texts(path: str) -> list[tuple[str, str]]:
    """(dotted key, text) for every string of a JSON file."""
    out: list[tuple[str, str]] = []

    def walk(node: object, at: str) -> None:
        if isinstance(node, str):
            out.append((at, node))
        elif isinstance(node, dict | list):
            for key, value in node.items() if isinstance(node, dict) else enumerate(node):
                walk(value, f"{at}.{key}" if at else str(key))

    walk(json.loads((ROOT / path).read_text(encoding="utf-8")), "")
    return out


def site() -> list[tuple[str, str]]:
    """(he.json key, text)."""
    return _json_texts(HE)


def server() -> list[tuple[str, str]]:
    """(file, text): every Hebrew string in backend/app, docstrings left out."""
    out = []
    for file in sorted((ROOT / "backend/app").rglob("*.py")):
        tree = ast.parse(file.read_text(encoding="utf-8"))
        docs = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr)}
        where = file.relative_to(ROOT).as_posix()
        out += [
            (where, n.value)
            for n in ast.walk(tree)
            if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs and HEBREW.search(n.value)
        ]
    return out


def assistant_files() -> list[tuple[str, str]]:
    """(file, text): the answers the assistant reads from backend/app/data/chat_*.json."""
    files = sorted((ROOT / "backend/app/data").glob("chat_*.json"))
    return [
        (file.relative_to(ROOT).as_posix(), text)
        for file in files
        for _, text in _json_texts(file.relative_to(ROOT).as_posix())
    ]


PLACES = {"site": site, "server": server, "assistant_files": assistant_files}
