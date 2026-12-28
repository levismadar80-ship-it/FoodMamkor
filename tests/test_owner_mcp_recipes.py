"""Owner MCP: list, add, edit and delete the business's recipes, preview then
confirm, through the dashboard's own recipe paths (refs MEH-2109; Sapir
13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp»)."""

from app.models.models import ProducerRecipe
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok


def _verdict(monkeypatch, status):
    import app.routers.producer_recipes as router_mod

    result = {"status": status, "reason": None, "suggestion": None}
    monkeypatch.setattr(router_mod, "validate_producer_recipe", lambda _: result)
    monkeypatch.setattr(router_mod, "auto_publishable", lambda v: status == "APPROVED")


def _setup(client, db):
    shop = Shop(db)
    shop.owner.email_verified = True
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, tokens["access_token"]


def _recipe(db, shop, **over):
    row = ProducerRecipe(
        producer_id=shop.producer.id,
        title=over.pop("title", "חלת מחמצת קלאסית"),
        ingredients="קמח, מים, מלח, מחמצת",
        instructions="לערבב, ללוש, להתפיח ולאפות.",
        moderation_status=over.pop("moderation_status", "approved"),
        published=over.pop("published", True),
        **over,
    )
    db.add(row)
    db.commit()
    return row


def _new(**over):
    return {
        "title": "עוגת תפוחים של סבתא",
        "ingredients": "תפוחים, קמח, סוכר, ביצים",
        "instructions": "לקלף, לערבב, לאפות שעה ב-180 מעלות.",
        "servings": 8,
        **over,
    }


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def test_list_shows_her_recipes_with_ids_and_status(client, db):
    shop, token = _setup(client, db)
    shop.producer.slug = "bakery-mcp-recipes"
    shown = _recipe(db, shop)
    _recipe(db, shop, title="ריבת תותים", moderation_status="pending", published=False)
    out = _ok(_call(client, token, "list_my_recipes", {}))
    by_id = {r["recipe_id"]: r for r in out["recipes"]}
    assert by_id[str(shown.id)]["published"] is True
    assert by_id[str(shown.id)]["url"].endswith(
        f"/bakery-mcp-recipes/recipes/{shown.id}"
    )
    [waiting] = [r for r in out["recipes"] if r["status"] == "pending"]
    assert waiting.get("url") is None


def test_add_publishes_only_after_the_confirm(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    shop, token = _setup(client, db)
    preview = _ok(_call(client, token, "create_recipe", _new()))
    assert preview["before"] == {"recipes": 0}
    assert "check" in preview["note"]
    assert db.query(ProducerRecipe).count() == 0
    out = _ok(_confirm(client, token, "create_recipe", _new()))
    assert out["recipe"]["published"] is True and out["recipe"]["servings"] == 8
    assert db.query(ProducerRecipe).one().producer_id == shop.producer.id


def test_a_flagged_text_waits_for_a_person(client, db, monkeypatch):
    _verdict(monkeypatch, "FLAGGED")
    _, token = _setup(client, db)
    out = _ok(_confirm(client, token, "create_recipe", _new()))
    assert out["recipe"]["status"] == "pending"
    assert out["recipe"]["published"] is False


def test_a_rejected_text_saves_nothing(client, db, monkeypatch):
    _verdict(monkeypatch, "REJECTED")
    _, token = _setup(client, db)
    preview = _ok(_call(client, token, "create_recipe", _new()))
    confirmed = {**_new(), "confirm": True, "confirm_token": preview["confirm_token"]}
    _error(_call(client, token, "create_recipe", confirmed))
    assert db.query(ProducerRecipe).count() == 0


def test_another_business_product_cannot_be_linked(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    _, token = _setup(client, db)
    other = Shop(db)
    args = _new(product_ids=[str(other.bread.id)])
    _error(_confirm(client, token, "create_recipe", args))
    assert db.query(ProducerRecipe).count() == 0


def test_edit_changes_only_what_she_named(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    shop, token = _setup(client, db)
    row = _recipe(db, shop)
    args = {"recipe_id": str(row.id), "servings": 4}
    preview = _ok(_call(client, token, "update_recipe", args))
    assert preview["before"] == {"servings": None}
    assert "note" not in preview  # a number is not a text: no new check
    out = _ok(_confirm(client, token, "update_recipe", args))
    assert out["recipe"]["servings"] == 4
    assert out["recipe"]["title"] == "חלת מחמצת קלאסית"


def test_a_text_edit_says_it_is_checked_again(client, db, monkeypatch):
    _verdict(monkeypatch, "FLAGGED")
    shop, token = _setup(client, db)
    row = _recipe(db, shop)
    args = {"recipe_id": str(row.id), "title": "חלת מחמצת מלאה"}
    assert "check" in _ok(_call(client, token, "update_recipe", args))["note"]
    out = _ok(_confirm(client, token, "update_recipe", args))
    assert (out["recipe"]["status"], out["recipe"]["published"]) == ("pending", False)


def test_an_edit_in_between_stales_the_token(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    shop, token = _setup(client, db)
    row = _recipe(db, shop)
    args = {"recipe_id": str(row.id), "servings": 4}
    preview = _ok(_call(client, token, "update_recipe", args))
    row.cook_time_min = 50
    db.commit()
    stale = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    _error(_call(client, token, "update_recipe", stale))
    db.expire_all()
    assert db.get(ProducerRecipe, row.id).servings is None


def test_delete_happens_only_after_the_confirm(client, db):
    shop, token = _setup(client, db)
    row = _recipe(db, shop)
    args = {"recipe_id": str(row.id)}
    preview = _ok(_call(client, token, "delete_recipe", args))
    assert "cannot be undone" in preview["action"]
    assert db.query(ProducerRecipe).count() == 1
    _ok(_confirm(client, token, "delete_recipe", args))
    assert db.query(ProducerRecipe).count() == 0


def test_another_business_recipe_is_unreachable(client, db):
    _, token = _setup(client, db)
    other = Shop(db)
    theirs = _recipe(db, other)
    for tool in ("update_recipe", "delete_recipe"):
        args = {
            "recipe_id": str(theirs.id),
            **({"servings": 2} if tool == "update_recipe" else {}),
        }
        assert "No recipe" in _error(_call(client, token, tool, args))
    assert db.query(ProducerRecipe).count() == 1


def test_every_rejected_try_counts_against_the_dashboard_limit(client, db, monkeypatch):
    """A rejected text keeps its token, and each try is one AI check: every
    try counts, as the dashboard route's 10/hour counts it (review 14/12)."""
    _verdict(monkeypatch, "REJECTED")
    _, token = _setup(client, db)
    preview = _ok(_call(client, token, "create_recipe", _new()))
    confirmed = {**_new(), "confirm": True, "confirm_token": preview["confirm_token"]}
    for _ in range(10):
        assert "Too many tries" not in _error(
            _call(client, token, "create_recipe", confirmed)
        )
    assert "Too many tries" in _error(_call(client, token, "create_recipe", confirmed))
