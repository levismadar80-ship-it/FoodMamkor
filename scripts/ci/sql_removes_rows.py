"""Which lines of a rendered migration remove rows from a table (MEH-4467).

Purpose: the `deletes-rows` rule of scripts/ci/squawk-new-revisions.sh. squawk
flags a dropped table or column, not DELETE, TRUNCATE or MERGE ... THEN DELETE.
A grep read line by line and missed a statement split over two lines, one with
a comment inside, or a quoted name; it also flagged `REVOKE TRUNCATE`.

It blanks comments and string literals, splits statements, and reads each one.
A DO block runs, so its body is read too, strings included (EXECUTE '...').
A function body only defines something, so it is not. alembic_version is
alembic's own bookkeeping and does not count.

Usage: python scripts/ci/sql_removes_rows.py <file.sql>
Prints one line number per finding. Tests: --self-test of the script above.
Related: scripts/ci/squawk-new-revisions.sh · docs/MIGRATIONS.md
"""
from __future__ import annotations

import re
import sys

TOKEN = re.compile(
    r"""--[^\n]*
      | /\*.*?\*/
      | \b[eE]'(?:[^'\\]|\\.|'')*'
      | '(?:[^']|'')*'
      | (?P<tag>\$(?:[A-Za-z_]\w*)?\$).*?(?P=tag)
      | "(?:[^"]|"")*"
    """,
    re.VERBOSE | re.DOTALL,
)
NAME = r'(?:"[^"]+"|\w+)(?:\s*\.\s*(?:"[^"]+"|\w+))?'
DELETE = re.compile(rf"\bdelete\s+from\s+(?:only\s+)?({NAME})", re.I)
# GRANT/REVOKE/trigger lists read «TRUNCATE ON», «OR TRUNCATE» or «TRUNCATE,».
TRUNCATE = re.compile(rf"\btruncate\s+(?:table\s+)?(?:only\s+)?(?!(?:on|or)\b)({NAME})", re.I)
MERGE_DELETE = re.compile(r"\bmerge\s+into\b.*?\bthen\s+(delete)\b", re.I | re.DOTALL)


def _blank(text: str) -> str:
    """Same length and same line breaks, so offsets still name the line."""
    return re.sub(r"[^\n]", " ", text)


def _mask(sql: str, keep_strings: bool) -> tuple[str, list[tuple[int, str]]]:
    """The SQL with comments and strings blanked, and the dollar bodies."""
    bodies: list[tuple[int, str]] = []

    def swap(m: re.Match[str]) -> str:
        text = m.group(0)
        if text.startswith('"'):
            return text
        if text.startswith("$"):
            bodies.append((m.start(), text))
            return _blank(text)
        if text.startswith(("--", "/*")) or not keep_strings:
            return _blank(text)
        return text

    return TOKEN.sub(swap, sql), bodies


def _in_statement(text: str) -> list[int]:
    found = [
        m.start()
        for pattern in (DELETE, TRUNCATE)
        for m in pattern.finditer(text)
        if m.group(1).replace('"', "").split(".")[-1].strip().lower() != "alembic_version"
    ]
    return found + [m.start(1) for m in MERGE_DELETE.finditer(text)]


def removed_rows(sql: str) -> list[int]:
    """Offsets of every statement part that removes rows."""
    masked, bodies = _mask(sql, keep_strings=False)
    found: list[int] = []
    start = 0
    for statement in masked.split(";"):
        end = start + len(statement)
        if not re.match(r"\s*(grant|revoke|create|alter|comment)\b", statement, re.I):
            found += [start + at for at in _in_statement(statement)]
        if re.match(r"\s*do\b", statement, re.I):
            for at, body in bodies:
                if start <= at < end:
                    inner = _mask(_open(body), keep_strings=True)[0]
                    found += [at + offset for offset in _in_statement(inner)]
        start = end + 1
    return sorted(set(found))


def _open(body: str) -> str:
    """A dollar body with its two tags blanked, so its inside is read as SQL."""
    tag = body[: body.index("$", 1) + 1]
    return _blank(tag) + body[len(tag) : -len(tag)] + _blank(tag)


if __name__ == "__main__":
    text = open(sys.argv[1], encoding="utf-8").read()
    for line in sorted({text.count("\n", 0, at) + 1 for at in removed_rows(text)}):
        print(line)
