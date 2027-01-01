"""MEH-4821 (Sapir 01/01/2027): a connected Google Sheet updates the shop by
itself once a day, under the rules of a press on «עדכון עכשיו»."""

from datetime import datetime, timedelta, timezone

import pytest
from conftest import make_producer

from app.models.catalog import Product
from app.models.catalog_sync import CatalogConnection
from app.services import catalog_daily, catalog_ingest, product_restock
from app.services.catalog_ingest import SourceItem, ingest_snapshot
from app.services.catalog_sources import ParsedSource, SourceError

MONDAY = datetime(2027, 2, 1, 7, 50, tzinfo=timezone.utc)
SATURDAY = datetime(2027, 2, 6, 7, 50, tzinfo=timezone.utc)


def _items(price="30", n=4):
    return [
        SourceItem(external_id=f"p{i}", name=f"לחם {i}", price=price) for i in range(n)
    ]


@pytest.fixture
def sheets(monkeypatch):
    """url → its rows, or the SourceError reading it raises."""
    answers = {}

    def read(url):
        answer = answers[url]
        if isinstance(answer, Exception):
            raise answer
        return ParsedSource(items=answer)

    monkeypatch.setattr(catalog_daily, "read_sheet", read)
    monkeypatch.setattr(catalog_daily, "publish_approved_drafts", lambda db, cid: 0)
    return answers


def _sheet(db, sheets, key, *, page="approved", **fields):
    producer = make_producer(db, status=page)
    url = f"https://docs.google.com/spreadsheets/d/{key}"
    values = {"kind": "sheet", "is_primary": True, "status": "active", **fields}
    conn = CatalogConnection(
        producer_id=producer.id,
        source_url=url,
        source_key=key,
        consent_at=MONDAY,
        **{**values, "status": "active"},
    )
    db.add(conn)
    db.commit()
    ingest_snapshot(db, conn, _items(), MONDAY - timedelta(days=1))
    conn.status = values["status"]
    db.query(Product).filter_by(producer_id=producer.id).update({"is_draft": False})
    db.commit()
    sheets[url] = _items("33")
    return conn


def _price(db, conn):
    db.expire_all()
    row = db.query(Product).filter_by(producer_id=conn.producer_id, name="לחם 0").one()
    return float(row.price_min)


def test_a_changed_price_reaches_the_shop_with_no_press(db, sheets):
    conn = _sheet(db, sheets, "a")
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 1
    assert _price(db, conn) == 33
    assert conn.last_ok_at == MONDAY


@pytest.mark.parametrize(
    "fields",
    [
        {"status": "paused"},
        {"status": "revoked"},
        {"kind": "csv"},
    ],
    ids=["paused", "disconnected", "csv"],
)
def test_what_the_daily_run_leaves_alone(db, sheets, fields):
    conn = _sheet(db, sheets, "a", **fields)
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    assert _price(db, conn) == 30
    assert conn.status == fields.get("status", "active")


def test_a_page_not_approved_is_not_read(db, sheets):
    conn = _sheet(db, sheets, "a", page="pending")
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    assert _price(db, conn) == 30


def test_a_sheet_from_before_the_daily_text_waits_for_a_press(db, sheets):
    """Its owner was told that the shop changes only when she presses."""
    conn = _sheet(db, sheets, "told-otherwise")
    conn.last_run_at = catalog_daily.SAID_DAILY_SINCE - timedelta(hours=1)
    db.commit()
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    ingest_snapshot(db, conn, _items(), MONDAY - timedelta(days=1))  # her press
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 1


def test_a_much_shorter_list_pauses_and_changes_nothing(db, sheets):
    conn = _sheet(db, sheets, "a")
    sheets[conn.source_url] = _items("33", n=1)
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    assert (_price(db, conn), conn.status) == (30, "paused")


@pytest.mark.parametrize(
    "broken",
    [SourceError("unreachable", "x"), RuntimeError("boom")],
    ids=["google", "bug"],
)
def test_one_sheet_that_fails_never_stops_the_next(db, sheets, broken):
    bad, good = _sheet(db, sheets, "a"), _sheet(db, sheets, "b")
    sheets[bad.source_url] = broken
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 1
    assert (_price(db, bad), _price(db, good)) == (30, 33)
    assert bad.failure_count == 1


def test_a_broken_sheet_heals_by_itself_until_30_failures_in_a_row(db, sheets):
    conn = _sheet(db, sheets, "a")
    conn.status, conn.failure_count = "error", catalog_daily.MAX_FAILURES
    db.commit()
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    conn.failure_count = catalog_daily.MAX_FAILURES - 1
    db.commit()
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 1
    assert (_price(db, conn), conn.status, conn.failure_count) == (33, "active", 0)


@pytest.mark.parametrize(("now", "told"), [(MONDAY, 1), (SATURDAY, 0)])
def test_back_in_stock_emails_wait_for_a_working_day(
    db, sheets, monkeypatch, now, told
):
    conn = _sheet(db, sheets, "a")
    calls = []
    monkeypatch.setattr(
        catalog_ingest, "take_due_for_producer", lambda db, pid: calls.append(pid)
    )
    assert catalog_daily.update_connected_sheets(db, now) == 1
    assert (_price(db, conn), len(calls)) == (33, told)


def test_a_sheet_disconnected_while_it_is_read_changes_nothing(db, sheets, monkeypatch):
    conn = _sheet(db, sheets, "a")
    cid = conn.id

    def read(url):
        db.query(CatalogConnection).filter_by(id=cid).update({"status": "revoked"})
        db.commit()
        return ParsedSource(items=_items("33"))

    monkeypatch.setattr(catalog_daily, "read_sheet", read)
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    assert (_price(db, conn), conn.status) == (30, "revoked")


def test_a_press_while_the_sheet_is_read_wins_over_the_older_read(
    db, sheets, monkeypatch
):
    conn = _sheet(db, sheets, "a")

    def read(url):
        ingest_snapshot(db, conn, _items("35"), MONDAY + timedelta(seconds=5))
        return ParsedSource(items=_items("33"))

    monkeypatch.setattr(catalog_daily, "read_sheet", read)
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    assert _price(db, conn) == 35


def test_a_source_that_is_not_the_primary_one_is_not_read(db, sheets):
    conn = _sheet(db, sheets, "a")
    conn.is_primary = False
    db.commit()
    assert catalog_daily.update_connected_sheets(db, MONDAY) == 0
    assert _price(db, conn) == 30


@pytest.mark.parametrize(
    ("now", "quiet"),
    [
        (MONDAY, False),
        (SATURDAY, True),
        (datetime(2027, 2, 6, 22, 2, tzinfo=timezone.utc), True),  # Sunday 00:02
        (datetime(2027, 2, 7, 7, 2, tzinfo=timezone.utc), False),  # Sunday 09:02
    ],
    ids=["monday", "saturday", "sunday-midnight", "sunday-morning"],
)
def test_the_two_minute_tick_keeps_what_the_rest_day_run_held(
    db, monkeypatch, now, quiet
):
    """Without this the tick emails the buyers two minutes after the run."""
    swept = []
    monkeypatch.setattr(product_restock, "utc_now", lambda: now)
    monkeypatch.setattr(product_restock, "scheduled_send_blocked", lambda: None)
    monkeypatch.setattr(product_restock, "_take_each", lambda *_: swept.append(1) or 0)
    product_restock.take_due_all(db)
    assert swept == ([] if quiet else [1])
