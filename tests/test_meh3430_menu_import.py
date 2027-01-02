"""MEH-3430 — the owner uploads a menu, reviews the rows, publishes.

The model is never called here: `read_menu` is patched at the router, and the
row-shaping (`to_rows`) is tested on its own with the shapes the accuracy test
produced. Bodies are schema-valid in every guard test (regression rule 6).
"""

import uuid
import zlib
from decimal import Decimal

import pytest

from app import limits
from app.models import Product
from app.routers import menu_import as route
from app.services import menu_upload
from app.schemas.menu_import import MenuRow
from app.services import ai_client, menu_reader, owner_attention
from app.services.draft_merge_policy import duplicate_draft_products
from app.services.menu_match import mark_existing
from app.services.owner_products import OWNER_REMOVED, product_count
from app.services.pdf_pages import MAX_OPENED_BYTES
from tests.conftest import auth_header, make_producer, make_user

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
HEIC = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64
PDF_2 = b"%PDF-1.7\n1 0 obj << /Type /Pages /Count 2 >>\n2 0 obj << /Type /Page >>\n3 0 obj << /Type /Page >>"


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _files(*blobs):
    return [("files", (f"p{i}.bin", b, "application/octet-stream")) for i, b in enumerate(blobs)]


@pytest.fixture
def fake_reader(monkeypatch):
    seen = {}

    def fake(files, source=None):
        seen["files"] = files
        return [MenuRow(name="לחם מחמצת", price_min=Decimal("32"))]

    monkeypatch.setattr(route, "read_menu", fake)
    return seen


# --- read ---------------------------------------------------------------------


def test_read_returns_rows_and_saves_nothing(client, db, fake_reader):
    user, producer = _owner(db)
    r = client.post("/producers/me/menu-import/read", files=_files(JPEG, PDF_2), headers=auth_header(user))
    assert r.status_code == 200, r.text
    assert r.json()["rows"][0]["name"] == "לחם מחמצת"
    assert [m for m, _ in fake_reader["files"]] == ["image/jpeg", "application/pdf"]
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 0


def test_read_sniffs_bytes_not_the_declared_type(client, db, fake_reader):
    user, _ = _owner(db)
    fake_jpeg = [("files", ("menu.jpg", b"<html>not an image</html>" + b"\x00" * 20, "image/jpeg"))]
    r = client.post("/producers/me/menu-import/read", files=fake_jpeg, headers=auth_header(user))
    assert r.status_code == 415
    assert "files" not in fake_reader  # the model was never called


def test_read_refuses_heic_which_the_model_cannot_read(client, db, fake_reader):
    user, _ = _owner(db)
    r = client.post("/producers/me/menu-import/read", files=_files(HEIC), headers=auth_header(user))
    assert r.status_code == 415


def test_read_refuses_more_than_five_files(client, db, fake_reader):
    user, _ = _owner(db)
    r = client.post("/producers/me/menu-import/read", files=_files(*[PNG] * 6), headers=auth_header(user))
    assert r.status_code == 413


def _packed_pdf(pages, packed=None, number=10, kind=b"/Page", cut=None):
    """As Word and Canva save it: the page objects inside a compressed stream."""
    page = b"<< /Type %s /Parent 1 0 R >>\n" % kind
    head = b" ".join(b"%d %d" % (number + n, n * len(page)) for n in range(pages)) + b"\n"
    return (
        b"%%PDF-1.5\n%d 0 obj\n<< /Type /ObjStm /N %d /First %d /Filter /FlateDecode >>\nstream\r\n"
        % (number + 900, pages, len(head))
        + (packed or zlib.compress(head + page * pages))[:cut]
        + b"\nendstream\nendobj\n"
    )


def _plain_pdf(pages, declared, kind=b"/Page"):
    """Page objects as they are, under a page tree that says `declared`."""
    tree = b"%%PDF-1.4\n1 0 obj\n<< /Type /Pages /Count %s >>\nendobj\n" % declared
    return tree + b"".join(
        b"%d 0 obj\n<< /Type %s /Parent 1 0 R >>\nendobj\n" % (n + 2, kind) for n in range(pages)
    )


_TEN = menu_upload.MAX_PDF_PAGES
# The same ten pages saved again: new copies under the same numbers.
_SAVED_AGAIN = _plain_pdf(_TEN, b"10") * 2
_CASES = {
    "ten": (_packed_pdf(_TEN), 200),
    "eleven": (_packed_pdf(_TEN + 1), 413),
    "two-streams": (_packed_pdf(6) + _packed_pdf(6, number=50), 413),
    "saved-twice": (_packed_pdf(6) + _packed_pdf(6), 200),
    "cannot-open": (_packed_pdf(1, packed=b"locked with a password"), 415),
    "swells": (_packed_pdf(1, packed=zlib.compress(b" " * (9 * 1024 * 1024))), 415),
    # The first one uses up all the room there is, to the byte.
    "swells-after-a-full-one": (
        _packed_pdf(1, packed=zlib.compress(b" " * MAX_OPENED_BYTES))
        + _packed_pdf(1, packed=zlib.compress(b" " * (9 * 1024 * 1024)))
        + _plain_pdf(1, b"1"),
        415,
    ),
    "objects-out-of-order": (
        _packed_pdf(2, packed=zlib.compress(b"10 90 11 0 " + b"<< /Type /Page >>" * 9)),
        415,
    ),
    # Cut before its closing checksum: every page in it was already read.
    "cut-stream": (_packed_pdf(3, cut=-2), 415),
    "plain-ten": (_plain_pdf(_TEN, b"10"), 200),
    "plain-eleven": (_plain_pdf(_TEN + 1, b"11"), 413),
    "plain-saved-again": (_SAVED_AGAIN, 200),
    "page-added-in-a-later-save": (_plain_pdf(_TEN, b"10") + _plain_pdf(_TEN + 1, b"11"), 413),
    "escaped-names": (_plain_pdf(_TEN + 1, b"11", kind=b"/P#61ge"), 413),
    "escaped-names-packed": (_packed_pdf(_TEN + 1, kind=b"/#50age"), 413),
    "no-page-found": (_plain_pdf(0, b"0"), 415),
    "tree-says-more": (_plain_pdf(1, b"40"), 415),
    "tree-says-more-than-the-packed": (_plain_pdf(0, b"40") + _packed_pdf(1), 415),
    "tree-count-elsewhere": (_plain_pdf(1, b"7 0 R"), 415),
}


@pytest.mark.parametrize(("data", "status"), _CASES.values(), ids=_CASES.keys())
def test_pdf_pages_are_counted_or_the_file_is_refused(client, db, fake_reader, data, status):
    user, _ = _owner(db)
    r = client.post("/producers/me/menu-import/read", files=_files(data), headers=auth_header(user))
    assert r.status_code == status
    assert ("files" in fake_reader) is (status == 200)  # refused before any AI read


def test_read_refuses_an_oversized_file(client, db, fake_reader, monkeypatch):
    monkeypatch.setattr(menu_upload, "MAX_FILE_BYTES", 100)
    user, _ = _owner(db)
    r = client.post("/producers/me/menu-import/read", files=_files(JPEG + b"\x00" * 200), headers=auth_header(user))
    assert r.status_code == 413


def test_read_without_ai_answers_503_not_an_empty_menu(client, db, monkeypatch):
    monkeypatch.setattr(route, "read_menu", lambda files, source=None: None)
    user, _ = _owner(db)
    r = client.post("/producers/me/menu-import/read", files=_files(JPEG), headers=auth_header(user))
    assert r.status_code == 503


def test_read_needs_a_business_owner(client, db, fake_reader):
    consumer = make_user(db, role="consumer", email=f"c{uuid.uuid4().hex[:8]}@example.com")
    r = client.post("/producers/me/menu-import/read", files=_files(JPEG), headers=auth_header(consumer))
    assert r.status_code == 403
    assert client.post("/producers/me/menu-import/read", files=_files(JPEG)).status_code == 401


# --- publish ------------------------------------------------------------------


def _row(name, price=30, **kw):
    return {"name": name, "price_min": price, **kw}


def test_publish_creates_products_for_this_business_only(client, db):
    user, producer = _owner(db)
    other_user, other = _owner(db)
    body = {"products": [_row("לחם שיפון"), _row("פטה כבשים", 18, price_unit="100g")]}
    r = client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user))
    assert r.status_code == 201, r.text
    assert r.json() == {"created": 2, "updated": 0, "skipped_duplicates": []}
    mine = {p.name: p for p in db.query(Product).filter(Product.producer_id == producer.id)}
    assert set(mine) == {"לחם שיפון", "פטה כבשים"}
    assert mine["פטה כבשים"].price_unit == "100g"
    assert mine["לחם שיפון"].is_draft is False
    assert db.query(Product).filter(Product.producer_id == other.id).count() == 0


def test_publish_skips_names_the_business_already_has(client, db):
    user, producer = _owner(db)
    db.add(Product(producer_id=producer.id, name="לחם שיפון", price_min=20))
    db.commit()
    body = {"products": [_row("לחם  שיפון"), _row("בגט"), _row("בגט")]}
    r = client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user))
    assert r.json() == {"created": 1, "updated": 0, "skipped_duplicates": ["לחם שיפון", "בגט"]}


def test_publish_refuses_a_row_without_a_price(client, db):
    user, producer = _owner(db)
    body = {"products": [_row("תות שדה", None)]}
    r = client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user))
    assert r.status_code == 422
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 0


def test_publish_stops_at_the_product_cap_and_saves_nothing(client, db, monkeypatch):
    monkeypatch.setattr(limits, "CAPS", {**limits.CAPS, "products": 3})
    user, producer = _owner(db)
    db.add(Product(producer_id=producer.id, name="קיים", price_min=10))
    db.commit()
    exactly = {"products": [_row("א"), _row("ב")]}
    r = client.post("/producers/me/menu-import/publish", json=exactly, headers=auth_header(user))
    assert r.status_code == 201, r.text  # 1 + 2 = 3 = the cap
    over = {"products": [_row("ג")]}
    r = client.post("/producers/me/menu-import/publish", json=over, headers=auth_header(user))
    assert r.status_code == 409
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 3


def test_publish_fires_no_new_product_alerts(client, db, monkeypatch):
    fired = []
    monkeypatch.setattr("app.services.alert_sends.fire_alerts", lambda *a, **k: fired.append(a))
    user, _ = _owner(db)
    body = {"products": [_row("לחם")]}
    assert client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user)).status_code == 201
    assert fired == []


def test_publish_moderates_the_whole_menu_in_one_call(client, db, monkeypatch):
    calls = []
    monkeypatch.setattr(route.approved_edit, "check_product", lambda bg, prod, obj, payload, tc: calls.append(payload))
    user, _ = _owner(db)
    body = {"products": [_row("לחם"), _row("עוגה", description="שוקולד")]}
    client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user))
    assert calls == [{"name": "לחם\nעוגה", "description": "שוקולד"}]


# --- to_rows: the model's output → rows -----------------------------------------


def _item(**kw):
    base = {"name": "לחם", "description": None, "section": None, "price_min": 30, "price_max": None,
            "unit": "unit", "uncertain_fields": []}
    return {**base, **kw}


def test_rows_keep_a_missing_price_missing_and_flag_it():
    (row,) = menu_reader.to_rows([_item(price_min=None)])
    assert row.price_min is None and "price" in row.uncertain


def test_rows_drop_an_out_of_range_price_instead_of_clamping():
    (row,) = menu_reader.to_rows([_item(price_min=0.5), ])
    assert row.price_min is None and row.uncertain == ["price"]
    (row,) = menu_reader.to_rows([_item(price_min=25000)])
    assert row.price_min is None


def test_rows_keep_a_range_and_drop_an_inverted_one():
    (ok,) = menu_reader.to_rows([_item(price_min=250, price_max=400)])
    assert (ok.price_min, ok.price_max) == (Decimal("250.00"), Decimal("400.00"))
    (bad,) = menu_reader.to_rows([_item(price_min=250, price_max=100)])
    assert bad.price_max is None and bad.uncertain == ["price"]


def test_rows_skip_an_item_that_is_not_an_object():
    rows = menu_reader.to_rows(["לחם", None, _item(name="בגט")])
    assert [r.name for r in rows] == ["בגט"]


def test_rows_skip_nameless_items_and_cap_at_100():
    rows = menu_reader.to_rows([_item(name="  ")] + [_item(name=f"מוצר {i}") for i in range(150)])
    assert len(rows) == menu_reader.MAX_ROWS - 1  # the blank one used a slot of the 100 read


def test_rows_ignore_an_unknown_unit_and_unknown_flags():
    (row,) = menu_reader.to_rows([_item(unit="dozen", uncertain_fields=["name", "colour"])])
    assert row.price_unit == "unit" and row.uncertain == ["name"]


def test_reader_is_fail_open_without_a_key(monkeypatch):
    monkeypatch.setattr(menu_reader, "_client", None)
    monkeypatch.setattr(ai_client.settings, "anthropic_api_key", "")
    assert menu_reader.read_menu([("image/jpeg", JPEG)]) is None


class _Resp:
    def __init__(self, text, stop="end_turn"):
        self.stop_reason = stop
        self.content = [type("B", (), {"type": "text", "text": text})()]


def test_reader_parses_a_structured_answer(monkeypatch):
    answer = '{"items": [{"name": "בגט", "description": null, "section": "לחמים", "price_min": 14, ' \
             '"price_max": null, "unit": "unit", "uncertain_fields": []}]}'
    client = type("C", (), {"messages": type("M", (), {"create": staticmethod(lambda **kw: _Resp(answer))})()})()
    monkeypatch.setattr(menu_reader, "_client", client)
    (row,) = menu_reader.read_menu([("image/jpeg", JPEG)])
    assert (row.name, row.section, row.price_min) == ("בגט", "לחמים", Decimal("14.00"))


def test_reader_treats_a_cut_off_answer_as_unread(monkeypatch):
    client = type("C", (), {"messages": type("M", (), {"create": staticmethod(lambda **kw: _Resp('{"items": [', "max_tokens"))})()})()
    monkeypatch.setattr(menu_reader, "_client", client)
    assert menu_reader.read_menu([("image/jpeg", JPEG)]) is None



def test_publish_refuses_fields_the_menu_never_sends(client, db):
    # Review 18/11: ingredients would skip the batch text check, so the body
    # takes the menu fields only. Since MEH-4590 a photo is one of them, behind
    # the MEH-3247 ownership check (403), and so are ticked allergens.
    user, producer = _owner(db)
    foreign = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/owner/owner_" + str(uuid.uuid4()) + ".jpg"
    for extra, status in (({"image_url": foreign}, 403), ({"ingredients": "קמח"}, 422), ({"allergens": ["לא קוד"]}, 422)):
        body = {"products": [_row("לחם", **extra)]}
        r = client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user))
        assert r.status_code == status, extra
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 0


def test_publish_counts_the_whole_batch_against_the_cap(client, db, monkeypatch):
    # Discriminates the batch arithmetic: with enforce_cap(len(existing)) this
    # batch of 3 onto 1 existing would pass a cap of 3.
    monkeypatch.setattr(limits, "CAPS", {**limits.CAPS, "products": 3})
    user, producer = _owner(db)
    db.add(Product(producer_id=producer.id, name="קיים", price_min=10))
    db.commit()
    body = {"products": [_row("א"), _row("ב"), _row("ג")]}
    r = client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user))
    assert r.status_code == 409
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 1


def test_publish_needs_a_business_owner(client, db):
    consumer = make_user(db, role="consumer", email=f"c{uuid.uuid4().hex[:8]}@example.com")
    body = {"products": [_row("לחם")]}
    assert client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(consumer)).status_code == 403
    assert client.post("/producers/me/menu-import/publish", json=body).status_code == 401


def test_a_rejected_menu_saves_nothing(client, db, monkeypatch):
    from fastapi import HTTPException

    def reject(*_a, **_k):
        raise HTTPException(status_code=422, detail="נדחה")

    monkeypatch.setattr(route.approved_edit, "check_product", reject)
    user, producer = _owner(db)
    r = client.post("/producers/me/menu-import/publish", json={"products": [_row("לחם")]}, headers=auth_header(user))
    assert r.status_code == 422
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 0


def test_reads_have_a_daily_budget_per_business_not_per_ip(client, db, fake_reader, monkeypatch):
    from limits import parse

    monkeypatch.setattr(route, "READS_PER_BUSINESS", parse("2/day"))
    user, _ = _owner(db)
    codes = [
        client.post("/producers/me/menu-import/read", files=_files(JPEG), headers={**auth_header(user), "X-Real-IP": f"10.0.0.{i}"}).status_code
        for i in range(3)
    ]
    assert codes == [200, 200, 429]


def test_an_unreadable_top_price_is_flagged_not_dropped_quietly():
    (row,) = menu_reader.to_rows([_item(price_min=20, price_max=50000)])
    assert row.price_max is None
    assert "price" in row.uncertain


def _owner_deleted(db, producer, name):
    """A synced product the owner deleted: the row stays, hidden (ADR-044 §7)."""
    row = Product(
        producer_id=producer.id, name=name, price_min=10,
        is_draft=True, owner_edited_fields=[OWNER_REMOVED],
    )
    db.add(row)
    db.commit()


def test_a_product_the_owner_deleted_is_new_again(client, db, monkeypatch):
    monkeypatch.setattr(limits, "CAPS", {**limits.CAPS, "products": 1})
    user, producer = _owner(db)
    _owner_deleted(db, producer, "חלה")
    # Not «already there», on the review screen or on publish, and not one of
    # the products the cap counts.
    rows = [MenuRow(name="חלה", price_min=30)]
    mark_existing(db, producer.id, rows)
    assert rows[0].existing is None
    body = {"products": [_row("חלה")]}
    r = client.post("/producers/me/menu-import/publish", json=body, headers=auth_header(user))
    assert r.status_code == 201, r.text
    assert r.json() == {"created": 1, "updated": 0, "skipped_duplicates": []}


def test_the_other_name_checks_do_not_count_a_deleted_product(client, db):
    """The admin's import, and what a merged draft may bring to her page."""
    _, producer = _owner(db)
    _owner_deleted(db, producer, "חלה")
    draft = make_producer(db)
    bread = Product(producer_id=draft.id, name="חלה", price_min=20)
    db.add(bread)
    db.commit()
    assert duplicate_draft_products(db, draft, producer) == []
    r = client.post(
        f"/admin/producers/{producer.id}/product-import",
        json={"rows": [{"name": "חלה", "price": "30"}]},
        headers=auth_header(make_user(db, role="admin")),
    )
    assert r.status_code in (200, 201), r.text
    assert db.query(Product).filter_by(producer_id=producer.id, price_min=30).count() == 1


def test_a_business_that_deleted_its_products_has_none(client, db):
    _, producer = _owner(db)
    _owner_deleted(db, producer, "חלה")
    assert product_count(db, producer.id) == 0
    assert owner_attention._products(db, producer.id) == 0
