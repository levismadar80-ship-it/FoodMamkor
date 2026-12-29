"""MEH-305 — Pydantic password field type.

Pydantic validators are sync, so deny-list / HIBP / reuse checks cannot
run here. This field enforces only the length floor at the schema layer
(min_length=12) — the rest run inside the handler via
`app.services.password_policy.validate_password` once MEH-306 wires it.

MEH-395: spaces around the password do not count toward the floor, so
"          aa" is rejected at the schema layer (2 chars) instead of reaching
the handler. The service counts the same way.

MEH-4467 (ASVS 5.0 V6.2.8): the value itself is passed on exactly as typed.
It used to be stripped here and not at login, so a password saved with a space
at its end never opened the account.
"""

from typing import Annotated

from pydantic import AfterValidator, Field
from pydantic_core import PydanticKnownError

# The one minimum: services/password_policy.py and the site read it too.
MIN_LENGTH = 12


def _outer_spaces_do_not_count(v: str) -> str:
    """Pydantic's own «too short» error, so every caller reads one shape."""
    if len(v.strip()) < MIN_LENGTH:
        raise PydanticKnownError("string_too_short", {"min_length": MIN_LENGTH})
    return v


PasswordField = Annotated[
    str,
    AfterValidator(_outer_spaces_do_not_count),
    Field(
        min_length=MIN_LENGTH,
        max_length=200,
        # MEH-3271: bcrypt refuses a NUL byte (auth.hash_password raises), which
        # was a 500 on signup and password change. No keyboard types one, so
        # pydantic's own pattern message is enough.
        pattern=r"^[^\x00]*$",
        description="Password — additional checks via password_policy service",
    ),
]
