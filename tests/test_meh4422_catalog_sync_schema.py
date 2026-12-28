"""MEH-4422: the catalog-sync schema keeps its promises (ADR-044 §7).

One live primary source per business; a revoked primary frees the slot; one
synced product per (connection, external_id) and per (product, variant
external_id); unsynced rows (NULL ids) never collide; one open run per
connection.
"""

from datetime import datetime, timezone

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.catalog import Product, ProductVariant
from app.models.catalog_sync import CatalogConnection, CatalogSyncRun
from conftest import make_producer

NOW = datetime(2026, 12, 8, 1, 0, tzinfo=timezone.utc)


def _conn(producer, key, *, primary=False, status="active"):
    return CatalogConnection(
        producer_id=producer.id,
        kind="sheet",
        source_url=f"https://docs.google.com/spreadsheets/d/{key}",
        source_key=key,
        is_primary=primary,
        status=status,
        consent_at=NOW,
    )


def _refused(db, index_name):
    with pytest.raises(IntegrityError) as exc:
        db.commit()
    db.rollback()
    assert index_name in str(exc.value)


def test_a_second_live_primary_is_refused(db):
    p = make_producer(db)
    db.add(_conn(p, "a", primary=True))
    db.commit()
    db.add(_conn(p, "b", primary=True))
    _refused(db, "uq_catalog_connections_primary")


def test_a_revoked_primary_frees_the_slot(db):
    p = make_producer(db)
    db.add(_conn(p, "a", primary=True, status="revoked"))
    db.add(_conn(p, "b", primary=True))
    db.commit()
    assert db.query(CatalogConnection).filter_by(producer_id=p.id, is_primary=True).count() == 2


def test_the_same_source_twice_is_refused(db):
    p = make_producer(db)
    db.add(_conn(p, "a"))
    db.commit()
    db.add(_conn(p, "a"))
    _refused(db, "uq_catalog_connections_source")


def test_an_unknown_kind_is_refused(db):
    p = make_producer(db)
    c = _conn(p, "a")
    c.kind = "tabit"
    db.add(c)
    _refused(db, "ck_catalog_connections_kind")


def _product(producer, name, conn=None, ext=None):
    return Product(producer_id=producer.id, name=name, connection_id=conn, external_id=ext)


def test_one_product_per_source_item(db):
    p = make_producer(db)
    c = _conn(p, "a")
    db.add(c)
    db.commit()
    db.add(_product(p, "לחם", c.id, "sku-1"))
    db.commit()
    db.add(_product(p, "לחם שני", c.id, "sku-1"))
    _refused(db, "uq_products_connection_external")


def test_unsynced_products_never_collide(db):
    p = make_producer(db)
    c = _conn(p, "a")
    db.add(c)
    db.commit()
    db.add_all([_product(p, "א"), _product(p, "ב"), _product(p, "ג", c.id), _product(p, "ד", c.id)])
    db.commit()
    assert db.query(Product).filter_by(producer_id=p.id).count() == 4


def test_one_variant_per_source_variant(db):
    p = make_producer(db)
    prod = _product(p, "גבינה")
    db.add(prod)
    db.commit()
    db.add_all([ProductVariant(product_id=prod.id, name="קטן"), ProductVariant(product_id=prod.id, name="בינוני")])
    db.add(ProductVariant(product_id=prod.id, name="גדול", external_id="v-1"))
    db.commit()
    db.add(ProductVariant(product_id=prod.id, name="ענק", external_id="v-1"))
    _refused(db, "uq_product_variants_external")


def test_one_open_run_per_connection(db):
    p = make_producer(db)
    c = _conn(p, "a")
    db.add(c)
    db.commit()
    db.add(CatalogSyncRun(connection_id=c.id, finished_at=NOW, outcome="ok"))
    db.add(CatalogSyncRun(connection_id=c.id))
    db.commit()
    db.add(CatalogSyncRun(connection_id=c.id))
    _refused(db, "uq_catalog_sync_runs_one_open")


def test_deleting_a_connection_keeps_its_products(db):
    p = make_producer(db)
    c = _conn(p, "a")
    db.add(c)
    db.commit()
    prod = _product(p, "דבש", c.id, "sku-9")
    db.add(prod)
    db.commit()
    db.delete(c)
    db.commit()
    db.expire_all()
    kept = db.get(Product, prod.id)
    assert kept is not None and kept.connection_id is None and kept.external_id == "sku-9"
