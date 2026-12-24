"""MEH-4368 — «סגנון מטבח», chunk A (API).

A business declares up to three styles from the closed list in
app/cuisine_styles.py (producers.cuisine_styles); ?cuisine= keeps the
businesses that declared ANY of the asked styles (OR within the axis).
"""

import pytest
from sqlalchemy.exc import IntegrityError

from app.cuisine_styles import CUISINE_STYLES, MAX_CUISINE_STYLES
from app.services.search_service import build_search_document
from tests.conftest import make_producer


def _styled(db, name, styles):
    p = make_producer(db, name=name, city="חיפה")
    p.cuisine_styles = styles
    db.commit()
    return p


def _get(client, *styles, **params):
    query = [("cuisine", s) for s in styles] + list(params.items())
    return client.get("/producers", params=query)


def _names(client, *styles, **params):
    r = _get(client, *styles, **params)
    assert r.status_code == 200, r.text
    return sorted(p["name"] for p in r.json())


class TestRegistry:
    def test_the_eight_approved_codes_in_order(self):
        assert CUISINE_STYLES == (
            "mizrahi",
            "mediterranean",
            "israeli_modern",
            "yemenite",
            "ashkenazi",
            "asian",
            "italian",
            "world",
        )
        assert MAX_CUISINE_STYLES == 3


class TestFilter:
    def test_no_style_asked_leaves_the_listing_alone(self, client, db):
        _styled(db, "מזרחי", ["mizrahi"])
        _styled(db, "בלי", [])
        assert _names(client) == ["בלי", "מזרחי"]

    def test_one_style_keeps_only_its_businesses(self, client, db):
        _styled(db, "מזרחי", ["mizrahi", "yemenite"])
        _styled(db, "איטלקי", ["italian"])
        _styled(db, "בלי", [])
        assert _names(client, "mizrahi") == ["מזרחי"]
        # The count query carries the same condition (X-Total-Count).
        assert _get(client, "mizrahi").headers["X-Total-Count"] == "1"

    def test_several_styles_are_or_within_the_axis(self, client, db):
        _styled(db, "מזרחי", ["mizrahi"])
        _styled(db, "אסייתי", ["asian", "world"])
        _styled(db, "איטלקי", ["italian"])
        assert _names(client, "mizrahi", "asian") == ["אסייתי", "מזרחי"]
        assert _get(client, "mizrahi", "asian").headers["X-Total-Count"] == "2"

    def test_a_business_with_two_asked_styles_appears_once(self, client, db):
        _styled(db, "שניים", ["mizrahi", "yemenite"])
        assert _names(client, "mizrahi", "yemenite") == ["שניים"]

    def test_and_with_other_filters(self, client, db):
        _styled(db, "מזרחי חיפה", ["mizrahi"])
        p = _styled(db, "מזרחי תל אביב", ["mizrahi"])
        p.city = "תל אביב"
        db.commit()
        assert _names(client, "mizrahi", city="חיפה") == ["מזרחי חיפה"]

    def test_no_match_is_an_empty_list(self, client, db):
        _styled(db, "מזרחי", ["mizrahi"])
        assert _names(client, "italian") == []

    def test_an_unknown_style_is_refused(self, client, db):
        assert _get(client, "homestyle").status_code == 422


class TestOutput:
    def test_every_listing_row_carries_the_styles(self, client, db):
        _styled(db, "מזרחי", ["mizrahi", "world"])
        _styled(db, "בלי", [])
        rows = {p["name"]: p["cuisine_styles"] for p in _get(client).json()}
        assert rows == {"מזרחי": ["mizrahi", "world"], "בלי": []}

    def test_the_detail_page_carries_them(self, client, db):
        p = _styled(db, "מזרחי", ["yemenite"])
        r = client.get(f"/producers/{p.id}")
        assert r.status_code == 200, r.text
        assert r.json()["cuisine_styles"] == ["yemenite"]

    def test_the_search_document_carries_them(self, db):
        p = _styled(db, "מזרחי", ["asian"])
        assert build_search_document(p)["cuisine_styles"] == ["asian"]


class TestColumn:
    def test_a_new_business_starts_with_none(self, db):
        assert make_producer(db, name="חדש", city="חיפה").cuisine_styles == []

    def test_the_database_refuses_a_fourth_style(self, db):
        p = make_producer(db, name="ארבעה", city="חיפה")
        p.cuisine_styles = ["mizrahi", "asian", "italian", "world"]
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


class TestRouteBound:
    def test_more_values_than_the_list_has_is_refused(self, client, db):
        # Query(max_length=len(CUISINE_STYLES)): nine values, one a repeat.
        nine = list(CUISINE_STYLES) + ["mizrahi"]
        assert _get(client, *nine).status_code == 422
        assert _get(client, *CUISINE_STYLES).status_code == 200


class TestMerges:
    """A page merge never loses a business's styles (MEH-3865 draft twin,
    MEH-3885 owned pages): a list fills an empty one, an empty one wipes
    nothing."""

    @staticmethod
    def _pair(db, kept, other):
        a = make_producer(db, name="נשאר", city="חיפה")
        b = make_producer(db, name="אחר", city="חיפה")
        a.cuisine_styles, b.cuisine_styles = kept, other
        return a, b

    def test_draft_merge_her_empty_list_keeps_the_drafts(self, db):
        from app.services.draft_merge_policy import copy_fields

        draft, hers = self._pair(db, ["asian"], [])
        copy_fields(draft, hers, her_delivery=False, her_pickup=False, stands=False)
        assert draft.cuisine_styles == ["asian"]

    def test_draft_merge_her_list_wins(self, db):
        from app.services.draft_merge_policy import copy_fields

        draft, hers = self._pair(db, ["asian"], ["italian"])
        copy_fields(draft, hers, her_delivery=False, her_pickup=False, stands=False)
        assert draft.cuisine_styles == ["italian"]

    def test_owned_merge_fills_an_empty_list(self, db):
        from app.services.owned_merge_policy import copy_owned_fields

        keep, other = self._pair(db, [], ["yemenite"])
        copy_owned_fields(keep, other, delivery=False, pickup=False, stands=False)
        assert keep.cuisine_styles == ["yemenite"]

    def test_owned_merge_never_overwrites(self, db):
        from app.services.owned_merge_policy import copy_owned_fields

        keep, other = self._pair(db, ["mizrahi"], ["yemenite"])
        copy_owned_fields(keep, other, delivery=False, pickup=False, stands=False)
        assert keep.cuisine_styles == ["mizrahi"]


def _owner(db):
    import uuid

    from tests.conftest import make_user

    producer = make_producer(db, name="המטבח של רונית", city="חיפה")
    user = make_user(db, role="producer", email=f"c{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return producer, user


class TestOwnerWrite:
    """Chunk B: PUT /producers/me takes cuisine_styles (CategoriesCard)."""

    @staticmethod
    def _put(client, user, body):
        from tests.conftest import auth_header

        return client.put("/producers/me", json=body, headers=auth_header(user))

    def test_set_change_and_clear(self, client, db):
        producer, user = _owner(db)
        r = self._put(client, user, {"cuisine_styles": ["mizrahi", "yemenite"]})
        assert r.status_code == 200, r.text
        assert r.json()["cuisine_styles"] == ["mizrahi", "yemenite"]
        db.refresh(producer)
        assert producer.cuisine_styles == ["mizrahi", "yemenite"]
        assert self._put(client, user, {"cuisine_styles": ["asian"]}).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == ["asian"]
        assert self._put(client, user, {"cuisine_styles": []}).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == []

    def test_null_clears(self, client, db):
        producer, user = _owner(db)
        self._put(client, user, {"cuisine_styles": ["italian"]})
        assert self._put(client, user, {"cuisine_styles": None}).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == []

    def test_a_repeat_counts_once(self, client, db):
        producer, user = _owner(db)
        body = {"cuisine_styles": ["asian", "asian", "world", "italian"]}
        assert self._put(client, user, body).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == ["asian", "world", "italian"]

    def test_a_fourth_style_is_refused(self, client, db):
        producer, user = _owner(db)
        body = {"cuisine_styles": ["asian", "world", "italian", "mizrahi"]}
        assert self._put(client, user, body).status_code == 422
        db.refresh(producer)
        assert producer.cuisine_styles == []

    def test_an_unknown_style_is_refused(self, client, db):
        _producer, user = _owner(db)
        assert self._put(client, user, {"cuisine_styles": ["homestyle"]}).status_code == 422

    def test_another_field_leaves_it_alone(self, client, db):
        producer, user = _owner(db)
        self._put(client, user, {"cuisine_styles": ["mediterranean"]})
        self._put(client, user, {"short_description": "סלטים ותבשילים לשישי"})
        db.refresh(producer)
        assert producer.cuisine_styles == ["mediterranean"]

    def test_a_list_inside_the_list_is_a_422_not_a_500(self, client, db):
        # Fable review: dict.fromkeys raised TypeError on an unhashable item.
        _producer, user = _owner(db)
        assert self._put(client, user, {"cuisine_styles": [["asian"]]}).status_code == 422
        assert self._put(client, user, {"cuisine_styles": [{}]}).status_code == 422


class TestStylesGoWithTheirCategories:
    """Fable review: the picker shows only for «מוצרים מוכנים», so a business
    that leaves that category loses its styles (no hidden ?cuisine= match)."""

    @staticmethod
    def _setup(db):
        from tests.conftest import make_category

        prepared = make_category(db, name="מוצרים מוכנים", requires_license=False)
        honey = make_category(db, name="דבש", requires_license=False)
        assert prepared.slug == "prepared", prepared.slug  # the control: the slug the code keys on
        producer, user = _owner(db)
        return prepared, honey, producer, user

    def test_dropping_prepared_clears_the_styles(self, client, db):
        prepared, honey, producer, user = self._setup(db)
        put = TestOwnerWrite._put
        assert put(client, user, {"category_ids": [prepared.id], "cuisine_styles": ["asian"]}).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == ["asian"]
        assert put(client, user, {"category_ids": [honey.id]}).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == []

    def test_keeping_prepared_keeps_the_styles(self, client, db):
        prepared, honey, producer, user = self._setup(db)
        put = TestOwnerWrite._put
        put(client, user, {"category_ids": [prepared.id], "cuisine_styles": ["italian", "world"]})
        assert put(client, user, {"category_ids": [honey.id, prepared.id]}).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == ["italian", "world"]

    def test_moving_to_cooked_to_order_keeps_the_styles(self, client, db):
        # 23/12/2026: a private chef is asked for a style too (MEH-4423).
        from tests.conftest import make_category

        prepared, _honey, producer, user = self._setup(db)
        cooked = make_category(db, name="בישול לפי הזמנה", requires_license=False)
        cooked.slug = "cooked-to-order"
        db.commit()
        put = TestOwnerWrite._put
        put(client, user, {"category_ids": [prepared.id], "cuisine_styles": ["asian"]})
        assert put(client, user, {"category_ids": [cooked.id]}).status_code == 200
        db.refresh(producer)
        assert producer.cuisine_styles == ["asian"]


def test_the_categories_asked_for_a_style_are_real():
    from app.cuisine_styles import CUISINE_CATEGORY_SLUGS
    from app.services.category_slug import CATEGORY_GROUPS

    assert CUISINE_CATEGORY_SLUGS == ("prepared", "cooked-to-order")
    assert set(CUISINE_CATEGORY_SLUGS) <= set(CATEGORY_GROUPS)
