"""MEH-1665 — a misspelt search word is corrected to a catalog word.

Only for a search that found nothing, and only in the hero dropdown, which
already shows «מציגים תוצאות עבור …» for its fallbacks (MEH-3415, MEH-4095).
Unit cases pin the distance rule; database cases run the real pg_trgm
shortlist (the extension comes from Base.metadata's before_create hook here,
from revision b7d3e9a1c5f2 on a deployed database).
"""

import uuid

from sqlalchemy import text

from app.models.models import Product
from app.services.spelling import best_split, best_word, correct_query, edit_distance
from conftest import make_category, make_producer


def _product(db, producer, name, *, draft=False):
    db.add(
        Product(
            id=uuid.uuid4(),
            producer_id=producer.id,
            name=name,
            description="",
            is_draft=draft,
        )
    )
    db.commit()


class TestEditDistance:
    def test_each_kind_of_typo_costs_one(self):
        assert edit_distance("גבינע", "גבינה") == 1  # neighbour key
        assert edit_distance("עזים", "עיזים") == 1  # a dropped י
        assert edit_distance("שוקולאד", "שוקולד") == 1  # an added letter
        assert edit_distance("גביהנ", "גבינה") == 1  # two letters swapped

    def test_unrelated_words_are_far(self):
        assert edit_distance("דבש", "גבינה") == 4


class TestBestWord:
    def test_picks_the_word_inside_a_name(self):
        assert best_word("גבינע", ["גבינה צפתית", "דבש"]) == "גבינה"

    def test_two_typos_only_from_eight_letters(self):
        # 9 letters, two away: accepted
        assert edit_distance("אורגנאאים", "אורגניים") == 2
        assert best_word("אורגנאאים", ["ירקות אורגניים"]) == "אורגניים"
        # 7 letters, two away: refused
        assert edit_distance("שוקולאת", "שוקולד") == 2
        assert best_word("שוקולאת", ["שוקולד מריר"]) is None

    def test_tie_goes_to_the_more_common_word(self):
        # «אגוס» is one step from both; «אגוז» appears in two names
        names = ["אגס", "אגוז מלך", "אגוז פקאן"]
        assert best_word("אגוס", names) == "אגוז"

    def test_a_short_word_with_an_unlikely_letter_is_another_word(self):
        # MEH-4821: a real word that is not in the catalog was rewritten to
        # whatever was one letter away, and showed a business for it.
        assert edit_distance("קסדה", "קאדה") == 1
        assert best_word("קסדה", ["קאדה"]) is None
        assert best_word("תפוז", ["תפוח עץ"]) is None

    def test_a_short_slip_is_still_corrected(self):
        assert best_word("חלוע", ["חלוה ביתית"]) == "חלוה"  # sound alike
        assert best_word("תמרין", ["תמרים"]) == "תמרים"  # ן next to ם
        assert best_word("גבנה", ["גבינה"]) == "גבינה"  # a dropped letter
        assert best_word("גבניה", ["גבינה"]) == "גבינה"  # two swapped

    def test_the_letter_rule_stops_at_six_letters(self):
        # A long word one letter away is rarely a different word.
        assert best_word("שוקולג", ["שוקולד מריר"]) == "שוקולד"

    def test_nothing_close_is_none(self):
        assert best_word("פלאפל", ["גבינה", "דבש"]) is None


class TestBestSplit:
    """MEH-4562: two words typed without the space between them."""

    def test_two_words_that_stand_together_in_a_name(self):
        assert best_split("שמןזית", ["שמן זית כתית מעולה"]) == "שמן זית"

    def test_regular_letter_before_the_cut_reads_as_final(self):
        assert best_split("שמנזית", ["שמן זית כתית"]) == "שמן זית"

    def test_words_from_different_names_are_not_joined(self):
        # both halves are catalog words, but never next to each other
        assert best_split("דבשזית", ["דבש פרחי בר", "שמן זית"]) is None

    def test_three_words(self):
        assert best_split("שמןזיתכתית", ["שמן זית כתית מעולה"]) == "שמן זית כתית"

    def test_regular_last_letter_on_the_right(self):
        assert best_split("שמןזיתימ", ["שמן זיתים"]) == "שמן זיתים"

    def test_prefix_letter_is_dropped(self):
        assert best_split("בשמןזית", ["שמן זית כתית"]) == "שמן זית"

    def test_after_a_dropped_letter_short_words_do_not_count(self):
        # «שמלחים» would be ש + «מלח ים»; a 2-letter word is too weak a guess
        assert best_split("שמלחים", ["מלח ים"]) is None

    def test_a_letter_that_is_not_a_prefix_stays(self):
        assert best_split("דשמןזית", ["שמן זית"]) is None

    def test_a_split_as_typed_wins_over_dropping_a_letter(self):
        # «הדבש» is a real first word here; the ה is not a prefix to drop
        assert best_split("הדבשהזה", ["הדבש הזה", "דבש הזה"]) == "הדבש הזה"

    def test_a_word_that_is_not_two_words_stays(self):
        assert best_split("גבינע", ["גבינה צפתית"]) is None


class TestCorrectQuery:
    def test_typo_is_corrected_to_a_product_word(self, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        assert correct_query(db, "גבינע") == "גבינה"

    def test_missing_yod_finds_the_full_spelling(self, db):
        p = make_producer(db, name="משק אלון", city="חיפה")
        _product(db, p, "גבינת עיזים")
        assert correct_query(db, "עזים") == "עיזים"

    def test_business_and_category_names_count(self, db):
        cat = make_category(db, name="מאפים")
        make_producer(db, name="מאפיית השכונה", city="חיפה", category=cat)
        assert correct_query(db, "מאפייח") == "מאפיית"
        assert correct_query(db, "מאפום") == "מאפים"

    def test_only_the_misspelt_word_changes(self, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        assert correct_query(db, "גבינע צפתית") == "גבינה צפתית"

    def test_a_word_that_matches_is_left_alone(self, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        _product(db, p, "גבינת עיזים")
        assert correct_query(db, "גבינה") is None

    def test_short_words_are_not_corrected(self, db):
        p = make_producer(db, name="משק אלון", city="חיפה")
        _product(db, p, "חלב עיזים")
        assert correct_query(db, "חלה") is None

    def test_hidden_rows_teach_no_words(self, db):
        live = make_producer(db, name="משק אלון", city="חיפה")
        _product(db, live, "דבש", draft=False)
        _product(db, live, "קונפיטורה", draft=True)
        pending = make_producer(db, name="אוכמניות הגליל", city="צפת", status="pending")
        _product(db, pending, "אוכמניות")
        assert correct_query(db, "קונפיטורע") is None
        assert correct_query(db, "אוכמנית") is None

    def test_the_threshold_is_put_back(self, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        before = db.execute(
            text("select current_setting('pg_trgm.word_similarity_threshold')")
        ).scalar_one()
        correct_query(db, "גבינע")
        after = db.execute(
            text("select current_setting('pg_trgm.word_similarity_threshold')")
        ).scalar_one()
        assert after == before

    def test_split_wins_over_a_two_edit_fix(self, db):
        # «תהקמומיל» is also «קמומיל» two deletions away; the split needs none
        p = make_producer(db, name="בית התה", city="חיפה")
        _product(db, p, "תה קמומיל")
        assert correct_query(db, "תהקמומיל") == "תה קמומיל"

    def test_split_inside_a_longer_query(self, db):
        p = make_producer(db, name="בית הבד", city="חיפה")
        _product(db, p, "שמן זית כתית")
        assert correct_query(db, "שמןזית חיפה") == "שמן זית חיפה"

    def test_prefixed_joined_word(self, db):
        p = make_producer(db, name="בית הבד", city="חיפה")
        _product(db, p, "שמן זית כתית מעולה")
        assert correct_query(db, "בשמןזית") == "שמן זית"

    def test_missing_space_is_put_back(self, db):
        # MEH-4562: «שמןזית» on production found 4 of 9 olive-oil businesses
        p = make_producer(db, name="בית הבד", city="חיפה")
        _product(db, p, "שמן זית כתית מעולה")
        assert correct_query(db, "שמןזית") == "שמן זית"


class TestWhatIsCorrected:
    def test_a_filler_word_is_never_corrected(self, db):
        # «קרוב» is a filler word; «כרוב» is one key away
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        _product(db, p, "כרוב כבוש")
        assert correct_query(db, "גבינע קרוב") == "גבינה קרוב"

    def test_a_city_is_never_corrected(self, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        _product(db, p, "חיפוש מטמון")  # «חיפוש» is one step from «חיפה»
        assert correct_query(db, "גבינע חיפה") == "גבינה חיפה"

    def test_a_long_query_comes_back_whole(self, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        assert correct_query(db, "גבינע צפתית א ב ג ד") == "גבינה צפתית א ב ג ד"

    def test_the_closest_names_are_read_first(self, db):
        # 60 names close to «גבינע» and one exact neighbour: an unordered
        # LIMIT could miss «גבינה».
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        for i in range(60):
            _product(db, p, f"גבינות {i}")
        _product(db, p, "גבינה")
        assert correct_query(db, "גבינע") == "גבינה"

    def test_a_category_of_no_live_business_teaches_no_word(self, db):
        cat = make_category(db, name="קונפיטורות")
        make_producer(db, name="משק סגור", city="צפת", status="pending", category=cat)
        make_producer(db, name="משק אלון", city="חיפה")
        assert correct_query(db, "קונפיטורוט") is None

    def test_a_failing_query_raises_its_own_error(self, db, monkeypatch):
        import pytest
        from sqlalchemy.exc import ProgrammingError

        from app.services import spelling

        def broken(session, token):
            session.execute(text("select no_such_column from products"))

        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        monkeypatch.setattr(spelling, "_candidate_names", broken)
        with pytest.raises(ProgrammingError, match="no_such_column"):
            correct_query(db, "גבינע")


class TestDropdown:
    def test_misspelt_query_shows_the_corrected_results(self, client, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        body = client.get("/search", params={"q": "גבינע"}).json()
        assert body["corrected_query"] == "גבינה"
        assert [x["name"] for x in body["products"]] == ["גבינה צפתית"]

    def test_exact_query_is_not_rewritten(self, client, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        body = client.get("/search", params={"q": "גבינה"}).json()
        assert body["corrected_query"] is None
        assert [x["name"] for x in body["products"]] == ["גבינה צפתית"]

    def test_as_typed_skips_the_correction(self, client, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        body = client.get("/search", params={"q": "גבינע", "as_typed": "true"}).json()
        assert body["corrected_query"] is None
        assert body["products"] == []

    def test_correction_comes_before_dropping_words(self, client, db):
        # «עיזים גבינע»: dropping the last word would answer «עיזים» (the
        # soap shop); correcting first answers the cheese.
        p = make_producer(db, name="משק אלון", city="חיפה")
        _product(db, p, "גבינת עיזים")
        soap = make_producer(db, name="סבוני הגליל", city="צפת")
        _product(db, soap, "סבון חלב עיזים")
        body = client.get("/search", params={"q": "עיזים גבינע"}).json()
        assert body["corrected_query"] == "עיזים גבינת"
        assert [x["name"] for x in body["products"]] == ["גבינת עיזים"]

    def test_words_are_dropped_from_the_corrected_query(self, client, db):
        p = make_producer(db, name="מחלבת הגבעה", city="צפת")
        _product(db, p, "גבינה צפתית")
        body = client.get("/search", params={"q": "גבינע צפתית אורגנית"}).json()
        assert body["corrected_query"] == "גבינה צפתית"
        assert [x["name"] for x in body["products"]] == ["גבינה צפתית"]
