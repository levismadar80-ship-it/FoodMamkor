"""ASVS 5.0 V3.5.1 / V3.5.3: another site cannot make a visitor's browser
sign her out or use up her verification link."""

from datetime import timedelta

import pytest

from app.models import User
from app.services import one_time_secret
from app.utils.clock import utc_now
from tests.conftest import make_user

TOKEN = "dummy-verify-4467"
OTHER_SITE = {"sec-fetch-site": "cross-site"}
FROM_THE_SITE = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors"}


@pytest.fixture
def waiting(db) -> User:
    user = make_user(db, email_verified=False)
    user.email_verify_token = one_time_secret.token_hash(TOKEN)
    user.email_verify_expires = utc_now() + timedelta(hours=1)
    db.commit()
    return user


def _verified(db, user) -> bool:
    db.refresh(user)
    return bool(user.email_verified)


def test_a_form_on_another_site_cannot_sign_her_out(client):
    res = client.post("/auth/logout", headers=OTHER_SITE)
    assert res.status_code == 403
    assert "set-cookie" not in res.headers


def test_the_site_itself_signs_her_out(client):
    assert client.post("/auth/logout", headers=FROM_THE_SITE).status_code == 204
    # A browser that does not send the header.
    assert client.post("/auth/logout").status_code == 204


def test_another_site_cannot_use_the_link(client, db, waiting):
    body = {"token": TOKEN}
    res = client.post("/auth/verify-email", json=body, headers=OTHER_SITE)
    assert res.status_code == 403
    assert not _verified(db, waiting)
    res = client.post("/auth/verify-email", json=body, headers=FROM_THE_SITE)
    assert res.status_code == 200
    assert _verified(db, waiting)


@pytest.mark.parametrize(
    "headers",
    [
        OTHER_SITE | {"sec-fetch-mode": "no-cors"},  # an image on another page
        {"sec-fetch-site": "none", "sec-fetch-mode": "navigate"},  # address bar
    ],
)
def test_the_old_get_answers_only_the_sites_own_code(client, db, waiting, headers):
    url = f"/auth/verify-email?token={TOKEN}"
    assert client.get(url, headers=headers).status_code == 403
    assert not _verified(db, waiting)
    assert client.get(url, headers=FROM_THE_SITE).status_code == 200
    assert _verified(db, waiting)
