"""MEH-4467: every form that creates a business offers every way customers can
reach it. The sign-up schema lacked «sold by other stores» for three weeks
because each form listed the ways by hand."""

import re

import pytest
from sqlalchemy import CheckConstraint

from app.models import Producer
from app.schemas.partner_stores import LOCATION_WAYS
from app.schemas.producer import ProducerAdminCreate
from app.schemas.registration import ProducerRegister


def test_the_list_is_the_database_rule():
    check = next(
        c for c in Producer.__table__.constraints
        if isinstance(c, CheckConstraint) and c.name == "producer_location_mode"
    )
    named = set(re.findall(r"[a-z_]{6,}", str(check.sqltext))) & set(Producer.__table__.columns.keys())
    assert named == set(LOCATION_WAYS)


@pytest.mark.parametrize("schema", [ProducerRegister, ProducerAdminCreate])
def test_both_create_forms_take_every_way(schema):
    assert set(LOCATION_WAYS) <= set(schema.model_fields)
