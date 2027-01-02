"""MEH-3455: the admin's Friday-mode switch reaches every visitor.

/admin/settings stores `friday_mode_override`, but until MEH-3455 nothing a
visitor loaded read it: the home page looked only at the admin's own
localStorage. The public GET /friday-mode is what the home page's server
shell now reads.
"""
from app.models.models import AdminSetting


def test_friday_mode_default_off(client):
    resp = client.get("/friday-mode")
    assert resp.status_code == 200
    assert resp.json() == {"override": False}


def test_friday_mode_on_after_the_admin_switch(client, db):
    db.add(AdminSetting(key="friday_mode_override", value="true"))
    db.commit()
    assert client.get("/friday-mode").json() == {"override": True}


def test_friday_mode_off_when_switched_back(client, db):
    db.add(AdminSetting(key="friday_mode_override", value="false"))
    db.commit()
    assert client.get("/friday-mode").json() == {"override": False}


def test_friday_mode_needs_no_sign_in(client, db):
    """A visitor has no token; the read must not ask for one."""
    db.add(AdminSetting(key="friday_mode_override", value="true"))
    db.commit()
    resp = client.get("/friday-mode", headers={})
    assert resp.status_code == 200
