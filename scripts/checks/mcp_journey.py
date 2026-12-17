#!/usr/bin/env python3
"""
Module:   mcp_journey
Purpose:  The AI-ordering journey as an assistant runs it, against the live
          public MCP server: connect with every protocol version that clients
          send, list the tools, find a business, read it, read an order menu,
          and price a cart. Answers "can an AI assistant order from us right
          now", which "the site answers" does not.
Touches:  Nothing. MCP calls on the public, read-only server (POST, JSON-RPC);
          every tool it calls is marked readOnlyHint. No auth, no order is sent.
Does NOT: send an order (no tool can, today: the buyer sends it on the site),
          use an LLM (the model side is the manual run in RELEASE_CHECKLIST),
          or check the owner / customer servers (both need OAuth).
Related:  scripts/checks/smoke_production.py (calls this on every uptime tick,
          .github/workflows/uptime.yml) · backend/app/routers/mcp.py ·
          backend/app/services/mcp_orders.py (get_order_menu, quote_order) ·
          docs/MCP.md
History:  MEH-2109 (creation, 07/12/2026): on 07/12 every POST /api/mcp hung
          on production for hours (PR #5983) while the uptime probe stayed
          green, because nothing it ran spoke MCP.

Usage
-----
    python scripts/checks/mcp_journey.py                         # production
    python scripts/checks/mcp_journey.py --mcp-url http://localhost:8000/mcp
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from typing import Any

DEFAULT_MCP_URL = "https://mehamakor.co.il/api/mcp"
TIMEOUT_S = 20
# The versions MCP clients send today (Claude, ChatGPT, desktop clients and
# SDK-based agents each pin one). The server must accept every one of them;
# a version it drops is a client that can no longer connect.
CLIENT_VERSIONS = ("2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25")
JOURNEY_TOOLS = {"search_businesses", "get_business", "get_order_menu", "quote_order"}
# At most this many businesses are asked for an order menu before the order
# half is reported as SKIP (no business takes orders) instead of FAIL.
MENU_TRIES = 12
PASS, FAIL, INFO, SKIP = "PASS", "FAIL", "INFO", "SKIP"

Add = Callable[[str, str, str], None]


class McpError(Exception):
    """A call that did not produce a usable answer: transport, HTTP status,
    JSON-RPC error or a tool result with isError."""


def post(url: str, payload: dict[str, Any], version: str) -> dict[str, Any]:
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "content-type": "application/json",
            "accept": "application/json, text/event-stream",
            "mcp-protocol-version": version,
            "user-agent": "mehamakor-mcp-journey/1.0 (+https://mehamakor.co.il)",
        },
    )
    started = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:  # noqa: S310
            raw = resp.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read()[:200].decode("utf-8", "replace")
        raise McpError(f"HTTP {exc.code}: {detail}") from exc
    except Exception as exc:  # timeout, DNS, TLS
        waited = time.monotonic() - started
        raise McpError(f"{type(exc).__name__} after {waited:.1f}s: {exc}") from exc
    try:
        answer: dict[str, Any] = json.loads(raw)
    except ValueError as exc:
        raise McpError(f"not JSON: {raw[:200]!r}") from exc
    if "error" in answer:
        raise McpError(f"JSON-RPC error: {answer['error']}")
    return answer


class Session:
    def __init__(self, url: str, version: str) -> None:
        self.url, self.version, self.next_id = url, version, 0

    def rpc(self, method: str, params: dict[str, Any] | None = None) -> Any:
        self.next_id += 1
        payload: dict[str, Any] = {
            "jsonrpc": "2.0",
            "id": self.next_id,
            "method": method,
        }
        if params is not None:
            payload["params"] = params
        return post(self.url, payload, self.version)["result"]

    def tool(self, name: str, arguments: dict[str, Any]) -> Any:
        result = self.rpc("tools/call", {"name": name, "arguments": arguments})
        text = result["content"][0]["text"]
        if result.get("isError"):
            raise McpError(f"{name} refused: {text[:200]}")
        return json.loads(text)


def initialize(url: str, version: str) -> str:
    """The version the server agreed to, after a full initialize."""
    result = Session(url, version).rpc(
        "initialize",
        {
            "protocolVersion": version,
            "capabilities": {},
            "clientInfo": {"name": "mehamakor-mcp-journey", "version": "1.0"},
        },
    )
    return str(result["protocolVersion"])


def check_versions(url: str, add: Add) -> bool:
    ok = True
    for version in CLIENT_VERSIONS:
        try:
            agreed = initialize(url, version)
        except McpError as exc:
            # Stop at the first broken connect: on 07/12 each hung call held a
            # server slot for its whole timeout, so more tries add load.
            add(FAIL, f"MCP initialize, client version {version}", str(exc))
            return False
        verdict = PASS if agreed == version else FAIL
        ok = ok and verdict == PASS
        add(
            verdict,
            f"MCP initialize, client version {version}",
            f"server agreed {agreed}",
        )
    return ok


def _first_orderable(s: Session, slugs: list[str]) -> tuple[str, dict[str, Any]] | None:
    for slug in slugs[:MENU_TRIES]:
        menu = s.tool("get_order_menu", {"slug": slug})
        if menu.get("takes_orders") and menu.get("products"):
            return slug, menu
    return None


def _cart_item(menu: dict[str, Any]) -> dict[str, Any] | None:
    """One in-stock product, with enough units to reach the minimum order."""
    for product in menu["products"]:
        variants = [v for v in product.get("variants") or [] if v.get("in_stock", True)]
        if not product.get("in_stock", True) or (
            product.get("variants") and not variants
        ):
            continue
        price = (variants[0] if variants else product).get("price_ils") or 0
        minimum = menu.get("min_order_ils") or 0
        qty = min(99, max(1, math.ceil(minimum / price))) if price else 1
        item: dict[str, Any] = {"product_id": product["id"], "qty": qty}
        if variants:
            item["variant_id"] = variants[0]["id"]
        return item
    return None


def check_journey(url: str, add: Add) -> None:
    s = Session(url, CLIENT_VERSIONS[-1])
    try:
        names = {t["name"] for t in s.rpc("tools/list")["tools"]}
        missing = JOURNEY_TOOLS - names
        add(
            FAIL if missing else PASS,
            "MCP tools/list has the ordering tools",
            f"missing {sorted(missing)}" if missing else f"{len(names)} tools",
        )
        if missing:
            return
        found = s.tool("search_businesses", {"limit": 20})
        slugs = [r["slug"] for r in found["results"] if r.get("slug")]
        add(
            PASS if slugs else FAIL,
            "MCP search_businesses finds businesses",
            f"total {found.get('total')}, returned {len(slugs)}",
        )
        if not slugs:
            return
        biz = s.tool("get_business", {"slug": slugs[0]})
        add(
            PASS if biz.get("url") else FAIL,
            "MCP get_business answers with a page URL",
            f"{slugs[0]} -> {biz.get('url')}",
        )
        orderable = _first_orderable(s, slugs)
        if orderable is None:
            add(
                SKIP,
                "MCP get_order_menu + quote_order",
                f"none of the first {min(len(slugs), MENU_TRIES)} businesses takes "
                "orders on the site, so no cart was priced. NOT a pass.",
            )
            return
        slug, menu = orderable
        item = _cart_item(menu)
        pickup = any(
            slot.get("fulfilment") == "pickup" for slot in menu.get("slots") or []
        )
        if item is None or not pickup:
            add(
                SKIP,
                "MCP quote_order",
                f"{slug} takes orders but has no in-stock product or no pickup slot "
                "(a delivery quote needs a city in its zone). NOT a pass.",
            )
            return
        quote = s.tool(
            "quote_order", {"slug": slug, "items": [item], "fulfilment": "pickup"}
        )
        total = quote.get("total_ils")
        add(
            PASS if isinstance(total, (int, float)) and total > 0 else FAIL,
            "MCP quote_order prices a cart",
            f"{slug}: {item['qty']} unit(s), total {total} ILS",
        )
    except McpError as exc:
        add(FAIL, "MCP journey", str(exc))


# The read-only tools outside the ordering journey (Sapir 16/12/2026). Each is
# called once with no filters and its answer is checked, not only that it
# came back: the shape a client reads, counts that agree, every link on the
# site. An empty list is a fact (no group buy open today), not a failure.
LISTING_TOOLS = (
    "search_events",
    "search_experiences",
    "search_group_buys",
    "search_rescue_bags",
    "search_recipes",
)
# The site has 21 categories (16/12/2026); fewer than 5 means the list broke.
MIN_CATEGORIES = 5


def site_prefix(mcp_url: str) -> str:
    """The site the server links to: the origin of the MCP URL, so a run
    against staging or localhost checks its own links."""
    from urllib.parse import urlsplit

    parts = urlsplit(mcp_url)
    return f"{parts.scheme}://{parts.netloc}/"


def listing_problems(body: dict[str, Any], site: str) -> list[str]:
    """What is wrong with one search_* answer; empty means right."""
    results = body.get("results")
    total = body.get("total")
    if not isinstance(results, list) or not isinstance(total, int):
        return [f"no results list or total (keys {sorted(body)[:6]})"]
    problems = []
    if body.get("returned") != len(results):
        problems.append(f"returned={body.get('returned')} but {len(results)} results")
    if len(results) > total:
        problems.append(f"{len(results)} results but total={total}")
    # A result may have no page (a recipe with no business): url is None.
    off_site = [
        r["url"]
        for r in results
        if r.get("url") is not None and not str(r["url"]).startswith(site)
    ]
    if off_site:
        problems.append(
            f"{len(off_site)} result(s) without a site URL, e.g. {off_site[0]!r}"
        )
    return problems


def _tool_once_more(s: Session, name: str, arguments: dict[str, Any]) -> Any:
    """One retry: a single 5xx on one of six calls must not page the
    every-30-minutes uptime alert."""
    try:
        return s.tool(name, arguments)
    except McpError:
        time.sleep(2)
        return s.tool(name, arguments)


def check_other_tools(url: str, add: Add) -> None:
    s = Session(url, CLIENT_VERSIONS[-1])
    site = site_prefix(url)
    try:
        cats = _tool_once_more(s, "list_categories", {}).get("categories") or []
        add(
            PASS if len(cats) >= MIN_CATEGORIES else FAIL,
            "MCP list_categories lists the categories",
            f"{len(cats)} categories (at least {MIN_CATEGORIES} expected)",
        )
    except McpError as exc:
        add(FAIL, "MCP list_categories", str(exc))
    for name in LISTING_TOOLS:
        try:
            body = _tool_once_more(s, name, {})
        except McpError as exc:
            add(FAIL, f"MCP {name}", str(exc))
            continue
        problems = listing_problems(body, site)
        add(
            FAIL if problems else PASS,
            f"MCP {name} answers in shape",
            "; ".join(problems) if problems else f"total {body['total']}",
        )


def run(url: str, add: Add) -> None:
    """Every check, reported through `add(verdict, name, measured)`."""
    if check_versions(url, add):
        check_journey(url, add)
        check_other_tools(url, add)
    else:
        add(
            SKIP,
            "MCP journey",
            "initialize failed, so the journey did not run. NOT a pass.",
        )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="AI-ordering journey over MCP (MEH-2109).")
    ap.add_argument("--mcp-url", default=DEFAULT_MCP_URL)
    args = ap.parse_args(argv)
    rows: list[str] = []

    def add(verdict: str, name: str, measured: str) -> None:
        rows.append(verdict)
        print(f"  [{verdict:4}] {name}\n         └─ {measured}")

    print(f"\nMCP ordering journey · {args.mcp_url}\n")
    run(args.mcp_url, add)
    failed = rows.count(FAIL)
    print(f"\n{len(rows)} lines · {failed} FAIL · {rows.count(SKIP)} SKIP")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
