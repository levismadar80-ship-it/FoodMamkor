# guard-ok: backend/pyproject.toml is edit-denied for CC; this file belongs in [tool.mypy].files (MEH-4467)
"""
Module:   retention_messages
Purpose:  The nightly deletes for tables that grow with every message, search
          and finished wait, and had no window until the table audit of
          23/12/2026 (ASVS 5.0 V14.2.4, Refs MEH-4467).
Touches:  DELETE on outbound_messages, inbound_messages, contact_messages,
          search_queries, delivery_waitlist, group_buy_waitlist and
          catalog_sync_runs, in batches, committing per batch; UPDATE on
          group_buy_commits (the note alone is cleared).
Does NOT: decide when to run or own the other windows (retention_purge.py calls
          purge_messages once a night); touch home_product_whatsapp_clicks
          (a rating hangs on its click, ON DELETE CASCADE).
Related:  app/services/retention_purge.py (run_purge);
          app/services/user_phone_verify.py::is_opted_out;
          docs/data/retention.tsv; tests/test_retention_messages.py.
History:  MEH-4467 (creation, 23/12/2026; the ceiling, 27/12/2026);
          MEH-4841 (the waitlist's year).

THE ONE PROPERTY THAT MATTERS
-----------------------------
«הסר» is not a flag: is_opted_out reads the LATEST WhatsApp message of a phone.
Deleting that message by age would quietly opt her back in. So the older
messages of a phone go first, and its latest one goes only when it is not an
opt-out word.

# DO NOT delete a phone's latest message without is_optout_word.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy import (
    or_,
    ColumnElement,
    CursorResult,
    delete,
    exists,
    func,
    select,
    update,
)
from sqlalchemy.orm import Session, aliased

from app.models.admin_ops import InboundMessage, OutboundMessage
from app.models.catalog_sync import CatalogSyncRun
from app.models.engagement import ContactMessage, DeliveryWaitlistEntry, SearchQuery
from app.models.events import GroupBuy, GroupBuyCommit, GroupBuyWaitlist
from app.services.delivery_waitlist import HOST_CONFIRM_TTL
from app.services.ops_alert import report_ops_alert
from app.services.user_phone_verify import TAP_BODY, is_optout_word

logger = logging.getLogger(__name__)

#: Rows per DELETE, so no batch holds a long lock on a live table.
BATCH_SIZE = 5000

#: The record of a WhatsApp we sent: the same 30 days as an email's. The admin
#: list reads 7 days, and Meta's receipts arrive within days.
OUTBOUND_RETENTION_DAYS = 30
#: Tables whose old rows are counted, not deleted, until Sapir says yes to the
#: list (her rule of 24/12/2026: a delete of existing data waits for her).
#: Empty: she approved the first delete.
COUNT_ONLY: frozenset[str] = frozenset()
#: The ceiling (MEH-4467, 27/12/2026): one night that would take at least this
#: many rows AND more than this share of a table is held, not run. A window
#: moves one day a night, so a normal night takes a thin slice; a wrong
#: condition or a wrong clock takes most of the table. Both numbers are needed:
#: in a small table one finished event is a large share.
CEILING_ROWS = 100
CEILING_SHARE = 1 / 3
#: Tables a person looked at and released. Reviewed in a PR like COUNT_ONLY;
#: take the name out again once the large night has run.
CEILING_RELEASED: frozenset[str] = frozenset()
#: What people wrote to us, by WhatsApp or the contact form.
CORRESPONDENCE_RETENTION_DAYS = 365
#: The admin's «חיפושים שלא מצאו כלום» reads 30 days.
SEARCH_RETENTION_DAYS = 90
#: A place on a delivery waitlist, answered or not: /privacy promises a year
#: from the request at the latest (MEH-4841, Sapir 25/12/2026).
DELIVERY_WAIT_MAX_DAYS = 365
#: A wait that ended: her one email went out, or the group buy closed.
FINISHED_WAIT_RETENTION_DAYS = 30
#: The window CatalogSyncRun's docstring promised.
SYNC_RUN_RETENTION_DAYS = 90


@dataclass(frozen=True)
class MessagesPurge:
    """Rows deleted per table in one run. `waiting`: the rows past their window
    in each COUNT_ONLY table, still there."""

    outbound: int = 0
    inbound: int = 0
    contact: int = 0
    searches: int = 0
    delivery_waits: int = 0
    group_buy_waits: int = 0
    sync_runs: int = 0
    commit_notes: int = 0
    waiting: tuple[tuple[str, int], ...] = ()


def _clear_commit_notes(db: Session, ended_before: datetime) -> int:
    """MEH-4467: what a member wrote to the business (an allergy, say) goes 30
    days after the group ended: its pickup, or its deadline with no pickup. The
    join itself stays. A cancelled group has nothing left to prepare, and its
    deadline can be months away, so its notes go the same night. Rolls back and re-raises on failure."""
    over = select(GroupBuy.id).where(
        or_(
            GroupBuy.status == "cancelled",
            func.greatest(GroupBuy.deadline, GroupBuy.pickup_ends_at) < ended_before,
        )
    )
    try:
        result = db.execute(
            update(GroupBuyCommit)
            .where(GroupBuyCommit.note.is_not(None))
            .where(GroupBuyCommit.group_buy_id.in_(over))
            .values(note=None)
            .execution_options(synchronize_session=False)
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return cast("CursorResult[Any]", result).rowcount or 0


def delete_where_in_batches(db: Session, model: Any, where: ColumnElement[bool]) -> int:
    """Delete the rows of `model` that match, BATCH_SIZE at a time, committing
    each batch. Rolls back and re-raises, so the session stays usable for the
    caller (MEH-1824)."""
    total = 0
    while True:
        ids = select(model.id).where(where).limit(BATCH_SIZE)
        try:
            result = db.execute(
                delete(model)
                .where(model.id.in_(ids.scalar_subquery()))
                .execution_options(synchronize_session=False)
            )
            db.commit()
        except Exception:
            db.rollback()
            raise
        deleted = cast("CursorResult[Any]", result).rowcount or 0
        total += deleted
        if deleted < BATCH_SIZE:
            return total


def held_by_ceiling(db: Session, model: Any, where: ColumnElement[bool]) -> bool:
    """True when this night's rows pass the ceiling: the caller then leaves the
    table alone, and one ops alert says how many rows wait. For tables that hold
    what a person gave us and that no other table can rebuild. Counters, codes
    and links turn over whole every night and do not ask."""
    table = str(model.__tablename__)
    if table in CEILING_RELEASED:
        return False
    due = db.scalar(select(func.count()).select_from(model).where(where)) or 0
    if due < CEILING_ROWS:
        return False
    total = db.scalar(select(func.count()).select_from(model)) or 0
    if due <= total * CEILING_SHARE:
        return False
    logger.error("[RETENTION-PURGE] %s held: %s of %s rows due", table, due, total)
    report_ops_alert(
        "purge-held",
        table,
        f"nightly purge held: {table}",
        {"rows_due": due, "rows_total": total},
    )
    return True


def _delete_or_count(
    db: Session, model: Any, where: ColumnElement[bool], waiting: dict[str, int]
) -> int:
    """Delete, or for a COUNT_ONLY table note the number in `waiting` and
    delete nothing."""
    table = str(model.__tablename__)
    if table not in COUNT_ONLY:
        return delete_where_in_batches(db, model, where)
    waiting[table] = (
        db.scalar(select(func.count()).select_from(model).where(where)) or 0
    )
    return 0


def _purge_inbound(db: Session, cutoff: datetime) -> int:
    """Two steps, in this order: every old message that newer words from the
    same phone follow, then an old message that is the phone's latest, unless
    it is an opt-out word. Between the steps, and after a crash between them,
    is_opted_out still answers as before."""
    newer = aliased(InboundMessage)
    followed = exists().where(
        newer.from_phone == InboundMessage.from_phone,
        newer.received_at > InboundMessage.received_at,
        newer.body != TAP_BODY,  # is_opted_out skips it too
    )
    old = InboundMessage.received_at < cutoff
    latest = db.execute(
        select(InboundMessage.id, InboundMessage.body).where(old, ~followed)
    ).all()
    ids = [row_id for row_id, body in latest if not is_optout_word(body)]
    # The opt-out words stay for good, so they do not count as due.
    if held_by_ceiling(
        db, InboundMessage, old & (followed | InboundMessage.id.in_(ids))
    ):
        return 0
    total = delete_where_in_batches(db, InboundMessage, old & followed)
    for start in range(0, len(ids), BATCH_SIZE):
        batch = ids[start : start + BATCH_SIZE]
        total += delete_where_in_batches(
            db, InboundMessage, InboundMessage.id.in_(batch)
        )
    return total


def _purge_contact(db: Session, cutoff: datetime) -> int:
    old = ContactMessage.created_at < cutoff
    if held_by_ceiling(db, ContactMessage, old):
        return 0
    return delete_where_in_batches(db, ContactMessage, old)


def _purge_sync_runs(db: Session, cutoff: datetime) -> int:
    """Finished runs past the window, except each connection's newest good
    one: catalog_ingest measures the next list against it, and without it a
    list that came back almost empty would be taken as real."""
    newest_ok = (
        select(CatalogSyncRun.id)
        .where(CatalogSyncRun.outcome == "ok")
        .distinct(CatalogSyncRun.connection_id)
        .order_by(CatalogSyncRun.connection_id, CatalogSyncRun.started_at.desc())
    )
    return delete_where_in_batches(
        db,
        CatalogSyncRun,
        (CatalogSyncRun.started_at < cutoff)
        & CatalogSyncRun.finished_at.is_not(None)
        & CatalogSyncRun.id.not_in(newest_ok),
    )


def purge_messages(db: Session, now: datetime) -> MessagesPurge:
    """One pass over the seven tables. `now` is injected by run_purge."""

    def ago(days: int) -> datetime:
        return now - timedelta(days=days)

    year_ago = ago(CORRESPONDENCE_RETENTION_DAYS)
    wait_over = ago(FINISHED_WAIT_RETENTION_DAYS)
    waiting: dict[str, int] = {}
    closed = select(GroupBuy.id).where(GroupBuy.deadline < wait_over)
    return MessagesPurge(
        outbound=_delete_or_count(
            db,
            OutboundMessage,
            OutboundMessage.created_at < ago(OUTBOUND_RETENTION_DAYS),
            waiting,
        ),
        inbound=_purge_inbound(db, year_ago),
        contact=_purge_contact(db, year_ago),
        searches=_delete_or_count(
            db,
            SearchQuery,
            SearchQuery.searched_at < ago(SEARCH_RETENTION_DAYS),
            waiting,
        ),
        # Someone who offered to host a pickup point stays past her email: the
        # business still sees her on its list. So does a row whose
        # host-confirmation link is still alive: she may offer long after her
        # email. Neither outlives the year.
        delivery_waits=delete_where_in_batches(
            db,
            DeliveryWaitlistEntry,
            (DeliveryWaitlistEntry.created_at < ago(DELIVERY_WAIT_MAX_DAYS))
            | (
                (DeliveryWaitlistEntry.notified_at < wait_over)
                & DeliveryWaitlistEntry.wants_to_host.is_(False)
                & (
                    DeliveryWaitlistEntry.host_confirm_sent_at.is_(None)
                    | (
                        DeliveryWaitlistEntry.host_confirm_sent_at
                        < now - HOST_CONFIRM_TTL
                    )
                )
            ),
        ),
        group_buy_waits=delete_where_in_batches(
            db, GroupBuyWaitlist, GroupBuyWaitlist.group_buy_id.in_(closed)
        ),
        sync_runs=_purge_sync_runs(db, ago(SYNC_RUN_RETENTION_DAYS)),
        commit_notes=_clear_commit_notes(db, wait_over),
        # Read last: the calls above fill it.
        waiting=tuple(sorted(waiting.items())),
    )
