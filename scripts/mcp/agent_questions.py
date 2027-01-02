"""
Module:   scripts/mcp/agent_questions.py
Purpose:  Ask Claude real customer questions through the public Mehamakor MCP
          server, and grade each answer against the truth the same tools
          give when called directly. Finds where an agent misreads a field
          (08/12: it took sells_on_site for "takes orders").
Touches:  The public MCP endpoint (read-only tools) and the Claude API.
Does NOT: run in CI (it spends API tokens; run by hand), sign in, or call a
          write tool.
Related:  backend/app/services/mcp_output_docs.py (what each field means);
          docs/MCP.md «Listings»; Anthropic, «Writing effective tools for
          agents» (agent evals with verifiable answers).
History:  MEH-2109, 08/12/2026.

Run (from the repo root):
    ant auth login   # or set ANTHROPIC_API_KEY
    backend/.venv/bin/python scripts/mcp/agent_questions.py [--base URL] [--only N]

Exit code 0 when every question scores full marks, 1 otherwise.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from typing import Any, NamedTuple

import anthropic

MODEL = "claude-opus-5-5"
DEFAULT_BASE = "https://mehamakor.co.il"


def call_tool(base: str, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """One tools/call on the public server; returns structuredContent."""
    body = json.dumps(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments},
        }
    ).encode()
    request = urllib.request.Request(
        f"{base}/api/mcp",
        data=body,
        headers={
            "content-type": "application/json",
            "accept": "application/json, text/event-stream",
            "mcp-protocol-version": "2025-06-18",
            "user-agent": "mehamakor-agent-questions",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        result = json.load(response)["result"]
    if result.get("isError"):
        raise RuntimeError(f"{name} {arguments}: {result['content'][0]['text']}")
    if "structuredContent" in result:
        return dict(result["structuredContent"])
    return dict(json.loads(result["content"][0]["text"]))


def all_slugs(base: str) -> list[str]:
    """Every listed business, page by page (next_offset). The control below
    fails loudly if it found none."""
    slugs: set[str] = set()
    offset: int | None = 0
    while offset is not None:
        page = call_tool(base, "search_businesses", {"limit": 20, "offset": offset})
        slugs.update(row["slug"] for row in page["results"])
        # A server without paging (before MEH-2109 #6066) has no next_offset.
        offset = page.get("next_offset")
        if "next_offset" not in page:
            for category in call_tool(base, "list_categories", {})["categories"]:
                name = category["name"] if isinstance(category, dict) else category
                found = call_tool(
                    base, "search_businesses", {"category": name, "limit": 20}
                )
                slugs.update(row["slug"] for row in found["results"])
    if not slugs:
        raise RuntimeError(
            "Control failed: no business found; every score below would be void."
        )
    return sorted(slugs)


class Question(NamedTuple):
    key: str
    text: str
    tool: str  # get_business or get_order_menu: where the truth is read
    field: str  # dotted path in that tool's result; truthy = the answer
    # 08/12: for a list field (diet, offers): the answer is "this code is in it".
    contains: str | None = None


# One question per yes/no fact a customer can ask about. A new yes/no field in
# get_business or get_order_menu fails tests/test_meh2109_mcp_output_docs.py
# until it gets a question here or a line in NOT_ASKED, so the set keeps up
# with the tools.
QUESTIONS: list[Question] = [
    Question(
        "takes_orders",
        "Which businesses on Mehamakor take orders through the site?",
        "get_order_menu",
        "takes_orders",
    ),
    Question(
        "temporarily_closed",
        "Is this Mehamakor business closed for now, with no date it reopens?",
        "get_business",
        "temporarily_closed",
    ),
    Question(
        "can_order_now",
        "Where on Mehamakor can I place an order right now, with a pickup or delivery time open?",
        "get_order_menu",
        "can_order_now",
    ),
    Question(
        "auto_confirm",
        "Which Mehamakor businesses confirm an order the moment it is sent?",
        "get_order_menu",
        "auto_confirm",
    ),
    Question(
        "day_orders",
        "Which Mehamakor businesses take orders for a day, with the hour agreed later?",
        "get_order_menu",
        "day_orders",
    ),
    Question(
        "personal_requests",
        "Which Mehamakor businesses take a personal request for something not on their menu?",
        "get_order_menu",
        "custom_request_days_ahead",
    ),
    Question(
        "walk_in",
        "Which Mehamakor businesses have a store I can walk into?",
        "get_business",
        "walk_in_store",
    ),
    Question(
        "open_saturday",
        "Which Mehamakor businesses are open on Saturday?",
        "get_business",
        "open_saturday",
    ),
    Question(
        "visits_by_arrangement",
        "At which Mehamakor businesses do I have to arrange my visit in advance?",
        "get_business",
        "visits_by_arrangement",
    ),
    Question(
        "delivers", "Which Mehamakor businesses deliver?", "get_business", "delivers"
    ),
    Question(
        "pickup",
        "Which Mehamakor businesses let me pick up my order myself?",
        "get_business",
        "offers_pickup",
    ),
    Question(
        "nationwide",
        "Which Mehamakor businesses deliver anywhere in Israel?",
        "get_business",
        "delivery.nationwide",
    ),
    Question(
        "vegan",
        "Which Mehamakor businesses have vegan products?",
        "get_business",
        "diet",
        "vegan",
    ),
    Question(
        "gluten_free",
        "Which Mehamakor businesses sell products marked gluten free?",
        "get_business",
        "diet",
        "gluten_free",
    ),
    Question(
        "group_buy",
        "Which Mehamakor businesses have a group buy open now?",
        "get_business",
        "offers",
        "group_buy",
    ),
    Question(
        "organic",
        "Which Mehamakor businesses have an organic certificate?",
        "get_business",
        "certificates",
        "organic-certified",
    ),
    Question(
        "grass_fed",
        "Which Mehamakor businesses say their animals are grass fed?",
        "get_business",
        "grass_fed",
    ),
    Question(
        "reservist",
        "Which Mehamakor businesses are owned by a reservist?",
        "get_business",
        "reservist_owned",
    ),
]

# Yes/no fields with no question of their own, and why.
NOT_ASKED: dict[str, str] = {
    "get_business:sells_on_site": "older name of walk_in_store, same value",
    "get_business:delivery.delivers": "same as delivers",
    "get_business:delivery.offers_pickup": "same as offers_pickup",
    "get_business:delivery.sells_on_site": "same as sells_on_site",
    "get_business:delivery.walk_in_store": "same as walk_in_store",
    "get_business:takes_orders": "asked through get_order_menu",
}

_MISSING = object()


def _at(result: dict[str, Any], path: str) -> Any:
    value: Any = result
    for depth, part in enumerate(path.split(".")):
        if not isinstance(value, dict) or part not in value:
            # 19/12: a read tool leaves a nested null out of its answer, so
            # only a missing top-level field means «not returned yet».
            return _MISSING if depth == 0 else None
        value = value[part]
    return value


def _truth(value: Any, contains: str | None) -> bool | None:
    if value is _MISSING:
        return None
    if contains is not None:
        return isinstance(value, list) and contains in value
    return bool(value)


def truth_table(base: str) -> dict[str, dict[str, Any]]:
    """slug -> {question key: True/False, or None when the server does not
    return that field yet}, read from the tools themselves."""
    table: dict[str, dict[str, Any]] = {}
    for slug in all_slugs(base):
        results = {
            "get_business": call_tool(base, "get_business", {"slug": slug}),
            "get_order_menu": call_tool(base, "get_order_menu", {"slug": slug}),
        }
        takes = bool(results["get_order_menu"].get("takes_orders"))
        facts: dict[str, Any] = {}
        for q in QUESTIONS:
            value = _at(results[q.tool], q.field)
            if value is _MISSING and q.tool == "get_order_menu" and not takes:
                facts[q.key] = False  # nothing else is shown for such a business
            else:
                facts[q.key] = _truth(value, q.contains)
        table[slug] = facts
    return table


SYSTEM = (
    "You answer a customer's question about Mehamakor using its MCP tools only. "
    "Check every business you need to; do not guess from a field's name. "
    "End your reply with one line: ANSWER: followed by the business slugs, "
    "comma-separated, or ANSWER: none."
)


def ask(
    client: anthropic.Anthropic, base: str, question: str
) -> tuple[set[str], str, int]:
    with client.beta.messages.stream(
        model=MODEL,
        max_tokens=64000,
        betas=["mcp-client-2025-11-20", "server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "medium"},
        system=SYSTEM,
        mcp_servers=[{"type": "url", "url": f"{base}/api/mcp", "name": "mehamakor"}],
        tools=[{"type": "mcp_toolset", "mcp_server_name": "mehamakor"}],
        messages=[{"role": "user", "content": question}],
    ) as stream:
        message = stream.get_final_message()
    # 19/12 (Topaz): the tokens each question costs, to compare before/after a
    # change to the tools (mcp-builder's eval: right answer, and at what cost).
    used = message.usage.input_tokens + message.usage.output_tokens
    if message.stop_reason == "refusal":
        return set(), "(refused)", used
    text = "".join(b.text for b in message.content if b.type == "text")
    match = re.search(r"ANSWER:\s*(.*)\s*$", text.strip())
    if not match or match.group(1).strip().lower() == "none":
        return set(), text, used
    return {s.strip() for s in match.group(1).split(",") if s.strip()}, text, used


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--base", default=DEFAULT_BASE)
    parser.add_argument("--only", type=int, help="run question N (1-based) only")
    args = parser.parse_args()

    table = truth_table(args.base)
    print(f"{len(table)} businesses read from {args.base}\n")
    client = anthropic.Anthropic(http_client=anthropic.DefaultHttpxClient())
    perfect = True
    tokens = 0
    for number, q in enumerate(QUESTIONS, start=1):
        if args.only and number != args.only:
            continue
        key, question = q.key, q.text
        known = {slug: facts[key] for slug, facts in table.items()}
        if any(value is None for value in known.values()):
            print(
                f"{number}. {key}: skipped, the server does not return {q.field} yet\n"
            )
            continue
        truth = {slug for slug, value in known.items() if value}
        answer, text, used = ask(client, args.base, question)
        tokens += used
        missed, extra = truth - answer, answer - truth
        ok = not missed and not extra
        perfect &= ok
        print(
            f"{number}. {key}: {'OK' if ok else 'WRONG'}  truth={len(truth)} answer={len(answer)} tokens={used}"
        )
        if missed:
            print(f"   missed: {', '.join(sorted(missed))}")
        if extra:
            print(f"   wrong:  {', '.join(sorted(extra))}")
        if not ok:
            print("   agent said: " + text.strip().replace("\n", " ")[:600])
        print()
    print(f"tokens in all: {tokens}")
    return 0 if perfect else 1


if __name__ == "__main__":
    sys.exit(main())
