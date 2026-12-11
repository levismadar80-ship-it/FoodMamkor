"""Owner new-registration email: the «spots left» line agrees with the count.

Cold read 10/12 (MEH-4320): «נשארו 1 מקומות» read wrong. Pure function, no DB.
"""

import pytest

from app.services.registration_emails import (
    OwnerNewEmail,
    compose_owner_new_registration,
)


def _mail(spots_left):
    return compose_owner_new_registration(
        OwnerNewEmail(
            title="סדנת לחם",
            name="דנה",
            phone="0501234567",
            email="d@example.com",
            spots_left=spots_left,
            manage_url="https://example.com/m",
        )
    )


@pytest.mark.parametrize(
    "left, line",
    [
        (0, "לא נשארו מקומות"),
        (1, "נשאר מקום אחד"),
        (2, "נשארו 2 מקומות"),
        (12, "נשארו 12 מקומות"),
    ],
)
def test_spots_line_matches_the_count(left, line):
    mail = _mail(left)
    assert line in mail.body
    assert line in mail.html


def test_no_cap_has_no_spots_line():
    assert "מקום" not in _mail(None).body
