"""New products from a sheet go live once the AI approves them (Sapir
30/12/2026, MEH-4425), and everything it did not clearly approve waits.
"""

import json
from datetime import timedelta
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


def _source(db, names, read=None, **producer_fields):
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
    _read(db, conn, names, **(read or {}))
    return producer, conn


def _read(db, conn, names, **fields):
    fields.setdefault("price", "30")
    items = [SourceItem(external_id=n, name=n, **fields) for n in names]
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


@pytest.mark.parametrize("first_says_no", [True, False])
def test_two_runs_at_once_read_a_text_once_and_the_first_answer_holds(
    db, ai, first_says_no
):
    """The second run starts while the first waits for the AI, and would get the
    opposite answer. It must not ask: whichever wrote last would win."""
    from app.database import SessionLocal

    producer, conn = _source(db, ["לחם"])
    conn_id, second = conn.id, []

    def overlap():
        ai.during = None
        ai.bad = [] if first_says_no else ["לחם"]
        with SessionLocal() as other:
            second.append(publish_approved_drafts(other, conn_id))
        ai.bad = ["לחם"] if first_says_no else []

    ai.during = overlap
    publish_approved_drafts(db, conn_id)
    assert (second, ai.calls) == ([0], 1)
    assert _live(db, producer) == ([] if first_says_no else ["לחם"])


def test_a_late_yes_never_overrides_a_no_for_the_same_text(db, ai):
    from app.database import SessionLocal
    from app.services import catalog_ingest

    producer, conn = _source(db, ["לחם"])
    producer_id = producer.id

    def refuse():
        with SessionLocal() as other:
            product = other.query(Product).filter_by(producer_id=producer_id).one()
            product.publish_hold = catalog_ingest._text_hold("לחם")
            other.commit()

    ai.during = refuse
    assert publish_approved_drafts(db, conn.id) == 0
    assert _live(db, producer) == []
    assert publish_approved_drafts(db, conn.id) == 0
    assert ai.calls == 1


def test_a_task_that_died_gives_the_draft_back(db, ai):
    from app.services import catalog_ingest

    producer, conn = _source(db, ["לחם"])
    product = db.query(Product).filter_by(producer_id=producer.id).one()
    for minutes, live in ((1, []), (20, ["לחם"])):
        then = utc_now() - timedelta(minutes=minutes)
        product.publish_hold = catalog_ingest._reading_mark("לחם", then)
        db.commit()
        publish_approved_drafts(db, conn.id)
        assert _live(db, producer) == live


def test_a_source_disconnected_while_the_ai_read_it_publishes_nothing(db, ai):
    from app.database import SessionLocal

    producer, conn = _source(db, ["לחם"])
    conn_id = conn.id

    def disconnect():
        with SessionLocal() as other:
            other.query(CatalogConnection).filter_by(id=conn_id).update(
                {"status": "revoked"}
            )
            other.commit()

    ai.during = disconnect
    assert publish_approved_drafts(db, conn_id) == 0
    assert _live(db, producer) == []
    assert (
        db.query(Product).filter_by(producer_id=producer.id).one().publish_hold is None
    )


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


def test_a_text_the_ai_refused_is_not_asked_again_until_it_changes(db, ai):
    ai.bad = ["פלא"]
    producer, conn = _source(db, ["תה פלא"])
    assert publish_approved_drafts(db, conn.id) == 0
    ai.bad, ai.calls = [], 0  # the AI would now say yes to the same words
    _read(db, conn, ["תה פלא"])
    assert (publish_approved_drafts(db, conn.id), ai.calls) == (0, 0)
    _read(db, conn, ["תה פלא"], description="עלי נענע")
    assert publish_approved_drafts(db, conn.id) == 1


def test_a_doubt_in_the_description_holds_the_product(db, ai):
    ai.bad = ["מרפא"]
    producer, conn = _source(db, ["תה"], read={"description": "מרפא הכול"})
    assert publish_approved_drafts(db, conn.id) == 0


def test_a_unit_we_could_not_read_waits_until_the_sheet_fixes_it(db, ai):
    producer, conn = _source(db, ["זיתים"], read={"unit": "שליש צנצנת"})
    assert publish_approved_drafts(db, conn.id) == 0
    _read(db, conn, ["זיתים"], unit='ק"ג')
    assert publish_approved_drafts(db, conn.id) == 1


def test_a_price_we_could_not_read_waits_until_the_sheet_fixes_it(db, ai):
    producer, conn = _source(db, ["זיתים"], read={"price": "לפי משקל"})
    assert publish_approved_drafts(db, conn.id) == 0
    _read(db, conn, ["זיתים"], price="32")
    assert publish_approved_drafts(db, conn.id) == 1


def test_a_product_with_an_empty_price_cell_is_not_held(db, ai):
    producer, conn = _source(db, ["זיתים"], read={"price": None})
    assert publish_approved_drafts(db, conn.id) == 1


def test_a_drink_with_alcohol_waits_for_the_admin(db, ai):
    names = [
        "יין אדום",
        "ארגז בירות",
        "ג'ין ביתי",
        "Red Wine",
        "עניין של טעם",
        "ginger",
    ]
    producer, conn = _source(db, names)
    publish_approved_drafts(db, conn.id)
    assert _live(db, producer) == ["ginger", "עניין של טעם"]


def test_a_certificate_that_ended_while_the_ai_read_holds_the_claim(db, ai):
    from app.database import SessionLocal

    now = utc_now()
    producer, conn = _source(db, ["חלה כשרה למהדרין"])
    producer.kashrut_verified_at = now
    producer.kashrut_expires_at = now + timedelta(days=30)
    db.commit()
    business = producer.id

    def revoke():
        with SessionLocal() as other:
            other.get(Producer, business).kashrut_verified_at = None
            other.commit()

    ai.during = revoke
    assert publish_approved_drafts(db, conn.id) == 0
    assert ai.calls == 1


def test_new_text_never_lands_on_a_product_that_went_live_meanwhile(db, ai):
    """The run read the draft, the publish of the run before put it live, and
    only then did the run write the new name."""
    from app.database import SessionLocal

    producer, conn = _source(db, ["לחם"])
    product = db.query(Product).filter_by(producer_id=producer.id).one()
    assert product.is_draft  # in this session's memory it stays a draft
    with SessionLocal() as other:
        assert publish_approved_drafts(other, conn.id) == 1
    item = SourceItem(external_id="לחם", name="משהו שאיש לא קרא", price="30")
    ingest_snapshot(db, conn, [item], utc_now())
    assert _live(db, producer) == ["לחם"]


def test_two_lists_in_one_day_are_one_line_with_the_sum(db, ai):
    producer, conn = _source(db, ["א1 לחם", "ב1 לחם"], name="מאפיית הכפר")
    publish_approved_drafts(db, conn.id)
    _read(db, conn, ["א1 לחם", "ב1 לחם", "ג1 לחם", "ד1 לחם"])
    publish_approved_drafts(db, conn.id)
    [(_, line)] = _lines(db)
    assert line.startswith("מוצרים חדשים מגיליון: 4 של מאפיית הכפר. להסתרה: ")


def test_a_paused_page_gets_its_products_and_a_line(db, ai):
    producer, conn = _source(db, ["לחם"], status="inactive")
    assert publish_approved_drafts(db, conn.id) == 1
    assert len(_lines(db)) == 1


@pytest.mark.parametrize("field", [{"is_primary": False}, {"status": "revoked"}])
def test_a_source_that_is_not_the_live_one_publishes_nothing(db, ai, field):
    producer, conn = _source(db, ["לחם"])
    for key, value in field.items():
        setattr(conn, key, value)
    db.commit()
    assert (publish_approved_drafts(db, conn.id), ai.calls) == (0, 0)
