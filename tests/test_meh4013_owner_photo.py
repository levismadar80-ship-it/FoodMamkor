"""MEH-4013 — a product photo attached in the owner's dashboard assistant.

Holds: only a business owner reaches the route; the photo is sniffed by its
bytes and stored before anything else, so every outcome (a suggestion, a
failed read, no AI key, the day's count spent) still hands back the photo;
the count is the one the chat's product reads use; nothing creates a product
here, and the stored photo is accepted by the owner's own add-product route.

The model is never called: the reader (or its client) is a stub.
"""

import base64
import uuid

import pytest

from app.models import Product
from app.routers import chat_owner
from app.services import owner_chat_gate
from app.routers import chat_owner_photo as route
from app.services.image_ownership import owner_key
from app.services import ai_client, menu_reader, product_photo_reader
from app.services.product_photo_reader import PhotoGuess, to_guess
from tests.conftest import auth_header, make_producer, make_user

URL = "/chat/owner/product-photo"
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
HEIC = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _post(client, user, blob=JPEG, locale="he"):
    return client.post(
        URL,
        files={"file": ("cake.bin", blob, "application/octet-stream")},
        data={"locale": locale},
        headers=auth_header(user),
    )


@pytest.fixture
def ai_on(monkeypatch):
    """A client exists; the model answers a product."""
    # The real reader runs (its site-wide ceiling and her count); only the
    # model is a fake that records what it was sent.
    seen: list[tuple[str, int, str]] = []
    answer = '{"kind": "product", "name": "עוגת שוקולד", "description": "עוגה עגולה עם ציפוי"}'

    def create(**kw):
        image, prompt = kw["messages"][0]["content"]
        data = base64.b64decode(image["source"]["data"])
        locale = "en" if "in English" in prompt["text"] else "he"
        seen.append((image["source"]["media_type"], len(data), locale))
        return _Resp(answer)

    fake = type(
        "C", (), {"messages": type("M", (), {"create": staticmethod(create)})()}
    )()
    monkeypatch.setattr(menu_reader, "_client", fake)
    return seen


# --- who may send -------------------------------------------------------------


def test_signed_out_is_401(client):
    r = client.post(URL, files={"file": ("a.jpg", JPEG, "image/jpeg")})
    assert r.status_code == 401


def test_a_consumer_is_403(client, db, ai_on):
    assert _post(client, make_user(db)).status_code == 403
    assert ai_on == []


def test_an_owner_account_without_a_business_is_404_and_nothing_is_stored(
    client, db, ai_on, monkeypatch
):
    stored: list[object] = []

    async def upload(contents, who):
        stored.append(who)
        return "https://example.com/x.jpg"

    monkeypatch.setattr(route, "_upload_to_own_folder", upload)
    user = make_user(db, role="producer", email=f"n{uuid.uuid4().hex[:8]}@example.com")
    assert _post(client, user).status_code == 404
    assert stored == [] and ai_on == []


# --- the photo and the suggestion ---------------------------------------------


def test_a_product_photo_comes_back_stored_with_a_name_and_nothing_is_created(
    client, db, ai_on
):
    user, producer = _owner(db)
    r = _post(client, user)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "ok"
    assert body["kind"] == "product"
    assert body["name"] == "עוגת שוקולד"
    assert body["image_url"]
    assert ai_on == [("image/jpeg", len(JPEG), "he")]
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 0


def test_the_english_dashboard_asks_for_english(client, db, ai_on):
    user, _ = _owner(db)
    assert _post(client, user, locale="en").status_code == 200
    assert ai_on[0][2] == "en"


def test_a_file_that_is_not_an_image_is_refused_before_anything_runs(client, db, ai_on):
    user, _ = _owner(db)
    r = _post(client, user, blob=b"%PDF-1.7\n" + b"\x00" * 64)
    assert r.status_code == 400
    assert ai_on == []


def test_a_heic_is_stored_but_not_read(client, db, ai_on):
    user, _ = _owner(db)
    r = _post(client, user, blob=HEIC)
    assert r.status_code == 200
    assert (r.json()["status"], r.json()["name"]) == ("failed", None)
    assert r.json()["image_url"]
    assert ai_on == []


def test_a_failed_read_keeps_the_photo_with_an_empty_name(client, db, monkeypatch):
    monkeypatch.setattr(menu_reader, "_get_client", lambda: object())
    monkeypatch.setattr(product_photo_reader, "read_product_photo", lambda *a: None)
    user, _ = _owner(db)
    body = _post(client, user).json()
    assert (body["status"], body["name"]) == ("failed", None)
    assert body["image_url"]


def test_without_an_ai_key_the_photo_is_kept_and_the_answer_says_offline(
    client, db, monkeypatch
):
    monkeypatch.setattr(menu_reader, "_client", None)
    monkeypatch.setattr(ai_client.settings, "anthropic_api_key", "")
    user, _ = _owner(db)
    body = _post(client, user).json()
    assert body["status"] == "offline"
    assert body["image_url"]


def test_a_menu_photo_is_named_as_a_menu_not_as_a_product(client, db, monkeypatch):
    monkeypatch.setattr(menu_reader, "_get_client", lambda: object())
    monkeypatch.setattr(
        product_photo_reader,
        "read_product_photo",
        lambda *a: PhotoGuess(kind="menu", name=None, description=None),
    )
    user, _ = _owner(db)
    body = _post(client, user).json()
    assert (body["status"], body["kind"], body["name"]) == ("ok", "menu", None)


# --- the daily count is the chat's own ------------------------------------------


def test_the_photo_and_the_chat_product_read_spend_one_daily_count(
    client, db, ai_on, monkeypatch
):
    monkeypatch.setattr(owner_chat_gate, "HEAVY_DAILY", 2)
    user, _ = _owner(db)
    business = f"{user.producer_id}"
    assert owner_chat_gate._heavy_allowed(business)  # one product read in the chat
    assert _post(client, user).json()["status"] == "ok"  # the second spend
    body = _post(client, user).json()
    assert body["status"] == "limit"
    assert body["image_url"]
    assert len(ai_on) == 1


def test_a_spent_site_wide_ai_day_does_not_spend_her_count(
    client, db, ai_on, monkeypatch
):
    monkeypatch.setattr(product_photo_reader.ai_budget, "allow", lambda tier: False)
    spent: list[str] = []
    monkeypatch.setattr(owner_chat_gate, "_heavy_allowed", lambda b: spent.append(b) or True)
    user, _ = _owner(db)
    body = _post(client, user).json()
    assert (body["status"], bool(body["image_url"])) == ("offline", True)
    assert spent == [] and ai_on == []


def test_a_business_stores_at_most_its_daily_photos_and_the_next_is_refused_unstored(
    client, db, ai_on, monkeypatch
):
    monkeypatch.setattr(route, "PHOTOS_PER_BUSINESS_DAY", 2)
    stored: list[object] = []

    async def upload(contents, who):
        stored.append(who)
        return "https://example.com/x.jpg"

    monkeypatch.setattr(route, "_upload_to_own_folder", upload)
    user, _ = _owner(db)
    other, _ = _owner(db)
    assert [_post(client, user).status_code for _ in range(3)] == [200, 200, 429]
    assert len(stored) == 2
    assert _post(client, other).status_code == 200  # her own bucket, not the IP's


# --- the photo is hers to use --------------------------------------------------


def test_the_stored_photo_is_accepted_by_her_add_product_route(
    client, db, ai_on, monkeypatch
):
    user, producer = _owner(db)
    stored: list[str] = []

    async def upload(contents, who):  # Cloudinary's answer for her own folder
        stored.append(
            f"https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/{owner_key(who.id)}/abc.jpg"
        )
        return stored[-1]

    monkeypatch.setattr(route, "_upload_to_own_folder", upload)
    photo = _post(client, user).json()
    r = client.post(
        "/producers/me/products",
        json={
            "name": photo["name"],
            "description": photo["description"],
            "price_min": 45,
            "price_unit": "unit",
            "image_url": photo["image_url"],
        },
        headers=auth_header(user),
    )
    assert r.status_code == 201, r.text
    product = db.query(Product).filter(Product.producer_id == producer.id).one()
    assert product.image_url == photo["image_url"] == stored[0]


# --- shaping the model's answer -------------------------------------------------


def test_guess_keeps_a_product_name_without_emoji():
    g = to_guess(
        {
            "kind": "product",
            "name": "עוגת גבינה 🍰",
            "description": "  פרוסה   על צלחת ",
        }
    )
    assert (g.kind, g.name, g.description) == ("product", "עוגת גבינה", "פרוסה על צלחת")


def test_guess_drops_a_name_for_a_menu_or_anything_else():
    for kind in ("menu", "other"):
        g = to_guess({"kind": kind, "name": "תפריט", "description": "x"})
        assert (g.kind, g.name, g.description) == (kind, None, None)


def test_guess_refuses_an_unknown_shape():
    assert to_guess({"kind": "price", "name": "x", "description": None}) is None
    assert to_guess(["product"]) is None


class _Resp:
    def __init__(self, text, stop="end_turn"):
        self.stop_reason = stop
        self.content = [type("B", (), {"type": "text", "text": text})()]


def _client_answering(text, stop="end_turn", calls=None):
    def create(**kw):
        if calls is not None:
            calls.append(kw)
        return _Resp(text, stop)

    return type(
        "C", (), {"messages": type("M", (), {"create": staticmethod(create)})()}
    )()


def test_reader_is_fail_open_without_a_key(monkeypatch):
    monkeypatch.setattr(menu_reader, "_client", None)
    monkeypatch.setattr(ai_client.settings, "anthropic_api_key", "")
    assert product_photo_reader.read_product_photo("image/jpeg", JPEG) is None


def test_reader_sends_the_photo_and_parses_the_answer(monkeypatch):
    calls: list[dict] = []
    answer = (
        '{"kind": "product", "name": "ריבת תות", "description": "צנצנת ריבה אדומה"}'
    )
    monkeypatch.setattr(menu_reader, "_client", _client_answering(answer, calls=calls))
    g = product_photo_reader.read_product_photo("image/jpeg", JPEG)
    assert (g.kind, g.name) == ("product", "ריבת תות")
    image = calls[0]["messages"][0]["content"][0]
    assert (image["type"], image["source"]["media_type"]) == ("image", "image/jpeg")
    schema = calls[0]["output_config"]["format"]["schema"]
    assert set(schema["properties"]) == {
        "kind",
        "name",
        "description",
    }  # no price, no allergens


def test_reader_treats_a_cut_off_answer_as_unread(monkeypatch):
    monkeypatch.setattr(
        menu_reader, "_client", _client_answering('{"kind": "pro', "max_tokens")
    )
    assert product_photo_reader.read_product_photo("image/jpeg", JPEG) is None


def test_reader_treats_an_api_error_as_unread(monkeypatch):
    def boom(**kw):
        raise RuntimeError("quota")

    client = type(
        "C", (), {"messages": type("M", (), {"create": staticmethod(boom)})()}
    )()
    monkeypatch.setattr(menu_reader, "_client", client)
    assert product_photo_reader.read_product_photo("image/jpeg", JPEG) is None
