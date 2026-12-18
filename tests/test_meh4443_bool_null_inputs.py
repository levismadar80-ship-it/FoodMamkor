"""MEH-4443 step C (C2): the five update fields that fed NULL into a boolean.

events.is_active, experiences.is_recurring, producers.grass_fed /
has_delivery / organic_certified are becoming NOT NULL. Their update schemas
took `null` and the setattr loops stored it; after NOT NULL that would be an
IntegrityError (500). `null` is now a 422, as `reservist_owned` already is.
Omitting the field still means "unchanged".
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.schemas.events import EventUpdate
from app.schemas.experiences import ExperienceUpdate
from app.schemas.producer import ProducerAdminUpdate, ProducerUpdate

CASES = [
    (EventUpdate, "is_active"),
    (ExperienceUpdate, "is_recurring"),
    (ProducerUpdate, "grass_fed"),
    (ProducerUpdate, "has_delivery"),
    (ProducerUpdate, "organic_certified"),
    (ProducerAdminUpdate, "has_delivery"),  # the MCP admin draft tool's schema
]


@pytest.mark.parametrize(("schema", "field"), CASES)
def test_null_is_rejected(schema, field):
    with pytest.raises(ValidationError) as caught:
        schema.model_validate({field: None})
    assert caught.value.errors()[0]["loc"] == (field,)


@pytest.mark.parametrize(("schema", "field"), CASES)
def test_a_bool_or_nothing_still_passes(schema, field):
    for value in (True, False):
        assert getattr(schema.model_validate({field: value}), field) is value
    assert field not in schema.model_validate({}).model_dump(exclude_unset=True)
