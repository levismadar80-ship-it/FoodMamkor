"""
Module:   type_only_edits
Purpose:  The 29 places where the honest `| None` of a Mapped column made mypy object,
          and the comments that explained the old Column typing. Each edit changes a
          type, never a value: a cast, an annotation, or SQLAlchemy's documented
          `any_()` in place of the legacy ARRAY `.any()` (the same SQL).
Touches:  the files in EDITS. Every old text must occur exactly `count` times, else it stops
          and writes nothing.
Does NOT: hide a missing value: each cast sits after the check named beside it.
Run:      from backend/, after strip_unused_ignores.py.
"""

from pathlib import Path

import libcst as cst
from libcst.codemod import CodemodContext
from libcst.codemod.visitors import AddImportsVisitor

S, R = "app/services/", "app/routers/"
# file -> (imports to add, [(old, new[, count])])
EDITS = {
    S + "product_sale.py": ([("typing", "cast")], [
        # sale_running() is False without a price when there is no percent
        ("int(product.sale_price_agorot)\n        return", "int(cast(int, product.sale_price_agorot))\n        return"),
        ('"price_agorot": int(product.sale_price_agorot)', '"price_agorot": int(cast(int, product.sale_price_agorot))'),
        # sizes_now() gives prices only when there is a percent
        ('"percent": int(product.sale_percent)', '"percent": int(cast(int, product.sale_percent))'),
        # a running sale has a start
        ("started = product.sale_started_at if running else now", "started = cast(datetime, product.sale_started_at) if running else now"),
    ]),
    S + "city_centroid.py": ([("typing", "TypeGuard")], [
        ("def _usable(value: object) -> bool:", "def _usable(value: object) -> TypeGuard[float]:"),
    ]),
    S + "natural_search.py": ([("sqlalchemy", "any_")], [
        ("~Product.allergens.any(code)", "~(any_(Product.allergens) == code)"),
        ("~Product.may_contain.any(code)", "~(any_(Product.may_contain) == code)"),
    ]),
    S + "owner_products.py": ([("sqlalchemy", "any_")], [
        ("~Product.owner_edited_fields.any(OWNER_REMOVED)", "~(any_(Product.owner_edited_fields) == OWNER_REMOVED)"),
    ]),
    S + "experience_sessions.py": ([("typing", "cast")], [
        # its caller checks participants_count
        ("= int(ex.participants_count)", "= int(cast(int, ex.participants_count))"),
    ]),
    S + "social_post_queue.py": ([("collections.abc", "Callable")], [
        ('    checks = (\n        ("no consent"', '    checks: tuple[tuple[str, Callable[[], bool]], ...] = (\n        ("no consent"'),
    ]),
    S + "product_daily_stock.py": ([], [
        ("    products = {p.id: p for p in db.query(Product).filter(Product.id.in_(ids)).all()}\n    if not any(",
         "    products: dict[Any, Product] = {\n        p.id: p for p in db.query(Product).filter(Product.id.in_(ids)).all()\n    }\n    if not any("),
        ('"""The row\'s daily_limit as a plain int (the column is typed Column[int])."""', '"""The row\'s daily_limit as a plain int."""'),
        ("    value: Any = row.daily_limit\n", "    value = row.daily_limit\n"),
    ]),
    S + "product_order_menu.py": ([("sqlalchemy.orm", "InstrumentedAttribute")], [
        ("    alcohol_licensed: bool | ColumnElement[bool],\n", "    alcohol_licensed: bool | ColumnElement[bool] | InstrumentedAttribute[bool],\n"),
    ]),
    S + "product_order_actions.py": ([("typing", "cast")], [
        # a proposal carries its start and its end together
        ("order.slot_end = order.proposed_slot_end", "order.slot_end = cast(datetime, order.proposed_slot_end)"),
    ]),
    S + "product_order_buyer_answer.py": ([], [
        # buyer_answer and buyer_answer_at are written together
        ("said_at, marked_at = order.buyer_answer_at, order.closed_at", "said_at, marked_at = cast(datetime, order.buyer_answer_at), order.closed_at"),
    ]),
    S + "booking_cancellations.py": ([], [
        ("    by_event = {e.id: e for e in events}\n    by_ex = {", "    by_event: dict[Any, Event] = {e.id: e for e in events}\n    by_ex: dict[Any, Experience] = {"),
        ("list(by_event))\n    ] + [\n", "list(by_event))\n    ]\n    regs += [\n"),
    ]),
    S + "rescue_reads.py": ([("typing", "cast")], [
        # `cancelled` holds only orders with a cancelled_at
        ("max(o.cancelled_at for o in cancelled)", "max(cast(datetime, o.cancelled_at) for o in cancelled)"),
    ]),
    S + "holiday_order_by.py": ([], [
        ("int(settings[pid].auto_confirm_slot_cap)", "int(cast(int, settings[pid].auto_confirm_slot_cap))"),
    ]),
    S + "product_order_sweeper.py": ([("typing", "cast")], [
        # expire_due() picks only rows with an expires_at
        ("    if order is None or order.status not in EXPIRABLE or order.expires_at > now:",
         "    if (\n        order is None\n        or order.status not in EXPIRABLE\n        or cast(datetime, order.expires_at) > now\n    ):"),
    ]),
    S + "product_order_menu_view.py": ([("typing", "cast")], [
        # offers_shipping() is False without a fee
        ("int(row.shipping_fee_agorot)", "int(cast(int, row.shipping_fee_agorot))"),
    ]),
    S + "admin_producer_reads.py": ([("typing", "cast"), ("sqlalchemy", "UnaryExpression")], [
        ("        order_key = func.coalesce(", "        order_key: UnaryExpression[Any] = func.coalesce("),
        # the query keeps only rows with a licence date
        ("(producer.license_expires_at - today).days", "(cast(date, producer.license_expires_at) - today).days"),
    ]),
    S + "mcp_admin_draft_sections.py": ([], [
        ("    held = set(row.images or []) | {row.logo_url} if row else set()",
         "    held: set[str | None] = {*(row.images or []), row.logo_url} if row else set()"),
    ]),
    R + "admin_outreach.py": ([], [
        (") -> OutreachLeadOut:\n", ") -> OutreachLeadOut | OutreachLead:\n"),
    ]),
    R + "admin_kashrut.py": ([("typing", "cast"), ("datetime", "datetime")], [
        # the query keeps only rows with an expiry date
        ('producer.kashrut_expires_at.strftime("%d/%m/%Y")', 'cast(datetime, producer.kashrut_expires_at).strftime("%d/%m/%Y")'),
    ]),
    R + "reports.py": ([("typing", "cast"), ("datetime", "datetime")], [
        # created_at has a default; no writer sets NULL
        ('"created_at": r.created_at.isoformat(),\n        "target_kind"', '"created_at": cast(datetime, r.created_at).isoformat(),\n        "target_kind"'),
    ]),
    S + "listing_extra_filters.py": ([("sqlalchemy", "any_")], [
        ('ProducerLocation.place_features.any("accessible_entrance")', 'any_(ProducerLocation.place_features) == "accessible_entrance"'),
    ]),
    S + "group_buy_notifications.py": ([], [
        # only read; a caller hands list[CustomerEmail], a str that knows its language
        ("    participant_emails: list[str],\n", "    participant_emails: Collection[str],\n", 2),
    ]),
    # Comments that explained the old typing, false from now on.
    "app/auth.py": ([], [("        # Legacy Column[] typing (no Mapped[]); same idiom as auto_reply_watchdog.py:170.\n", "")]),
    S + "auto_reply_watchdog.py": ([], [
        ("        # MEH-738: the Column[...] assign/arg false-positives in this loop are\n        # mypy seeing the SQLAlchemy ORM descriptor type, not the instance\n        # value. Real fix = Mapped[] typing in models.py (out of MEH-738 scope).\n", ""),
    ]),
    S + "admin_pending_reminder.py": ([], [
        ("    # Producer is a legacy Column-typed model; mypy sees Column[...] on the\n    # instance, so the values are cast to what SQLAlchemy actually returns.\n", ""),
    ]),
    S + "nightly_reported.py": ([], [
        ("    # AdminSetting is a legacy Column-typed model: the value is a str at runtime.\n", ""),
    ]),
    S + "verify_session.py": ([], [
        ("            # The models are untyped Column[...] to mypy; the values are plain.\n", ""),
    ]),
    S + "mcp_owner_orders.py": ([], [
        ("            # Persisted Order timestamps are datetime values; the legacy\n            # model's class attributes are typed as SQLAlchemy Column.\n", ""),
    ]),
    S + "oauth_server.py": ([], [
        ("    # The legacy Column-style User model types this as Column[UUID].\n", "    # An owner grant: the caller has a business.\n"),
    ]),
    S + "search_service.py": ([], [
        ("    # Keyed by the row's id, which mypy sees as a Column, not a UUID.\n", ""),
    ]),
    S + "mcp_owner_tools.py": ([], [
        ("    # The legacy Column-style model types these as Column[str]; read as str.\n", ""),
    ]),
    S + "product_order_views.py": ([], [
        ("    # Legacy untyped model: read the columns as plain values.\n    address: str | None = loc.address\n    city: str | None = loc.city\n",
         "    address, city = loc.address, loc.city\n"),
    ]),
    S + "analytics.py": ([], [
        ("    # bool() because `User.producer_id` is a declarative Column: on an ORM\n    # *instance* the comparison is a plain UUID == UUID, but mypy types the\n    # attribute as Column[...] and reads the result as ColumnElement[bool].\n    # The declared `-> bool` is the contract; make it true at the type level\n    # too rather than leaving a new error in the (warn-only) mypy output.\n", ""),
    ]),
}


def main() -> None:
    out: dict[Path, str] = {}
    problems = []
    for name, (imports, edits) in EDITS.items():
        path = Path(name)
        text = path.read_text("utf-8")
        for old, new, *count in edits:
            want, have = (count or [1])[0], text.count(old)
            if have != want:
                problems.append(f"{name}: {have} of {want}: {old[:70]!r}")
            text = text.replace(old, new)
        if imports:
            ctx = CodemodContext()
            for module, obj in imports:
                AddImportsVisitor.add_needed_import(ctx, module, obj)
            text = AddImportsVisitor(ctx).transform_module(cst.parse_module(text)).code
        out[path] = text
    if problems:
        raise SystemExit("\n".join(problems))
    for path, text in out.items():
        path.write_text(text, "utf-8")
    print(f"{sum(len(e) for _, e in EDITS.values())} edits in {len(out)} files")


if __name__ == "__main__":
    main()
