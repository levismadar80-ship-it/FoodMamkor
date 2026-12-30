"""New products from a sheet go live once the AI approves them (Sapir
30/12/2026, MEH-4425), and everything it did not clearly approve waits.
"""

import json
from types import SimpleNamespace

import pytest

from app.models import Producer
from app.models.catalog import Product
from app.models.catalog_sync import CatalogConnection
from app.models.email_outbox import EmailOutbox
from app.services import admin_digest, approved_edit_moderation as moderation
from app.services.catalog_ingest import SourceItem, ingest_snapshot
from app.services.catalog_ingest import publish_approved_drafts
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

CSV = "/producers/me/catalog-connections/csv"


@pytest.fixture
def ai(monkeypatch):
    """The site's AI: APPROVED unless the text holds one of `bad`; `down`
    makes it raise, `during` runs in the middle of a call."""
    state = SimpleNamespace(bad=[], down=False, during=None, calls=0)

    def create(**kw):
        state.calls += 1
        if state.down:
            raise TimeoutError("no answer")
        if state.during:
            state.during()
        said = kw["messages"][0]["content"]
        status = "FLAGGED" if any(b in said for b in state.bad) else "APPROVED"
        text = json.dumps({"status": status, "reason": ""})
        return SimpleNamespace(
            stop_reason="end_turn", content=[SimpleNamespace(type="text", text=text)]
        )

    client = SimpleNamespace(messages=SimpleNamespace(create=create))
    monkeypatch.setattr(moderation, "_get_client", lambda: client)
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    return state


def _source(db, names, **producer_fields):
    producer = make_producer(db, **producer_fields)
    conn = CatalogConnection(
        producer_id=producer.id,
        kind="sheet",
        source_url="https://docs.google.com/spreadsheets/d/x",
        source_key="x",
        is_primary=True,
        status="active",
        consent_at=utc_now(),
    )
    db.add(conn)
    db.commit()
    _read(db, conn, names)
    return producer, conn


def _read(db, conn, names):
    items = [SourceItem(external_id=n, name=n, price="30") for n in names]
    ingest_snapshot(db, conn, items, utc_now(), allow_shrink=True)


def _live(db, producer):
    db.expire_all()
    rows = db.query(Product).filter_by(producer_id=producer.id, is_draft=False)
    return sorted(p.name for p in rows)


def _lines(db):
    rows = db.query(EmailOutbox).filter_by(kind=admin_digest.DIGEST_KIND)
    return [(r.subject, r.body) for r in rows]


def test_a_file_an_owner_uploads_is_on_the_page_with_one_morning_line(client, db, ai):
    producer = make_producer(db, name="מאפיית הכפר")
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    r = client.post(
        CSV,
        files={
            "file": ("c.csv", "שם,מחיר\nלחם שאור,32\nחלה,25\n".encode(), "text/csv")
        },
        data={"consent": "true"},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    assert _live(db, producer) == ["חלה", "לחם שאור"]
    assert ai.calls == 1  # one reading for the whole list
    [(section, line)] = _lines(db)
    assert section == admin_digest.AUTO
    assert line.startswith("מוצרים חדשים מגיליון: 2 של מאפיית הכפר. להסתרה: ")
    assert line.endswith(f"/admin/producers/{producer.id}/edit")


def test_one_doubtful_product_waits_and_the_others_go_live(db, ai):
    names = [f"לחם {i}" for i in range(9)] + ["תרופת פלא"]
    ai.bad = ["תרופת פלא"]
    producer, conn = _source(db, names)
    assert publish_approved_drafts(db, conn.id) == 9
    assert "תרופת פלא" not in _live(db, producer)
    assert "מגיליון: 9 של" in _lines(db)[0][1]


def test_no_answer_from_the_ai_publishes_nothing_and_the_next_run_does(db, ai):
    ai.down = True
    producer, conn = _source(db, ["לחם", "חלה"])
    assert publish_approved_drafts(db, conn.id) == 0
    assert (_live(db, producer), _lines(db), ai.calls) == ([], [], 1)
    ai.down = False
    assert publish_approved_drafts(db, conn.id) == 2


def test_a_list_of_bad_rows_stops_after_a_bounded_number_of_calls(db, ai):
    ai.bad = ["לחם"]
    producer, conn = _source(db, [f"לחם {i}" for i in range(60)])
    assert publish_approved_drafts(db, conn.id) == 0
    assert ai.calls == moderation._MAX_LIST_CALLS


@pytest.mark.parametrize("status", ["pending", "rejected"])
def test_a_page_not_approved_waits_whole(db, ai, status):
    producer, conn = _source(db, ["לחם"], status=status)
    assert publish_approved_drafts(db, conn.id) == 0
    assert (_live(db, producer), ai.calls) == ([], 0)


def test_a_kashrut_claim_with_no_certificate_waits(db, ai):
    producer, conn = _source(db, ["לחם", "חלה כשרה למהדרין"])
    assert publish_approved_drafts(db, conn.id) == 1
    assert _live(db, producer) == ["לחם"]


def test_a_text_that_changed_while_the_ai_read_it_waits(db, ai):
    from app.database import SessionLocal

    producer, conn = _source(db, ["לחם", "חלה"])

    def rename():
        with SessionLocal() as other:
            other.query(Product).filter_by(producer_id=producer_id, name="חלה").update(
                {"name": "משהו אחר"}
            )
            other.commit()

    producer_id, ai.during = producer.id, rename
    assert publish_approved_drafts(db, conn.id) == 1
    assert _live(db, producer) == ["לחם"]


def test_a_page_taken_down_while_the_ai_read_it_publishes_nothing(db, ai):
    from app.database import SessionLocal

    producer, conn = _source(db, ["לחם"])

    def reject():
        with SessionLocal() as other:
            other.query(Producer).filter_by(id=producer_id).update(
                {"status": "rejected"}
            )
            other.commit()

    producer_id, ai.during = producer.id, reject
    assert publish_approved_drafts(db, conn.id) == 0
    assert _live(db, producer) == []


def test_a_draft_the_admin_deleted_never_comes_back_by_itself(client, db, ai):
    ai.bad = ["חלה"]
    producer, conn = _source(db, ["לחם", "חלה"])
    publish_approved_drafts(db, conn.id)
    draft = db.query(Product).filter_by(producer_id=producer.id, name="חלה").one()
    admin = auth_header(make_user(db, role="admin"))
    drafts = f"/admin/producers/{producer.id}/product-drafts"
    assert client.delete(f"{drafts}/{draft.id}", headers=admin).status_code == 204
    assert client.get(drafts, headers=admin).json() == []
    ai.bad = []
    db.refresh(conn)
    _read(db, conn, ["לחם", "חלה"])
    assert publish_approved_drafts(db, conn.id) == 0
    assert _live(db, producer) == ["לחם"]


def test_a_product_the_admin_hid_stays_hidden_after_the_next_read(client, db, ai):
    producer, conn = _source(db, ["לחם"])
    publish_approved_drafts(db, conn.id)
    product = db.query(Product).filter_by(producer_id=producer.id).one()
    r = client.put(
        f"/admin/producers/{producer.id}/products/{product.id}/hidden",
        json={"hidden": True},
        headers=auth_header(make_user(db, role="admin")),
    )
    assert r.status_code == 200, r.text
    db.refresh(conn)
    _read(db, conn, ["לחם"])
    publish_approved_drafts(db, conn.id)
    db.refresh(product)
    assert product.hidden_by_admin_at is not None


def test_a_test_business_gets_its_products_and_no_line(db, ai):
    producer, conn = _source(db, ["לחם"])
    producer.is_test = True
    db.commit()
    assert publish_approved_drafts(db, conn.id) == 1
    assert _lines(db) == []
