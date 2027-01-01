"""
Module:   catalog_sources
Purpose:  The Sheet / CSV door of catalog sync (ADR-044 §8 phase 2): turn a
          Google Sheets link into its CSV export, fetch it safely, and parse a
          CSV (from that fetch or an owner's upload) into SourceItem rows for
          services/catalog_ingest.ingest_snapshot.
Touches:  network (docs.google.com and *.googleusercontent.com only). No DB.
Does NOT: write products (catalog_ingest does), decide who may connect
          (routers/catalog_connections.py), or run on a schedule
          (services/catalog_daily.py).
Related:  tests/test_catalog_sheet_door.py · docs/features/catalog-sync.md.
History:  ADR-044 phase 2, built 09/12/2026 under MEH-4425 (Linear was full).
"""

from __future__ import annotations

import csv
import io
import re
import time
from dataclasses import dataclass, field
from urllib.parse import parse_qs, urlsplit

import httpx

from app.services.catalog_ingest import EXTERNAL_ID_MAX, SourceItem
from app.services.product_import import _fold_spaces, _parse_price

# ADR-044 §6: 5 MB, 10 s. The timeout is per network read; FETCH_DEADLINE_S
# bounds the whole fetch, every redirect hop included.
MAX_SOURCE_BYTES = 5 * 1024 * 1024
FETCH_TIMEOUT_S = 10.0
FETCH_DEADLINE_S = 20.0
# Reported bad rows; past this the response says only that there were more.
MAX_ROW_ERRORS = 50
# The export answers 307 to a short-lived googleusercontent.com URL; two hops
# is the most a real export needs.
MAX_REDIRECTS = 2
# Far above MAX_PRODUCTS (100); a sheet longer than this is not a catalog.
MAX_ROWS = 2000
# MEH-4467: the ids kept from rows that were there but not read. Past this the
# list is dropped and the sync marks nothing as gone for that run, so a huge
# file cannot fill memory and an unread row still never reads as «gone».
MAX_UNREAD_IDS = 4 * MAX_ROWS

_SHEET_ID = re.compile(r"^/spreadsheets/d/([A-Za-z0-9_-]{20,100})(?:/|$)")
_GID = re.compile(r"^\d{1,12}$")


class SourceError(Exception):
    """The door could not read its source. `code` picks the owner's sentence
    (routers/catalog_connections.py); the message is for the run log."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class SheetRef:
    sheet_id: str
    gid: str | None

    @property
    def source_key(self) -> str:
        return f"{self.sheet_id}:{self.gid or '0'}"

    @property
    def export_url(self) -> str:
        url = (
            f"https://docs.google.com/spreadsheets/d/{self.sheet_id}/export?format=csv"
        )
        return url + (f"&gid={self.gid}" if self.gid else "")


def parse_sheet_url(url: str) -> SheetRef:
    """A Google Sheets link as the owner copies it from «שיתוף», or refuse."""
    try:
        parts = urlsplit((url or "").strip())
    except ValueError:
        raise SourceError("bad_url", "not a URL")
    if parts.scheme != "https" or (parts.hostname or "").lower() != "docs.google.com":
        raise SourceError("bad_url", "not a docs.google.com https link")
    m = _SHEET_ID.match(parts.path)
    if not m:
        raise SourceError("bad_url", "no spreadsheet id in the link")
    gid = None
    for source in (parse_qs(parts.query), parse_qs(parts.fragment)):
        values = source.get("gid")
        if values and _GID.match(values[0]):
            gid = values[0]
    return SheetRef(m.group(1), gid)


# The export redirects to doc-<shard>-sheets.googleusercontent.com.
_SHEETS_CONTENT_HOST = re.compile(
    r"^doc-[a-z0-9-]{1,40}-sheets\.googleusercontent\.com$"
)


def _host_allowed(url: httpx.URL) -> bool:
    host = (url.host or "").lower()
    return url.scheme == "https" and (
        host == "docs.google.com" or bool(_SHEETS_CONTENT_HOST.match(host))
    )


def fetch_sheet_csv(ref: SheetRef) -> bytes:
    """GET the sheet's CSV export. SSRF (ADR-044 §6): https only, Google hosts
    only, every redirect re-checked before it is followed, a timeout, and a
    size cap read from the stream, not from Content-Length."""
    url = httpx.URL(ref.export_url)
    deadline = time.monotonic() + FETCH_DEADLINE_S
    with httpx.Client(timeout=FETCH_TIMEOUT_S, follow_redirects=False) as client:
        for _ in range(MAX_REDIRECTS + 1):
            if not _host_allowed(url) or time.monotonic() > deadline:
                raise SourceError(
                    "unreachable", f"redirect to a host off the list: {url.host}"
                )
            try:
                with client.stream("GET", url, headers={"accept": "text/csv"}) as resp:
                    if resp.is_redirect:
                        url = url.join(resp.headers.get("location", ""))
                        continue
                    if resp.status_code in (401, 403, 404):
                        raise SourceError("not_public", f"HTTP {resp.status_code}")
                    if resp.status_code != 200:
                        raise SourceError("unreachable", f"HTTP {resp.status_code}")
                    # A sheet that is not shared answers 200 with Google's
                    # sign-in page, not with CSV.
                    if "text/html" in resp.headers.get("content-type", ""):
                        raise SourceError("not_public", "sign-in page instead of CSV")
                    return _read_capped(resp.iter_bytes(), deadline)
            except httpx.HTTPError as exc:
                raise SourceError("unreachable", type(exc).__name__)
    raise SourceError("unreachable", "too many redirects")


def _read_capped(chunks, deadline: float) -> bytes:  # type: ignore[no-untyped-def]
    raw = bytearray()
    for chunk in chunks:
        raw += chunk
        if len(raw) > MAX_SOURCE_BYTES:
            raise SourceError("too_big", "over 5 MB")
        if time.monotonic() > deadline:
            raise SourceError("unreachable", "the whole fetch took too long")
    return bytes(raw)


# Header → field. Compared after strip + lowercase + dropping quote marks, so
# «מק"ט», «מק״ט» and «מקט» are one header; a currency and the brackets are
# dropped too («מחיר (₪)»), any other word is kept («מחיר מבצע»). guard-ok: Israeli sheet headers
_HEADERS = {
    "name": (
        "שם",
        "שם מוצר",
        "שם המוצר",
        "מוצר",
        "name",
        "product",
        "product name",
        "title",
    ),
    "external_id": ("מקט", "ברקוד", "קוד", "קוד מוצר", "sku", "id", "code", "barcode"),
    "price": ("מחיר", "price"),
    "unit": ("יחידה", "יחידת מידה", "unit"),
    "in_stock": ("במלאי", "מלאי", "זמין", "in stock", "in_stock", "stock", "available"),
    "description": ("תיאור", "description"),
}
_YES = {"כן", "יש", "במלאי", "זמין", "yes", "y", "true", "v", "x"}
_NO = {
    "לא",
    "אין",
    "אזל",
    "אזל מהמלאי",
    "נגמר",
    "לא זמין",
    "לא במלאי",
    "חסר",
    "no",
    "n",
    "false",
    "out of stock",
    "sold out",
}


_CURRENCY = {"שח", "בשח", "שקלים", "בשקלים", "ils", "nis"}


def _header_key(cell: str) -> str:
    text = re.sub(r"[\"'״׳”“’]", "", (cell or "").lower())
    signs = r"[()\[\]₪]"  # guard-ok: the shekel sign in an Israeli sheet header
    words = re.sub(signs, " ", text).split()
    return " ".join(w for w in words if w not in _CURRENCY)


class _UnknownStock(Exception):
    pass


def _stock_word(raw: str) -> bool:
    """A cell of a stock column; an empty one is in stock, as the owner who
    clears «לא» means. A word it does not know is reported, never guessed."""
    v = " ".join((raw or "").strip().lower().split())
    if not v:
        return True
    if v in _YES:
        return True
    if v in _NO:
        return False
    try:
        return float(v.replace(",", "")) > 0
    except ValueError:
        raise _UnknownStock(v)


def decode_csv(raw: bytes) -> str:
    # Excel in Hebrew saves CSV as windows-1255 unless told otherwise.
    for enc in ("utf-8-sig", "cp1255"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    raise SourceError("bad_file", "neither UTF-8 nor windows-1255")


@dataclass
class ParsedSource:
    items: list[SourceItem] = field(default_factory=list)
    # (1-based row number as the owner sees it in the sheet, reason code)
    row_errors: list[tuple[int, str]] = field(default_factory=list)
    row_errors_truncated: bool = False
    # MEH-4467: source ids of rows that were there but not read (an id too
    # long, rows past MAX_ROWS). The sync leaves their products as they
    # are: a row it could not read is not a product that is gone.
    unread_ids: set[str] = field(default_factory=set)
    # More unread rows than MAX_UNREAD_IDS: nothing is marked gone this run.
    unread_overflow: bool = False

    def report(self, row: int, reason: str) -> None:
        if len(self.row_errors) < MAX_ROW_ERRORS:
            self.row_errors.append((row, reason))
        else:
            self.row_errors_truncated = True


def _reader(raw: bytes):  # type: ignore[no-untyped-def]
    text = decode_csv(raw)
    if "\x00" in text:
        raise SourceError("bad_file", "binary content")
    # MEH-4891: the one that gives the most titles we know, then the most
    # columns. csv.Sniffer guesses with regular expressions that can take very
    # long on some files, and guesses «no doubled quotes» when its sample ends
    # inside a quoted cell (MEH-4467); Excel and Google Sheets always double.
    start = text.lstrip()[:4096]
    rows = {d: _first_row(start, d) for d in ",;\t"}
    delimiter = max(rows, key=lambda d: (len(_known_titles(rows[d])), len(rows[d])))
    return csv.reader(io.StringIO(text), delimiter=delimiter, skipinitialspace=True)


def _first_row(text: str, delimiter: str) -> list[str]:
    rows = csv.reader(io.StringIO(text), delimiter=delimiter, skipinitialspace=True)
    return next(rows, [])


def _known_titles(header: list[str]) -> dict[str, int]:
    columns: dict[str, int] = {}
    for i, cell in enumerate(header):
        key = _header_key(cell)
        for fld, names in _HEADERS.items():
            if fld not in columns and key in names:
                columns[fld] = i
    return columns


def _columns(header: list[str]) -> dict[str, int]:
    columns = _known_titles(header)
    if "name" not in columns:
        raise SourceError("no_name_column", "no name header")
    return columns


def _row_cell(row: list[str], columns: dict[str, int], fld: str) -> str:
    i = columns.get(fld)
    return row[i].strip() if i is not None and i < len(row) else ""


def _source_id_of_row(row: list[str], columns: dict[str, int]) -> str | None:
    """The source id a row stands for, or None with no name."""
    name = _row_cell(row, columns, "name")
    if not name:
        return None
    # _fold_spaces, not the duplicate key: ids already stored must not change. A
    # mark typed another way makes a new id, and the ingest re-keys it by name.
    return _row_cell(row, columns, "external_id") or f"name:{_fold_spaces(name)}"


def _row_item(
    row: list[str], columns: dict[str, int]
) -> SourceItem | str | tuple[SourceItem, str]:
    """One data row → an item, the reason code it was skipped, or an item
    kept with the reason one of its cells was not read."""

    def cell(fld: str) -> str:
        return _row_cell(row, columns, fld)

    name = cell("name")
    ext = _source_id_of_row(row, columns)
    if ext is None:
        return "missing_name"
    if len(ext) > EXTERNAL_ID_MAX:
        return "id_too_long"
    unread = None
    try:
        # No stock column: the file says nothing about stock (None).
        in_stock = _stock_word(cell("in_stock")) if "in_stock" in columns else None
    except _UnknownStock:
        # Skipping the row would hide the product (missing = out of stock).
        # Kept, it says nothing about stock, and the owner is told.
        in_stock, unread = None, "unknown_stock"
    item = SourceItem(
        external_id=ext,
        name=name,
        price=cell("price") or None,
        unit=cell("unit") or None,
        in_stock=in_stock,
        description=cell("description") or None,
        stock_unread=unread is not None,
    )
    return (item, unread) if unread else item


def _ids_of_row(row: list[str], columns: dict[str, int]) -> list[str]:
    """Every id a row's product may be stored under: its SKU, and its name
    (a SKU column added in this very sync, while the product still has its
    name id). A row with a SKU and no name still names its SKU."""
    sku = _row_cell(row, columns, "external_id")
    name = _row_cell(row, columns, "name")
    ids = ([sku] if sku else []) + ([f"name:{_fold_spaces(name)}"] if name else [])
    return [i for i in ids if len(i) <= EXTERNAL_ID_MAX]


def _keep(out: ParsedSource, row: list[str], columns: dict[str, int]) -> None:
    """Remember a row that was there but not read, up to MAX_UNREAD_IDS."""
    if out.unread_overflow:
        return
    ids = _ids_of_row(row, columns)
    # MEH-4467: a row with neither a usable SKU nor a name could be any
    # product, so this sync marks none of them gone (the valid rows still apply).
    if not ids or len(out.unread_ids) + len(ids) > MAX_UNREAD_IDS:
        out.unread_overflow = True
        out.unread_ids = set()
        return
    out.unread_ids.update(ids)


def _take_row(
    out: ParsedSource, n: int, row: list[str], columns: dict[str, int], seen: set[str]
) -> None:
    """Read row `n` into `out`: an item, or a reported reason."""
    got = _row_item(row, columns)
    unread = None
    if isinstance(got, tuple):
        got, unread = got
    if isinstance(got, SourceItem) and got.external_id in seen:
        got = "duplicate"
    if isinstance(got, str):
        out.report(n, got)
        if got != "duplicate":  # a duplicate's first row was read
            _keep(out, row, columns)
        return
    seen.add(got.external_id)
    out.items.append(got)
    if unread:
        out.report(n, unread)
    # The row is kept (its stock still counts); only the price is not.
    if got.price and _parse_price(got.price) is None:
        out.report(n, "unknown_price")


def parse_csv(raw: bytes) -> ParsedSource:
    """CSV with a header row → SourceItem per row. A bad row is reported and
    skipped, a row whose stock word is not known is reported and kept; a file
    with no name column is refused whole.

    The item's source id is the SKU column when the row has one, otherwise
    the product name: most small businesses keep no SKU, and the name is what
    they already use to tell rows apart. Renaming such a product in the sheet
    therefore makes a new draft and marks the old one out of stock.
    """
    out = ParsedSource()
    seen: set[str] = set()
    try:
        reader = _reader(raw)
        header = next(reader, None)
        if header is None:
            raise SourceError("no_name_column", "empty file")
        columns = _columns(header)
        too_many = False
        for n, row in enumerate(reader, start=2):
            if not any(c.strip() for c in row):
                continue
            if len(out.items) >= MAX_ROWS:
                if not too_many:
                    out.report(n, "too_many_rows")
                    too_many = True
                _keep(out, row, columns)
                continue
            _take_row(out, n, row, columns, seen)
    except csv.Error:
        raise SourceError("bad_file", "unreadable CSV")
    return out


def read_sheet(url: str) -> ParsedSource:
    """Fetch and parse a sheet from its link. The caller holds no open
    transaction: the fetch can take seconds (ADR-044 §6)."""
    return parse_csv(fetch_sheet_csv(parse_sheet_url(url)))
