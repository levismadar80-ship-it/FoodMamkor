"""MEH-4564 follow-up — a business can link its TikTok page.

The owner types a handle or pastes any TikTok link; one address of the page is
stored. A contact link only, never the main button.
"""

import pytest

from app.constants import CONTACT_METHODS
from tests.conftest import auth_header, make_producer, make_user

PAGE = "https://www.tiktok.com/@hasade.shel"


def _owner(db, **producer_fields):
    producer = make_producer(db, name="משק הטיקטוק")
    for k, v in producer_fields.items():
        setattr(producer, k, v)
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


@pytest.mark.parametrize(
    ("typed", "stored"),
    [
        ("@hasade.shel", PAGE),
        ("  hasade_shel ", "https://www.tiktok.com/@hasade_shel"),
        ("tiktok.com/@hasade.shel", PAGE),
        (PAGE + "?lang=he&_t=abc", PAGE),
        (PAGE + "/video/7123456789", PAGE),
        ("https://m.tiktok.com/@hasade.shel/", PAGE),
        # The app's «העתקת קישור» gives a short link with no name in it.
        ("https://vm.tiktok.com/ZMabc123/", "https://vm.tiktok.com/ZMabc123/"),
        ("vt.tiktok.com/ZSabc/", "https://vt.tiktok.com/ZSabc/"),
        ("https://www.tiktok.com/t/ZTabc/", "https://www.tiktok.com/t/ZTabc/"),
        ("", None),
    ],
)
def test_owner_saves_a_tiktok_page(client, db, typed, stored):
    user, producer = _owner(db, tiktok="https://www.tiktok.com/@before")
    resp = client.put(
        "/producers/me", json={"tiktok": typed}, headers=auth_header(user)
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.tiktok == stored


@pytest.mark.parametrize(
    "bad",
    [
        "javascript:alert(1)",
        "https://evil.example/@hasade",
        "https://tiktok.com.evil.example/@hasade",
        "https://evil.example/?u=tiktok.com/@hasade",
        "https://www.tiktok.com/",
        "hasade.co.il",
        # Longer than any code TikTok gives, and than the column once completed.
        "vm.tiktok.com/" + "a" * 186,
        "המשק שלי",
    ],
)
def test_anything_that_is_not_a_tiktok_page_is_refused(client, db, bad):
    user, producer = _owner(db)
    resp = client.put("/producers/me", json={"tiktok": bad}, headers=auth_header(user))
    assert resp.status_code == 422, resp.text
    assert "טיקטוק" in resp.text
    db.refresh(producer)
    assert producer.tiktok is None


def test_public_detail_carries_the_link_and_a_tap_is_counted(client, db):
    _, producer = _owner(db, tiktok=PAGE)
    resp = client.get(f"/producers/{producer.id}")
    assert resp.status_code == 200, resp.text
    assert resp.json()["tiktok"] == PAGE
    tap = client.post(
        f"/producers/{producer.id}/contact-click", json={"method": "tiktok"}
    )
    assert tap.status_code == 204, tap.text


def test_tiktok_is_not_a_main_button():
    assert "tiktok" not in CONTACT_METHODS
