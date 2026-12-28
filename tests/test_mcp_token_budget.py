"""Topaz 19/12/2026: MCP answers cost tokens on every call (docs/MCP.md
«Token budget»). Read tools drop null fields that mean nothing, card tools
keep photos and map points out of the model's text, and `?tools=` lists
fewer tools."""

from __future__ import annotations

import json

from app.services.mcp_protocol import (
    PUBLIC_SERVER,
    _tool_result,
    compact_read_result,
)
from app.services.mcp_sdk import chosen_tools, listed_tools


def test_read_answer_drops_plain_nulls_and_keeps_meaningful_ones():
    out = compact_read_result(
        "search_experiences",
        {
            "next_offset": None,
            "results": [
                {"city": None, "spots_left": None, "price_per_person_ils": None}
            ],
        },
    )
    # Top level stays; «no limit» and «free» stay; a plain «not set» goes.
    assert out == {
        "next_offset": None,
        "results": [{"spots_left": None, "price_per_person_ils": None}],
    }


def test_empty_list_is_kept_because_none_is_not_unknown():
    out = compact_read_result("get_business", {"products": [{"allergens": []}]})
    assert out["products"][0]["allergens"] == []


def test_card_text_leaves_out_photo_and_map_point_but_the_card_keeps_them():
    card = {"results": [{"name": "x", "image": "https://i/1.jpg", "lat": 1, "lng": 2}]}
    result = _tool_result(card, is_error=False, card=True)
    assert json.loads(result["content"][0]["text"]) == {"results": [{"name": "x"}]}
    assert result["structuredContent"]["results"][0]["image"] == "https://i/1.jpg"


def test_tools_param_lists_fewer_tools():
    tools = listed_tools(PUBLIC_SERVER)
    read = chosen_tools(PUBLIC_SERVER, tools, "read")
    assert read and {t.name for t in read} <= PUBLIC_SERVER.read_only
    two = chosen_tools(PUBLIC_SERVER, tools, "search_businesses,get_business")
    assert [t.name for t in two] == ["search_businesses", "get_business"]
    assert chosen_tools(PUBLIC_SERVER, tools, None) == tools
    assert chosen_tools(PUBLIC_SERVER, tools, "no_such_tool") == tools
