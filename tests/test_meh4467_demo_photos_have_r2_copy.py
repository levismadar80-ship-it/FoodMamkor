"""The staging demo photos are addresses that have a copy in R2.

An address with no version (`/upload/mehamakor/demo/x`) is never served from
img.mehamakor.co.il, so every CI build that opened a demo business fetched it
from Cloudinary again: 25,000 requests on 23/12/2026, 88% of the monthly quota.
"""

from collections.abc import Iterator
from typing import Any

import pytest
from app.config import settings
from app.services.image_mirror import mirror_path
from scripts import (
    _seed_demo_business_p01,
    seed_delivery_days_demo,
    seed_order_journey_demo,
    seed_persona_demos,
)

MODULES = [
    _seed_demo_business_p01,
    seed_delivery_days_demo,
    seed_order_journey_demo,
    seed_persona_demos,
]


def _photo_urls(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        if value.startswith("https://res.cloudinary.com/"):
            yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _photo_urls(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from _photo_urls(item)


@pytest.mark.parametrize("module", MODULES, ids=lambda m: m.__name__)
def test_every_demo_photo_has_an_r2_address(module, monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "dfzpscjks")
    urls = {
        url
        for name, value in vars(module).items()
        if name.isupper()
        for url in _photo_urls(value)
        # A certificate is not a page photo: it opens through its own proxy.
        if "kashrut-cert" not in url
    }
    assert urls, "no demo photo found; the scan reads nothing"
    assert [url for url in sorted(urls) if mirror_path(url) is None] == []
