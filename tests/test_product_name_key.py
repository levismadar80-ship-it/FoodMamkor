"""The duplicate key of a product name: the same punctuation typed another way
is the same product. The browser's copy (lib/menu-batches.js menuNameKey) reads
the same case file."""

import json
from pathlib import Path

import pytest

from app.services.product_import import _name_key

CASES = json.loads(
    (Path(__file__).parent / "fixtures/product_name_key_cases.json").read_text("utf-8")
)


@pytest.mark.parametrize("a, b", CASES["same"])
def test_the_same_product(a, b):
    assert _name_key(a) == _name_key(b)


@pytest.mark.parametrize("a, b", CASES["different"])
def test_two_products(a, b):
    assert _name_key(a) != _name_key(b)
