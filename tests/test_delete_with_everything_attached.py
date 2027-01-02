"""Delete a person and a business that have one row in EVERY table (MEH-4467).

A bug that came back often: a new table points at a user or a business, or
holds an email or a phone, and nobody thought of it at deletion. The delete
answered 500 (#1428, #3765), a phone or an email stayed behind (#4577), or the
public address passed to someone else (#3781).

The rows are built from the SQLAlchemy metadata, so a table added tomorrow is
in the test with no edit here. When it fails on a new table:
  - «cannot fill»: add the column to VALUES;
  - «still holds» / «outlives»: clean the table in the deletion code, or, if the
    row is kept on purpose, add it to KEPT with where that was decided.

What each table's own cleanup does in detail stays in its own tests
(test_meh3252_pii_after_account_delete, test_meh2503_delete_with_group_buys …).
"""

import itertools
import re
import uuid
from datetime import date, datetime, time, timedelta, timezone

import pytest
from app.database import Base
from app.models.models import User
from app.services.producer_approval import _mint_slug_if_absent
from conftest import auth_header, make_producer, make_user, verify_phone
from psycopg2.errors import UniqueViolation
from sqlalchemy import JSON, CheckConstraint, String, inspect, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

TABLES = Base.metadata.tables
NOW = datetime.now(timezone.utc)
FK_ROOTS = ("users", "producers")

# A text column named like this holds a contact, and gets the person's own.
CONTACT = re.compile(r"(^|_)(email|phone)$")
# ... except here, where the contact is the business's.
BUSINESS_CONTACT = {"phone_otp_tokens", "producer_locations", "billing_receipt_details"}

_codes = itertools.count(1000)

# Only what the types, foreign keys and `x IN (...)` checks cannot tell.
# A function gets (person, business); None leaves a link empty.
VALUES = {
    "billing_adjustments": {"kind": "manual"},
    "billing_receipts": {"document_url": "https://example.com/r"},
    "billing_state_changes": {"from_state": "launch", "to_state": "notice"},
    "billing_statements": {"month": date(2026, 1, 1), "total_agorot": 2},
    "group_buy_commits": {"pickup_code": lambda p, b: str(next(_codes))},
    "outreach_leads": {"phone": None},  # the business it is about, not a person
    "producer_order_destinations": {
        "channel": "email",
        "address": lambda p, b: p.email,
    },
    # An open order refuses the deletion of its business (409, MEH-3262).
    # A gift is a name and a phone together (product_orders_gift_check).
    "product_orders": {
        "status": lambda p, b: "handed" if b.doomed else "pending",
        "gift_recipient_name": "נועה",
    },
    "registrations": {"experience_id": None},
    "reports": {"target_kind": "business"}
    | dict.fromkeys(("recipe_id", "experience_id", "event_id", "group_buy_id")),
    "rescue_offers": {"item_name": "לחם"},
    "rescue_orders": {"pickup_code": lambda p, b: str(next(_codes))},
    # One post a day on the site's own account.
    "social_posts": {
        "scheduled_for": lambda p, b: NOW + timedelta(days=next(_codes) - 1000)
    },
}

# Written by the delete itself, so no row can be there before it: why, and
# which test reads what becomes of it.
WRITTEN_BY_THE_DELETE = {
    "billing_last_letters": "the last summary's address (services/billing_closing.py "
    "_keep_address); tests/test_meh3180_left_open.py",
}
# Rows that outlive their person or business on purpose: why, and where decided.
KEPT = dict.fromkeys(
    (
        "billable_events",
        "billing_account_entries",
        "billing_adjustments",
        "billing_notices",
        "billing_payment_requests",
        "billing_receipts",
        "billing_state_changes",
        "billing_statements",
        "billing_tracks",
    ),
    "bookkeeping records, seven years (docs/data/retention.tsv; privacy page, \"retention.billing\")",
) | {
    "category_requests": "which categories were asked for (docs/data/retention.tsv)",
    "contact_messages": "what another person wrote to us about the business: it loses "
    "the link and goes a year after it was sent (docs/data/retention.tsv; privacy "
    "page, \"retention.body\"; revision e4a7c1d9b526). Her own go by her address",
    "email_events": "a delivery event with no address (docs/data/retention.tsv)",
    "email_outbox": "see KEPT_CONTACT",
    "holiday_campaigns": "the site's own mailings (docs/data/retention.tsv)",
    "outreach_leads": "the lead is about a business; only the suggester's details go "
    "(user_deletion._erase_contact_trail)",
    "retired_slugs": "the address must never pass to another business (docs/data/retention.tsv)",
    "social_posts": "kept for a takedown request (docs/data/retention.tsv)",
}
# The same, for a column that still holds the contact.
KEPT_CONTACT = {
    "email_outbox.to_email": "an unsent email keeps its address until it is sent or "
    "dropped, two days at most (privacy page, \"items.messages\"; services/email_outbox.py)",
} | dict.fromkeys(
    ("registrations.email", "registrations.phone"),
    "handed to the business for that date, deleted 30 days after it "
    "(privacy page, \"items.registrations\"; user_deletion._erase_contact_trail)",
)

# What a deletion may change in a row that is not hers.
RECOUNTED = {
    "producers": {"avg_rating", "reviews_count", "updated_at"},
    "rescue_offers": {"qty_left", "updated_at"},
    # MEH-4467 (31): the place she held is offered to whoever waits next.
    "group_buy_waitlist": {"offered_at", "updated_at"},
}
# Deleting her business also takes the owner's second sign-in step
# (admin.admin_delete_producer, admin_passkey.forget_all).
GOES_WITH_THE_ROLE = {"admin_passkeys", "admin_recovery_codes"}


class Party:
    """A user or a business, with the contact that must vanish with it."""

    def __init__(self, row, number: str, doomed: bool):
        self.id, self.doomed = row.id, doomed
        self.email = f"zq{number}@marker.example"
        self.digits = number  # the part every notation of the number shares
        self.phone = f"972{number}"


def reaches(table) -> frozenset:
    """Which of person / business a row of ``table`` hangs on, at any depth."""
    if table.name in FK_ROOTS:
        return frozenset([table.name])
    parents = {fk.column.table for c in table.c for fk in _links(table, c)}
    found = {root for parent in parents for root in reaches(parent)}
    if table.name not in BUSINESS_CONTACT and any(_is_contact(c) for c in table.c):
        found.add("users")
    return frozenset(found)


def _links(table, column):
    """The foreign keys to follow: not one VALUES leaves empty, nor a self-link."""
    if VALUES.get(table.name, {}).get(column.name, "") is None:
        return []
    return [fk for fk in column.foreign_keys if fk.column.table is not table]


def _is_contact(column) -> bool:
    return isinstance(column.type, String) and bool(CONTACT.search(column.name))


def _by_type(column):
    """A legal value for a required column, from its CHECK list or its type."""
    listed = rf"\b{column.name} IN \('([^']+)'"
    for rule in column.table.constraints:
        sql = str(rule.sqltext) if isinstance(rule, CheckConstraint) else ""
        if found := re.search(listed, sql):
            return found[1]
    if isinstance(column.type, JSON):
        return {}
    kind = getattr(column.type, "impl_instance", column.type).python_type
    late = bool(re.search(r"end|expires|until|deadline", column.name))
    if kind is str:
        return uuid.uuid4().hex[: column.type.length or 32]
    if kind is bytes:
        return uuid.uuid4().bytes
    if kind is uuid.UUID:
        return uuid.uuid4()
    soon = NOW + timedelta(days=1, hours=late)
    moments = {datetime: soon, date: soon.date(), time: time(10 + late)}
    return moments[kind] if kind in moments else kind(1)


class Attached:
    """One row per table for each person × business pair, made on demand."""

    def __init__(self, db):
        self.db = db
        self.rows = {}  # (table name, person, business) -> the row as inserted

    def add(self, table, person, business):
        roots = reaches(table)
        person = person if "users" in roots else None
        business = business if "producers" in roots else None
        key = (table.name, person, business)
        if table.name in FK_ROOTS:
            return {"id": (person or business).id}
        if key not in self.rows:
            try:
                values = self._values(table, person, business)
                with self.db.begin_nested():
                    row = self.db.execute(
                        table.insert().values(values).returning(*table.c)
                    )
                    self.rows[key] = dict(row.mappings().one())
            except IntegrityError as error:
                # One row per business: the first person's row stands for both.
                twins = [
                    row
                    for (name, _, where), row in self.rows.items()
                    if name == table.name and where is business
                ]
                if not (isinstance(error.orig, UniqueViolation) and twins):
                    self._cannot_fill(table, error.orig)
                return twins[0]
            except (SQLAlchemyError, TypeError, ValueError) as error:
                self._cannot_fill(table, error)
        return self.rows[key]

    def _cannot_fill(self, table, error):
        pytest.fail(f"cannot fill \"{table.name}\": add an override to VALUES. {error}")

    def _values(self, table, person, business):
        given = VALUES.get(table.name, {})
        holder = business if table.name in BUSINESS_CONTACT else person
        values = {}
        for column in table.c:
            if column.name in given:
                value = given[column.name]
                value = value(person, business) if callable(value) else value
            elif links := _links(table, column):
                target = links[0].column
                value = self.add(target.table, person, business)[target.name]
            elif _is_contact(column):
                value = holder.email if column.name.endswith("email") else holder.phone
            elif (
                column.nullable
                or column.default is not None
                or column.server_default is not None
                or column is table.autoincrement_column
            ):
                continue
            else:
                value = _by_type(column)
            values[column.name] = value
        return values


def _stored(db, table_name, row):
    """The row as it is now, or None."""
    table = TABLES[table_name]
    match = [c == row[c.name] for c in inspect(table).primary_key]
    found = db.execute(table.select().where(*match)).mappings().first()
    return found and dict(found)


def _holding(db, needles) -> set:
    """«table.column» of every place in the database that holds a needle."""
    found = set()
    for name in inspect(db.connection()).get_table_names():
        hits = db.execute(
            text(
                f'SELECT DISTINCT e.key FROM "{name}" t, jsonb_each_text(to_jsonb(t)) e '
                "WHERE lower(e.value) LIKE ANY(:needles)"
            ),
            {"needles": [f"%{n}%" for n in needles]},
        )
        found |= {f"{name}.{column}" for (column,) in hits}
    return found


def _person(db, number, doomed, business=None):
    user = make_user(db, role="producer" if business else "consumer")
    party = Party(user, number, doomed)
    user.email, user.phone = party.email, f"0{number}"
    user.producer_id = business and business.id
    verify_phone(user)
    return party


def _business(db, number, doomed):
    producer = make_producer(db, name=f"Marker Farm {uuid.uuid4().hex[:6]}")
    party = Party(producer, number, doomed)
    producer.phone, producer.contact_email = f"0{number}", party.email
    _mint_slug_if_absent(db, producer)
    party.name, party.slug = producer.name, producer.slug
    db.commit()
    return party


@pytest.mark.parametrize(
    "door", ["own-account", "owner-account", "admin-user", "admin-business"]
)
def test_delete_with_a_row_in_every_table(client, db, door):
    person_goes = door != "admin-business"
    other_business = _business(db, "501999002", False)
    business = _business(db, "507777003", True) if door != "own-account" else None
    person = _person(db, "508888001", person_goes, business)
    other_person = _person(db, "502999004", False)
    attached = Attached(db)
    for table in Base.metadata.sorted_tables:
        if table.name in FK_ROOTS or not reaches(table):
            continue
        if table.name in WRITTEN_BY_THE_DELETE:
            continue
        for who in (person, other_person):
            for where in filter(None, (business, other_business)):
                attached.add(table, who, where)
    db.commit()
    gone = [p for p in (person, business) if p and p.doomed]
    # The accounts and businesses that stay are other people's rows too.
    attached.rows |= {
        ("users", other_person, None): {"id": other_person.id},
        ("producers", None, other_business): {"id": other_business.id},
    }
    before = {
        key: _stored(db, key[0], row)
        for key, row in attached.rows.items()
        if not {*key[1:]} & {*gone}
        and not (key[1] is person and key[0] in GOES_WITH_THE_ROLE)
    }

    admin = auth_header(make_user(db, role="admin"))
    if door.endswith("account"):
        me = auth_header(db.get(User, person.id))
        r = client.post(
            "/auth/me/delete", json={"password": "Zx7Yp9Mq2Lr4"}, headers=me
        )
    elif door == "admin-user":
        r = client.delete(f"/admin/users/{person.id}", headers=admin)
    else:
        r = client.delete(f"/admin/producers/{business.id}", headers=admin)
    assert r.status_code == 200, r.text
    db.rollback()

    needles = [n for p in gone for n in (p.email, p.digits)]
    left = {c for c in _holding(db, needles) if c not in KEPT_CONTACT}
    assert not left, f"still holds the contact of whoever was deleted: {sorted(left)}"

    outlives = {
        name
        for (name, who, where), row in attached.rows.items()
        if (where in gone or (who in gone and where is None))
        and name not in KEPT
        and _stored(db, name, row)
    }
    assert not outlives, f"outlives its person or business: {sorted(outlives)}"

    changed = {}
    for key, row in before.items():
        now = _stored(db, key[0], row) or {}
        ignored = RECOUNTED.get(key[0], set())
        if diff := {c for c in row if now.get(c) != row[c]} - ignored:
            changed[key[0]] = sorted(diff)
    assert not changed, f"another person's rows changed: {changed}"

    if business:
        heir = make_producer(db, name=business.name)
        _mint_slug_if_absent(db, heir)
        assert heir.slug != business.slug, (
            "the public address passed to another business"
        )
