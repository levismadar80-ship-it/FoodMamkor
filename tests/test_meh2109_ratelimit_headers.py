"""Rate-limit and API-version headers on the public API (MEH-2109, Ora scan 10/12).

Ora's «Can an agent use you reliably in production?» found no rate-limit
headers on the probed endpoints and no versioning strategy. Every response of
a rate-limited route now states its policy; a response no shared cache keeps
also states what is left of the caller's window.
"""

from app.routers.public_openapi import PUBLIC_GET_PATHS


def test_a_cached_public_read_states_the_policy_but_not_the_callers_budget(client):
    reply = client.get("/categories")
    assert reply.status_code == 200
    # /categories is `@limiter.limit("60/minute")` and edge-cached (public).
    assert reply.headers["X-RateLimit-Limit"] == "60"
    assert reply.headers["RateLimit-Policy"] == '"default";q=60;w=60'
    # A shared cache would hand one caller's remaining count to another.
    assert "public" in reply.headers["Cache-Control"]
    assert "X-RateLimit-Remaining" not in reply.headers
    assert "RateLimit" not in reply.headers


def test_a_429_says_what_is_left_and_when_to_retry(client):
    # /openapi-public.json is 60/minute per IP; the 61st call is refused.
    for _ in range(60):
        assert client.get("/openapi-public.json").status_code == 200
    refused = client.get("/openapi-public.json")
    assert refused.status_code == 429
    assert refused.headers["X-RateLimit-Limit"] == "60"
    assert refused.headers["X-RateLimit-Remaining"] == "0"
    assert refused.headers["RateLimit"].startswith('"default";r=0;t=')
    assert 1 <= int(refused.headers["Retry-After"]) <= 60


def test_a_route_without_a_limit_gets_no_rate_limit_headers(client):
    reply = client.get("/health")
    assert "X-RateLimit-Limit" not in reply.headers
    assert "RateLimit-Policy" not in reply.headers


def test_every_response_names_the_api_version(client):
    assert client.get("/categories").headers["API-Version"] == "1"


def test_the_public_spec_documents_the_version_header_on_every_operation(client):
    spec = client.get("/openapi-public.json").json()
    for path in PUBLIC_GET_PATHS:
        params = spec["paths"][path]["get"].get("parameters", [])
        version = [p for p in params if p.get("name") == "API-Version"]
        assert version and version[0]["in"] == "header", path
        assert version[0]["schema"]["enum"] == ["1"], path
    assert "deprecat" in spec["info"]["x-api-lifecycle"].lower()
