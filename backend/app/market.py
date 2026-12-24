"""
Module:   market
Purpose:  The one place that says which country (market) this deployment
          serves, and that country's settings: clock, currency, phone
          prefix, the country a place search is limited to, locale.
Touches:  Nothing — constants and a frozen dataclass, no I/O, no app imports
          (app/config.py imports this module, so it must not import config).
Does NOT: guess a visitor's country. The market is the businesses' country,
          set per deployment (Shopify Markets / Airbnb per-market config
          pattern). A second country is a second deployment with its own DB
          and domain, on the same code, with MARKET_CODE changed here.
Related:  frontend/lib/site-region.js (the frontend twin, same codes and
          values; held equal by tests/test_meh4444_market.py),
          app/utils/clock.py (ISRAEL_TZ reads it through
          config.BUSINESS_HOURS_TIMEZONE),
          scripts/checks/market-hardcode-guard.sh (blocks a new literal).
History:  MEH-4444 (creation, 08/12/2026), parent MEH-4443.

A code constant on purpose, not an env var: a new env var waits for Sapir's
approval (workflow regression rule 8). site-region.js made the same choice.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Market:
    """Settings of one country the site can serve."""

    code: str  # ISO 3166-1 alpha-2
    time_zone: str  # IANA zone
    currency: str  # ISO 4217; money is stored in its minor unit (agorot)
    currency_symbol: str
    phone_country_code: str  # E.164 country calling code, digits only
    geocode_country: str  # ISO 3166-1 alpha-2, lower case (Nominatim countrycodes)
    locale: str  # BCP 47, for number/date formatting
    # The days nobody works, Sunday = 0 … Saturday = 6 (JS getDay numbering,
    # the same numbers as site-region.js). Python's date.weekday() is
    # Monday = 0, so a reader of weekday() uses (d - 1) % 7.
    weekend_days: frozenset[int]
    map_center: tuple[float, float]  # where /map opens before it knows a marker
    map_zoom: int
    map_home_center: tuple[float, float]  # the home page's mini map
    site_domain: str  # production host, no scheme
    # Meta's language code of the WhatsApp templates this market sends. One
    # template name carries one approved translation per language (Meta's
    # model); the bodies live in whatsapp_template_bodies.META_BODIES_BY_LANGUAGE.
    whatsapp_language: str


MARKETS: dict[str, Market] = {
    "IL": Market(
        code="IL",
        time_zone="Asia/Jerusalem",
        currency="ILS",
        currency_symbol="₪",
        phone_country_code="972",
        geocode_country="il",
        locale="he-IL",
        weekend_days=frozenset({5, 6}),  # Friday, Saturday
        map_center=(32.28, 35.02),
        map_zoom=8,
        map_home_center=(32.0853, 34.7818),
        site_domain="mehamakor.co.il",
        whatsapp_language="he",
    ),
}

MARKET_CODE = "IL"

MARKET: Market = MARKETS[MARKET_CODE]
