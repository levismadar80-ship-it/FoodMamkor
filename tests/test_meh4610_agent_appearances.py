"""
Module:   test_meh4610_agent_appearances
Purpose:  «עוזרי AI הציגו אתכם»: a business shown in the MCP search results or
          opened with get_business is counted per Israel day and assistant
          family in `producer_agent_daily`, and GET /producers/me/analytics
          returns it as `agent_appearances` for 7 and 30 days.
Related:  backend/app/services/agent_usage.py (record_producers, the flush) ·
          backend/app/services/mcp_directory.py (where shown/opened happen) ·
          backend/app/services/producer_insights.py `agent_appearances`.
History:  MEH-4610 (creation).
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import event

import app.services.agent_usage as agent_usage_module
from app.models import ProducerAgentDaily
from app.services.mcp_directory import get_business
from app.services.producer_insights import agent_appearances
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_producer, make_user

URL = "/producers/me/analytics"


@pytest.fixture(autouse=True)
def _fresh_buffers():
    """Counts that other tests' MCP calls left in memory are not this test's."""
    agent_usage_module._pending.clear()
    agent_usage_module._pending_producers.clear()
    yield
    agent_usage_module._pending.clear()
    agent_usage_module._pending_producers.clear()


def _call(client, name, arguments, user_agent="Claude-User/1.0"):
    body = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": name, "arguments": arguments},
    }
    resp = client.post("/mcp", json=body, headers={"user-agent": user_agent})
    assert resp.status_code == 200, resp.text
    result = resp.json()["result"]
    assert result["isError"] is False, result
    return result["structuredContent"]


def _rows(db):
    agent_usage_module.flush_if_due(force=True)
    db.expire_all()
    return {
        (r.producer_id, r.kind, r.family): r.calls
        for r in db.query(ProducerAgentDaily).filter(
            ProducerAgentDaily.day == israel_today()
        )
    }


def _with_slug(db, producer, slug):
    producer.slug = slug
    db.commit()
    return producer


def test_a_search_counts_each_business_it_shows_and_a_card_counts_as_opened(client, db):
    a = _with_slug(db, make_producer(db, name="מחלבת הגליל"), "galil-dairy")
    b = _with_slug(db, make_producer(db, name="מחלבת העמק"), "emek-dairy")
    found = _call(client, "search_businesses", {"query": "מחלבת"})
    assert {r["slug"] for r in found["results"]} == {"galil-dairy", "emek-dairy"}
    _call(
        client, "search_businesses", {"query": "מחלבת"}, user_agent="ChatGPT-User/1.0"
    )
    _call(client, "get_business", {"slug": "galil-dairy"})
    assert _rows(db) == {
        (a.id, "shown", "Claude"): 1,
        (b.id, "shown", "Claude"): 1,
        (a.id, "shown", "ChatGPT"): 1,
        (b.id, "shown", "ChatGPT"): 1,
        (a.id, "opened", "Claude"): 1,
    }


def test_scripts_and_checkers_count_site_wide_but_never_for_a_business(client, db):
    _with_slug(db, make_producer(db, name="מחלבת הגליל"), "galil-dairy")
    for user_agent in ("python-httpx/0.28.1", "mcp-inspector/0.16", "ora.ai bot"):
        _call(client, "search_businesses", {"query": "מחלבת"}, user_agent=user_agent)
    assert _rows(db) == {}
    assert sum(agent_usage_module._pending.values()) == 0  # flushed site-wide


def test_journey_results_are_unchanged_without_business_appearance_counts(client, db):
    producer = _with_slug(db, make_producer(db, name="מחלבת הגליל"), "galil-dairy")
    args = {"query": "מחלבת"}
    ignored = _call(
        client,
        "search_businesses",
        args,
        user_agent="mehamakor-mcp-journey/1.0 (+https://mehamakor.co.il)",
    )
    assert {r["slug"] for r in ignored["results"]} == {"galil-dairy"}
    assert _rows(db) == {}
    ordinary = _call(client, "search_businesses", args)
    assert ordinary == ignored
    assert _rows(db) == {(producer.id, "shown", "Claude"): 1}


def test_a_tool_run_outside_an_mcp_request_counts_nothing(db):
    _with_slug(db, make_producer(db, name="מחלבת הגליל"), "galil-dairy")
    get_business(db, {"slug": "galil-dairy"})
    assert _rows(db) == {}


def test_a_business_deleted_before_the_flush_is_dropped_and_the_rest_written(
    client, db
):
    keep = _with_slug(db, make_producer(db, name="מחלבת הגליל"), "galil-dairy")
    gone = _with_slug(db, make_producer(db, name="מחלבת העמק"), "emek-dairy")
    _call(client, "search_businesses", {"query": "מחלבת"})
    db.delete(gone)
    db.commit()
    assert _rows(db) == {(keep.id, "shown", "Claude"): 1}
    assert not agent_usage_module._pending_producers


def test_a_full_page_of_results_is_one_write_and_a_second_flush_adds(client, db):
    """MEH-3625: one INSERT per business was 20 round trips on one MCP call."""
    ids = [make_producer(db, name=f"מחלבה {n}").id for n in range(5)]
    writes = []

    def seen(_conn, _cursor, statement, *_rest):
        if "INSERT INTO producer_agent_daily" in statement:
            writes.append(statement)

    engine = agent_usage_module._writer_engine()
    event.listen(engine, "before_cursor_execute", seen)
    try:
        for calls in (1, 3):
            batch = {(i, "shown", "Claude"): calls for i in ids}
            agent_usage_module._pending_producers.update(batch)
            rows = _rows(db)
    finally:
        event.remove(engine, "before_cursor_execute", seen)
    assert len(writes) == 2
    assert rows == {(i, "shown", "Claude"): 4 for i in ids}


def test_a_broken_writer_keeps_the_business_counts_for_the_next_flush(
    client, db, monkeypatch
):
    producer = _with_slug(db, make_producer(db, name="מחלבת הגליל"), "galil-dairy")

    def broken():
        raise RuntimeError("db down")

    monkeypatch.setattr(agent_usage_module, "_writer_engine", broken)
    monkeypatch.setattr(agent_usage_module, "FLUSH_SECONDS", 0.0)
    _call(client, "get_business", {"slug": "galil-dairy"})
    assert dict(agent_usage_module._pending_producers) == {
        (producer.id, "opened", "Claude"): 1
    }
    monkeypatch.undo()
    assert _rows(db) == {(producer.id, "opened", "Claude"): 1}


def _business(db):
    producer = make_producer(db, status="approved")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _count(db, producer_id, days_ago, kind, family, calls):
    db.add(
        ProducerAgentDaily(
            producer_id=producer_id,
            day=israel_today() - timedelta(days=days_ago),
            kind=kind,
            family=family,
            calls=calls,
        )
    )
    db.commit()


def test_the_owner_sees_7_and_30_days_by_assistant_most_shown_first(client, db):
    producer, owner = _business(db)
    other, _ = _business(db)
    _count(db, producer.id, 0, "shown", "ChatGPT", 3)
    _count(db, producer.id, 6, "shown", "Claude", 5)
    _count(db, producer.id, 6, "opened", "Claude", 2)
    _count(db, producer.id, 7, "shown", "Perplexity", 4)  # 30 days only
    _count(db, producer.id, 29, "opened", "ChatGPT", 1)
    _count(db, producer.id, 30, "shown", "Gemini", 9)  # outside both
    _count(db, other.id, 0, "shown", "Claude", 50)  # another business
    resp = client.get(URL, headers=auth_header(owner))
    assert resp.status_code == 200, resp.text
    assert resp.json()["agent_appearances"] == {
        "last_7d": {
            "shown": 8,
            "opened": 2,
            "assistants": [
                {"name": "Claude", "shown": 5, "opened": 2},
                {"name": "ChatGPT", "shown": 3, "opened": 0},
            ],
        },
        "last_30d": {
            "shown": 12,
            "opened": 3,
            "assistants": [
                {"name": "Claude", "shown": 5, "opened": 2},
                {"name": "Perplexity", "shown": 4, "opened": 0},
                {"name": "ChatGPT", "shown": 3, "opened": 1},
            ],
        },
    }


def test_no_counts_is_zero_and_an_empty_list(db):
    producer, _ = _business(db)
    empty = {"shown": 0, "opened": 0, "assistants": []}
    assert agent_appearances(db, producer.id) == {"last_7d": empty, "last_30d": empty}
