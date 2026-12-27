"""MEH-2109: the assistants the site names (frontend/lib/ai-assistants.json,
read by the /mcp connect chips and steps) are exactly the assistants the OAuth allowlist
lets in (backend/app/services/oauth_clients.py). Sapir 09/12/2026: the list
on the site is not hard-coded copy, so adding an assistant to the allowlist
without the site list, or the other way round, fails here.

The allowlist names come from running `app_name_for` on every allowlisted
callback, plus every name a branch of `app_name_for` can return (read from
its syntax tree, because a pattern branch has no fixed URI to run). The JSON
file is data, not source text (MEH-3531)."""

import ast
import inspect
import json
from pathlib import Path

from app.services import oauth_clients

SITE_LIST = (
    Path(__file__).resolve().parents[1] / "frontend/lib/ai-assistants.json"
)


def _allowlist_names() -> set[str]:
    names = {oauth_clients.app_name_for(uri) for uri in oauth_clients.REDIRECT_URIS}
    tree = ast.parse(inspect.getsource(oauth_clients.app_name_for))
    for node in ast.walk(tree):
        if not isinstance(node, ast.Return):
            continue
        value = node.value
        if isinstance(value, ast.Constant) and isinstance(value.value, (str, type(None))):
            names.add(value.value)
            continue
        # The only other return allowed is the REDIRECT_URIS lookup, whose
        # names the line above already took. Anything else (a variable, an
        # f-string) would hide a name from this test, so it fails here.
        assert (
            isinstance(value, ast.Subscript)
            and isinstance(value.value, ast.Name)
            and value.value.id == "REDIRECT_URIS"
        ), f"app_name_for returns something this test cannot read: {ast.unparse(value)}"
    names.discard(None)
    return names


def test_site_list_equals_the_allowlist():
    site = json.loads(SITE_LIST.read_text(encoding="utf-8"))
    assert len(site) == len(set(site)), "a name appears twice in ai-assistants.json"
    assert set(site) == _allowlist_names()


def test_the_branch_names_are_seen():
    """Control: the syntax-tree read finds the two pattern branches, so a
    third branch added the same way would be seen too."""
    names = _allowlist_names()
    assert "Gemini" in names - set(oauth_clients.REDIRECT_URIS.values())
