# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4900 PR)
"""
Module:   pdf_pages
Purpose:  How many pages an uploaded PDF holds, without a PDF library. Files
          from Word, Canva and most scanners keep their page objects inside
          compressed «object streams» (PDF 1.5), where a search of the raw
          bytes finds none.
Touches:  nothing (pure).
Does NOT: read text or check that the file is a valid PDF.
Related:  routers/menu_import.py (`_media_type`)
History:  MEH-4900 (creation, 27/12/2026).
"""

import re
import zlib
from bisect import bisect_right

# "/Type /Page" but not "/Type /Pages".
_PAGE = re.compile(rb"/Type\s*/Page(?![s\w])")
_OBJECT = re.compile(rb"(\d{1,10})\s+\d{1,5}\s+obj\b")
_OBJECT_STREAM = re.compile(rb"/Type\s*/ObjStm")
_FIRST = re.compile(rb"/First\s+(\d{1,8})")
_STREAM = re.compile(rb"stream\r?\n")
# Opened text of one file, all its object streams together. A menu of ten
# pages has some tens of KB of them; a file built to swell stops here.
MAX_OPENED_BYTES = 8 * 1024 * 1024


def _packed_pages(text: bytes, first: int) -> set[int]:
    """The object numbers of the pages in one opened object stream: it starts
    with «number offset» pairs, and the objects follow from `first`."""
    pairs = [int(n) for n in text[:first].split() if n.isdigit() and len(n) <= 10]
    starts = [first + offset for offset in pairs[1::2]]
    return {
        number
        for number, start, end in zip(pairs[::2], starts, [*starts[1:], len(text)])
        if _PAGE.search(text, start, end)
    }


def count_pages(data: bytes) -> int | None:
    """The number of pages, or None when an object stream could not be opened
    (another filter, a password) or holds more than MAX_OPENED_BYTES.

    A page is counted by its object number: a file that was edited and saved
    keeps the older copies of its pages under the same numbers."""
    numbers: set[int] = set()
    loose = 0
    objects = [(m.start(), int(m.group(1))) for m in _OBJECT.finditer(data)]
    at_objects = [start for start, _ in objects]
    for page in _PAGE.finditer(data):
        before = bisect_right(at_objects, page.start())
        if before:
            numbers.add(objects[before - 1][1])
        else:
            loose += 1
    room = MAX_OPENED_BYTES
    at = 0
    # Goes on after the end of each stream, so no byte is opened twice.
    while found := _OBJECT_STREAM.search(data, at):
        start = _STREAM.search(data, found.end())
        begins = data.rfind(b"obj", at, found.start())
        at = data.find(b"endstream", start.end()) if start else -1
        if start is None or at < 0:
            return None
        first = _FIRST.search(data, max(begins, 0), start.start())
        if first is None:
            return None
        try:
            text = zlib.decompressobj().decompress(data[start.end() : at], room)
        except zlib.error:
            return None
        room -= len(text)
        if room <= 0:
            return None
        numbers |= _packed_pages(text, int(first.group(1)))
    return len(numbers) + loose
