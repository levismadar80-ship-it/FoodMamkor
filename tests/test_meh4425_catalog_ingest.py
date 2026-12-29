"""MEH-4425: the one catalog ingest pipeline follows ADR-044 §4.

Each test names the policy line it holds. The snapshot is built in memory
(no door, no fetch); the database is the real test Postgres.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from app.config import settings
from app.limits import MAX_PRODUCTS
from app.models.catalog import Product
from app.models.catalog_sync import CatalogConnection, CatalogSyncRun
from app.services.catalog_ingest import (
    IngestRefused,
    SourceItem,
    ingest_snapshot,
    record_failure,
)
from app.services.catalog_sources import parse_csv
from app.services.owner_products import apply_product_update, mark_owner_edits
from app.services.product_order_sold_out import sold_out_for_day
from conftest import auth_header, make_producer, make_user
from tests.test_meh3262_order_windows import flag_on  # noqa: F401

NOW = datetime(2026, 12, 8, 1, 0, tzinfo=timezone.utc)


def _conn(db, *, primary=True, status="active"):
    p = make_producer(db)
    c = CatalogConnection(
        producer_id=p.id,
        kind="sheet",
        source_url="https://docs.google.com/spreadsheets/d/x",
        source_key="x",
        is_primary=primary,
        status=status,
        consent_at=NOW,
    )
    db.add(c)
    db.commit()
    return c


def _items(n=3, price="30"):
    return [
        SourceItem(external_id=f"s{i}", name=f"לחם {i}", price=price) for i in range(n)
    ]


def _products(db, conn):
    return {
        p.external_id: p
        for p in db.query(Product).filter(Product.connection_id == conn.id).all()
    }


def _publish(db, conn):
    for p in _products(db, conn).values():
        p.is_draft = False
    db.commit()


def test_new_items_arrive_as_drafts_with_their_source_id(db):
    c = _conn(db)
    run = ingest_snapshot(db, c, _items(), NOW)
    got = _products(db, c)
    assert run.outcome == "ok" and run.items_created == 3 and run.items_seen == 3
    assert set(got) == {"s0", "s1", "s2"}
    assert all(p.is_draft for p in got.values())
    assert got["s0"].price_min == Decimal("30")
    assert c.last_ok_at is not None and c.failure_count == 0


def test_running_the_same_snapshot_twice_changes_nothing(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    run = ingest_snapshot(db, c, _items(), NOW + timedelta(hours=1))
    assert (run.items_created, run.items_updated) == (0, 0)
    assert db.query(Product).filter(Product.connection_id == c.id).count() == 3


def test_a_name_the_business_already_has_is_never_a_twin(db):
    c = _conn(db)
    db.add(Product(producer_id=c.producer_id, name="  לחם 0 ", price_min=10))
    db.commit()
    run = ingest_snapshot(db, c, _items(), NOW)
    assert run.items_created == 2 and run.items_skipped == 1
    assert db.query(Product).filter(Product.producer_id == c.producer_id).count() == 3


def test_a_small_price_move_on_a_live_product_is_applied(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    run = ingest_snapshot(db, c, _items(price="36"), NOW + timedelta(hours=1))
    assert run.items_updated == 3
    assert _products(db, c)["s1"].price_min == Decimal("36")


def test_a_big_price_move_on_a_live_product_waits_for_review(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    run = ingest_snapshot(db, c, _items(price="45"), NOW + timedelta(hours=1))
    assert run.items_updated == 0 and run.items_skipped == 3
    assert _products(db, c)["s1"].price_min == Decimal("30")


def test_a_rename_of_a_live_product_waits_for_review(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    _publish(db, c)
    renamed = [
        SourceItem(external_id="s0", name="חלה מתוקה", price="31"),
        *_items()[1:],
    ]
    run = ingest_snapshot(db, c, renamed, NOW + timedelta(hours=1))
    p = _products(db, c)["s0"]
    assert p.name == "לחם 0" and p.price_min == Decimal("30")
    assert run.items_skipped == 1


def test_a_draft_takes_the_source_text_until_it_is_approved(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    renamed = [
        SourceItem(external_id="s0", name="חלה מתוקה", price="90"),
        *_items()[1:],
    ]
    ingest_snapshot(db, c, renamed, NOW + timedelta(hours=1))
    p = _products(db, c)["s0"]
    assert (p.name, p.price_min) == ("חלה מתוקה", Decimal("90"))


def test_what_the_owner_edited_is_never_overwritten(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    p = _products(db, c)["s0"]
    apply_product_update(p, {"price_min": Decimal("33"), "price_max": Decimal("33")})
    db.commit()
    assert set(p.owner_edited_fields) == {"price_min", "price_max"}
    ingest_snapshot(db, c, _items(price="35"), NOW + timedelta(hours=1))
    db.refresh(p)
    assert p.price_min == Decimal("33")
    assert _products(db, c)["s1"].price_min == Decimal("35")


def test_an_edit_that_changes_nothing_locks_nothing(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    p = _products(db, c)["s0"]
    mark_owner_edits(p, {"price_min": Decimal("30"), "allergens": ["gluten"]})
    assert p.owner_edited_fields is None


def test_a_hand_made_product_records_no_edits(db):
    c = _conn(db)
    p = Product(producer_id=c.producer_id, name="עוגה", price_min=10)
    mark_owner_edits(p, {"price_min": Decimal("12")})
    assert p.owner_edited_fields is None


def test_an_item_gone_from_the_source_is_out_of_stock_not_deleted(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(4), NOW)
    ingest_snapshot(db, c, _items(4)[:3], NOW + timedelta(hours=1))
    got = _products(db, c)
    assert len(got) == 4
    assert got["s3"].in_stock is False and got["s0"].in_stock is True


def test_an_empty_snapshot_aborts_and_pauses(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    run = ingest_snapshot(db, c, [], NOW + timedelta(hours=1))
    assert run.outcome == "aborted" and c.status == "paused"
    assert all(p.in_stock for p in _products(db, c).values())


def test_a_snapshot_under_70_percent_aborts_and_changes_nothing(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(10), NOW)
    run = ingest_snapshot(db, c, _items(6), NOW + timedelta(hours=1))
    assert run.outcome == "aborted" and c.status == "paused"
    assert all(p.in_stock for p in _products(db, c).values())


def test_a_snapshot_at_70_percent_runs(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(10), NOW)
    run = ingest_snapshot(db, c, _items(7), NOW + timedelta(hours=1))
    assert run.outcome == "ok"


def test_a_paused_connection_is_refused_and_writes_nothing(db):
    c = _conn(db, status="paused")
    with pytest.raises(IngestRefused):
        ingest_snapshot(db, c, _items(), NOW)
    assert db.query(CatalogSyncRun).count() == 0
    assert db.query(Product).filter(Product.producer_id == c.producer_id).count() == 0


def test_a_second_run_while_one_is_open_is_refused(db):
    c = _conn(db)
    db.add(CatalogSyncRun(connection_id=c.id, started_at=NOW))
    db.commit()
    with pytest.raises(IngestRefused):
        ingest_snapshot(db, c, _items(), NOW)


def test_a_secondary_source_writes_no_product(db):
    c = _conn(db, primary=False)
    run = ingest_snapshot(db, c, _items(), NOW)
    assert run.outcome == "ok" and run.items_skipped == 3
    assert db.query(Product).filter(Product.producer_id == c.producer_id).count() == 0


def test_past_the_cap_the_first_items_win_and_the_run_says_truncated(db):
    c = _conn(db)
    run = ingest_snapshot(db, c, _items(MAX_PRODUCTS + 2), NOW)
    got = _products(db, c)
    assert run.truncated is True and run.items_created == MAX_PRODUCTS
    assert "s0" in got and f"s{MAX_PRODUCTS + 1}" not in got


def test_a_repeated_source_id_counts_once(db):
    c = _conn(db)
    items = [SourceItem("s0", "לחם", "30"), SourceItem("s0", "לחם אחר", "40")]
    run = ingest_snapshot(db, c, items, NOW)
    assert run.items_created == 1 and run.items_skipped == 1


def test_an_invalid_row_is_skipped_not_fatal(db):
    c = _conn(db)
    items = [SourceItem("s0", "", "30"), SourceItem("s1", "לחם", "30")]
    run = ingest_snapshot(db, c, items, NOW)
    assert run.items_created == 1 and run.items_skipped == 1


def test_claims_are_never_written(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    p = _products(db, c)["s0"]
    assert not p.is_vegan and not p.is_gluten_free and not p.contains_alcohol
    assert not p.allergens


def test_an_item_that_comes_back_is_in_stock_again(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(4), NOW)
    _publish(db, c)
    ingest_snapshot(db, c, _items(4)[:3], NOW + timedelta(hours=1))
    assert _products(db, c)["s3"].in_stock is False
    ingest_snapshot(db, c, _items(4), NOW + timedelta(hours=2))
    assert _products(db, c)["s3"].in_stock is True


def test_stock_follows_the_source_even_when_the_price_waits(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    gone = [SourceItem(f"s{i}", f"לחם {i}", "90", in_stock=False) for i in range(3)]
    ingest_snapshot(db, c, gone, NOW + timedelta(hours=1))
    p = _products(db, c)["s0"]
    assert p.in_stock is False and p.price_min == Decimal("30")


def test_a_locked_bound_keeps_the_whole_price_pair(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    p = _products(db, c)["s0"]
    apply_product_update(p, {"price_max": Decimal("35")})
    db.commit()
    ingest_snapshot(db, c, _items(price="32"), NOW + timedelta(hours=1))
    db.refresh(p)
    assert (p.price_min, p.price_max) == (Decimal("30"), Decimal("35"))


def test_a_price_range_on_a_live_product_is_not_collapsed(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    p = _products(db, c)["s0"]
    p.price_max = Decimal("40")
    db.commit()
    run = ingest_snapshot(db, c, _items(price="32"), NOW + timedelta(hours=1))
    db.refresh(p)
    assert (p.price_min, p.price_max) == (Decimal("30"), Decimal("40"))
    assert run.items_skipped >= 1


def test_a_unit_change_on_a_live_product_waits(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    per_kg = [SourceItem(f"s{i}", f"לחם {i}", "32", unit="kg") for i in range(3)]
    ingest_snapshot(db, c, per_kg, NOW + timedelta(hours=1))
    p = _products(db, c)["s0"]
    assert (p.price_min, p.price_unit) == (Decimal("30"), "unit")


def test_a_draft_keeps_its_price_when_the_source_drops_it(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    no_price = [SourceItem(f"s{i}", f"לחם {i}", None) for i in range(3)]
    ingest_snapshot(db, c, no_price, NOW + timedelta(hours=1))
    assert _products(db, c)["s0"].price_min == Decimal("30")


def test_formatting_of_the_same_price_is_not_a_change(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    run = ingest_snapshot(db, c, _items(price="30.00"), NOW + timedelta(hours=1))
    assert run.items_updated == 0


def test_an_unusable_source_id_is_skipped_not_fatal(db):
    c = _conn(db)
    items = [
        SourceItem("", "לחם", "30"),
        SourceItem("x" * 201, "חלה", "30"),
        SourceItem("ok", "פיתה", "30"),
    ]
    run = ingest_snapshot(db, c, items, NOW)
    assert run.items_created == 1 and run.items_skipped == 2


def test_a_refused_run_keeps_the_callers_pending_work(db):
    c = _conn(db)
    db.add(CatalogSyncRun(connection_id=c.id, started_at=NOW))
    db.commit()
    db.add(Product(producer_id=c.producer_id, name="ממתין", price_min=5))
    with pytest.raises(IngestRefused):
        ingest_snapshot(db, c, _items(), NOW)
    db.commit()
    assert db.query(Product).filter(Product.name == "ממתין").count() == 1


def test_three_failed_reads_mark_the_connection_broken(db):
    c = _conn(db)
    for _ in range(2):
        record_failure(db, c, "timeout", NOW)
    assert c.status == "active" and c.failure_count == 2
    record_failure(db, c, "timeout", NOW)
    assert c.status == "error" and c.last_error == "timeout"
    c.status = "active"
    db.commit()
    ingest_snapshot(db, c, _items(), NOW)
    assert c.failure_count == 0 and c.last_error is None


def test_the_shrink_guard_leaves_every_product_as_it_was(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(10), NOW)
    before = {k: (p.source_hash, p.in_stock) for k, p in _products(db, c).items()}
    ingest_snapshot(db, c, _items(3), NOW + timedelta(hours=1))
    after = {k: (p.source_hash, p.in_stock) for k, p in _products(db, c).items()}
    assert before == after


def test_a_source_silent_about_stock_does_not_undo_a_sold_out(db):
    # Shopify's «sync put my sold out product back in stock». A sheet with no
    # stock column says nothing about stock; a new price in it is not «back».
    c = _conn(db)
    ingest_snapshot(db, c, _items(price="30"), NOW)
    _publish(db, c)
    _products(db, c)["s1"].in_stock = False
    db.commit()
    ingest_snapshot(db, c, _items(price="33"), NOW + timedelta(hours=1))
    got = _products(db, c)
    assert got["s1"].price_min == Decimal("33")
    assert got["s1"].in_stock is False and got["s0"].in_stock is True


def _says(stock, price):
    return [SourceItem(f"s{i}", f"לחם {i}", price, in_stock=stock) for i in range(3)]


@pytest.mark.parametrize("way", ["one", "bulk", "sold_out_day"])
def test_the_owners_sold_out_wins_over_a_source_that_says_in_stock(
    client, db, monkeypatch, way
):
    # ADR-044 §4 «owner edits win», on each of the screens that switch stock.
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    c = _conn(db)
    ingest_snapshot(db, c, _says(True, "30"), NOW)
    _publish(db, c)
    owner = make_user(db, role="producer", email_verified=True)
    owner.producer_id = c.producer_id
    db.commit()
    product = _products(db, c)["s1"]
    if way == "one":
        r = client.put(
            f"/producers/me/products/{product.id}/ordering",
            json={
                "is_orderable": True,
                "in_stock": False,
                "contains_alcohol": False,
            },
            headers=auth_header(owner),
        )
        assert r.status_code == 200, r.text
    elif way == "bulk":
        r = client.patch(
            "/producers/me/products/ordering",
            json={"product_ids": [str(product.id)], "in_stock": False},
            headers=auth_header(owner),
        )
        assert r.status_code == 200, r.text
    else:
        sold_out_for_day(
            db, c.producer_id, product.id, NOW.date(), "business", mark_product=True
        )
        db.commit()
    db.expire_all()
    assert _products(db, c)["s1"].in_stock is False

    ingest_snapshot(db, c, _says(True, "33"), NOW + timedelta(hours=1))
    got = _products(db, c)
    assert got["s1"].price_min == Decimal("33")
    assert got["s1"].in_stock is False and got["s0"].in_stock is True


# ---------- a person's stock switch and the next sync (MEH-4467) ----------


def _owned_conn(db):
    from tests.test_meh3262_order_windows import _owner

    user, producer = _owner(db)
    c = CatalogConnection(
        producer_id=producer.id,
        kind="sheet",
        source_url="https://docs.google.com/spreadsheets/d/x",
        source_key="x",
        is_primary=True,
        status="active",
        consent_at=NOW,
    )
    db.add(c)
    db.commit()
    ingest_snapshot(db, c, _items(), NOW)
    _publish(db, c)
    return user, c


def _s0_described(in_stock=None):
    """The same sheet with s0's description changed, so s0's row is a
    changed row and the sync reaches its stock (an unchanged row is skipped
    by its hash before any field is looked at)."""
    return [
        SourceItem(
            external_id=i.external_id,
            name=i.name,
            price=i.price,
            description="אפוי היום",
            in_stock=in_stock,
        )
        if i.external_id == "s0"
        else i
        for i in _items()
    ]


def _put_sold_out(client, user, product):
    return client.put(
        f"/producers/me/products/{product.id}/ordering",
        json={"is_orderable": False, "in_stock": False, "contains_alcohol": False},
        headers=auth_header(user),
    )


def _patch_sold_out(client, user, product):
    return client.patch(
        "/producers/me/products/ordering",
        json={"product_ids": [str(product.id)], "in_stock": False},
        headers=auth_header(user),
    )


@pytest.mark.parametrize("switch", [_put_sold_out, _patch_sold_out])
def test_sold_out_on_the_site_stays_sold_out_at_the_next_sync(
    client, db, flag_on, switch  # noqa: F811
):
    user, c = _owned_conn(db)
    p = _products(db, c)["s0"]
    assert switch(client, user, p).status_code == 200
    ingest_snapshot(db, c, _s0_described(), NOW + timedelta(hours=1))
    db.refresh(p)
    assert p.in_stock is False


def test_sold_out_for_the_day_stays_sold_out_at_the_next_sync(db):
    from app.services.product_order_sold_out import sold_out_for_day
    from app.services.product_order_state import Actor
    from app.utils.clock import israel_today

    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    _publish(db, c)
    p = _products(db, c)["s0"]
    sold_out_for_day(
        db, c.producer_id, p.id, israel_today(), Actor(kind="business"), True
    )
    db.commit()
    ingest_snapshot(db, c, _s0_described(), NOW + timedelta(hours=1))
    db.refresh(p)
    assert p.in_stock is False


def test_stock_follows_the_sheet_again_once_the_sheet_agrees(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    _publish(db, c)
    p = _products(db, c)["s0"]
    mark_owner_edits(p, {"in_stock": False})
    p.in_stock = False
    db.commit()
    sold = [
        SourceItem(external_id=i.external_id, name=i.name, price=i.price, in_stock=False)
        if i.external_id == "s0"
        else i
        for i in _items()
    ]
    ingest_snapshot(db, c, sold, NOW + timedelta(hours=1))  # the sheet says it too
    db.refresh(p)
    assert "in_stock" not in (p.owner_edited_fields or [])
    back = _s0_described(True)  # the sheet says it is back
    ingest_snapshot(db, c, back, NOW + timedelta(hours=2))
    db.refresh(p)
    assert p.in_stock is True


def test_back_in_stock_on_the_site_lets_the_sheet_lead_again_even_unchanged(db):
    # Review of MEH-4467: the sheet's row did not change, so the sync used to
    # stop at the hash and never saw that the site and the sheet agree again.
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    _publish(db, c)
    p = _products(db, c)["s0"]
    mark_owner_edits(p, {"in_stock": False})
    p.in_stock = False
    db.commit()
    mark_owner_edits(p, {"in_stock": True})
    p.in_stock = True
    db.commit()
    ingest_snapshot(db, c, _items(), NOW + timedelta(hours=1))  # nothing changed
    db.refresh(p)
    assert "in_stock" not in (p.owner_edited_fields or [])
    ingest_snapshot(db, c, _s0_described(False), NOW + timedelta(hours=2))
    db.refresh(p)
    assert p.in_stock is False


def test_a_decline_for_sold_out_stays_sold_out_at_the_next_sync(db):
    from types import SimpleNamespace

    from app.services.product_options import mark_order_sold_out

    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    _publish(db, c)
    p = _products(db, c)["s0"]
    order = SimpleNamespace(
        producer_id=c.producer_id,
        items=[SimpleNamespace(product_id=p.id, options=[])],
    )
    mark_order_sold_out(db, order, [p.id], [])
    db.commit()
    ingest_snapshot(db, c, _s0_described(), NOW + timedelta(hours=1))
    db.refresh(p)
    assert p.in_stock is False


def test_an_unread_row_keeps_its_product_from_moving_to_a_twin_id(db):
    # Two rows of one name with two SKUs; the synced one cannot be read. Its
    # product must not be re-keyed onto the other row's SKU and its data.
    c = _conn(db)
    ingest_snapshot(db, c, [SourceItem(external_id="A", name="לחם", price="30")], NOW)
    _publish(db, c)
    ingest_snapshot(
        db,
        c,
        [SourceItem(external_id="B", name="לחם", price="31")],
        NOW + timedelta(hours=1),
        allow_shrink=True,
        unread={"A"},
    )
    (p,) = _products(db, c).values()
    assert (p.external_id, p.in_stock) == ("A", True)


def test_too_many_unread_rows_mark_nothing_as_gone(db):
    c = _conn(db)
    ingest_snapshot(db, c, _items(), NOW)
    _publish(db, c)
    ingest_snapshot(
        db, c, _items(1), NOW + timedelta(hours=1), allow_shrink=True, unread=None
    )
    assert {k: p.in_stock for k, p in _products(db, c).items()} == {
        "s0": True, "s1": True, "s2": True
    }


def _hand_restock(db, c, ext):
    product = _products(db, c)[ext]
    mark_owner_edits(product, {"in_stock": True})
    product.in_stock = True
    db.commit()
    assert "in_stock" in product.owner_edited_fields


def _sheet(without=None):
    # Ten rows, so one missing stays above the 70% shrink guard.
    return [
        SourceItem(f"s{i}", f"לחם {i}", "30", in_stock=None)
        for i in range(10)
        if f"s{i}" != without
    ]


def test_a_hand_restocked_product_leaves_with_its_row(db):
    # MEH-4425 follow-up: «חזר למלאי» by hand, then the row is deleted from
    # the sheet. The row going away is newer, so it is no longer on sale.
    c = _conn(db)
    ingest_snapshot(db, c, _sheet(), NOW)
    _publish(db, c)
    _products(db, c)["s1"].in_stock = False
    db.commit()
    _hand_restock(db, c, "s1")
    ingest_snapshot(db, c, _sheet(without="s1"), NOW + timedelta(hours=1))
    got = _products(db, c)["s1"]
    assert got.in_stock is False
    assert "in_stock" not in (got.owner_edited_fields or [])


def test_a_product_put_on_sale_after_it_left_the_sheet_stays(db):
    # Already gone (no hash), and the owner sells it anyway: that is hers.
    c = _conn(db)
    ingest_snapshot(db, c, _sheet(), NOW)
    _publish(db, c)
    rest = _sheet(without="s1")
    ingest_snapshot(db, c, rest, NOW + timedelta(hours=1))
    assert _products(db, c)["s1"].in_stock is False
    _hand_restock(db, c, "s1")
    ingest_snapshot(db, c, rest, NOW + timedelta(hours=2))
    assert _products(db, c)["s1"].in_stock is True


def test_hand_restocked_after_the_row_left_stays_on_sale(db):
    # Review of the first commit: sold out, then the row is deleted, then a
    # sync, then «חזר למלאי». Her click is newer than the row going away.
    c = _conn(db)
    ingest_snapshot(db, c, _sheet(), NOW)
    _publish(db, c)
    _products(db, c)["s1"].in_stock = False
    db.commit()
    rest = _sheet(without="s1")
    ingest_snapshot(db, c, rest, NOW + timedelta(hours=1))
    _hand_restock(db, c, "s1")
    ingest_snapshot(db, c, rest, NOW + timedelta(hours=2))
    assert _products(db, c)["s1"].in_stock is True


def _csv(rows):
    return parse_csv(("מקט,שם,במלאי\n" + "".join(rows)).encode()).items


def test_an_unknown_stock_word_keeps_a_sold_out_product_sold_out(db):
    c = _conn(db)
    sheet = [f"s{i},לחם {i},כן\n" for i in range(10)]
    ingest_snapshot(db, c, _csv(sheet), NOW)
    _publish(db, c)
    _products(db, c)["s1"].in_stock = False
    db.commit()
    sheet[1] = "s1,לחם 1,אולי\n"
    ingest_snapshot(db, c, _csv(sheet), NOW + timedelta(hours=1))
    got = _products(db, c)
    assert got["s1"].in_stock is False and got["s0"].in_stock is True


def test_an_unknown_stock_word_does_not_bring_a_gone_product_back(db):
    c = _conn(db)
    sheet = [f"s{i},לחם {i},כן\n" for i in range(10)]
    ingest_snapshot(db, c, _csv(sheet), NOW)
    _publish(db, c)
    ingest_snapshot(db, c, _csv(sheet[:1] + sheet[2:]), NOW + timedelta(hours=1))
    assert _products(db, c)["s1"].in_stock is False
    sheet[1] = "s1,לחם 1,אולי\n"
    ingest_snapshot(db, c, _csv(sheet), NOW + timedelta(hours=2))
    assert _products(db, c)["s1"].in_stock is False


def test_a_new_row_with_an_unknown_stock_word_is_not_on_sale(db):
    c = _conn(db)
    ingest_snapshot(db, c, _csv(["s0,לחם,אולי\n"]), NOW)
    assert _products(db, c)["s0"].in_stock is False
