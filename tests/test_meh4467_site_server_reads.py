"""
Module:   test_meh4467_site_server_reads
Purpose:  The site's own server is not counted as one visitor (25/12/2026: a
          sitemap walk used up /producers 120/minute, and the region, category
          and holiday pages answered 500), while a visitor's limit stays.
Related:  backend/app/rate_limit.py public_read_key;
          frontend/lib/site-server-headers.js.
"""

import pytest

SECRET = "s" * 40
VERCEL = "76.76.21.21"
SITE = {"x-edge-secret": SECRET, "x-edge-caller": "site-server", "x-real-ip": VERCEL}
STATS_LIMIT = 60  # marketing.py: @limiter.limit("60/minute")


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXY", "1")
    monkeypatch.setenv("EDGE_PROXY_SECRET", SECRET)


def _refused(client, headers, calls, path="/stats"):
    return sum(
        client.get(path, headers=headers).status_code == 429 for _ in range(calls)
    )


def test_the_site_server_is_not_refused_at_one_visitors_limit(client):
    assert _refused(client, SITE, STATS_LIMIT * 3) == 0


def test_the_site_server_still_has_a_ceiling(client, monkeypatch):
    monkeypatch.setattr("app.rate_limit.SITE_SERVER_SHARDS", 2)
    # Enough calls to fill both buckets, whichever way they fall.
    assert _refused(client, SITE, STATS_LIMIT * 6) == STATS_LIMIT * 4


@pytest.mark.parametrize(
    "headers",
    [
        {"x-real-ip": VERCEL},
        {"x-real-ip": VERCEL, "x-edge-caller": "site-server"},
        {**SITE, "x-edge-secret": "x" * 40},
        # A visitor's /api call: the middleware stamps the secret and her IP.
        {**SITE, "x-edge-client-ip": "203.0.113.7"},
        {**SITE, "x-edge-client-ip": ""},
    ],
    ids=["plain", "no-secret", "wrong-secret", "visitor-stamped", "blank-visitor-ip"],
)
def test_anyone_else_keeps_the_visitor_limit(client, headers):
    assert _refused(client, headers, STATS_LIMIT + 5) == 5


def test_the_marker_means_nothing_when_no_secret_is_set(client, monkeypatch):
    monkeypatch.delenv("EDGE_PROXY_SECRET")
    assert _refused(client, SITE, STATS_LIMIT + 5) == 5


def test_a_private_link_keeps_one_visitors_limit(client):
    """Routes that take a token did not opt in to the site server's budget."""
    assert _refused(client, SITE, 60 + 5, "/producer-preview/not-a-link") == 5
