"""MEH-1641: an access token copied out of the browser opens nothing.

The access token sits in localStorage, where any script on the page can read
it. What protects the account is that the token is bound to the HttpOnly
`__Secure-Fgp` cookie, which no script can read (ADR-048). That holds only
while every route that signs someone in mints a bound token: a token without
the claim is accepted without the cookie (`_check_fingerprint` fails open).
"""

import ast
import secrets
from pathlib import Path

from tests.conftest import make_user

APP = Path(__file__).resolve().parents[1] / "backend" / "app"
PASSWORD = secrets.token_urlsafe(12)


def _cookie(response, name):
    for raw in response.headers.get_list("set-cookie"):
        if raw.startswith(f"{name}="):
            first, *attributes = raw.split(";")
            return first.split("=", 1)[1], {a.strip().lower() for a in attributes}
    raise AssertionError(f"no {name} cookie on the response")


def test_a_stolen_token_is_refused_without_the_cookie(client, db):
    user = make_user(db, password=PASSWORD)
    login = client.post("/auth/login", json={"email": user.email, "password": PASSWORD})
    fingerprint, attributes = _cookie(login, "__Secure-Fgp")
    assert {"httponly", "secure"} <= attributes
    assert {"httponly", "secure"} <= _cookie(login, "__Secure-Refresh")[1]
    stolen = {"Authorization": f"Bearer {login.json()['access_token']}"}

    def me(cookies=None):
        client.cookies.clear()
        return client.get("/auth/me", headers=stolen, cookies=cookies).status_code

    assert me({"__Secure-Fgp": fingerprint}) == 200  # her own browser
    assert me() == 401
    assert me({"__Secure-Fgp": "0" * 100}) == 401
    client.cookies.clear()
    assert client.post("/auth/refresh", headers=stolen).status_code == 401


def _minting_calls():
    # Reads source because the property is «every caller, a new one included»;
    # a route nobody wrote a test for is exactly the one that would slip.
    for path in sorted(APP.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Call):
                name = getattr(node.func, "attr", getattr(node.func, "id", None))
                if name == "create_access_token":
                    yield f"{path.relative_to(APP)}:{node.lineno}", node


def test_every_sign_in_route_binds_its_token():
    calls = list(_minting_calls())
    # Control: an empty walk would pass the check below.
    assert any(where.startswith("services/login_session.py") for where, _ in calls)
    unbound = [
        where
        for where, call in calls
        if not any(
            k.arg == "fingerprint_hash"
            and not (isinstance(k.value, ast.Constant) and k.value.value is None)
            for k in call.keywords
        )
    ]
    assert unbound == [], (
        "create_access_token without fingerprint_hash: a stolen token from this "
        f"route would work on any computer (ADR-048): {unbound}"
    )
