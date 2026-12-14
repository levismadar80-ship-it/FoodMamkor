"""MEH-297: the admin MCP tool admin_scan_website (services/mcp_admin_scan.py).

What is held here, by behaviour:
- it returns what the site states, shaped so each part is accepted as-is by
  the draft tool it names (admin_create_draft_business, admin_add_draft_product,
  admin_update_draft_order_settings);
- it saves nothing: no business, no audit row;
- a site that cannot be read comes back as ok=false with the reason;
- a connection with admin:read alone may run it; one without is refused;
- it is listed as read-only and as reaching outside.

No test reaches the network: the scan is replaced by read_html on a page
string (the real reader).
"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from app.models import Producer
from app.models.admin_ops import AdminAuditLog
from app.models.oauth import OAuthGrant
from app.services import mcp_admin_scan
from app.services.mcp_directory import ToolInputError
from app.services.site_scan import SiteScan, read_html
from tests.test_admin_mcp import _call, admin_on  # noqa: F401
from tests import test_admin_mcp_writes as _writes

conn = _writes.conn
_audit_in_test_session = _writes._audit_in_test_session

TOOL = "admin_scan_website"
SITE = "https://example.co.il/"

# Shaped like the live JSON-LD of a Mehamakor business page (14/12/2026):
# prices on the Offer around the Product, one «from» price.
BUSINESS_LD = {
    "@context": "https://schema.org",
    "@type": "Bakery",
    "name": "מאפיית הדגמה",
    "telephone": "054-4939627",
    "email": "hello@example.com",
    "address": {
        "@type": "PostalAddress",
        "streetAddress": "הרצל 5",
        "addressLocality": "רעננה",
    },
    "openingHoursSpecification": [
        {
            "@type": "OpeningHoursSpecification",
            "dayOfWeek": "https://schema.org/Sunday",
            "opens": "08:00",
            "closes": "14:00",
        }
    ],
    "sameAs": ["https://www.instagram.com/demo_bakery/"],
    "hasOfferCatalog": {
        "@type": "OfferCatalog",
        "itemListElement": [
            {
                "@type": "Offer",
                "price": "45",
                "priceCurrency": "ILS",
                "itemOffered": {"@type": "Product", "name": "לחם מחמצת"},
            },
            {
                "@type": "Offer",
                "priceSpecification": {
                    "@type": "PriceSpecification",
                    "minPrice": "250",
                    "priceCurrency": "ILS",
                },
                "itemOffered": {"@type": "Product", "name": "עוגת יום הולדת"},
            },
        ],
    },
}
PAGE = (
    '<html><head><script type="application/ld+json">'
    + json.dumps(BUSINESS_LD, ensure_ascii=False)
    + "</script></head></html>"
)


@pytest.fixture
def site(monkeypatch):
    """The tool reads PAGE instead of the network; records the URLs asked."""
    asked: list[str] = []

    def scan(url: str) -> SiteScan:
        asked.append(url)
        return read_html(SITE, PAGE)

    monkeypatch.setattr(mcp_admin_scan, "_scan", scan)
    return asked


def _ok(result):
    assert not result.get("isError"), result
    return json.loads(result["content"][0]["text"])


def _scan(client, conn, url="example.co.il"):
    return _ok(_call(client, conn["token"], TOOL, {"url": url}))


def test_returns_what_the_site_states(client, db, conn, site):
    out = _scan(client, conn)
    assert site == ["example.co.il"]
    assert out["ok"] is True
    args = out["draft_business_args"]
    assert args["name"] == "מאפיית הדגמה"
    assert args["phone"] == "0544939627"
    assert args["city"] == "רעננה"
    assert args["contact_email"] == "hello@example.com"
    assert args["instagram"] == "demo_bakery"
    assert args["website"] == SITE
    assert out["draft_product_args"] == [
        {"name": "לחם מחמצת", "price_min_ils": 45},
        {"name": "עוגת יום הולדת", "price_min_ils": 250},
    ]
    assert out["from_price_products"] == ["עוגת יום הולדת"]
    assert out["opening_hours"]
    fields = {row["field"]: row for row in out["found"]}
    assert fields["name"]["source"] == "json-ld"
    assert "לחם מחמצת" in fields["products"]["value"]


def test_the_business_args_are_taken_as_they_are_by_the_draft_tool(
    client, db, conn, site
):
    args = _scan(client, conn)["draft_business_args"]
    preview = _ok(_call(client, conn["token"], "admin_create_draft_business", args))
    assert preview["confirm_token"]


def test_each_product_is_taken_as_it_is_by_the_add_product_tool(client, db, conn, site):
    out = _scan(client, conn)
    created = _ok(
        _call(
            client,
            conn["token"],
            "admin_create_draft_business",
            out["draft_business_args"],
        )
    )
    applied = _ok(
        _call(
            client,
            conn["token"],
            "admin_create_draft_business",
            {
                **out["draft_business_args"],
                "confirm": True,
                "confirm_token": created["confirm_token"],
            },
        )
    )
    business_id = applied["business"]["id"]
    for product in out["draft_product_args"]:
        preview = _ok(
            _call(
                client,
                conn["token"],
                "admin_add_draft_product",
                {"business_id": business_id, **product},
            )
        )
        assert preview["confirm_token"], product
    hours = _ok(
        _call(
            client,
            conn["token"],
            "admin_update_draft_order_settings",
            {"business_id": business_id, "opening_hours": out["opening_hours"]},
        )
    )
    assert hours["confirm_token"]


def test_scanning_saves_nothing(client, db, conn, site):
    before = (db.query(Producer).count(), db.query(AdminAuditLog).count())
    _scan(client, conn)
    db.expire_all()
    assert (db.query(Producer).count(), db.query(AdminAuditLog).count()) == before


def test_a_site_that_cannot_be_read_says_why(client, db, conn, monkeypatch):
    monkeypatch.setattr(
        mcp_admin_scan,
        "_scan",
        lambda url: SiteScan(url=url, ok=False, reason="robots"),
    )
    out = _scan(client, conn)
    assert (out["ok"], out["reason"]) == (False, "robots")
    assert "draft_business_args" not in out


@pytest.mark.parametrize("url", ["", "   ", "x" * (mcp_admin_scan.URL_MAX + 1)])
def test_an_empty_or_huge_url_is_refused(url):
    ctx = SimpleNamespace(db=None, session=SimpleNamespace(has_scope=lambda s: True))
    with pytest.raises(ToolInputError, match="url"):
        mcp_admin_scan.admin_scan_website(ctx, {"url": url})


def test_a_read_only_connection_may_scan(client, db, conn, site):
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == conn["user"].id).one()
    grant.scope = "admin:read"
    db.commit()
    assert _scan(client, conn)["ok"] is True


def test_a_connection_without_read_is_refused(site):
    ctx = SimpleNamespace(db=None, session=SimpleNamespace(has_scope=lambda s: False))
    with pytest.raises(ToolInputError, match="admin:read"):
        mcp_admin_scan.admin_scan_website(ctx, {"url": "example.co.il"})
    assert site == []


def test_listed_as_read_only_and_reaching_outside():
    from app.services.mcp_admin_tools import ADMIN_SERVER
    from app.services.mcp_sdk import listed_tools

    tool = next(t for t in listed_tools(ADMIN_SERVER) if t.name == TOOL)
    assert tool.annotations.read_only_hint is True
    assert tool.annotations.destructive_hint is False
    assert tool.annotations.open_world_hint is True


@pytest.mark.parametrize(
    ("price", "expected"),
    [
        ("45 ILS", 45),
        ("45.6 ILS", 46),
        ("45", 45),
        ("45 USD", None),
        ("0 ILS", None),
        ("", None),
    ],
)
def test_a_price_in_price_ils_only(price, expected):
    assert mcp_admin_scan._price_ils(price) == expected
