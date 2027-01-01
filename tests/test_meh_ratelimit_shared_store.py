"""The rate-limit store reads `RATELIMIT_STORAGE_URI`, so a fleet of web
containers can share one counter instead of one per process (27/12 pen test,
bug-check-2026-12-27.md note O2). Default stays the in-memory store, so
behaviour is unchanged until a shared backend is deliberately configured.
"""


def test_storage_uri_defaults_to_safememory(monkeypatch):
    from app import rate_limit

    monkeypatch.delenv("RATELIMIT_STORAGE_URI", raising=False)
    assert rate_limit._resolve_storage_uri() == "safememory://"
    monkeypatch.setenv("RATELIMIT_STORAGE_URI", "   ")
    assert rate_limit._resolve_storage_uri() == "safememory://"


def test_storage_uri_honours_the_env(monkeypatch):
    from app import rate_limit

    monkeypatch.setenv("RATELIMIT_STORAGE_URI", "redis://cache:6379/0")
    assert rate_limit._resolve_storage_uri() == "redis://cache:6379/0"
