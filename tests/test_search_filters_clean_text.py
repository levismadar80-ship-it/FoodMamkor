"""MEH-4467: the text of a search is cleaned once, before any step reads it."""

import pytest

from app.services.search_service import SearchFilters


@pytest.mark.parametrize(
    ("raw", "clean"),
    [("\u200fדבש  גליל ", "דבש גליל"), ("\u200f ", None), (None, None)],
)
def test_the_filters_hold_the_clean_text(raw, clean):
    assert SearchFilters(search_q=raw).search_q == clean
