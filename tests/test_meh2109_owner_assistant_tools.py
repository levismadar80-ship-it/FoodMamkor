"""MEH-2109 (20/12/2026): the dashboard assistant gets the owner MCP tools.

What is held here: the model reads her page through the tools; a change comes
back as a preview and nothing is saved; a confirm the model sends itself is
dropped; only the confirm route (her button) applies it, once, with the same
arguments; and the tool list the model sees has no confirm field at all.
"""

from __future__ import annotations

import inspect
from types import SimpleNamespace

import pytest

from conftest import make_producer, make_user

from app.config import settings
from app.routers import chat, chat_owner
from app.schemas.owner_chat import OwnerChatRequest, OwnerConfirmRequest
from app.services import mcp_customer_details
from app.services import owner_assistant_tools as tools

NEW_SHORT = "לחם מחמצת שנאפה הבוקר"


def _owner(db):
    producer = make_producer(db, status="approved")
    producer.short_description = "ישן"
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


def _request():
    return SimpleNamespace(
        headers={}, client=SimpleNamespace(host="203.0.113.71"), state=SimpleNamespace()
    )


def _scripted(monkeypatch, rounds):
    """A client that answers each create() with the next round's blocks."""
    calls: list[dict] = []
    queue = list(rounds)

    class _Client:
        class messages:  # mirrors the SDK attribute name
            @staticmethod
            def create(**kwargs):
                calls.append(kwargs)
                return SimpleNamespace(content=queue.pop(0) if queue else [])

    monkeypatch.setattr(chat, "_get_client", lambda: _Client())
    monkeypatch.setattr(chat, "_global_chat_allowed", lambda: True)
    return calls


def _use(name, tool_input, use_id="tu_1"):
    return SimpleNamespace(type="tool_use", name=name, input=tool_input, id=use_id)


def _text(text):
    return SimpleNamespace(type="text", text=text)


def _ask(db, user, text):
    body = OwnerChatRequest(messages=[{"role": "user", "content": text}])
    return inspect.unwrap(chat_owner.owner_chat)(_request(), body, user, db)


def _confirm(db, user, change, **override):
    body = OwnerConfirmRequest(
        tool=override.get("tool", change.tool),
        arguments=override.get("arguments", change.arguments),
        confirm_token=change.confirm_token,
    )
    return inspect.unwrap(chat_owner.owner_chat_confirm)(_request(), body, user, db)


def _tool_results(call):
    return [
        block
        for message in call["messages"]
        if message["role"] == "user" and isinstance(message["content"], list)
        for block in message["content"]
    ]


def test_the_model_reads_her_page_through_a_tool(db, monkeypatch):
    user, producer = _owner(db)
    calls = _scripted(
        monkeypatch,
        [[_use("get_my_profile", {})], [_text("התיאור הקצר שלכם: ישן")]],
    )
    out = _ask(db, user, "מה כתוב בתיאור הקצר?")
    assert out.reply == "התיאור הקצר שלכם: ישן"
    assert out.change is None
    results = _tool_results(calls[1])
    assert len(results) == 1 and results[0]["tool_use_id"] == "tu_1"
    assert results[0]["is_error"] is False
    assert "ישן" in results[0]["content"]


def test_a_change_is_a_preview_and_saves_nothing(db, monkeypatch):
    user, producer = _owner(db)
    calls = _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("התיאור הקצר ישתנה מ«ישן» ל«" + NEW_SHORT + "».")],
        ],
    )
    out = _ask(db, user, "תשני את התיאור הקצר")
    assert out.change is not None
    assert out.change.tool == "update_business_profile"
    assert out.change.arguments == {"short_description": NEW_SHORT}
    assert out.change.confirm_token
    # After the preview the model only writes words.
    assert calls[1]["tool_choice"] == {"type": "none"}
    # The model never sees the token.
    assert out.change.confirm_token not in _tool_results(calls[1])[0]["content"]
    db.refresh(producer)
    assert producer.short_description == "ישן"


def test_a_confirm_the_model_sends_itself_is_dropped(db, monkeypatch):
    user, producer = _owner(db)
    _scripted(
        monkeypatch,
        [
            [
                _use(
                    "update_business_profile",
                    {
                        "short_description": NEW_SHORT,
                        "confirm": True,
                        "confirm_token": "1.x",
                    },
                )
            ],
            [_text("הנה השינוי")],
        ],
    )
    out = _ask(db, user, "תשני ותשמרי")
    assert out.change is not None
    assert "confirm" not in out.change.arguments
    db.refresh(producer)
    assert producer.short_description == "ישן"


def test_her_button_applies_the_change_once(db, monkeypatch):
    user, producer = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("הנה השינוי")],
        ],
    )
    change = _ask(db, user, "תשני את התיאור הקצר").change
    first = _confirm(db, user, change)
    assert first.ok is True
    db.refresh(producer)
    assert producer.short_description == NEW_SHORT
    # A second press of the same button (a lost answer, a double tap) says
    # «saved», never «not saved», and does not run the tool again.
    monkeypatch.setattr(tools, "_call_tool", lambda *_a, **_k: pytest.fail("ran twice"))
    again = _confirm(db, user, change)
    assert (again.ok, again.reply) == (True, chat_owner.LINES["he"]["change_saved"])


def test_a_second_press_while_the_first_ones_pings_run_says_saved(db, monkeypatch):
    """Review 27/12: the save commits, then its pings run before the answer.
    A press in that time used to meet a spent token and say «not saved»."""
    from app.services import mcp_owner_page_writes

    user, producer = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("הנה השינוי")],
        ],
    )
    change = _ask(db, user, "תשני את התיאור הקצר").change
    during = []
    real = mcp_owner_page_writes._run_after_commit

    def slow_pings(tasks):
        during.append(_confirm(db, user, change))
        real(tasks)

    monkeypatch.setattr(mcp_owner_page_writes, "_run_after_commit", slow_pings)
    assert _confirm(db, user, change).ok is True
    assert [(o.ok, o.reply) for o in during] == [
        (True, chat_owner.LINES["he"]["change_saved"])
    ]


def test_a_used_button_sent_with_other_arguments_is_not_taken_as_saved(db, monkeypatch):
    user, producer = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("הנה השינוי")],
        ],
    )
    change = _ask(db, user, "תשני את התיאור הקצר").change
    assert _confirm(db, user, change).ok is True
    out = _confirm(db, user, change, arguments={"short_description": "משהו אחר"})
    assert (out.ok, out.reply) == (False, chat_owner.LINES["he"]["change_stale"])
    db.refresh(producer)
    assert producer.short_description == NEW_SHORT


def test_the_button_refuses_arguments_other_than_the_preview(db, monkeypatch):
    user, producer = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("הנה השינוי")],
        ],
    )
    change = _ask(db, user, "תשני את התיאור הקצר").change
    out = _confirm(db, user, change, arguments={"short_description": "משהו אחר"})
    assert out.ok is False
    db.refresh(producer)
    assert producer.short_description == "ישן"


def test_the_button_refuses_a_read_tool(db):
    user, _ = _owner(db)
    change = SimpleNamespace(tool="get_my_profile", arguments={}, confirm_token="1.x")
    assert _confirm(db, user, change).ok is False


def test_another_owners_token_does_not_pass(db, monkeypatch):
    user, producer = _owner(db)
    other, _ = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("הנה השינוי")],
        ],
    )
    change = _ask(db, user, "תשני את התיאור הקצר").change
    assert _confirm(db, other, change).ok is False


def test_two_changes_in_one_round_keep_only_the_first(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(
        monkeypatch,
        [
            [
                _use("update_business_profile", {"short_description": NEW_SHORT}, "a"),
                _use("update_business_profile", {"owner_bio": "אופה"}, "b"),
            ],
            [_text("הנה השינוי")],
        ],
    )
    out = _ask(db, user, "תשני שני דברים")
    assert out.change.arguments == {"short_description": NEW_SHORT}
    second = [r for r in _tool_results(calls[1]) if r["tool_use_id"] == "b"][0]
    assert second["is_error"] is True


def test_the_model_sees_no_confirm_field():
    for tool in tools.model_tools():
        props = tool["input_schema"].get("properties", {})
        assert "confirm" not in props and "confirm_token" not in props, tool["name"]
        assert "confirm" not in tool["input_schema"].get("required", [])
    assert tools.WRITE_TOOLS and tools.READ_TOOLS
    assert not tools.WRITE_TOOLS & tools.READ_TOOLS


def test_a_change_with_no_words_shows_no_button(db, monkeypatch):
    user, producer = _owner(db)
    _scripted(
        monkeypatch,
        [[_use("update_business_profile", {"short_description": NEW_SHORT})], []],
    )
    out = _ask(db, user, "תשני את התיאור הקצר")
    assert out.change is None
    assert out.reply == chat_owner.LINES["he"]["failed"]


def test_an_oversized_arguments_body_is_refused_before_any_tool_runs(db):
    import pytest
    from pydantic import ValidationError

    from app.schemas.owner_chat import ARGUMENTS_MAX_BYTES, OwnerConfirmRequest

    ok = {"short_description": "x" * 100}
    OwnerConfirmRequest(tool="update_business_profile", arguments=ok, confirm_token="t")
    big = {"description": "א" * ARGUMENTS_MAX_BYTES}
    with pytest.raises(ValidationError):
        OwnerConfirmRequest(
            tool="update_business_profile", arguments=big, confirm_token="t"
        )


def test_a_long_result_is_shrunk_to_valid_json_and_says_so():
    import json

    rows = [{"id": i, "note": "ח" * 200} for i in range(200)]
    text = tools._fit({"next_step": "tell her", "orders": rows})
    data = json.loads(text)
    assert len(text) <= tools.RESULT_MAX
    assert data["truncated"] is True
    assert data["next_step"] == "tell her"
    assert 0 < len(data["orders"]) < 200


def test_a_short_result_is_left_alone():
    import json

    data = json.loads(tools._fit({"next_step": "x", "orders": [1, 2, 3]}))
    assert data == {"next_step": "x", "orders": [1, 2, 3]}


def test_a_crashed_tool_gets_its_own_line_not_the_stale_one(db, monkeypatch):
    user, _producer = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("הנה השינוי")],
        ],
    )
    change = _ask(db, user, "תשני את התיאור הקצר").change
    monkeypatch.setattr(
        tools,
        "_call_tool",
        lambda *_a, **_k: ({"error": "boom", "crashed": True}, True),
    )
    out = _confirm(db, user, change)
    assert out.ok is False
    assert out.reply == chat_owner.LINES["he"]["change_failed"]
    assert out.reply != chat_owner.LINES["he"]["change_stale"]


def test_a_tool_answer_that_is_not_applied_is_not_reported_as_saved(db, monkeypatch):
    user, _producer = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("update_business_profile", {"short_description": NEW_SHORT})],
            [_text("הנה השינוי")],
        ],
    )
    change = _ask(db, user, "תשני את התיאור הקצר").change
    monkeypatch.setattr(
        tools, "_call_tool", lambda *_a, **_k: ({"preview": True}, False)
    )
    out = _confirm(db, user, change)
    assert out.ok is False
    assert out.reply == chat_owner.LINES["he"]["change_stale"]


def test_customer_name_and_notes_never_reach_the_model(db, monkeypatch):
    """PR 6979 privacy review: no consent screen in the dashboard chat, so the
    order tools' customer text stays out of what the model reads."""
    from _test_meh3263_order_route__common import Shop, stored_order

    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    shop = Shop(db)
    order = stored_order(
        db, shop, note="אלרגיה לבוטנים, לבן שלי", owner_note="רגישה לגלוטן"
    )
    calls = _scripted(
        monkeypatch,
        [[_use("get_order", {"order_id": str(order.id)})], [_text("יש הזמנה")]],
    )
    _ask(db, shop.owner, "מה בהזמנה?")
    content = _tool_results(calls[1])[0]["content"]
    assert str(order.id) in content  # the tool ran and answered
    assert "דנה לוי" not in content
    assert "אלרגיה לבוטנים" not in content
    assert "רגישה לגלוטן" not in content
    assert mcp_customer_details.DASHBOARD_HIDDEN in content


def test_line_and_owner_notes_are_hidden_but_a_proposal_note_is_kept(db):
    chat_ctx = tools.dashboard_context(db, *_owner(db))
    out = mcp_customer_details.guarded(
        lambda _ctx, _arguments: {
            "items": [{"name": "חלה", "note": "בלי שומשום, לאמא"}],
            "owner_note": "אישרתי בטלפון",
            "proposal": {"note": "אפשר בשעה 10"},
            "customer_name": None,
        }
    )(chat_ctx, {})
    assert out["items"][0]["note"] == mcp_customer_details.DASHBOARD_HIDDEN
    assert out["items"][0]["name"] == "חלה"
    assert out["owner_note"] == mcp_customer_details.OWNER_NOTE_HIDDEN
    assert out["proposal"]["note"] == "אפשר בשעה 10"
    assert out["customer_name"] is None
