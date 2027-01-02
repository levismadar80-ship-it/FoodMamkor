"""Who may show a seller's number, and how (Sapir 28/12/2026, MEH-4467).

For an exempt dealer the business number IS her ID number. The law wants it
before an order and in the record after it, not in every message, and nothing
should call it «ת״ז». It once went out in the «ההזמנה נשלחה» email too, and
no check asked why. Here every function that reads it is named with its
reason: a new reader fails until somebody writes down who sees it.
"""

from __future__ import annotations

import ast
import json
from pathlib import Path

from app.services import product_order_copy as copy

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "backend/app"
NAMES = {
    "business_id_number",
    "seller_details",
    "seller_id_number",
    "seller_line",
    "SELLER_LINE",
    "SELLER_LINE_NO_NUMBER",
    # The address the owner typed for the same details (31/12/2026): can be a home.
    "seller_address",
    # Small wrappers around the above: a new email could call one of these.
    "seller_text",
    "_group_seller_line",
    "_place_seller_line",
    "_seller_or_404",
}
# The column, the request and answer shapes, and field docs hold the name only.
SHAPES = ("models/", "schemas/")

READERS = {
    # A buyer, before the deal (Consumer Protection Law s.14ג)
    "routers/group_buys.py:group_buy_seller",
    "routers/registrations.py:_seller_or_404",
    "routers/rescue.py:rescue_offer_seller",
    "services/mcp_customer_signups.py:_seller",
    "routers/product_order_offer.py:get_order_seller",
    "routers/registrations.py:event_seller",
    "routers/registrations.py:experience_seller",
    # A buyer, once, in the record after it
    "services/signup_writes.py:_place_seller_line",
    "services/signup_writes.py:_queue_experience_visitor_mail",
    "services/signup_writes.py:sign_up_for_event",
    "services/group_buy_join_mails.py:_confirm_join",
    "services/group_buy_join_mails.py:_maybe_notify_funded",
    "services/group_buy_join_mails.py:_notify_late_joiner",
    "services/group_buy_join_mails.py:_group_seller_line",
    "services/product_order_outbox.py:_confirmed_email",
    "services/product_order_outbox.py:_ready_email",
    "services/product_order_views.py:_BuyerFacts.view",
    "services/rescue_notify.py:queue_reservation_email",
    "services/rescue_notify.py:seller_text",
    # The owner herself, or an admin acting for her
    "routers/admin_order_on_behalf.py:_state",
    "routers/admin_order_on_behalf.py:put_orders_on_behalf",
    "routers/product_order_offer.py:get_my_order_menu_preview",
    "services/mcp_output_docs_owner.py:<module>",
    "services/mcp_owner_order_settings.py:<module>",
    "services/product_order_guards.py:default_order_settings",
    "services/product_order_views.py:_settings",
    # Nobody: is there a number at all, or a step on the way to the above
    "content_checks.py:<module>",
    "services/approved_edit_moderation.py:<module>",  # which text the AI check reads
    # MEH-3216: is the number she typed now the one already saved?
    "services/mcp_owner_order_settings.py:tool_update_order_settings.check",
    "services/product_order_guards.py:apply_order_settings",
    # A hand-over clears it, and shows it to nobody
    "services/business_owner.py:_forget_where_the_money_goes",
    "services/edit_conflict.py:<module>",
    "services/mcp_owner_order_settings.py:_order_blockers",
    "services/producer_listing.py:site_orders_condition",
    "services/product_order_copy.py:<module>",
    "services/product_order_copy_en.py:<module>",
    # Owner preview formats SELLER_LINE_NO_NUMBER with the business name only.
    "services/product_order_customer_messages.py:customer_messages",
    "services/product_order_menu.py:_set_up_for_orders",
    "services/product_order_menu.py:seller_address",
    "services/product_order_menu.py:seller_id_number",
    "services/seller_details.py:needs_seller_number",
    "services/seller_details.py:seller_details",
    "services/seller_details.py:seller_line",
}


def _named(node: ast.AST) -> str | None:
    match node:
        case ast.Name(id=name) | ast.Attribute(attr=name) | ast.keyword(arg=name):
            return name
        case ast.Constant(value=str(name)):
            return name
    return None


def _readers(tree: ast.AST) -> set[str]:
    """The functions whose own lines name the number; `<module>` for a line
    outside any function."""
    found: set[str] = set()

    def walk(node: ast.AST, path: list[str]) -> None:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
                walk(child, [*path, child.name])
                continue
            if _named(child) in NAMES:
                found.add(".".join(path) or "<module>")
            walk(child, path)

    walk(tree, [])
    return found


def test_every_reader_of_the_sellers_number_is_named_here():
    found = {
        f"{rel}:{name}"
        for file in APP.rglob("*.py")
        if not (rel := file.relative_to(APP).as_posix()).startswith(SHAPES)
        for name in _readers(ast.parse(file.read_text(encoding="utf-8")))
    }
    assert not found - READERS, (
        "a new place reads the seller's number, which can be her ID number. "
        "Does the reader need it there? If so, add it to READERS by who sees it"
    )
    assert not READERS - found, "no longer reads it: take it off the list"


def test_the_walk_sees_a_new_email_that_adds_the_number():
    tree = ast.parse(
        "def _hello_email(db, p):\n    return body(seller=seller_line(db, p))"
    )
    assert _readers(tree) == {"_hello_email"}


def test_nothing_a_buyer_reads_calls_the_number_an_id():
    texts = [copy.SELLER_LINE, copy.SELLER_LINE_NO_NUMBER]
    for locale in ("he", "en"):
        path = ROOT / f"frontend/messages/{locale}.json"
        seller = json.loads(path.read_text(encoding="utf-8"))["directory"]["seller"]
        texts += [seller["number"], seller["no_number_yet"]]
    for text in texts:
        assert not any(word in text for word in ("ת״ז", "ת.ז", "זהות", "ID"))
