"""MEH-4467 (TECH_DEBT row 2): an upload form has few parts.

The form is parsed before the route runs, sign-in included, and the parser's
own default lets 1,000 files and 1,000 fields in. The routes are read off the
app, so a new upload route on a router without `form_limits` fails here."""

import pytest

from app.body_limit import FORM_LIMITS
from app.main import app


def _multipart_paths() -> list[str]:
    return sorted(
        path
        for path, ops in app.openapi()["paths"].items()
        if "multipart/form-data"
        in ops.get("post", {}).get("requestBody", {}).get("content", {})
    )


def _post(client, path: str, files=None, data=None):
    url = path.replace("{", "").replace("}", "")
    return client.post(url, files=files, data=data)


def test_the_upload_routes_are_found():
    paths = _multipart_paths()
    assert "/producers/me/menu-import/read" in paths
    assert len(paths) >= 10


@pytest.mark.parametrize("path", _multipart_paths())
def test_too_many_files_stop_at_the_parser(client, path):
    many = [("x", (f"{i}.txt", b"a")) for i in range(FORM_LIMITS["max_files"] + 1)]
    res = _post(client, path, files=many)
    assert (res.status_code, "Too many files" in res.text) == (400, True), res.text


@pytest.mark.parametrize("path", _multipart_paths())
def test_too_many_fields_stop_at_the_parser(client, path):
    data = {f"k{i}": "v" for i in range(FORM_LIMITS["max_fields"] + 1)}
    res = _post(client, path, files=[("x", ("a.txt", b"a"))], data=data)
    assert (res.status_code, "Too many fields" in res.text) == (400, True), res.text


def test_a_few_files_too_many_still_get_the_menu_readers_own_words():
    from app.services.menu_upload import MAX_FILES

    assert MAX_FILES < FORM_LIMITS["max_files"]
