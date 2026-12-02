"""The nightly duplicate scan paired different businesses on a shared link.

02/12: the morning digest named סנדרה פירות איכותיים, משק בשן, משק לב אדם and
פופ as «אותו אתר» — all four order on mypips.app, where the business is the
path (`mypips.app/sandraperot`), and the website key kept only the host. Two
others were «אותו פייסבוק» because both link one Facebook group, which is a
community, not either business's page.
"""

from app.services import identity_nightly_scan as scan
from app.services.business_identity import (
    FACEBOOK,
    PHONE,
    WEBSITE,
    facebook_key,
    identity_of,
    identity_reasons,
    identity_matches,
    website_key,
)
from conftest import make_producer


def _biz(db, name, *, website=None, facebook=None, phone=None):
    biz = make_producer(db, name=name, status="draft")
    biz.website = website
    biz.facebook = facebook
    biz.phone = phone
    db.commit()
    return biz


class TestKeys:
    def test_a_platform_business_is_its_path_not_the_host(self):
        # The real value on סנדרה's page (prod, 02/12).
        assert website_key("https://mypips.app/sandraperot") == "mypips.app/sandraperot"
        assert website_key("mypips.app/SandraPerot/?ref=ig") == "mypips.app/sandraperot"
        assert website_key("https://www.mypips.app/sandraperot/shop") == (
            "mypips.app/sandraperot"
        )

    def test_the_platform_home_page_names_no_business(self):
        assert website_key("https://mypips.app") is None
        assert website_key("https://mypips.app/") is None

    def test_an_own_domain_still_keys_on_the_host(self):
        assert website_key("https://www.farmerim.com/shop") == "farmerim.com"

    def test_a_facebook_group_is_not_a_business_page(self):
        # The real value on סנדרה's page (prod, 02/12).
        assert facebook_key("https://www.facebook.com/groups/2558020970895080") is None
        assert facebook_key("facebook.com/groups/farmers.market/") is None

    def test_a_facebook_page_still_keys_on_its_name(self):
        assert facebook_key("https://www.facebook.com/ErezBakery/") == "erezbakery"
        assert facebook_key("facebook.com/pages/Erez/123") == "erez"


class TestRule:
    def test_two_businesses_on_one_platform_are_two(self):
        a = identity_of(website="https://mypips.app/sandraperot")
        b = identity_of(website="https://mypips.app/meshekbashan")
        assert identity_reasons(a, b) == []

    def test_one_business_twice_on_the_platform_still_matches(self):
        a = identity_of(website="https://mypips.app/sandraperot")
        b = identity_of(website="mypips.app/SandraPerot/")
        assert identity_reasons(a, b) == [WEBSITE]

    def test_one_facebook_group_does_not_pair_two_businesses(self):
        g = "https://www.facebook.com/groups/2558020970895080"
        assert identity_reasons(identity_of(facebook=g), identity_of(facebook=g)) == []


class TestSharedByMany:
    """A link three businesses share is a platform nobody listed, not an identity."""

    def test_a_host_three_businesses_share_pairs_none_of_them(self, db):
        for n in ("א", "ב", "ג"):
            _biz(db, n, website=f"https://orders-hub.co.il/{n}")
        assert scan.find_pairs(db) == []

    def test_two_businesses_on_one_own_domain_still_pair(self, db):
        _biz(db, "Farmerim", website="https://farmerim.com/shop")
        _biz(db, "פרמרים", website="farmerim.com")
        assert [p.reasons for p in scan.find_pairs(db)] == [[WEBSITE]]

    def test_a_facebook_page_three_businesses_link_pairs_none_of_them(self, db):
        for n in ("א", "ב", "ג"):
            _biz(db, n, facebook="https://facebook.com/farmersmarketisrael")
        assert scan.find_pairs(db) == []

    def test_a_shared_link_does_not_hide_a_shared_phone(self, db):
        for n in ("א", "ב", "ג"):
            _biz(db, n, website="https://orders-hub.co.il/x")
        _biz(db, "ד", website="https://orders-hub.co.il/x", phone="0525551234")
        _biz(db, "ה", phone="052-555-1234")
        assert [p.reasons for p in scan.find_pairs(db)] == [[PHONE]]

    def test_the_signup_check_ignores_the_shared_link_too(self, db):
        for n in ("א", "ב", "ג"):
            _biz(db, n, website="https://orders-hub.co.il/x")
        cand = identity_of(website="orders-hub.co.il")
        assert identity_matches(db, cand) == []

    def test_the_facebook_reason_still_exists_for_a_real_pair(self, db):
        _biz(db, "א", facebook="https://facebook.com/ErezBakery")
        _biz(db, "ב", facebook="fb.com/erezbakery/")
        assert [p.reasons for p in scan.find_pairs(db)] == [[FACEBOOK]]
