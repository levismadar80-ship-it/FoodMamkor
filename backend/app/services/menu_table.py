"""
Module:   menu_table
Purpose:  A product list in a table (an Excel file, a CSV, a Google Sheet)
          as the same review rows a menu photo gives (MEH-4821). A table whose
          columns we know is read here, exactly and with no AI; any other one
          goes to the model as text (menu_reader.py), which finds the columns.
Touches:  nothing (bytes in, rows out).
Does NOT: fetch a sheet (services/catalog_sources.py), or connect it for later
          price updates (services/catalog_ingest.py).
Related:  routers/menu_import.py · routers/signup_import.py ·
          services/catalog_sources.py parse_csv (one rule for the columns).
History:  MEH-4821 (creation).
"""

import csv
import io
import zipfile
from dataclasses import dataclass

from app.schemas.menu_import import MenuRow
from app.services.catalog_ingest import SourceItem
from app.services.catalog_sources import SourceError, decode_csv, parse_csv
from app.services.menu_reader import MAX_ROWS, to_rows
from app.services.product_import import _parse_price, _unit

CSV = "text/csv"
# An .xlsx is a zip: what it may unpack to, whatever its 4 MB upload says.
MAX_UNPACKED_BYTES = 30 * 1024 * 1024
MAX_ENTRIES = 500
_UTF16_STARTS = (b"\xff\xfe", b"\xfe\xff", b"<\x00", b"\x00<")
# A header row, then one row per product; a few more so «there was more» shows.
MAX_TABLE_ROWS = 2001
MAX_COLUMNS = 40
MAX_CELL = 2000
# What the model is given of a table whose columns we do not know.
MAX_MODEL_TEXT = 40_000


def is_xlsx(data: bytes) -> bool:
    """By its content: a zip that holds a workbook, never by the file's name."""
    if not data.startswith(b"PK\x03\x04"):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            return "xl/workbook.xml" in z.namelist()
    except zipfile.BadZipFile:
        return False


def _check_unpacked(data: bytes) -> None:
    """Unpack every part once, counting: the sizes written in a zip are the
    sender's word. Refuses a zip bomb and XML that declares entities."""
    left = MAX_UNPACKED_BYTES
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries = z.infolist()
        if len(entries) > MAX_ENTRIES:
            raise SourceError("too_big", "too many parts")
        for entry in entries:
            with z.open(entry) as part:
                tail = b""
                while chunk := part.read(64 * 1024):
                    left -= len(chunk)
                    if left < 0:
                        break
                    # Excel writes UTF-8. Another encoding would hide a DTD
                    # from the search below.
                    if not tail and chunk.startswith(_UTF16_STARTS):
                        raise SourceError("bad_file", "a part is not UTF-8")
                    seen = tail + chunk
                    if b"<!DOCTYPE" in seen or b"<!ENTITY" in seen:
                        raise SourceError("bad_file", "a part declares a DTD")
                    tail = chunk[-16:]
            if left < 0:
                raise SourceError("too_big", "unpacks past the limit")


def _cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "כן" if value else "לא"  # guard-ok: the stock words parse_csv reads
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)[:MAX_CELL]


def xlsx_to_csv(data: bytes) -> bytes:
    """The first sheet as CSV. Read row by row and stopped at the limits: one
    cell at the far corner must not make a table of 17 billion cells."""
    # Loaded only when somebody sends an Excel file.
    from openpyxl import load_workbook  # type: ignore[import-untyped]  # the library ships no types

    out = io.StringIO()
    writer = csv.writer(out)
    try:
        _check_unpacked(data)
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            sheet = book.worksheets[0]
            for row in sheet.iter_rows(
                max_row=MAX_TABLE_ROWS, max_col=MAX_COLUMNS, values_only=True
            ):
                cells = [_cell_text(v) for v in row]
                if any(cells):
                    writer.writerow(cells)
        finally:
            book.close()
    except SourceError:
        raise
    except Exception as exc:  # noqa: BLE001 — any fault of a stranger's file is one answer: it could not be read
        raise SourceError("bad_file", type(exc).__name__) from exc
    return out.getvalue().encode()


def csv_or_none(data: bytes, filename: str | None) -> bytes | None:
    """A CSV has no first bytes to know it by: its name says it is one, and
    its content must be text."""
    if not (filename or "").lower().endswith(".csv"):
        return None
    try:
        return None if "\x00" in decode_csv(data) else data
    except SourceError:
        return None


@dataclass(frozen=True)
class TableRead:
    rows: list[MenuRow]
    capped: bool


def _as_reading(item: SourceItem) -> dict[str, object]:
    """One row in the shape the model answers in, so one set of rules
    (limits, emoji, packs, repeats) makes the review row."""
    unit, known = _unit(item.unit)
    price = _parse_price(item.price)
    unsure = [] if known else ["unit"]
    if item.price and price is None:
        unsure.append("price")
    return {
        "name": item.name,
        "description": item.description,
        "price_min": price,
        "unit": unit,
        "uncertain_fields": unsure,
    }


def read_table(data: bytes) -> TableRead | None:
    """Rows of a table with a name and a price column; None when it has no
    such columns and the model should look for them."""
    try:
        parsed = parse_csv(data)
    except SourceError:
        return None
    if not any(_parse_price(i.price) is not None for i in parsed.items):
        return None
    rows: list[MenuRow] = []
    for item in parsed.items[:MAX_ROWS]:
        for row in to_rows([_as_reading(item)]):
            row.in_stock = item.in_stock is not False
            rows.append(row)
    return TableRead(rows, capped=len(parsed.items) > MAX_ROWS)


def model_text(data: bytes) -> tuple[str, bool]:
    """The table as text for the model, from its top, and whether it was cut."""
    text = decode_csv(data)
    lines = [line for line in text.splitlines() if line.strip(' ,;\t"')]
    kept = "\n".join(lines[: MAX_ROWS + 10])[:MAX_MODEL_TEXT]
    return kept, len(kept) < len("\n".join(lines))
