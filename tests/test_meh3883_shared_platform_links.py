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
        # a delivery app says nothing about which business (31/12/2026)
        assert website_key("https://www.10bis.co.il/next/x") is None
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


class TestUnlistedPlatform:
    """A host three businesses use under three different paths is a platform
    nobody listed; on it each business is its path (rule-5a review: a shared
    count alone would hide three duplicate pages of one business)."""

    def _three(self, db):
        for n in ("aleph", "bet", "gimel"):
            _biz(db, n, website=f"https://orders-hub.co.il/{n}")

    def test_three_businesses_on_three_paths_pair_none(self, db):
        self._three(db)
        assert scan.find_pairs(db) == []

    def test_one_business_twice_on_that_platform_still_pairs(self, db):
        self._three(db)
        _biz(db, "aleph-2", website="orders-hub.co.il/Aleph/")
        assert [p.reasons for p in scan.find_pairs(db)] == [[WEBSITE]]

    def test_three_pages_of_one_own_domain_all_pair(self, db):
        _biz(db, "Farmerim", website="https://farmerim.com/shop")
        _biz(db, "פרמרים", website="farmerim.com")
        _biz(db, "Farmerim 2", website="https://www.farmerim.com")
        assert [p.reasons for p in scan.find_pairs(db)] == [[WEBSITE]] * 3

    def test_two_own_domain_pages_still_pair(self, db):
        _biz(db, "Farmerim", website="https://farmerim.com/shop")
        _biz(db, "פרמרים", website="farmerim.com")
        assert [p.reasons for p in scan.find_pairs(db)] == [[WEBSITE]]

    def test_a_new_business_counts_toward_the_platform(self, db):
        # Two exist; the third path is the candidate's. The create-time answer
        # must equal the nightly answer after the save.
        _biz(db, "aleph", website="https://orders-hub.co.il/aleph")
        _biz(db, "bet", website="https://orders-hub.co.il/bet")
        assert identity_matches(db, identity_of(website="orders-hub.co.il/gimel")) == []
        _biz(db, "gimel", website="orders-hub.co.il/gimel")
        assert scan.find_pairs(db) == []

    def test_the_signup_check_matches_only_the_same_path(self, db):
        self._three(db)
        assert identity_matches(db, identity_of(website="orders-hub.co.il/dalet")) == []
        [m] = identity_matches(db, identity_of(website="orders-hub.co.il/bet"))
        assert m.name == "bet" and m.reasons == [WEBSITE]

    def test_test_businesses_do_not_make_a_platform_for_real_ones(self, db):
        for n in ("aleph", "bet"):
            b = _biz(db, f"test-{n}", website=f"https://orders-hub.co.il/{n}")
            b.is_test = True
        db.commit()
        _biz(db, "real-x", website="https://orders-hub.co.il/x")
        _biz(db, "real-y", website="https://orders-hub.co.il/y")
        # Real world: two paths only → not a platform → host still pairs.
        assert [p.reasons for p in scan.find_pairs(db)] == [[WEBSITE]]

    def test_a_platform_does_not_hide_a_shared_phone(self, db):
        self._three(db)
        _biz(db, "dalet", website="https://orders-hub.co.il/dalet", phone="0525551234")
        _biz(db, "he", phone="052-555-1234")
        assert [p.reasons for p in scan.find_pairs(db)] == [[PHONE]]

    def test_the_facebook_reason_still_exists_for_a_real_pair(self, db):
        _biz(db, "א", facebook="https://facebook.com/ErezBakery")
        _biz(db, "ב", facebook="fb.com/erezbakery/")
        assert [p.reasons for p in scan.find_pairs(db)] == [[FACEBOOK]]


class TestAdminCreate:
    """POST /admin/producers answers 409 on a match; a platform neighbour is none."""

    def _post(self, client, db, **body):
        from conftest import auth_header, make_user

        payload = {
            "name": "עסק חדש לבדיקה",
            "city": "תל אביב",
            "description": "תיאור קצר של העסק החדש",
            "as_draft": True,
            **body,
        }
        admin = auth_header(make_user(db, role="admin"))
        return client.post("/admin/producers", json=payload, headers=admin)

    def test_another_mypips_business_is_created(self, client, db):
        _biz(db, "סנדרה", website="https://mypips.app/sandraperot")
        r = self._post(client, db, website="https://mypips.app/meshekbashan")
        assert r.status_code == 201, r.text

    def test_the_same_mypips_business_is_stopped(self, client, db):
        _biz(db, "סנדרה", website="https://mypips.app/sandraperot")
        r = self._post(client, db, website="https://mypips.app/SandraPerot/")
        assert r.status_code == 409, r.text
