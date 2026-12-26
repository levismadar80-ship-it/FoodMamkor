"""Which lines of a rendered migration remove or rewrite rows (MEH-4467).

Purpose: the `deletes-rows` and `updates-rows` rules of
scripts/ci/squawk-new-revisions.sh. squawk flags a dropped table or column, not
DELETE, TRUNCATE, UPDATE, MERGE or INSERT ... ON CONFLICT DO UPDATE.
A grep read line by line and missed a statement split over two lines, one with
a comment inside, or a quoted name; it also flagged `REVOKE TRUNCATE`.

It blanks comments and string literals, splits statements, and reads each one.
A DO block runs, so its body is read too, strings and nested $$ included
(EXECUTE '...'), also for a dropped table or column, which squawk misses there.
A function body only defines something, so it is not. alembic_version is
alembic's own bookkeeping and does not count.

Usage: python scripts/ci/sql_removes_rows.py <file.sql>
Prints `<line> <rule>` per finding. Tests: --self-test of the script above.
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
# %I and %s: EXECUTE format('UPDATE %I SET ...', name) in a DO block.
NAME = r'(?:"[^"]+"|%[Is]|\w+)(?:\s*\.\s*(?:"[^"]+"|%[Is]|\w+))?'
DELETE = re.compile(rf"\bdelete\s+from\s+(?:only\s+)?({NAME})", re.I)
# GRANT/REVOKE/trigger lists read «TRUNCATE ON», «OR TRUNCATE» or «TRUNCATE,».
TRUNCATE = re.compile(rf"\btruncate\s+(?:table\s+)?(?:only\s+)?(?!(?:on|or)\b)({NAME})", re.I)
MERGE_DELETE = re.compile(r"\bmerge\s+into\b.*?\bthen\s+(delete)\b", re.I | re.DOTALL)
# A name and then SET, so «FOR UPDATE», «ON UPDATE CASCADE» and triggers do not match.
UPDATE = re.compile(
    rf"\bupdate\s+(?:only\s+)?({NAME})(?:\s*\*)?(?:\s+(?:as\s+)?(?!set\b){NAME})?\s+set\b",
    re.I,
)
DROP_TABLE = re.compile(r"\bdrop\s+table\b", re.I)
DROP_COLUMN = re.compile(
    r"\balter\s+table\b[^;]*?\bdrop\s+(?!constraint\b|default\b|not\b|expression\b|identity\b)(?:column\s+)?[\"%\w]",
    re.I,
)
UPSERT = re.compile(r"\bdo\s+update\s+set\b", re.I)
MERGE_UPDATE = re.compile(r"\bmerge\s+into\b.*?\bthen\s+(update)\b", re.I | re.DOTALL)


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


def _in_statement(text: str) -> list[tuple[int, str]]:
    found = [
        (m.start(), rule)
        for pattern, rule in (
            (DELETE, "deletes-rows"),
            (TRUNCATE, "deletes-rows"),
            (UPDATE, "updates-rows"),
        )
        for m in pattern.finditer(text)
        if m.group(1).replace('"', "").split(".")[-1].strip().lower() != "alembic_version"
    ]
    found += [(m.start(1), "deletes-rows") for m in MERGE_DELETE.finditer(text)]
    found += [(m.start(1), "updates-rows") for m in MERGE_UPDATE.finditer(text)]
    return found + [(m.start(), "updates-rows") for m in UPSERT.finditer(text)]


def _in_do_block(body: str) -> list[tuple[int, str]]:
    """What a DO body runs: its statements, its strings and its nested $$."""
    text, nested = _mask(_open(body), keep_strings=True)
    found = _in_statement(text)
    found += [(m.start(), "ban-drop-table") for m in DROP_TABLE.finditer(text)]
    found += [(m.start(), "ban-drop-column") for m in DROP_COLUMN.finditer(text)]
    for at, inner in nested:
        found += [(at + offset, rule) for offset, rule in _in_do_block(inner)]
    return found


def changed_rows(sql: str) -> list[tuple[int, str]]:
    """Offset and rule of every statement part that removes or rewrites rows."""
    masked, bodies = _mask(sql, keep_strings=False)
    found: list[tuple[int, str]] = []
    start = 0
    for statement in masked.split(";"):
        end = start + len(statement)
        # CREATE TABLE ... AS WITH d AS (DELETE ...) runs; other CREATEs define.
        if re.match(r"\s*create\s+(?:\w+\s+)?table\b", statement, re.I) or not re.match(
            r"\s*(grant|revoke|create|alter|comment)\b", statement, re.I
        ):
            found += [(start + at, rule) for at, rule in _in_statement(statement)]
        if re.match(r"\s*do\b", statement, re.I):
            for at, body in bodies:
                if start <= at < end:
                    found += [(at + offset, rule) for offset, rule in _in_do_block(body)]
        start = end + 1
    return sorted(set(found))


def _open(body: str) -> str:
    """A dollar body with its two tags blanked, so its inside is read as SQL."""
    tag = body[: body.index("$", 1) + 1]
    return _blank(tag) + body[len(tag) : -len(tag)] + _blank(tag)


if __name__ == "__main__":
    text = open(sys.argv[1], encoding="utf-8").read()
    for line, rule in sorted({(text.count("\n", 0, at) + 1, r) for at, r in changed_rows(text)}):
        print(line, rule)
