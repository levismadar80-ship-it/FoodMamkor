"""MEH-2109: one contract over every tool of every MCP server on the site.

Every module-level `McpServer` under `app.services` is found by walking the
package, so a new server (the customer server of the ordering plan) is held
by this file the day it is added, with no line here to remember. Each tool:
a snake_case verb_noun name; one handler, and no handler without a tool; a
title and a description; all four annotation hints as booleans; an object
schema that refuses unknown keys, with every free string capped by
maxLength and every list by maxItems (an enum or a format-free id still
needs a cap). Read by the MCP clients as data, so a schema is checked as
data here (rule MEH-3531: nothing runs it but the client).
"""

import importlib
import pkgutil
import re
from typing import Any

import pytest

import app.services as services_pkg
from app.services.mcp_protocol import McpServer, handle_message

HINTS = ("readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint")
NAME = re.compile(r"^[a-z]+(_[a-z]+)+$")
DESCRIPTION_MAX = 1024


def _servers() -> dict[str, McpServer]:
    found: dict[str, McpServer] = {}
    for info in pkgutil.iter_modules(services_pkg.__path__):
        if not info.name.startswith("mcp"):
            continue
        module = importlib.import_module(f"app.services.{info.name}")
        for attr, value in vars(module).items():
            if isinstance(value, McpServer):
                found.setdefault(value.server_info["name"], value)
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


def _uncapped(schema: dict[str, Any], path: str) -> list[str]:
    out: list[str] = []
    kind = schema.get("type")
    if kind == "object":
        if schema.get("additionalProperties") is not False:
            out.append(f"{path}: additionalProperties is not false")
        for key, sub in schema.get("properties", {}).items():
            out += _uncapped(sub, f"{path}.{key}")
    elif kind == "array":
        if "maxItems" not in schema:
            out.append(f"{path}: no maxItems")
        out += _uncapped(schema.get("items", {}), f"{path}[]")
    elif kind == "string" and "enum" not in schema and "maxLength" not in schema:
        out.append(f"{path}: no maxLength")
    return out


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
    reply = handle_message(
        db,
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": tool["name"], "arguments": {"not_a_field": 1}},
        },
        server,
    )
    assert reply is not None and "result" in reply, reply
    assert reply["result"]["isError"] is True
    assert "not_a_field" in reply["result"]["content"][0]["text"]
