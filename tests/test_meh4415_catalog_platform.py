"""MEH-4415 — the catalog platform of a business, from its website link alone.

Cases are named after the link they read. The hosts come from the lead census
of 08/12/2026 (ADR-044), not from imagination.
"""

import pytest

from app.services.catalog_platform import detect_platform
from tests.conftest import auth_header, make_producer, make_user


@pytest.mark.parametrize(
    ("url", "platform", "source_key", "import_path"),
    [
        (
            "https://mypips.app/sandraperot",
            "mypips",
            "mypips.app/sandraperot",
            "existing_import",
        ),
        (
            "mypips.link/yugenbakery",
            "mypips",
            "mypips.link/yugenbakery",
            "existing_import",
        ),
        ("https://mypips.app/", "none", None, "menu_photo"),
        (
            "https://www.yummi.co.il/c/dana_sidi?ref=x",
            "yummi",
            "yummi.co.il/c/dana_sidi",
            "manual",
        ),
        ("https://www.yummi.co.il/c", "none", None, "menu_photo"),
        (
            "https://hbakery.wixsite.com/hagarbakery",
            "wix",
            "hbakery.wixsite.com/hagarbakery",
            "structured_data",
        ),
        (
            "https://erez-farm.myshopify.com/collections/all",
            "shopify",
            "erez-farm.myshopify.com",
            "shopify_feed",
        ),
        (
            "https://www.honey.co.il/product-category/honey/",
            "woocommerce",
            "honey.co.il",
            "store_api",
        ),
        (
            "https://honey.co.il/wp-content/uploads/a.jpg",
            "woocommerce",
            "honey.co.il",
            "store_api",
        ),
        (
            "https://www.machine.co.il/show.asp?id=12",
            "machine",
            "machine.co.il",
            "manual",
        ),
        (
            "agriculture.machine.co.il/מכירה-ישירה",
            "machine",
            "agriculture.machine.co.il",
            "manual",
        ),
        ("https://marketeat.co.il", "marketeat", "marketeat.co.il", "manual"),
        ("https://shop.rexail.co.il/x", "rexail", "shop.rexail.co.il", "manual"),
        ("https://wa.me/972501234567", "whatsapp", "wa.me/972501234567", "menu_photo"),
        (
            "https://www.instagram.com/erez.bakery/",
            "instagram",
            "instagram.com/erez.bakery",
            "menu_photo",
        ),
        (
            "https://www.facebook.com/ErezBakery/",
            "facebook",
            "facebook.com/erezbakery",
            "menu_photo",
        ),
        ("https://www.Erez.co.il/shop", "own_site", "erez.co.il", "structured_data"),
        ("https://linktr.ee/erez", "none", None, "menu_photo"),
        ("", "none", None, "menu_photo"),
        (None, "none", None, "menu_photo"),
    ],
)
def test_detect_platform_from_the_link(url, platform, source_key, import_path):
    guess = detect_platform(url)
    assert (guess.platform, guess.source_key, guess.import_path) == (
        platform,
        source_key,
        import_path,
    )


@pytest.mark.parametrize(
    ("url", "platform", "source_key"),
    [
        # Lookalike hosts are not the platform.
        ("https://evil-mypips.app/x", "own_site", "evil-mypips.app"),
        ("https://mypips.app.evil.com/x", "own_site", "mypips.app.evil.com"),
        ("https://rexail.evil.com/x", "own_site", "rexail.evil.com"),
        # WhatsApp: a phone, or nothing.
        (
            "https://api.whatsapp.com/send?phone=972501234567&text=hi",
            "whatsapp",
            "wa.me/972501234567",
        ),
        ("https://api.whatsapp.com/send?text=hi", "none", None),
        ("https://chat.whatsapp.com/AbCdEf", "none", None),
        ("https://wa.me/", "none", None),
        # A platform's own home page names no business.
        ("https://mypips.link", "none", None),
        ("https://l.instagram.com/?u=https%3A%2F%2Ferez.co.il", "none", None),
        ("https://www.instagram.com/p/abc/", "none", None),
        # A bare handle is not a link.
        ("@erez.bakery", "none", None),
    ],
)
def test_detect_platform_edge_links(url, platform, source_key):
    guess = detect_platform(url)
    assert (guess.platform, guess.source_key) == (platform, source_key)


def test_the_mypips_key_is_the_identity_key():
    # One URL authority (workflow.md Smell #1): the duplicate scan pairs on the same key.
    from app.services.business_identity import website_key

    for url in ("https://mypips.app/sandraperot", "mypips.link/yugenbakery"):
        assert detect_platform(url).source_key == website_key(url)


def test_two_yummi_businesses_get_different_keys():
    # The business is the second path segment; «/c» alone would pair them all.
    a = detect_platform("https://www.yummi.co.il/c/ruthi").source_key
    b = detect_platform("https://www.yummi.co.il/c/lorine").source_key
    assert a != b


def _shop(db, website):
    shop = make_producer(db)
    shop.website = website
    db.commit()
    return shop


def test_admin_reads_the_platform_of_a_business(client, db):
    shop = _shop(db, "https://mypips.app/sandraperot")
    res = client.get(
        f"/admin/producers/{shop.id}/catalog-platform",
        headers=auth_header(make_user(db, role="admin")),
    )
    assert res.status_code == 200
    assert res.json() == {
        "website": "https://mypips.app/sandraperot",
        "platform": "mypips",
        "source_key": "mypips.app/sandraperot",
        "import_path": "existing_import",
    }


def test_an_owner_cannot_read_the_admin_platform_route(client, db):
    shop = _shop(db, "https://erez.co.il")
    res = client.get(
        f"/admin/producers/{shop.id}/catalog-platform",
        headers=auth_header(make_user(db)),
    )
    assert res.status_code == 403


def test_the_platform_route_needs_a_login(client, db):
    shop = _shop(db, "https://erez.co.il")
    assert client.get(f"/admin/producers/{shop.id}/catalog-platform").status_code == 401


def test_the_platform_route_answers_404_for_a_missing_business(client, db):
    res = client.get(
        "/admin/producers/00000000-0000-0000-0000-000000000000/catalog-platform",
        headers=auth_header(make_user(db, role="admin")),
    )
    assert res.status_code == 404
