"""MEH-4444 — one market settings table (backend/app/market.py).

Behaviour: every Israel-clock constant the jobs and helpers use, and the
currency the AI connector reports, come from MARKET. Changing MARKET changes
them; that is the whole point of the table (Shopify Markets / Airbnb
per-market config pattern).

Plus one source-text check, for the one thing nothing here can run: the
frontend twin (frontend/lib/site-region.js) holds the same values. The pytest
job has no JS runtime, so it reads the file as text — a config shape, which
testing.md «A test runs the code» allows.
"""

from __future__ import annotations

import dataclasses
import re
from pathlib import Path
from types import SimpleNamespace

from app import config
from app.market import MARKET, MARKETS
from app.services import job_heartbeat, mcp_directory
from app.services import holiday_campaigns_job, product_order_repeat_job
from app.services import image_mirror, cloudinary_usage_alert, weekly_owner_summary
from app.services import people_count_alert
from app.utils import clock

SITE_REGION = Path(__file__).resolve().parents[1] / "frontend/lib/site-region.js"


def test_every_market_clock_constant_is_the_market_zone() -> None:
    zones = {
        "config.BUSINESS_HOURS_TIMEZONE": config.BUSINESS_HOURS_TIMEZONE,
        "clock.ISRAEL_TZ": clock.ISRAEL_TZ.key,
        "holiday CAMPAIGN_TZ": holiday_campaigns_job.CAMPAIGN_TZ,
        "repeat REPEAT_TZ": product_order_repeat_job.REPEAT_TZ,
        "image SWEEP_TZ": image_mirror.SWEEP_TZ,
        "cloudinary ALERT_TZ": cloudinary_usage_alert.ALERT_TZ,
        "people COUNT_TZ": people_count_alert.COUNT_TZ,
        "weekly FIRE_TZ": weekly_owner_summary.FIRE_TZ.key,
        "heartbeat ADMIN_PENDING": job_heartbeat.ADMIN_PENDING_REMINDER_TZ,
        "heartbeat WEEKLY": job_heartbeat.WEEKLY_OWNER_SUMMARY_TZ,
        "heartbeat REGISTRATION": job_heartbeat.REGISTRATION_REMINDER_TZ,
        "heartbeat GROUP_BUY": job_heartbeat.GROUP_BUY_PICKUP_REMINDER_TZ,
        "heartbeat RESCUE": job_heartbeat.RESCUE_REMINDER_TZ,
        "heartbeat RESCUE_SCHEDULE": job_heartbeat.RESCUE_SCHEDULE_TZ,
    }
    wrong = {k: v for k, v in zones.items() if v != MARKET.time_zone}
    assert wrong == {}, f"not the market zone {MARKET.time_zone}: {wrong}"
    # The values did not move: the market today is Israel.
    assert MARKET.time_zone == "Asia/Jerusalem"


def _product(price_min: float) -> SimpleNamespace:
    return SimpleNamespace(
        name="לחם",
        description="",
        price_min=price_min,
        price_max=None,
        price_unit="unit",
        allergens=None,
        sold_out=False,
        # The product facts the summary adds since MEH-4458 (product_extra).
        no_allergens=False,
        may_contain=None,
        gluten_detail=None,
        nuts_detail=None,
        ingredients=None,
        storage_info=None,
        lead_days=None,
        available_from=None,
        available_until=None,
        min_order_qty=None,
        order_qty_step=None,
        available_weekdays=None,
        packaging_stamp=None,
        source_producer=None,
        variants=[],
    )


def test_connector_price_currency_follows_the_market(monkeypatch) -> None:
    assert mcp_directory._product_summary(_product(12))["price"]["currency"] == "ILS"
    other = dataclasses.replace(MARKET, currency="USD")
    monkeypatch.setattr(mcp_directory, "MARKET", other)
    assert mcp_directory._product_summary(_product(12))["price"]["currency"] == "USD"


def _js_value(block: str, key: str) -> str:
    m = re.search(rf'{key}:\s*"([^"]*)"', block)
    assert m, f"site-region.js: no {key}"
    return m.group(1)


def test_frontend_region_table_matches_backend() -> None:
    text = SITE_REGION.read_text(encoding="utf-8")
    site = re.search(r'SITE_REGION\s*=\s*"([A-Z]{2})"', text)
    assert site and site.group(1) == MARKET.code
    for code, m in MARKETS.items():
        # The region block ends at its own closing line («  },»): a nested
        # object (map) has a «}» of its own inside it.
        block = re.search(rf"\b{code}:\s*\{{(.*?)\n  \}},", text, re.S)
        assert block, f"site-region.js has no {code} region"
        body = block.group(1)
        assert _js_value(body, "timeZone") == m.time_zone
        assert _js_value(body, "currency") == m.currency
        assert _js_value(body, "currencySymbol") == m.currency_symbol
        assert _js_value(body, "phoneCountryCode") == m.phone_country_code
        assert _js_value(body, "geocodeCountry") == m.geocode_country
        assert _js_value(body, "locale") == m.locale
        assert _js_value(body, "siteDomain") == m.site_domain
        assert _js_numbers(body, "weekend") == sorted(m.weekend_days)
        map_ = re.search(r"map:\s*\{(.*?)\}", body, re.S)
        assert map_, "site-region.js: no map"
        assert _js_numbers(map_.group(1), "center") == list(m.map_center)
        assert _js_numbers(map_.group(1), "homeCenter") == list(m.map_home_center)
        assert re.search(rf"zoom:\s*{m.map_zoom}\b", map_.group(1))


def _js_numbers(block: str, key: str) -> list[float]:
    m = re.search(rf"\b{key}:\s*\[([^\]]*)\]", block)
    assert m, f"site-region.js: no {key}"
    return [float(x) for x in m.group(1).split(",")]


def test_business_days_and_no_send_days_follow_the_market_weekend(monkeypatch) -> None:
    from datetime import date

    from app.services import page_freshness

    # The clock reads the market's own set (bound at import), not a copy.
    assert clock._WEEKEND_INDEXES is MARKET.weekend_days
    # Israel: Friday and Saturday off. Sun 6/12/2026 → Sun 13/12 is 5 business days.
    assert clock.business_days_between(date(2026, 12, 6), date(2026, 12, 13)) == 5
    assert page_freshness.NO_SEND_WEEKDAYS == (4, 5)  # weekday(): Fri, Sat
    # A Saturday–Sunday market counts the Friday Israel takes off.
    monkeypatch.setattr(clock, "_WEEKEND_INDEXES", frozenset({6, 0}))
    assert (
        clock.business_days_between(date(2026, 12, 10), date(2026, 12, 11)) == 1
    )  # Fri counts
    monkeypatch.setattr(clock, "_WEEKEND_INDEXES", MARKET.weekend_days)
    assert (
        clock.business_days_between(date(2026, 12, 10), date(2026, 12, 11)) == 0
    )  # Fri off
    assert sorted(MARKET.weekend_days) == [5, 6]
