"""
Module:    catalog_connections
Purpose:   The owner's catalog sources under /producers/me/catalog-connections
           (ADR-044 §8 phase 2): connect a Google Sheet, upload a CSV, read a
           sheet again now, list, disconnect.
Touches:   catalog_connections; products and catalog_sync_runs through
           services/catalog_ingest.ingest_snapshot.
Does NOT:  Fetch or parse (services/catalog_sources.py), apply items
           (services/catalog_ingest.py), or run on a schedule (a later card).
Related:   tests/test_catalog_sheet_door.py · docs/features/catalog-sync.md.
"""

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session

from app.auth import require_producer
from app.database import get_db
from app.api_errors import api_error_detail
from app.limits import enforce_cap
from app.models import User
from app.models.catalog_sync import CatalogConnection, CatalogSyncRun
from app.rate_limit import limiter
from app.schemas.catalog_sync import (
    CatalogConnectionOut,
    CatalogRowError,
    CatalogRunOut,
    SheetConnectionCreate,
)
from app.services.catalog_ingest import (
    IngestRefused,
    SourceItem,
    ingest_snapshot,
    record_failure,
)
from app.services.catalog_sources import (
    MAX_SOURCE_BYTES,
    ParsedSource,
    SourceError,
    fetch_sheet_csv,
    parse_csv,
    parse_sheet_url,
)
from app.utils.clock import utc_now

router = APIRouter(prefix="/producers/me", tags=["producer-management"])

# Copy: frontend/messages/he.json error.api.<code>; the message equals it word
# for word (scripts/checks/backend-error-copy-guard.sh).

CATALOG_CONSENT_REQUIRED = api_error_detail(
    "catalog_consent_required",
    "צריך לאשר שמהמקור יקרא את רשימת המוצרים מהגיליון או מהקובץ.",
)

CATALOG_CONNECTION_NOT_FOUND = api_error_detail(
    "catalog_connection_not_found",
    "החיבור לא נמצא.",
)

CATALOG_CONNECTION_REVOKED = api_error_detail(
    "catalog_connection_revoked",
    "החיבור לגיליון הזה נותק. כדי לעדכן ממנו שוב, צריך לחבר אותו מחדש.",
)

CATALOG_CSV_NO_RERUN = api_error_detail(
    "catalog_csv_no_rerun",
    "קובץ CSV לא מתעדכן מעצמו. כדי לעדכן את המוצרים, מעלים את הקובץ החדש.",
)

CATALOG_RUN_BUSY = api_error_detail(
    "catalog_run_busy",
    "המוצרים מתעדכנים עכשיו. אפשר לנסות שוב בעוד דקה.",
)

CATALOG_BAD_URL = api_error_detail(
    "catalog_bad_url",
    "זה לא קישור לגיליון בגוגל שיטס. את הקישור מעתיקים מהכפתור «שיתוף» בגיליון.",
)

CATALOG_NOT_PUBLIC = api_error_detail(
    "catalog_not_public",
    "אין לנו גישה לגיליון. בכפתור «שיתוף» בגיליון בוחרים «כל מי שיש לו את הקישור», ואז מנסים שוב.",
)

CATALOG_UNREACHABLE = api_error_detail(
    "catalog_unreachable",
    "לא הצלחנו לקרוא את הגיליון כרגע. אפשר לנסות שוב בעוד כמה דקות.",
)

CATALOG_TOO_BIG = api_error_detail(
    "catalog_too_big",
    "הקובץ גדול מדי. אפשר להעלות קובץ של עד 5MB.",
)

CATALOG_BAD_FILE = api_error_detail(
    "catalog_bad_file",
    "לא הצלחנו לקרוא את הקובץ. צריך לשמור אותו כקובץ CSV ולנסות שוב.",
)

CATALOG_NO_NAME_COLUMN = api_error_detail(
    "catalog_no_name_column",
    "לא מצאנו עמודה של שם המוצר. בשורה הראשונה צריכה להיות הכותרת «שם». אפשר להוסיף גם «מחיר», «יחידה», «במלאי», «תיאור» ו«מק״ט».",
)

_SOURCE_DETAIL = {
    "bad_url": CATALOG_BAD_URL,
    "not_public": CATALOG_NOT_PUBLIC,
    "unreachable": CATALOG_UNREACHABLE,
    "too_big": CATALOG_TOO_BIG,
    "bad_file": CATALOG_BAD_FILE,
    "no_name_column": CATALOG_NO_NAME_COLUMN,
}


CSV_SOURCE_KEY = "upload"


def _source_error(exc: SourceError) -> HTTPException:
    return HTTPException(status_code=400, detail=_SOURCE_DETAIL[exc.code])


def _own_connection(db: Session, user: User, connection_id: UUID) -> CatalogConnection:
    conn = (
        db.query(CatalogConnection)
        .filter(
            CatalogConnection.id == connection_id,
            CatalogConnection.producer_id == user.producer_id,
        )
        .first()
    )
    if conn is None:
        raise HTTPException(status_code=404, detail=CATALOG_CONNECTION_NOT_FOUND)
    return conn


def _live(db: Session, producer_id: UUID) -> list[CatalogConnection]:
    return (
        db.query(CatalogConnection)
        .filter(
            CatalogConnection.producer_id == producer_id,
            CatalogConnection.status != "revoked",
        )
        .order_by(CatalogConnection.created_at.asc())
        .all()
    )


def _connect(
    db: Session, user: User, source: tuple[str, str, str], now: datetime
) -> CatalogConnection:
    """The live connection of this source, a revoked one brought back, or a
    new one (cap ADR-044 §7). Consent is recorded every time.
    `source` is (kind, source_url, source_key)."""
    kind, source_url, source_key = source
    live = _live(db, user.producer_id)  # type: ignore[arg-type]
    conn = (
        db.query(CatalogConnection)
        .filter(
            CatalogConnection.producer_id == user.producer_id,
            CatalogConnection.kind == kind,
            CatalogConnection.source_key == source_key,
        )
        .first()
    )
    if conn is None or conn.status == "revoked":
        enforce_cap(len(live), "catalog_connections")
    if conn is None:
        conn = CatalogConnection(
            producer_id=user.producer_id, kind=kind, source_key=source_key
        )
        db.add(conn)
    conn.source_url = source_url  # type: ignore[assignment]
    conn.status = "active"  # type: ignore[assignment]
    conn.consent_at = now  # type: ignore[assignment]
    conn.consented_by = user.id
    if not any(c.is_primary for c in live if c is not conn):
        conn.is_primary = True  # type: ignore[assignment]
    db.flush()
    return conn


def _ingest(
    db: Session, conn: CatalogConnection, parsed: ParsedSource, now: datetime
) -> CatalogRunOut:
    items: list[SourceItem] = parsed.items
    try:
        run: CatalogSyncRun = ingest_snapshot(db, conn, items, now)
    except IngestRefused:
        db.rollback()
        raise HTTPException(status_code=409, detail=CATALOG_RUN_BUSY)
    return CatalogRunOut(
        connection=CatalogConnectionOut.model_validate(conn),
        outcome=str(run.outcome),
        items_seen=int(run.items_seen),
        items_created=int(run.items_created),
        items_updated=int(run.items_updated),
        items_skipped=int(run.items_skipped),
        row_errors=[CatalogRowError(row=r, reason=why) for r, why in parsed.row_errors],
    )


@router.get("/catalog-connections", response_model=list[CatalogConnectionOut])
def list_catalog_connections(
    user: User = Depends(require_producer), db: Session = Depends(get_db)
) -> list[CatalogConnection]:
    return _live(db, user.producer_id)  # type: ignore[arg-type]


@router.post("/catalog-connections/sheet", response_model=CatalogRunOut)
@limiter.limit("20/hour")
def connect_sheet(
    request: Request,  # required by slowapi
    body: SheetConnectionCreate,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> CatalogRunOut:
    """Connect a sheet and read it once. Nothing is saved when the first
    read fails, so a wrong link leaves no connection behind."""
    if not body.consent:
        raise HTTPException(status_code=400, detail=CATALOG_CONSENT_REQUIRED)
    try:
        ref = parse_sheet_url(body.url)
        parsed = parse_csv(fetch_sheet_csv(ref))
    except SourceError as exc:
        raise _source_error(exc)
    now = utc_now()
    conn = _connect(db, user, ("sheet", body.url.strip(), ref.source_key), now)
    return _ingest(db, conn, parsed, now)


@router.post("/catalog-connections/csv", response_model=CatalogRunOut)
@limiter.limit("20/hour")
async def upload_catalog_csv(
    request: Request,  # required by slowapi
    file: UploadFile = File(...),
    consent: bool = Form(...),
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> CatalogRunOut:
    """One CSV connection per business: each upload is its next snapshot."""
    if not consent:
        raise HTTPException(status_code=400, detail=CATALOG_CONSENT_REQUIRED)
    raw = await file.read(MAX_SOURCE_BYTES + 1)
    if len(raw) > MAX_SOURCE_BYTES:
        raise HTTPException(status_code=400, detail=CATALOG_TOO_BIG)
    try:
        parsed = parse_csv(raw)
    except SourceError as exc:
        raise _source_error(exc)
    now = utc_now()
    name = (file.filename or "catalog.csv")[:300]
    conn = _connect(db, user, ("csv", name, CSV_SOURCE_KEY), now)
    return _ingest(db, conn, parsed, now)


@router.post("/catalog-connections/{connection_id}/run", response_model=CatalogRunOut)
@limiter.limit("30/hour")
def run_catalog_connection(
    request: Request,  # required by slowapi
    connection_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> CatalogRunOut:
    """Read a connected sheet again now. A paused connection (the shrink
    guard) or a broken one is the owner's to retry: it goes back to active,
    and the guard checks this snapshot again."""
    conn = _own_connection(db, user, connection_id)
    if conn.status == "revoked":
        raise HTTPException(status_code=409, detail=CATALOG_CONNECTION_REVOKED)
    if conn.kind != "sheet":
        raise HTTPException(status_code=409, detail=CATALOG_CSV_NO_RERUN)
    now = utc_now()
    try:
        parsed = parse_csv(fetch_sheet_csv(parse_sheet_url(str(conn.source_url))))
    except SourceError as exc:
        record_failure(db, conn, f"{exc.code}: {exc}", now)
        raise _source_error(exc)
    conn.status = "active"  # type: ignore[assignment]
    return _ingest(db, conn, parsed, now)


@router.delete("/catalog-connections/{connection_id}", status_code=204)
@limiter.limit("30/hour")
def revoke_catalog_connection(
    request: Request,  # required by slowapi
    connection_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> None:
    """Disconnect. The row stays as history; its products keep their values
    and stop syncing (ADR-044 §7)."""
    conn = _own_connection(db, user, connection_id)
    was_primary = bool(conn.is_primary)
    conn.status = "revoked"  # type: ignore[assignment]
    conn.is_primary = False  # type: ignore[assignment]
    db.flush()
    if was_primary:
        # The oldest live source takes over, so products keep syncing.
        rest = _live(db, user.producer_id)  # type: ignore[arg-type]
        if rest:
            rest[0].is_primary = True  # type: ignore[assignment]
    db.commit()
