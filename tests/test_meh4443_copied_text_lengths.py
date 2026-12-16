"""MEH-4443: a column that stores a copy of another column is at least as long.

Measured 16/12/2026: ``producer_name_change_requests.current_name`` was 100
while ``producers.name`` is 200, so a business with a longer name could not
file a name-change request at all (Postgres refused the copy, 22001). The
same shape cut ``rescue_offers.item_name`` (120, copied from
``products.name`` 200, sliced ``[:120]`` in code) and the order buyer name
(120, copied from ``users.name`` 200).

Each pair below is (copy, source). A new copy column goes into ``PAIRS``.
"""

from __future__ import annotations

import pytest
from sqlalchemy import String

from app.models.models import Base

# (copy table.column, source table.column)
PAIRS: list[tuple[str, str]] = [
    ("producer_name_change_requests.current_name", "producers.name"),
    ("producer_name_change_requests.requested_name", "producers.name"),
    ("rescue_offers.item_name", "products.name"),
    ("product_orders.customer_name", "users.name"),
    ("product_order_repeats.customer_name", "users.name"),
]


def _length(ref: str) -> int:
    table, column = ref.split(".")
    col = Base.metadata.tables[table].c[column]
    assert isinstance(col.type, String), f"{ref} is not a String column"
    assert col.type.length, f"{ref} has no length"
    return col.type.length


@pytest.mark.parametrize(("copy", "source"), PAIRS, ids=[p[0] for p in PAIRS])
def test_copy_column_fits_its_source(copy: str, source: str) -> None:
    assert _length(copy) >= _length(source), (
        f"{copy} ({_length(copy)}) is shorter than {source} "
        f"({_length(source)}): a real value cannot be copied into it"
    )


@pytest.mark.parametrize("schema_name", ["EventCreate", "EventUpdate"])
def test_event_location_sanitizer_keeps_the_column_length(schema_name: str) -> None:
    """The schemas used to cut events.location at 200 while the column holds 300."""
    from app.schemas import events

    schema = getattr(events, schema_name)
    location = "א" * 300
    field = schema.model_fields["location"]
    assert field is not None
    # Run only the location validators, so the test does not depend on the
    # schema's other required fields.
    out = schema.__pydantic_validator__.validate_assignment(
        schema.model_construct(), "location", location
    )
    assert out.location == location
    assert Base.metadata.tables["events"].c["location"].type.length == 300
