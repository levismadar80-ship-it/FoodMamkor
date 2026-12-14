"""MEH-4190 — the MCP result card shows our R2 copy, not the Cloudinary
original. Each search in an AI client loaded every result's full original from
res.cloudinary.com, counted against the Free plan's bandwidth."""

from urllib.parse import urlparse

import pytest

from app.config import settings
from app.services.image_mirror import r2_image_url
from tests.test_meh2109_mcp_apps import _rpc
from tests.conftest import make_producer

CLOUD = "dfzpscjks"
PHOTO = f"https://res.cloudinary.com/{CLOUD}/image/upload/v1700000000/mehamakor/a.jpg"
LOGO = f"https://res.cloudinary.com/{CLOUD}/image/upload/v1700000001/mehamakor/logo.png"


@pytest.fixture
def our_cloud(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", CLOUD)


def test_r2_image_url_points_at_the_stored_copy(our_cloud):
    assert r2_image_url(PHOTO, "4x3", 640) == (
        "https://img.mehamakor.co.il/4x3/w640/v1700000000/mehamakor/a.jpg"
    )
    assert r2_image_url(PHOTO) == (
        "https://img.mehamakor.co.il/o/w1200/v1700000000/mehamakor/a.jpg"
    )


@pytest.mark.parametrize(
    "url",
    [
        None,
        "",
        "https://example.com/a.jpg",
        # another cloud, a transformed URL, an unversioned one: no copy exists
        "https://res.cloudinary.com/other/image/upload/v1/a.jpg",
        f"https://res.cloudinary.com/{CLOUD}/image/upload/w_100/v1/a.jpg",
        f"https://res.cloudinary.com/{CLOUD}/image/upload/a.jpg",
        # kashrut certificates are never copied (MEH-3247)
        f"https://res.cloudinary.com/{CLOUD}/image/upload/v1/mehamakor/kashrut/c.jpg",
    ],
)
def test_anything_without_a_copy_comes_back_unchanged(our_cloud, url):
    assert r2_image_url(url, "4x3", 640) == url


def test_a_shape_or_width_that_is_never_stored_is_refused(our_cloud):
    with pytest.raises(ValueError):
        r2_image_url(PHOTO, "3x2", 640)
    with pytest.raises(ValueError):
        r2_image_url(PHOTO, "4x3", 500)


def _card_image(client, query):
    reply = _rpc(
        client,
        "tools/call",
        {"name": "search_businesses", "arguments": {"query": query}},
    )
    return {
        r["name"]: r["image"] for r in reply["result"]["structuredContent"]["results"]
    }


def test_search_card_photo_and_logo_come_from_r2(client, db, our_cloud):
    make_producer(db, name="מחלבת הצילום", images=[PHOTO])
    with_logo = make_producer(db, name="מחלבת הלוגו", images=[])
    with_logo.logo_url = LOGO
    db.commit()
    images = _card_image(client, "מחלבת")
    assert images["מחלבת הצילום"] == (
        "https://img.mehamakor.co.il/4x3/w640/v1700000000/mehamakor/a.jpg"
    )
    assert images["מחלבת הלוגו"] == (
        "https://img.mehamakor.co.il/4x3/w640/v1700000001/mehamakor/logo.png"
    )
    # By host, not by string prefix (CodeQL py/incomplete-url-substring-sanitization).
    assert {urlparse(str(v)).hostname for v in images.values()} == {
        "img.mehamakor.co.il"
    }


def test_the_view_shows_an_r2_photo(client):
    # Source text on purpose (no browser in pytest): the view draws a photo
    # only from an allowed prefix, and the R2 host is one of them now.
    from app.services import mcp_apps

    html = mcp_apps.RESULTS_HTML
    assert '"img": "https://img.mehamakor.co.il/"' in html
    assert "b.image.indexOf(M.img) === 0" in html
