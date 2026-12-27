"""
Module:   chat_db_tools
Purpose:  The site chat's one live-data query of its own: the whole site's
          numbers (get_site_stats), which no public MCP tool answers. Every
          other lookup goes through services/chat_public_tools.py.
Touches:  DB tables producers, producer_categories, events — SELECT only, under the `mcp_reader`
          role (migrations a29c7a4a41e7 + c05dbc247ca1) inside a READ ONLY transaction with
          statement_timeout = 5s.
Does NOT: classify intent (chat_intent_router.py), format the answer or
          rate-limit (routers/chat.py), own the role DDL (the Alembic
          revision does; READER_ROLE_SQL here is the test-fixture mirror).
Related:  routers/events.py:81-114 (upcoming-events predicate reused here);
          services/chat_public_tools.py (caller).
History:  MEH-586 (creation, Chatbot v2 hybrid live-data); 27/12/2026, refs
          MEH-2109: the other three queries gave way to the public MCP tools.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.database import engine
from app.utils.clock import israel_today

logger = logging.getLogger(__name__)

#: Postgres role the query runs as. NOLOGIN: the app connects as its own
#: user and switches with SET LOCAL ROLE for the duration of one read-only
#: transaction. Same privilege boundary as a separate login user, with no
#: second credential to provision (MEH-586 decision 1, 27/10).
READER_ROLE = "mcp_reader"

#: Exactly the columns the role was granted (MEH-586: for four queries, one of
#: which is left; a narrower grant needs a migration) — COLUMN-level grants, so the
#: privilege layer itself keeps producers.phone / contact_email /
#: contact_name / address / whatsapp_group out of reach, not just the fixed
#: SQL below. No users / home_products / reports at all. Adding a column to
#: a tool query means adding it here AND in the migration (the drift test in
#: tests/test_chat_db_tools.py compares the two).
READER_COLUMNS: dict[str, tuple[str, ...]] = {
    # MEH-2952: is_test is granted by c05dbc247ca1, on top of a29c7a4a41e7.
    "producers": ("id", "name", "city", "slug", "status", "kind", "is_test"),
    "categories": ("id", "name", "slug"),
    "producer_categories": ("producer_id", "category_id"),
    "producer_locations": ("producer_id", "kind", "city"),
    "events": (
        "producer_id",
        "title",
        "event_date",
        "event_time",
        "city",
        "location",
        "category",
        "is_active",
    ),
}

#: One GRANT per table. Column for column, the union of the two migrations'
#: grants (a29c7a4a41e7 GRANTS + c05dbc247ca1 GRANT); the test compares sets.
READER_GRANTS = tuple(
    f"GRANT SELECT ({', '.join(cols)}) ON {table} TO {READER_ROLE}"
    for table, cols in READER_COLUMNS.items()
)

#: Hard ceiling on statement time. The card says 5s, no exception.
STATEMENT_TIMEOUT_MS = 5000

#: DDL mirror of migrations a29c7a4a41e7 + c05dbc247ca1, for the pytest fixture only (the
#: test schema comes from create_all, which creates no roles and no grants).
#: Idempotent AND race-safe: the role is cluster-wide, and CI's `-n auto`
#: workers (one database each, one cluster) can create it at the same
#: instant. A committed role raises duplicate_object; two creations racing
#: raise unique_violation on pg_authid_rolname_index — both are absorbed
#: (reproduced with 8 synchronised sessions, round-2 review 28/10).
# DO NOT import this from the migration — revisions stay self-contained.
READER_ROLE_SQL = (
    f"""
    DO $$
    BEGIN
        CREATE ROLE {READER_ROLE} NOLOGIN;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END
    $$;
    """,
    f"GRANT USAGE ON SCHEMA public TO {READER_ROLE}",
    *READER_GRANTS,
    f"""
    DO $$
    BEGIN
        GRANT {READER_ROLE} TO CURRENT_USER;
    EXCEPTION WHEN unique_violation OR duplicate_object THEN NULL;
    END
    $$;
    """,
)


class ChatDbToolError(RuntimeError):
    """Raised for any failure inside a tool. The caller falls open to the
    freeform chat flow — never a 5xx to the widget."""


@contextmanager
def reader_transaction() -> Iterator[Connection]:
    """One READ ONLY transaction as `mcp_reader` with a 5s statement cap.

    SET LOCAL scopes all three settings to this transaction, so the pooled
    connection returns to the pool untouched. Any exception rolls back and
    surfaces as ChatDbToolError.
    """
    try:
        with engine.connect() as conn, conn.begin():
            conn.execute(text("SET TRANSACTION READ ONLY"))
            conn.execute(text(f"SET LOCAL statement_timeout = {STATEMENT_TIMEOUT_MS}"))
            conn.execute(text(f"SET LOCAL ROLE {READER_ROLE}"))
            yield conn
    except ChatDbToolError:
        raise
    except Exception as exc:
        logger.warning("chat_db_tools: query failed (%s): %s", type(exc).__name__, exc)
        raise ChatDbToolError(str(exc)) from exc


# ADR-036 / MEH-2459: a business is `status='approved' AND kind='producer'`.
# An organizer row (kind='organizer', e.g. a market organizer) is a Producer
# only so its events have an owner; it is never counted or listed as a
# business. Mirrors producer_listing.is_business() — the events tool below
# deliberately does NOT use it (organizer events are the point of the kind).
# REUSES: backend/app/services/producer_listing.py:114
# MEH-2952: and not a seeded test row (`p.is_test`), as is_business() does.
_IS_BUSINESS = "p.status = 'approved' AND p.kind = 'producer' AND p.is_test IS FALSE"
# Events are listed for organizers too, so they skip _IS_BUSINESS, but a test
# row's events stay out (MEH-2952; events.py does the same).
_EVENT_OWNER_PUBLIC = "p.status = 'approved' AND p.is_test IS FALSE"


def get_site_stats() -> dict[str, Any]:
    with reader_transaction() as conn:
        producers = conn.execute(
            text(f"SELECT COUNT(*) FROM producers p WHERE {_IS_BUSINESS}")
        ).scalar_one()
        cities = conn.execute(
            text(
                f"""
                SELECT COUNT(DISTINCT p.city) FROM producers p
                WHERE {_IS_BUSINESS} AND p.city IS NOT NULL AND p.city <> ''
                """
            )
        ).scalar_one()
        categories = conn.execute(
            text(
                f"""
                SELECT COUNT(DISTINCT pc.category_id)
                FROM producer_categories pc
                JOIN producers p ON p.id = pc.producer_id
                WHERE {_IS_BUSINESS}
                """
            )
        ).scalar_one()
        events = conn.execute(
            text(
                f"""
                SELECT COUNT(*) FROM events e
                JOIN producers p ON p.id = e.producer_id
                WHERE e.is_active IS TRUE AND {_EVENT_OWNER_PUBLIC}
                  AND e.event_date >= :today
                """
            ),
            {"today": israel_today()},
        ).scalar_one()
    return {
        "approved_producers": int(producers),
        "cities": int(cities),
        "categories_in_use": int(categories),
        "upcoming_events": int(events),
    }
