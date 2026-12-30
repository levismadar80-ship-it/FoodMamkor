"""MEH-4443: an AI tool and the site's forms allow no more than the server saves.

Measured 16/12/2026: the owner AI tool `update_business_profile` advertised
`contact_email` up to 254 and `website` / `facebook` up to 500 while
`ProducerUpdate` (the schema that saves them) stops at 200, and the dashboard
email field allowed 254. A value between the two limits passed the tool or the
form and was then refused. The forms now read `field_max.ProducerUpdate` from
`frontend/lib/server-form-constants.json`, generated from `ProducerUpdate`.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from app.schemas.producer import ProducerUpdate
from app.services.mcp_owner_profile import PROFILE_TOOLS

ROOT = Path(__file__).resolve().parents[1]

# A tool field may take longer raw text only when the server shortens it
# before the limit applies.
RAW_LONGER_ON_PURPOSE = {
    # _normalize_instagram turns a pasted profile URL into the handle and
    # checks the handle's length (schemas.INSTAGRAM_MAX_LENGTH).
    "instagram",
}


def _max_length(prop: dict[str, Any]) -> int | None:
    for part in (prop, *prop.get("anyOf", [])):
        if "maxLength" in part:
            return int(part["maxLength"])
    return None


def _server_props() -> dict[str, Any]:
    return ProducerUpdate.model_json_schema(mode="validation")["properties"]


def _tool_props() -> dict[str, Any]:
    tool = next(t for t in PROFILE_TOOLS if t["name"] == "update_business_profile")
    return tool["inputSchema"]["properties"]


def _pairs() -> list[tuple[str, int, int]]:
    server = _server_props()
    out = []
    for name, prop in _tool_props().items():
        tool_max = _max_length(prop)
        server_max = _max_length(server.get(name, {}))
        if tool_max is not None and server_max is not None:
            out.append((name, tool_max, server_max))
    return out


def test_the_comparison_sees_the_contact_fields() -> None:
    """Control: a comparison that found nothing would pass every time."""
    names = {name for name, _, _ in _pairs()}
    assert {"contact_email", "website", "facebook"} <= names


@pytest.mark.parametrize(
    ("name", "tool_max", "server_max"), _pairs(), ids=lambda v: str(v)
)
def test_owner_tool_allows_no_more_than_the_server(
    name: str, tool_max: int, server_max: int
) -> None:
    if name in RAW_LONGER_ON_PURPOSE:
        pytest.skip(f"MEH-4443 {name}: shortened by the server before its limit applies")
    assert tool_max <= server_max, (
        f"update_business_profile.{name} allows {tool_max}, the server saves {server_max}"
    )


def test_forms_get_the_server_limit_of_each_contact_field() -> None:
    shared = json.loads((ROOT / "frontend/lib/server-form-constants.json").read_text())
    server = _server_props()
    for name, value in shared["field_max"]["ProducerUpdate"].items():
        assert value == _max_length(server[name]), name
    assert shared["field_max"]["ProducerUpdate"]["contact_email"] == 200
