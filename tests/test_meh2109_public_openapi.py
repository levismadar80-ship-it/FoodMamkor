"""MEH-2109 (ora score phase 1): GET /openapi-public.json, served to agents at
https://mehamakor.co.il/openapi.json. It describes the public catalog reads and
nothing else, and every schema it names is in it."""

from app.routers.public_openapi import PUBLIC_GET_PATHS, build_public_spec


def _spec(client):
    reply = client.get("/openapi-public.json")
    assert reply.status_code == 200
    return reply.json()


def _all_refs(node):
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str):
            yield ref
        for value in node.values():
            yield from _all_refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from _all_refs(value)


def test_spec_lists_exactly_the_allowlisted_reads(client):
    spec = _spec(client)
    assert spec["openapi"].startswith("3.")
    assert spec["servers"] == [{"url": "https://mehamakor.co.il/api"}]
    assert list(spec["paths"]) == list(PUBLIC_GET_PATHS)
    for path, item in spec["paths"].items():
        assert list(item) == ["get"], path
        # MEH-2109 09/12: public, said explicitly next to the OAuth scheme.
        assert item["get"]["security"] == [], path


def test_the_oauth_scheme_lists_the_scopes_the_server_enforces(client):
    """ora `oauth-scopes`: the scheme is built from oauth_server's own lists."""
    from app.services.oauth_server import CUSTOMER_SCOPES, SCOPES

    scheme = _spec(client)["components"]["securitySchemes"]["mehamakorOAuth"]
    assert scheme["type"] == "oauth2"
    flow = scheme["flows"]["authorizationCode"]
    assert flow["authorizationUrl"] == "https://mehamakor.co.il/oauth/authorize"
    assert flow["tokenUrl"] == "https://mehamakor.co.il/api/oauth/token"
    assert set(flow["scopes"]) == {*SCOPES, *CUSTOMER_SCOPES}
    assert len(flow["scopes"]) == 5
    assert all(flow["scopes"].values())


def test_no_admin_owner_or_auth_route_leaks(client):
    full_paths = set(client.get("/openapi.json").json()["paths"])
    private = {p for p in full_paths if p.startswith(("/admin", "/auth", "/oauth"))}
    assert private, "control: the full spec has private routes to leak"
    assert not private & set(_spec(client)["paths"])


def test_every_ref_resolves_inside_the_spec(client):
    spec = _spec(client)
    names = set(spec["components"]["schemas"])
    refs = list(_all_refs(spec))
    assert refs, "control: the public routes do reference schemas"
    for ref in refs:
        assert ref.startswith("#/components/schemas/"), ref
        assert ref.rsplit("/", 1)[1] in names, ref


def test_unused_schemas_are_left_out(client):
    full = client.get("/openapi.json").json()
    public = build_public_spec(full)
    kept = set(public["components"]["schemas"])
    assert len(kept) < len(full["components"]["schemas"])
    # Control: an admin-only schema exists in the full spec and is dropped.
    admin = [n for n in full["components"]["schemas"] if n.lower().startswith("admin")]
    assert admin, "control: the full spec has no Admin* schema, this check is void"
    assert not kept & set(admin)
    assert "/openapi-public.json" not in full["paths"]


def test_an_unknown_path_in_the_allowlist_is_skipped_not_invented():
    full = {"openapi": "3.1.0", "paths": {"/categories": {"get": {"responses": {}}}}}
    assert list(build_public_spec(full)["paths"]) == ["/categories"]


def test_handler_docstrings_are_not_published(client):
    full = client.get("/openapi.json").json()
    described = [
        p for p, item in full["paths"].items() if "description" in item.get("get", {})
    ]
    assert described, "control: no route in the full spec has a description"
    public = build_public_spec(full)
    assert all("description" not in item["get"] for item in public["paths"].values())


def test_no_owner_only_field_reaches_the_public_schemas(client):
    public = build_public_spec(client.get("/openapi.json").json())
    fields = {
        f
        for schema in public["components"]["schemas"].values()
        for f in schema.get("properties", {})
    }
    assert "id" in fields, "control: the walk found no properties at all"
    assert not fields & {
        "email",
        "owner_id",
        "password_hash",
        "user_id",
        "street_address",
    }


def test_the_spec_never_builds_the_whole_schema_in_the_server(client, monkeypatch):
    """MEH-4467: seconds of CPU on the first call, right after a deploy, while
    every other request waited."""
    from app.routers import public_openapi

    def refused():
        raise AssertionError("app.openapi() was called while serving")

    monkeypatch.setattr(client.app, "openapi", refused)
    public_openapi._public_spec.cache_clear()
    assert _spec(client)["paths"]
