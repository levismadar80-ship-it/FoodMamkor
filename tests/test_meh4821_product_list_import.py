"""MEH-4821: a product list (Excel, CSV, a Google Sheet) is read into the same
review as a menu photo, at sign-up and on the dashboard, and the sheet can then
be connected so its products follow it."""

import io
import zipfile

import pytest

from app.models.catalog import Product
from app.routers import menu_import as route
from app.routers import signup_import as signup_route
from app.services import menu_table
from app.services.catalog_sources import SourceError
from conftest import auth_header
from test_catalog_sheet_door import SHEET_URL, _owner, google  # noqa: F401 — the fixture that answers as Google

LIST = "שם,מחיר,יחידה,במלאי,תיאור\nלחם שאור,32,יחידה,כן,קמח מלא\nחלה,25 ₪,יחידה,לא,\nזיתים,,,,\n".encode()
OTHER = "מה אנחנו מוכרים,כמה עולה\nלחם שאור,32\n".encode()


@pytest.fixture
def no_ai(monkeypatch):
    """Any paid read fails the test."""

    def boom(*_a, **_k):
        raise AssertionError("the model was called for a list we can read")

    monkeypatch.setattr(route, "read_menu", boom)
    monkeypatch.setattr(signup_route, "read_menu", boom)


def _csv(data, name="list.csv"):
    return [("files", (name, data, "text/csv"))]


def _xlsx(rows):
    from openpyxl import Workbook

    book = Workbook()
    for row in rows:
        book.active.append(row)
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def _read(client, user, **kw):
    return client.post(
        "/producers/me/menu-import/read", headers=auth_header(user), **kw
    )


# ---------- the dashboard ----------


def test_a_list_with_known_columns_is_read_without_ai(client, db, no_ai):
    user, _ = _owner(db)
    r = _read(client, user, files=_csv(LIST))
    assert r.status_code == 200, r.text
    bread, hala, olives = r.json()["rows"]
    assert (bread["name"], float(bread["price_min"]), bread["description"]) == (
        "לחם שאור",
        32,
        "קמח מלא",
    )
    assert (bread["in_stock"], hala["in_stock"], float(hala["price_min"])) == (
        True,
        False,
        25,
    )
    assert olives["price_min"] is None and "price" in olives["uncertain"]
    assert db.query(Product).count() == 0


def test_an_excel_file_is_read_by_its_content_not_its_name(client, db, no_ai):
    user, _ = _owner(db)
    data = _xlsx([["שם", "מחיר"], ["לחם שאור", 32], ["חלה", 25.5]])
    r = _read(client, user, files=[("files", ("photo.jpg", data, "image/jpeg"))])
    assert r.status_code == 200, r.text
    assert [(x["name"], float(x["price_min"])) for x in r.json()["rows"]] == [
        ("לחם שאור", 32),
        ("חלה", 25.5),
    ]


def test_columns_we_do_not_know_go_to_the_model_as_text(client, db, monkeypatch):
    user, _ = _owner(db)
    seen = []
    monkeypatch.setattr(
        route, "read_menu", lambda files, source: seen.extend(files) or []
    )
    assert _read(client, user, files=_csv(OTHER)).status_code == 200
    assert seen == [("text/csv", OTHER.decode().strip().encode())]


def test_a_sheet_link_is_read_like_a_file(client, db, no_ai, google):  # noqa: F811
    google["body"] = LIST
    user, _ = _owner(db)
    r = _read(client, user, data={"sheet_url": SHEET_URL})
    assert r.status_code == 200, r.text
    assert len(r.json()["rows"]) == 3


def test_a_link_that_is_not_a_google_sheet_is_never_fetched(client, db, no_ai, google):  # noqa: F811
    user, _ = _owner(db)
    r = _read(client, user, data={"sheet_url": "https://evil.example/spreadsheets/d/x"})
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "catalog_bad_url"
    assert google["hits"] == []


def test_a_list_is_refused_as_screenshots_of_an_app(client, db, no_ai):
    user, _ = _owner(db)
    assert (
        _read(client, user, files=_csv(LIST), data={"source": "wolt"}).status_code
        == 415
    )


def test_text_that_is_not_called_csv_and_nothing_at_all_are_refused(client, db, no_ai):
    user, _ = _owner(db)
    assert _read(client, user, files=_csv(LIST, "list.html")).status_code == 415
    assert _read(client, user).status_code == 413


def test_a_long_list_says_it_was_cut(client, db, no_ai):
    user, _ = _owner(db)
    rows = "\n".join(f"מוצר {i},10" for i in range(130))
    got = _read(client, user, files=_csv(f"שם,מחיר\n{rows}".encode())).json()
    assert len(got["rows"]) == 100 and got["rows_capped"] is True


def test_an_out_of_stock_row_is_published_out_of_stock(client, db):
    user, _ = _owner(db)
    body = {
        "products": [
            {"name": "חלה", "price_min": 25, "in_stock": False},
            {"name": "לחם", "price_min": 30},
        ]
    }
    r = client.post(
        "/producers/me/menu-import/publish", json=body, headers=auth_header(user)
    )
    assert r.status_code == 201, r.text
    assert {p.name: p.in_stock for p in db.query(Product)} == {
        "חלה": False,
        "לחם": True,
    }


# ---------- a stranger's file ----------


def _zip(**parts):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml", parts.pop("workbook", "<workbook/>"))
        for name, body in parts.items():
            z.writestr(name, body)
    return out.getvalue()


def test_a_zip_bomb_is_refused_before_it_is_opened():
    bomb = _zip(big=b"0" * (menu_table.MAX_UNPACKED_BYTES + 1))
    assert len(bomb) < 100_000
    with pytest.raises(SourceError) as e:
        menu_table._check_unpacked(bomb)
    assert e.value.code == "too_big"


_DTD = '<!DOCTYPE x [<!ENTITY a "b">]><workbook/>'


@pytest.mark.parametrize(
    "workbook",
    [
        _DTD,
        # Past the first bytes, and across two reads of 64 KB.
        f"<!--{'x' * 200_000}-->{_DTD}",
        "<!--" + "x" * (64 * 1024 - 12) + "-->" + _DTD,
        # UTF-16, also behind a blank line, where the first bytes say nothing.
        _DTD.encode("utf-16"),
        _DTD.encode("utf-16-be"),
        f"\n{_DTD}".encode("utf-16-le"),
        f"\n{_DTD}".encode("utf-16-be"),
    ],
)
def test_xml_that_declares_entities_is_refused(workbook):
    with pytest.raises(SourceError) as e:
        menu_table._check_unpacked(_zip(workbook=workbook))
    assert e.value.code == "bad_file"


def test_a_zip_that_is_not_a_workbook_is_not_excel():
    assert menu_table.is_xlsx(b"PK\x03\x04 nothing") is False


def test_a_cell_in_the_far_corner_does_not_grow_the_table():
    from openpyxl import Workbook

    book = Workbook()
    book.active.append(["שם", "מחיר"])
    book.active.append(["לחם", 30])
    book.active["XFD1048576"] = "x"
    out = io.BytesIO()
    book.save(out)
    lines = menu_table.xlsx_to_csv(out.getvalue()).decode().splitlines()
    assert [line.rstrip(",") for line in lines] == ["שם,מחיר", "לחם,30"]


# ---------- sign-up ----------


def _signup(client, **data):
    return client.post("/register/producer/import/read", data=data)


def test_signup_reads_a_sheet_only_after_the_box_is_ticked(client, db, no_ai, google):  # noqa: F811
    google["body"] = LIST
    assert _signup(client, sheet_url=SHEET_URL).status_code == 422
    assert google["hits"] == []
    r = _signup(client, sheet_url=SHEET_URL, owner_confirmed="true")
    assert r.status_code == 200, r.text
    assert len(r.json()["rows"]) == 3


def test_signup_never_logs_the_sheet_link(client, db, no_ai, google, caplog):  # noqa: F811
    google["body"] = LIST
    with caplog.at_level("INFO"):
        _signup(client, sheet_url=SHEET_URL, owner_confirmed="true")
    assert "consent" in caplog.text and "docs.google.com/spreadsheets" not in "".join(
        r.getMessage() for r in caplog.records if r.name.startswith("app.")
    )


# ---------- connect the sheet after the import ----------


def _import_and_connect(client, user, products, **extra):
    h = auth_header(user)
    assert (
        client.post(
            "/producers/me/menu-import/publish", json={"products": products}, headers=h
        ).status_code
        == 201
    )
    r = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True, **extra},
        headers=h,
    )
    assert r.status_code == 200, r.text
    return r.json()["connection"]["id"]


def _sheet(google, price):  # noqa: F811
    google["body"] = f"שם,מחיר\nלחם שאור,{price}\n".encode()


def test_products_imported_from_the_sheet_follow_it_once_connected(client, db, google):  # noqa: F811
    user, _ = _owner(db)
    _sheet(google, 32)
    conn = _import_and_connect(
        client, user, [{"name": "לחם שאור", "price_min": 32}], adopt=True
    )
    _sheet(google, 36)
    r = client.post(
        f"/producers/me/catalog-connections/{conn}/run", headers=auth_header(user)
    )
    assert r.json()["items_updated"] == 1
    db.expire_all()
    assert [float(p.price_min) for p in db.query(Product)] == [36]


def test_a_price_she_changed_in_the_review_stays_hers(client, db, google):  # noqa: F811
    user, _ = _owner(db)
    _sheet(google, 32)
    conn = _import_and_connect(
        client, user, [{"name": "לחם שאור", "price_min": 40}], adopt=True
    )
    _sheet(google, 36)
    client.post(
        f"/producers/me/catalog-connections/{conn}/run", headers=auth_header(user)
    )
    db.expire_all()
    assert [float(p.price_min) for p in db.query(Product)] == [40]


def test_without_the_offer_a_product_she_typed_is_left_alone(client, db, google):  # noqa: F811
    user, _ = _owner(db)
    _sheet(google, 32)
    _import_and_connect(client, user, [{"name": "לחם שאור", "price_min": 32}])
    db.expire_all()
    assert [p.connection_id for p in db.query(Product)] == [None]
