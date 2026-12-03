"""The suggested Latin page address reads like the name (03/12/2026).

A letter-by-letter map gave "mshk-dbir-kpr-ntr" for «משק דביר כפר נטר» in the
approval dialog. Each case below is a real input and the address an admin
would type by hand; the old map fails every one of them.
"""

import pytest

from app.slug_utils import is_latin_slug, latin_city_suffix, latin_slug


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        # place phrase + common words + letter rules, the case from the dialog
        ("משק דביר כפר נטר", "meshek-dvir-kfar-netter"),
        # the article ה in front of a known word
        ("חוות הדגן", "havat-hadagan"),
        # a word with no written vowel gets one
        ("גלם", "gelem"),
        # a word in the list wins over a one-word place of the same spelling
        ("נווה", "neve"),
        # a multi-word place name, official spelling
        ("שוק תל אביב יפו", "shuk-tel-aviv-yafo"),
        # a geresh marks a borrowed sound
        ("ג׳ינג׳ר", "jinjer"),
        # Latin passes through unchanged
        ("Café Noir ☕", "cafe-noir"),
    ],
)
def test_suggestion_reads_like_the_name(name, expected):
    slug = latin_slug(name)
    assert slug == expected
    assert is_latin_slug(slug)


def test_city_suffix_uses_the_official_place_name():
    assert latin_city_suffix("כפר נטר") == "kfar-netter"
    assert latin_city_suffix("תל אביב - יפו") == "tel-aviv-yafo"


def test_instagram_handle_still_wins():
    assert latin_slug("משק דביר", instagram="@dvir.farm") == "dvir-farm"
