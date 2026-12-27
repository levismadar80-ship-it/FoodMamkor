# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4900 PR)
"""
Module:   pdf_pages
Purpose:  How many pages an uploaded PDF holds, without a PDF library, or
          «cannot tell», which the caller refuses. Files from Word, Canva and
          most scanners keep their page objects inside compressed «object
          streams» (PDF 1.5), where a search of the raw bytes finds none.
Touches:  nothing (pure).
Does NOT: read text or check that the file is a valid PDF.
Related:  routers/menu_import.py (`_media_type`)
History:  MEH-4900 (creation, 27/12/2026).
"""

import re
import zlib
from collections.abc import Iterator


def _name(word: str) -> bytes:
    """A regex for a PDF name: any letter may also be written as #hh."""
    return b"/" + b"".join(b"(?:%c|#(?i:%02x))" % (ord(c), ord(c)) for c in word)


# What ends a name, so that /Page is not /Pages.
_END = rb"(?![^\s/<>\[\](){}%])"
_TYPE = _name("Type") + rb"\s*"
_PAGE = re.compile(_TYPE + _name("Page") + _END)
_TREE = re.compile(_TYPE + _name("Pages") + _END)
_PACKED = re.compile(_TYPE + _name("ObjStm") + _END)
_COUNT = re.compile(_name("Count") + rb"\s*(\d{1,9})(?!\d)(\s+\d+\s+R)?")
_FIRST = re.compile(_name("First") + rb"\s*(\d{1,8})(?!\d)")
_OBJECT = re.compile(rb"(?<!\d)(\d{1,10})\s+\d{1,5}\s+obj\b")
_STREAM = re.compile(rb"stream\r?\n")
# Opened text of one file, all its object streams together. A menu of ten
# pages has some tens of KB of them; a file built to swell stops here.
MAX_OPENED_BYTES = 8 * 1024 * 1024


class _CannotTell(Exception):
    pass


def _unpacked(part: bytes, room: int) -> tuple[bytes, int]:
    """One object stream opened to its very end, and where its objects start."""
    start = _STREAM.search(part)
    first = _FIRST.search(part, 0, start.start()) if start else None
    end = part.find(b"endstream", start.end()) if start else -1
    # With no room left it must stop here: for zlib, a limit of 0 is no limit.
    if start is None or first is None or end < 0 or room <= 0:
        raise _CannotTell
    opener = zlib.decompressobj()
    try:
        text = opener.decompress(part[start.end() : end], room)
    except zlib.error:  # another filter, or a password
        raise _CannotTell from None
    if not opener.eof:  # cut short, or larger than there is room for
        raise _CannotTell
    return text, int(first.group(1))


def _objects(data: bytes) -> Iterator[tuple[int, bytes]]:
    """Every object with its number, the packed ones opened."""
    room = MAX_OPENED_BYTES
    marks = list(_OBJECT.finditer(data))
    ends = [m.start() for m in marks[1:]] + [len(data)]
    for mark, end in zip(marks, ends):
        part = data[mark.end() : end]
        yield int(mark.group(1)), part
        if not _PACKED.search(part):
            continue
        text, first = _unpacked(part, room)
        room -= len(text)
        # It starts with «number offset» pairs; the objects follow from `first`.
        pairs = [int(n) for n in text[:first].split() if n.isdigit() and len(n) <= 10]
        starts = [first + offset for offset in pairs[1::2]]
        # Each object begins where the one before it ends (PDF 32000, 7.5.7), so
        # the parts never overlap and the text is read once.
        if starts != sorted(starts):
            raise _CannotTell
        for number, at, until in zip(pairs[::2], starts, [*starts[1:], len(text)]):
            yield number, text[at:until]


def count_pages(data: bytes) -> int | None:
    """The number of pages, or None when it cannot be told: an object stream
    that does not open to its end (another filter, a password, cut short, more
    than MAX_OPENED_BYTES) or lists its objects out of order, no page at all, or fewer pages than the file's own
    page tree says it has.

    A page is counted by its object number: a file that was edited and saved
    keeps the older copies of its pages under the same numbers. A page that was
    deleted in an edit may still be counted, never the other way."""
    numbers: set[int] = set()
    declared = 0
    try:
        for number, part in _objects(data):
            if _PAGE.search(part):
                numbers.add(number)
            if _TREE.search(part):
                count = _COUNT.search(part)
                if count is None or count.group(2):
                    return None
                declared = max(declared, int(count.group(1)))
    except _CannotTell:
        return None
    if not numbers or len(numbers) < declared:
        return None
    return len(numbers)
