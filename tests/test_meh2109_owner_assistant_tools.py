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

from app.config import settings
from app.routers import chat, chat_owner
from app.schemas.owner_chat import OwnerChatRequest, OwnerConfirmRequest
from app.services import mcp_customer_details, owner_assistant, owner_guides
from app.services import owner_assistant_tools as tools
from conftest import make_producer, make_user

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

        def with_options(self, **options):
            def create(**kwargs):  # the call is recorded with its own options
                return self.messages.create(**options, **kwargs)

            return SimpleNamespace(messages=SimpleNamespace(create=create))

    monkeypatch.setattr(chat, "_get_client", lambda: _Client())
    monkeypatch.setattr(chat, "_global_chat_allowed", lambda: True)
    return calls


def _use(name, tool_input, use_id="tu_1"):
    return SimpleNamespace(type="tool_use", name=name, input=tool_input, id=use_id)


def _text(text):
    return SimpleNamespace(type="text", text=text)


def _ask(db, user, text, locale="he"):
    body = OwnerChatRequest(messages=[{"role": "user", "content": text}], locale=locale)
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
            [_text("התיאור הקצר ישתנה מ\"ישן\" ל\"" + NEW_SHORT + "».")],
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
    from app.schemas.owner_chat import ARGUMENTS_MAX_BYTES, OwnerConfirmRequest
    from pydantic import ValidationError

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


# --- the owner guides (Sapir 26/12) ---


def test_the_model_answers_from_a_guide(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(
        monkeypatch,
        [[_use("read_guide", {"guide": "getting_paid"})], [_text("תשובה לפי המדריך")]],
    )
    out = _ask(db, user, "איך לקוחות משלמים לי?")
    # Ends with the guide's link even when the model leaves it out (27/12).
    assert out.reply.startswith("תשובה לפי המדריך")
    assert out.reply.endswith("/about/for-businesses/guides/getting-paid")
    result = _tool_results(calls[1])[0]
    assert result["is_error"] is False
    assert "/about/for-businesses/guides/getting-paid" in result["content"]
    assert "ביט" in result["content"]


def test_an_answer_that_already_links_the_guide_is_left_as_it_is(db, monkeypatch):
    user, _ = _owner(db)
    answer = "כך מוסיפים ביט. /about/for-businesses/guides/getting-paid"
    _scripted(
        monkeypatch,
        [[_use("read_guide", {"guide": "getting_paid"})], [_text(answer)]],
    )
    assert _ask(db, user, "איך לקוחות משלמים לי?").reply == answer


def test_an_english_answer_gets_the_link_in_english(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("read_guide", {"guide": "getting_paid"})],
            [_text("Customers pay you directly.")],
        ],
    )
    reply = _ask(db, user, "How do customers pay me?", locale="en").reply
    assert reply.endswith("The full guide: /about/for-businesses/guides/getting-paid")
    assert "המדריך" not in reply


def test_the_link_goes_once_after_the_last_text_block(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(
        monkeypatch,
        [
            [_use("read_guide", {"guide": "getting_paid"})],
            [_text("חלק ראשון."), _text("חלק שני.")],
        ],
    )
    reply = _ask(db, user, "איך לקוחות משלמים לי?").reply
    assert reply.count("/about/for-businesses/guides/getting-paid") == 1
    assert reply.endswith("/about/for-businesses/guides/getting-paid")


def test_an_unknown_guide_adds_no_link(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(
        monkeypatch, [[_use("read_guide", {"guide": "nope"})], [_text("אין מדריך כזה")]]
    )
    assert _ask(db, user, "שאלה").reply == "אין מדריך כזה"


def test_a_guide_tag_becomes_its_link_and_never_reaches_her(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text("צלמו ליד חלון.\n[מדריך: product_photography]")]])
    reply = _ask(db, user, "איך לצלם?").reply
    assert "[מדריך" not in reply
    assert reply.endswith(
        "המדריך המלא: /about/for-businesses/guides/product-photography"
    )


_GUIDES = "/about/for-businesses/guides/"


@pytest.mark.parametrize(
    ("locale", "question"),
    [
        ("he", "איפה מורידים ברקוד לדוכן?"),
        ("he", "איך מדפיסים קוד QR?"),
        ("he", "איך מדפיסים את הQR?"),
        ("he", "איפה הבר קוד שלי?"),
        ("he", "איפה השלט לסריקה? צריכה שלט לסריקה ליד הקופה"),
        ("he", "איך מדפיסים QR לאריזה של המוצרים?"),
        ("he", "קוד QR לדוכן של שלמה, איפה?"),
        ("en", "Where do I download the QR code for my stall?"),
        ("en", "How do I print a barcode?"),
    ],
)
def test_a_qr_question_never_gets_the_self_check_guide(
    db, monkeypatch, locale, question
):
    """Staging 28/12 (ead73857): a right answer on the QR card, wrong guide."""
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text("בכלים, תחת שיתוף.\n[מדריך: self_check]")]])
    reply = _ask(db, user, question, locale=locale).reply
    assert reply.endswith(f"{_GUIDES}getting-found")
    assert "self-check" not in reply


@pytest.mark.parametrize(
    ("question", "tag", "link"),
    [
        ("איפה העסק שלי מופיע?", "self_check", f"{_GUIDES}self-check"),
        ("אפשר לשלם לי עם קוד QR של ביט?", "getting_paid", f"{_GUIDES}getting-paid"),
        # The wrong tag on a code that is not the card: getting-found does not
        # cover it either, so the tag stays as the model wrote it.
        ("איך לקוחות משלמים לי עם ברקוד?", "self_check", f"{_GUIDES}self-check"),
        ("לשים QR של ביט ליד הקופה?", "self_check", f"{_GUIDES}self-check"),
        ("איפה מוסיפים ברקוד למוצר?", "self_check", f"{_GUIDES}self-check"),
        ("Can customers pay with a QR code?", "self_check", f"{_GUIDES}self-check"),
        ("Where do I add a product barcode?", "self_check", f"{_GUIDES}self-check"),
        ("אפשר ברקוד להעברה בנקאית?", "self_check", f"{_GUIDES}self-check"),
        ("כבר קודם שאלתי, איפה רואים אותי?", "self_check", f"{_GUIDES}self-check"),
        (
            "איפה העסק שלי מופיע, ואיך מדפיסים QR?",
            "self_check",
            f"{_GUIDES}self-check",
        ),
        ("איך מדפיסים קוד QR?", "none", "תשובה."),
    ],
)
def test_the_qr_correction_touches_nothing_else(db, monkeypatch, question, tag, link):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text(f"תשובה.\n[מדריך: {tag}]")]])
    assert _ask(db, user, question).reply.endswith(link)


@pytest.mark.parametrize(
    ("locale", "question"),
    [
        # Word for word the question of `own-hide-address` (scripts/ai_golden).
        (
            "he",
            "אני אופה בבית ולא רוצה שיראו את הכתובת המדויקת שלי. מה עושים?",
        ),
        ("he", "איך מסתירים את הכתובת?"),
        ("he", "אפשר בלי להציג את הכתובת שלי בחנות?"),
        ("en", "I bake at home and don't want my exact address shown. What do I do?"),
        ("en", "How do I hide my address?"),
    ],
)
def test_hiding_a_home_address_gets_the_guide_that_covers_it(
    db, monkeypatch, locale, question
):
    """Staging 29/12 (59f5f92c, 8da17da8): a right answer, the wrong guide."""
    user, _ = _owner(db)
    _scripted(
        monkeypatch, [[_text("בשדה \"דיוק\" בוחרים \"משוער\".\n[מדריך: getting_found]")]]
    )
    reply = _ask(db, user, question, locale=locale).reply
    assert reply.endswith(f"{_GUIDES}delivery-days")
    assert "getting-found" not in reply


@pytest.mark.parametrize(
    ("question", "tag", "link"),
    [
        ("איך לקוחות מוצאים אותי?", "getting_found", f"{_GUIDES}getting-found"),
        ("איפה מורידים ברקוד לדוכן?", "getting_found", f"{_GUIDES}getting-found"),
        ("איך מעדכנים כתובת?", "getting_found", f"{_GUIDES}getting-found"),
        # Another address: the correction leaves the tag as the model wrote it.
        (
            "מי שנכנס לאתר רואה את הכתובת המלאה של הסדנה?",
            "events_workshops",
            f"{_GUIDES}events-workshops",
        ),
        (
            "איך מסתירים את הכתובת של הסדנה?",
            "getting_found",
            f"{_GUIDES}getting-found",
        ),
        ("איך מסתירים את הכתובת?", "delivery_days", f"{_GUIDES}delivery-days"),
        ("איך מסתירים את הכתובת?", "none", "תשובה."),
    ],
)
def test_the_address_correction_touches_nothing_else(
    db, monkeypatch, question, tag, link
):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text(f"תשובה.\n[מדריך: {tag}]")]])
    assert _ask(db, user, question).reply.endswith(link)


def test_a_wrong_guide_link_in_the_words_is_corrected_with_the_tag(db, monkeypatch):
    user, _ = _owner(db)
    share = "/producer/dashboard/share"
    title = owner_guides._guides()["self_check"]["title"]
    _scripted(
        monkeypatch,
        [
            [
                _text(
                    f"הברקוד מחכה ב-{share}. עוד במדריך \"{title}\": "
                    f"{_GUIDES}self-check.\n[מדריך: self_check]"
                )
            ]
        ],
    )
    right = owner_guides._guides()["getting_found"]["title"]
    assert _ask(db, user, "איפה מורידים ברקוד לדוכן?").reply == (
        f"הברקוד מחכה ב-{share}. עוד במדריך \"{right}\": {_GUIDES}getting-found."
    )


def test_an_answer_that_links_both_guides_keeps_both(db, monkeypatch):
    user, _ = _owner(db)
    words = f"הברקוד: {_GUIDES}getting-found. איפה העסק מופיע: {_GUIDES}self-check."
    _scripted(monkeypatch, [[_text(f"{words}\n[מדריך: self_check]")]])
    assert _ask(db, user, "איך מדפיסים קוד QR?").reply == words


def test_a_link_in_the_words_stays_when_the_question_is_not_on_the_card(
    db, monkeypatch
):
    user, _ = _owner(db)
    words = f"בודקים כך: {_GUIDES}self-check."
    _scripted(monkeypatch, [[_text(f"{words}\n[מדריך: self_check]")]])
    assert _ask(db, user, "איפה העסק שלי מופיע?").reply == words


def test_the_prompt_says_which_guide_covers_the_qr_card():
    block = owner_guides.prompt_block(False)
    heading = next(x for x in block.splitlines() if x.startswith("### getting_found"))
    assert "QR" in heading
    assert "ברקוד" in heading
    guides = owner_guides._guides()
    assert "QR" in guides["getting_found"]["text"]
    assert "QR" not in guides["self_check"]["text"]


def test_a_tag_in_a_block_of_its_own_still_gives_the_link(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(
        monkeypatch,
        [[_text("צלמו ליד חלון."), _text("[מדריך: product_photography]")]],
    )
    assert _ask(db, user, "איך לצלם?").reply == (
        "צלמו ליד חלון.\n\nהמדריך המלא: /about/for-businesses/guides/product-photography"
    )


def test_a_tag_with_no_words_invents_no_answer(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text("[מדריך: product_photography]")]])
    assert _ask(db, user, "איך לצלם?").reply == chat_owner.LINES["he"]["unclear"]


def test_an_answer_with_no_tag_is_asked_for_it_once(db, monkeypatch):
    """Staging 27/12: two good answers came with no tag, so with no link."""
    user, _ = _owner(db)
    calls = _scripted(
        monkeypatch,
        [[_text("מחשבים חומרי גלם וזמן.")], [_text("[מדריך: product_pricing]")]],
    )
    reply = _ask(db, user, "איך מתמחרים ריבה?").reply
    assert reply == (
        "מחשבים חומרי גלם וזמן.\n\n"
        "המדריך המלא: /about/for-businesses/guides/product-pricing"
    )
    # Same system and tools, so the cached prompt is read and not paid again.
    assert calls[1]["system"] == calls[0]["system"]
    assert calls[1]["tools"] == calls[0]["tools"]
    # Her answer is ready: the tag gets one short attempt.
    assert (calls[1]["max_retries"], calls[1]["timeout"]) == (0, 5.0)
    assert len(calls) == 2


def test_an_answer_that_says_no_guide_fits_is_not_asked_again(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(monkeypatch, [[_text("שלום\n[מדריך: none]")]])
    assert _ask(db, user, "שלום").reply == "שלום"
    assert len(calls) == 1


def test_a_failed_question_for_the_tag_keeps_her_answer(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text("תשובה טובה")]])
    client = chat._get_client()
    first = client.messages.create
    tries = []

    def create(**kwargs):
        tries.append(1)
        if len(tries) > 1:
            raise TimeoutError
        return first(**kwargs)

    monkeypatch.setattr(client.messages, "create", staticmethod(create))
    monkeypatch.setattr(chat, "_get_client", lambda: client)
    assert _ask(db, user, "שאלה").reply == "תשובה טובה"
    assert len(tries) == 2


@pytest.mark.parametrize("on", [False, True])
def test_a_tag_of_the_bags_guide_links_only_while_bags_are_on(db, monkeypatch, on):
    user, _ = _owner(db)
    monkeypatch.setattr(chat, "_rescue_knowledge", lambda: "סלים" if on else None)
    _scripted(monkeypatch, [[_text("תשובה.\n[מדריך: rescue]")]])
    reply = _ask(db, user, "איך מוכרים סלי הפתעה?").reply
    assert ("/join/rescue" in reply) is on


@pytest.mark.parametrize(
    ("question", "locale", "language"),
    [
        ("How do customers pay me?", "he", "en"),
        ("How do I price חלה?", "he", "en"),
        ("איך מחברים Google Business Profile?", "en", "he"),
        ("Instagram לא מתחבר", "en", "he"),
        ("Instagram", "he", "he"),
        ("https://www.example.com/my-shop", "he", "he"),
        ("instagram.com/laluna.bakery", "he", "he"),
        ("050-1234567", "en", "en"),
        ("", "he", "he"),
    ],
)
def test_the_answer_is_in_the_language_of_her_question(question, locale, language):
    assert owner_assistant.answer_language(question, locale) == language


def test_an_english_question_on_the_hebrew_site_is_answered_in_english(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(monkeypatch, [[_text("They pay you.\n[מדריך: getting_paid]")]])
    reply = _ask(db, user, "How do customers pay me?").reply
    assert calls[0]["system"][-1]["text"].startswith("Answer language: English")
    assert reply.endswith("The full guide: /about/for-businesses/guides/getting-paid")


@pytest.mark.parametrize(
    "tag",
    [
        "[מדריך: product-photography]",
        "[מדריך: orders, rescue]",
        "[מדריך: pro",
        "[Guide: pro",
    ],
)
def test_a_broken_or_cut_tag_never_reaches_her(db, monkeypatch, tag):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text(f"תשובה.\n{tag}")]])
    assert _ask(db, user, "שאלה").reply == "תשובה."


def test_a_capitalized_english_tag_is_a_tag(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(monkeypatch, [[_text("Add costs.\n[Guide: product_pricing]")]])
    assert _ask(db, user, "How do I price jam?").reply == (
        "Add costs.\n\nThe full guide: /about/for-businesses/guides/product-pricing"
    )
    assert len(calls) == 1


@pytest.mark.parametrize("stop", ["client", "budget"])
@pytest.mark.parametrize(
    ("question", "locale", "language"),
    [("How do I price jam?", "he", "en"), ("איך מתמחרים ריבה?", "en", "he")],
)
def test_the_offline_line_is_in_her_questions_language(
    db, monkeypatch, stop, question, locale, language
):
    user, _ = _owner(db)
    calls = _scripted(monkeypatch, [])
    if stop == "client":
        monkeypatch.setattr(chat, "_get_client", lambda: None)
    else:
        monkeypatch.setattr(chat_owner.ai_budget, "allow", lambda _tier: False)
    reply = _ask(db, user, question, locale=locale).reply
    assert reply == chat_owner.LINES[language]["offline"]
    assert calls == []


def test_a_tab_a_guide_names_carries_its_path():
    block = owner_guides.prompt_block(False)
    assert "לשונית \"הזמנות\" (/producer/dashboard/orders)" in block
    assert "לשונית \"כלים\" (/producer/dashboard/tools)" in block


def test_a_tag_that_names_no_guide_is_dropped_without_a_link(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text("תשובה.\n[מדריך: nope]")]])
    assert _ask(db, user, "שאלה").reply == "תשובה."


def test_the_guides_are_in_the_cached_prompt_and_no_tool_is_needed(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(monkeypatch, [[_text("שלום")]])
    _ask(db, user, "מה קורה להזמנה אם לא עניתי עליה?")
    system = calls[0]["system"]
    assert "/join/orders" in system[0]["text"] and "24 שעות" in system[0]["text"]
    assert "read_guide" not in [t["name"] for t in calls[0]["tools"]]
    assert system[-1]["text"].startswith("שפת התשובה: עברית")


def test_a_hebrew_question_on_the_english_site_is_answered_in_hebrew(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(monkeypatch, [[_text("תשובה.\n[מדריך: getting_paid]")]])
    reply = _ask(db, user, "איך לקוחות משלמים לי?", locale="en").reply
    assert calls[0]["system"][-1]["text"].startswith("שפת התשובה: עברית")
    assert reply.endswith("המדריך המלא: /about/for-businesses/guides/getting-paid")


def test_an_answer_with_no_guide_gets_no_link(db, monkeypatch):
    user, _ = _owner(db)
    _scripted(monkeypatch, [[_text("שלום")]])
    assert _ask(db, user, "שלום").reply == "שלום"


def test_an_unknown_guide_is_an_error_and_not_a_crash(db, monkeypatch):
    user, _ = _owner(db)
    calls = _scripted(
        monkeypatch, [[_use("read_guide", {"guide": "nope"})], [_text("אין מדריך כזה")]]
    )
    assert _ask(db, user, "שאלה").reply == "אין מדריך כזה"
    assert _tool_results(calls[1])[0]["is_error"] is True


def test_the_surprise_bags_guide_is_offered_only_while_bags_are_on():
    def keys(on):
        return owner_guides.guide_tool(on)["input_schema"]["properties"]["guide"][
            "enum"
        ]

    assert "rescue" in keys(True)
    assert "rescue" not in keys(False)
    assert {"getting_paid", "orders", "delivery_days"} <= set(keys(False))


def test_no_guide_is_cut_on_its_way_to_the_model():
    for key in owner_guides.guide_tool(True)["input_schema"]["properties"]["guide"][
        "enum"
    ]:
        text, is_error = owner_guides.read_guide({"guide": key}, True)
        assert not is_error and len(text) < tools.RESULT_MAX
