"""MEH-3135: «ביטול» after a heart is emptied.

The removal happens at once and its answer carries what the save held. Sent
back with the next save, the business returns with its update settings, its
push subscription and its place in the list. A plain save still starts with
updates off (MEH-3222).
"""

from datetime import datetime, timedelta, timezone

from conftest import auth_header, make_producer, make_user

from app.models import Favorite, FavoriteAlert, SavedItem
from app.models.utc_datetime import as_utc
from app.utils.clock import utc_now

PUSH = {
    "endpoint": "https://fcm.googleapis.com/fcm/send/abc",
    "keys": {"p256dh": "BOr7Xf0aYQ1j2k3l4m5n6o7p8q9r0s", "auth": "a1b2c3d4e5f6g7h8"},
}
SAVED = datetime(2026, 1, 5, 9, 30, tzinfo=timezone.utc)


def _saved(db, *, phone="0521234567", alert=None):
    user = make_user(db, email="undo@example.com")
    user.phone = phone
    producer = make_producer(db, name="Farm Undo")
    db.add(Favorite(user_id=user.id, producer_id=producer.id, created_at=SAVED))
    if alert is not None:
        db.add(FavoriteAlert(user_id=user.id, producer_id=producer.id, **alert))
    db.commit()
    return user, producer, f"/users/me/favorites/{producer.id}"


def _remove(client, url, user):
    r = client.delete(url, headers=auth_header(user))
    assert r.status_code == 200, r.text
    return r.json()["undo"]


def test_undo_brings_back_the_settings_the_push_and_the_place(client, db):
    kept = {
        "notify_new_product": False,
        "notify_new_event": True,
        "notify_new_post": False,
        "whatsapp_opt_in": True,
        "push_subscription": PUSH,
    }
    user, producer, url = _saved(db, alert=kept)
    before = client.get(f"{url}/alerts", headers=auth_header(user)).json()

    undo = _remove(client, url, user)
    db.expire_all()
    assert db.query(Favorite).count() == 0
    assert db.query(FavoriteAlert).count() == 0

    r = client.post(url, json=undo, headers=auth_header(user))
    assert r.status_code == 201, r.text
    db.expire_all()
    assert client.get(f"{url}/alerts", headers=auth_header(user)).json() == before
    assert db.query(FavoriteAlert).one().push_subscription == PUSH
    assert as_utc(db.query(Favorite).one().created_at) == SAVED


def test_undo_of_a_save_without_updates_leaves_them_off(client, db):
    user, _, url = _saved(db)
    undo = _remove(client, url, user)
    assert undo["alerts"] is None
    assert client.post(url, json=undo, headers=auth_header(user)).status_code == 201
    db.expire_all()
    assert db.query(FavoriteAlert).count() == 0


def test_a_plain_save_after_a_removal_still_starts_with_updates_off(client, db):
    user, _, url = _saved(db, alert={"notify_new_event": True})
    _remove(client, url, user)
    assert client.post(url, headers=auth_header(user)).status_code == 201
    db.expire_all()
    assert db.query(FavoriteAlert).count() == 0
    assert as_utc(db.query(Favorite).one().created_at) > SAVED


def test_an_old_endpoint_that_is_no_push_service_does_not_block_the_undo(client, db):
    user, _, url = _saved(db, alert={"push_subscription": {"endpoint": "fan"}})
    undo = _remove(client, url, user)
    assert undo["alerts"]["push_subscription"] is None
    assert client.post(url, json=undo, headers=auth_header(user)).status_code == 201


def test_the_undo_body_cannot_point_the_server_elsewhere(client, db):
    """SSRF: the body comes from the browser, so it meets the same check."""
    user, _, url = _saved(db)
    _remove(client, url, user)
    bad = {"alerts": {"push_subscription": {**PUSH, "endpoint": "https://169.254.169.254/x"}}}
    assert client.post(url, json=bad, headers=auth_header(user)).status_code == 422
    db.expire_all()
    assert db.query(Favorite).count() == 0


def test_no_whatsapp_without_a_phone_and_no_date_in_the_future(client, db):
    user, _, url = _saved(db, phone=None)
    _remove(client, url, user)
    body = {
        "saved_at": (utc_now() + timedelta(days=9)).isoformat(),
        "alerts": {"whatsapp_opt_in": True},
    }
    assert client.post(url, json=body, headers=auth_header(user)).status_code == 201
    db.expire_all()
    assert db.query(FavoriteAlert).one().whatsapp_opt_in is False
    assert as_utc(db.query(Favorite).one().created_at) <= utc_now()


def test_a_made_up_first_year_is_not_a_server_error(client, db):
    user, _, url = _saved(db, alert={})
    _remove(client, url, user)
    body = {"saved_at": "0001-01-01T00:00:00+02:00"}
    assert client.post(url, json=body, headers=auth_header(user)).status_code == 201


def test_undo_never_changes_a_save_that_is_already_back(client, db):
    user, _, url = _saved(db, alert={"notify_new_event": True})
    undo = _remove(client, url, user)
    client.post(url, headers=auth_header(user))  # she tapped the heart again
    assert client.post(url, json=undo, headers=auth_header(user)).status_code == 201
    db.expire_all()
    assert db.query(Favorite).count() == 1
    assert db.query(FavoriteAlert).count() == 0


def test_another_person_gets_nothing_from_a_removal(client, db):
    _, _, url = _saved(db, alert={"notify_new_event": True})
    other = make_user(db, email="other@example.com")
    r = client.delete(url, headers=auth_header(other))
    assert r.status_code == 404
    assert "undo" not in r.json()


def test_a_saved_recipe_returns_to_its_place(client, db):
    from test_meh2557_saved_items_api import _recipe

    user = make_user(db, email="recipe@example.com")
    recipe = _recipe(db, make_producer(db, name="Farm Recipe"))
    db.add(SavedItem(user_id=user.id, item_type="recipe", item_id=recipe.id, created_at=SAVED))
    db.commit()
    url = f"/users/me/saved/recipe/{recipe.id}"
    undo = _remove(client, url, user)
    assert client.post(url, json=undo, headers=auth_header(user)).status_code == 201
    db.expire_all()
    assert as_utc(db.query(SavedItem).one().created_at) == SAVED
