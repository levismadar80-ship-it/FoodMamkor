"""MEH-2109: one contract over every tool of every MCP server on the site.

Every module-level `McpServer` under `app.services` is found by walking the
package, so a new server (the customer server of the ordering plan) is held
by this file the day it is added, with no line here to remember. Each tool:
a snake_case verb_noun name; one handler, and no handler without a tool; a
title and a description; all four annotation hints as booleans; an object
schema that refuses unknown keys, with every free string capped by
maxLength and every list by maxItems, every number bounded. The handlers
also refuse text over 200 characters (mcp_directory.QUERY_MAX_CHARS); a
schema cap may be tighter, never looser. Read by the MCP clients as data, so a schema is checked as
data here (rule MEH-3531: nothing runs it but the client).
"""

import hashlib
import importlib
import json
import os
import pkgutil
import re
from pathlib import Path
from typing import Any

import pytest

import app.routers as routers_pkg
import app.services as services_pkg
from app.services.mcp_protocol import McpServer, call_tool

HINTS = ("readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint")
NAME = re.compile(r"^[a-z]+(_[a-z]+)+$")
DESCRIPTION_MAX = 1024


def _servers() -> dict[str, McpServer]:
    """Every McpServer object at module level anywhere under app.services and
    app.routers, keyed by its server name. Two different servers under one
    name fail here: a new server that forgot its server_info would otherwise
    take the public server's name and drop out of every check below."""
    found: dict[str, McpServer] = {}
    for package in (services_pkg, routers_pkg):
        for info in pkgutil.walk_packages(package.__path__, package.__name__ + "."):
            module = importlib.import_module(info.name)
            for value in vars(module).values():
                if not isinstance(value, McpServer):
                    continue
                name = value.server_info["name"]
                assert found.get(name, value) is value, f"two servers named {name!r}"
                found[name] = value
    return found


SERVERS = _servers()
TOOLS = [
    pytest.param(server, tool, id=f"{name}:{tool['name']}")
    for name, server in SERVERS.items()
    for tool in server.tools
]


def test_the_walk_finds_both_servers_on_the_site():
    """Control: the discovery itself, so an empty walk cannot pass the rest."""
    assert {"mehamakor", "mehamakor-owner"} <= set(SERVERS), sorted(SERVERS)
    assert all(server.tools for server in SERVERS.values())


@pytest.mark.parametrize("server", SERVERS.values(), ids=list(SERVERS))
def test_tools_and_handlers_are_the_same_set(server):
    names = [t["name"] for t in server.tools]
    assert len(names) == len(set(names)), names
    assert set(names) == set(server.handlers)


@pytest.mark.parametrize(("server", "tool"), TOOLS)
def test_name_title_description(server, tool):
    assert NAME.match(tool["name"]), tool["name"]
    assert tool.get("title"), "no title"
    assert 20 <= len(tool.get("description", "")) <= DESCRIPTION_MAX


@pytest.mark.parametrize(("server", "tool"), TOOLS)
def test_all_four_hints(server, tool):
    hints = tool.get("annotations", {})
    missing = [h for h in HINTS if not isinstance(hints.get(h), bool)]
    assert not missing, f"missing or not boolean: {missing}"
    if hints["readOnlyHint"]:
        assert hints["destructiveHint"] is False


COMBINATORS = ("anyOf", "oneOf", "allOf", "not", "$ref")


def _uncapped(schema: dict[str, Any], path: str) -> list[str]:
    """What in this schema is not capped. Only the plain shapes the servers
    use are allowed; anything this walk cannot read is itself a finding."""
    out = [f"{path}: {key} (not checked here)" for key in COMBINATORS if key in schema]
    kind = schema.get("type")
    if not isinstance(kind, str):
        return [*out, f"{path}: type missing or not one plain type"]
    if kind == "object":
        if schema.get("additionalProperties") is not False:
            out.append(f"{path}: additionalProperties is not false")
        for key, sub in schema.get("properties", {}).items():
            out += _uncapped(sub, f"{path}.{key}")
    elif kind == "array":
        if "maxItems" not in schema:
            out.append(f"{path}: no maxItems")
        if "items" not in schema:
            out.append(f"{path}: no items")
        else:
            out += _uncapped(schema["items"], f"{path}[]")
    elif kind == "string" and "enum" not in schema and "maxLength" not in schema:
        out.append(f"{path}: no maxLength")
    elif kind in ("integer", "number") and not {"minimum", "maximum"} <= set(schema):
        out.append(f"{path}: no minimum/maximum")
    return out


@pytest.mark.parametrize(
    ("schema", "finding"),
    [
        ({"type": "string"}, "s: no maxLength"),
        (
            {"type": "array", "items": {"type": "string", "enum": ["a"]}},
            "s: no maxItems",
        ),
        ({"type": "array", "maxItems": 3}, "s: no items"),
        ({"type": "integer", "minimum": 1}, "s: no minimum/maximum"),
        (
            {"type": ["string", "null"], "maxLength": 3},
            "s: type missing or not one plain type",
        ),
        ({"anyOf": [{"type": "string"}]}, "s: anyOf (not checked here)"),
        ({"type": "object", "properties": {}}, "s: additionalProperties is not false"),
        (
            {
                "type": "object",
                "additionalProperties": False,
                "properties": {"x": {"type": "string"}},
            },
            "s.x: no maxLength",
        ),
    ],
)
def test_the_cap_walk_itself_reds_each_gap(schema, finding):
    """Self-test of the walk below (testing.md: a guard is shown failing)."""
    assert finding in _uncapped(schema, "s")


def test_the_cap_walk_passes_a_capped_schema():
    capped = {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "q": {"type": "string", "maxLength": 5},
            "day": {"type": "string", "enum": ["sun"]},
            "n": {"type": "integer", "minimum": 1, "maximum": 2},
            "ids": {
                "type": "array",
                "maxItems": 2,
                "items": {"type": "string", "maxLength": 9},
            },
        },
    }
    assert _uncapped(capped, "s") == []


@pytest.mark.parametrize(("server", "tool"), TOOLS)
def test_schema_refuses_unknown_keys_and_caps_every_input(server, tool):
    schema = tool["inputSchema"]
    assert schema.get("type") == "object"
    assert _uncapped(schema, tool["name"]) == []


PUBLIC = [p for p in TOOLS if p.values[0] is SERVERS["mehamakor"]]


@pytest.mark.parametrize(("server", "tool"), PUBLIC)
def test_an_unknown_argument_is_a_tool_error_not_a_crash(db, server, tool):
    """Every public tool, called through the shared core with a key its
    schema does not have, answers isError with a message the model can read."""
    # The SDK (services/mcp_sdk.py) speaks the protocol; call_tool is the
    # shared core every server's tools/call goes through.
    result = call_tool(server, db, tool["name"], {"not_a_field": 1})
    assert result["isError"] is True
    assert "not_a_field" in result["content"][0]["text"]


# --- Tool fingerprints (Sapir 16/12/2026, recurring checks) -----------------
# An MCP client reads a tool's name, description, schemas and hints as its
# contract. A change to any of them should be on purpose: this test keeps one
# sha256 per tool, exactly as tools/list sends it, in a file a PR has to
# update. A change no one meant then fails here, in the PR, before a client
# meets it. Regenerate after an intended change:
#   UPDATE_MCP_FINGERPRINTS=1 pytest tests/test_meh2109_mcp_contract.py -k fingerprint
FINGERPRINTS = (
    Path(__file__).resolve().parents[1] / "docs" / "mcp-tool-fingerprints.json"
)


def _fingerprints() -> dict[str, str]:
    from app.services.mcp_sdk import listed_tools

    out: dict[str, str] = {}
    for name, server in sorted(SERVERS.items()):
        for tool in listed_tools(server):
            body = json.dumps(
                tool.model_dump(mode="json", by_alias=True, exclude_none=True),
                sort_keys=True,
                ensure_ascii=False,
            )
            out[f"{name}:{tool.name}"] = hashlib.sha256(body.encode()).hexdigest()
    return out


def test_tool_fingerprints_match_the_stored_file():
    current = _fingerprints()
    if os.environ.get("UPDATE_MCP_FINGERPRINTS") == "1":
        FINGERPRINTS.write_text(
            json.dumps(current, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
    stored = json.loads(FINGERPRINTS.read_text(encoding="utf-8"))
    changed = sorted(
        k for k in current.keys() & stored.keys() if current[k] != stored[k]
    )
    added = sorted(current.keys() - stored.keys())
    removed = sorted(stored.keys() - current.keys())
    assert not (changed or added or removed), (
        f"MCP tool definitions changed: changed={changed} added={added} "
        f"removed={removed}. If on purpose, regenerate with "
        "UPDATE_MCP_FINGERPRINTS=1 pytest tests/test_meh2109_mcp_contract.py -k fingerprint"
    )
