"""AI-visibility test (13/12/2026): questions, reading an answer, summary,
and the hard call limits. No network: providers are stubbed."""

from types import SimpleNamespace as NS

from app.services import ai_visibility_runner as runner
from app.services.ai_visibility import (
    MAX_QUESTIONS,
    analyze_answer,
    build_questions,
    business_markers,
    summarize_answers,
)


def _producer(**kw):
    base = dict(
        name="המאפייה של דנה",
        city="חיפה",
        categories=[NS(name="לחם מחמצת", slug="bread")],
        products=[NS(name="לחם כוסמין", price_min=None, price_range="", variants=[])],
        website="https://dana-bakery.co.il",
        instagram="@dana.bakes",
        slug="dana",
        kind="producer",
        offers_delivery=False,
        dismissed_hints=[],
    )
    base.update(kw)
    return NS(**base)


def test_questions_read_right_for_a_plural_category_and_a_packed_product():
    # Real pages (15/12): most categories are plural («עוגות וקינוחים»,
    # «מותססים וכבושים»), and product names carry the pack size («דבש פרחי
    # קיץ, צנצנת 1 ק״ג», dvash-harama). A singular adjective after the
    # category («... טוב», «... כשר») and the pack size in a customer's
    # question both read wrong.
    p = _producer(
        categories=[NS(name="עוגות וקינוחים", slug="cakes")],
        products=[
            NS(
                name="דבש פרחי קיץ, צנצנת 1 ק״ג",
                price_min=None,
                price_range="",
                variants=[],
            )
        ],
    )
    texts = [q["text"] for q in build_questions(p)]
    assert not any("וקינוחים טוב" in t or "וקינוחים כשר" in t for t in texts), texts
    assert any(t == "מי מוכר דבש פרחי קיץ בחיפה?" for t in texts), texts
    assert not any("צנצנת" in t for t in texts), texts


def test_questions_capped_and_mixed():
    qs = build_questions(_producer())
    assert 1 <= len(qs) <= MAX_QUESTIONS
    kinds = {q["kind"] for q in qs}
    assert {"discovery", "brand"} <= kinds
    assert all("חיפה" in q["text"] or q["kind"] == "brand" for q in qs)
    # Discovery questions never name the business.
    assert all("דנה" not in q["text"] for q in qs if q["kind"] == "discovery")
    assert len({q["text"] for q in qs}) == len(qs)


def test_questions_without_city_or_categories():
    qs = build_questions(_producer(city=None, categories=[], products=[]))
    assert qs and all("None" not in q["text"] for q in qs)
    assert any("בישראל" in q["text"] for q in qs)


def test_analyze_mentioned_in_list_with_position_and_competitors():
    text = (
        "הנה כמה המלצות:\n"
        "1. **מאפיית הכרמל** - לחם טרי\n"
        "2. **המאפייה של דנה**: לחם מחמצת מצוין, מזמינים בוואטסאפ.\n"
        "3. **בייגל בר** - פתוח עד מאוחר\n"
    )
    r = analyze_answer(
        text,
        [{"url": "https://www.mehamakor.co.il/dana", "title": ""}],
        business_markers(_producer()),
    )
    assert r["mentioned"] is True
    assert r["position"] == 2
    assert "מאפיית הכרמל" in r["competitors"] and "בייגל בר" in r["competitors"]
    assert "המאפייה של דנה" not in r["competitors"]
    assert "מחמצת" in r["said"]
    assert r["mehamakor_cited"] is True


def test_analyze_cited_only_by_own_site():
    r = analyze_answer(
        "יש כמה מאפיות טובות.",
        [{"url": "https://dana-bakery.co.il/about", "title": "x"}],
        business_markers(_producer()),
    )
    assert r["mentioned"] is True and r["position"] is None and r["said"] == ""


def test_analyze_not_mentioned():
    r = analyze_answer("1. **אחר** - טוב", [], business_markers(_producer()))
    assert r["mentioned"] is False and r["competitors"] == ["אחר"]


def test_summarize_ignores_failed_calls():
    qs = [{"id": "d_best", "text": "ש", "kind": "discovery"}]
    results = [
        {
            "question_id": "d_best",
            "model": "gemini",
            "ok": True,
            "mentioned": True,
            "position": 2,
            "said": "טוב",
            "competitors": ["א"],
            "sources": [
                {
                    "url": "https://vertexaisearch.cloud.google.com/x",
                    "title": "mehamakor.co.il",
                }
            ],
            "mehamakor_cited": True,
        },
        {
            "question_id": "d_best",
            "model": "gemini",
            "ok": True,
            "mentioned": False,
            "position": None,
            "said": "",
            "competitors": ["א", "ב"],
            "sources": [],
            "mehamakor_cited": False,
        },
        {"question_id": "d_best", "model": "claude", "ok": False, "error": "quota"},
    ]
    s = summarize_answers(qs, results)
    assert s["models"]["gemini"] == {
        "answers": 2,
        "mentioned": 1,
        "questions_hit": 1,
        "questions": 1,
        "rate_pct": 50,
        "avg_position": 2.0,
    }
    assert s["questions_hit"] == 1
    assert s["top_competitors"][0] == "א"
    assert s["top_sources"] == ["mehamakor.co.il"]
    assert s["questions"][0]["mentioned"] == 1 and s["answers"] == 2


class _FakeDB:
    def __init__(self):
        self.added = []

    def add(self, obj):
        self.added.append(obj)

    def commit(self):
        pass

    def rollback(self):
        pass


def test_run_stops_model_at_hard_limit(monkeypatch):
    left = {"gemini": 3, "claude": 0}
    calls = {"gemini": 0, "claude": 0}

    def fake_remaining(db, model):
        return left[model] - calls[model]

    def fake_ask(model):
        def ask(q, city):
            calls[model] += 1
            return "1. **המאפייה של דנה** - טוב", []

        return ask

    monkeypatch.setattr(runner, "remaining", fake_remaining)
    monkeypatch.setattr(
        runner, "ASK", {"gemini": fake_ask("gemini"), "claude": fake_ask("claude")}
    )
    p = _producer(id="00000000-0000-0000-0000-000000000001")
    run = runner.run_one(
        _FakeDB(), p, repeats=2, models=["gemini", "claude"], sleep=lambda s: None
    )
    assert calls == {"gemini": 3, "claude": 0}
    assert run.gemini_calls == 3 and run.claude_calls == 0
    assert run.status == "done"
    assert run.summary["models"]["gemini"]["rate_pct"] == 100


def test_run_stops_model_on_quota(monkeypatch):
    calls = {"n": 0}

    def ask(q, city):
        calls["n"] += 1
        raise runner.QuotaReached("429")

    monkeypatch.setattr(runner, "remaining", lambda db, m: 100)
    monkeypatch.setattr(runner, "ASK", {"gemini": ask})
    run = runner.run_one(
        _FakeDB(), _producer(id="x"), repeats=3, models=["gemini"], sleep=lambda s: None
    )
    assert calls["n"] == 1 and run.gemini_calls == 1


def test_source_domain_matches_google_by_host_not_substring():
    from app.services.ai_visibility import _source_domain

    # A Google redirect (exact host or a real subdomain) names the site in the title.
    redirect = {"url": "https://vertexaisearch.cloud.google.com/x", "title": "A.co.il"}
    assert _source_domain(redirect) == "a.co.il"
    assert _source_domain({"url": "https://google.com/x", "title": "B"}) == "b"
    # A host that only ends in the same letters is a site of its own.
    lookalike = {"url": "https://evilgoogle.com/x", "title": "C"}
    assert _source_domain(lookalike) == "evilgoogle.com"


def test_claude_is_not_called_when_the_site_ceiling_is_spent(monkeypatch):
    calls = []

    class Client:
        class messages:  # noqa: N801 — mirrors the SDK attribute
            @staticmethod
            def create(**kw):
                calls.append(kw)

    monkeypatch.setattr(runner, "_claude", lambda: Client)
    monkeypatch.setattr(runner.ai_budget, "allow", lambda tier: False)
    try:
        runner.ask_claude("איפה קונים לחם בחיפה?", "חיפה")
    except runner.QuotaReached:
        pass
    else:
        raise AssertionError("a spent ceiling must stop the test asking Claude")
    assert calls == []


# ── Review findings (rule 5a, 15/12) ───────────────────────────────────────


def _rec(qid, mentioned, competitors=(), model="gemini"):
    return {
        "question_id": qid,
        "model": model,
        "ok": True,
        "mentioned": mentioned,
        "position": None,
        "said": "",
        "competitors": list(competitors),
        "sources": [],
        "mehamakor_cited": False,
    }


def test_summary_counts_discovery_only_and_takes_competitors_from_misses():
    qs = [
        {"id": "d_best", "text": "א", "kind": "discovery"},
        {"id": "g_allergens", "text": "ב", "kind": "gap"},
        {"id": "b_order", "text": "ג", "kind": "brand"},
    ]
    results = [
        _rec("d_best", False, ["מאפיית השכנה"]),
        # A gap question the business cannot answer («ללא גלוטן») is not a miss.
        _rec("g_allergens", False, ["חנות ללא גלוטן"]),
        # A brand answer lists the business's own products, not competitors.
        _rec("b_order", True, ["לחם כוסמין"]),
        # A discovery answer that named the business: its list is not «instead».
        _rec("d_best", True, ["עסק שהוזכר לצד"]),
    ]
    s = summarize_answers(qs, results)
    assert s["questions_counted"] == 1 and s["questions_hit"] == 1
    assert s["models"]["gemini"]["questions"] == 1
    assert s["top_competitors"] == ["מאפיית השכנה"]


def test_an_empty_answer_is_a_failed_call_and_three_failures_stop_the_model(
    monkeypatch,
):
    calls = {"n": 0}

    def ask(q, city):
        calls["n"] += 1
        return "", []

    monkeypatch.setattr(runner, "remaining", lambda db, m: 100)
    monkeypatch.setattr(runner, "ASK", {"gemini": ask})
    run = runner.run_one(
        _FakeDB(), _producer(id="x"), repeats=3, models=["gemini"], sleep=lambda s: None
    )
    assert calls["n"] == runner._MAX_FAILURES_IN_A_ROW
    assert all(r["ok"] is False and r["error"] == "empty" for r in run.results)
    # No answer at all: the run is failed, so the card keeps the last real one.
    assert run.status == "failed" and run.error == "no answers"


def test_a_rejected_key_stops_the_model_at_once(monkeypatch):
    calls = {"n": 0}

    class Unauthorized(Exception):
        status_code = 401

    def ask(q, city):
        calls["n"] += 1
        raise Unauthorized("bad key")

    monkeypatch.setattr(runner, "remaining", lambda db, m: 100)
    monkeypatch.setattr(runner, "ASK", {"gemini": ask})
    runner.run_one(
        _FakeDB(), _producer(id="x"), repeats=3, models=["gemini"], sleep=lambda s: None
    )
    assert calls["n"] == 1


def _admin(db):
    from conftest import make_user

    return make_user(db, email="ai-vis-admin@example.com", role="admin")


def test_runs_endpoint_is_admin_only(client, db):
    from conftest import auth_header, make_user

    owner = make_user(db, email="ai-vis-owner@example.com")
    r = client.post(
        "/admin/ai-visibility/runs",
        json={"slugs": ["dana"], "repeats": 1},
        headers=auth_header(owner),
    )
    assert r.status_code == 403


def test_runs_endpoint_refuses_a_business_that_is_not_live(client, db, monkeypatch):
    from conftest import auth_header, make_producer

    started = []
    monkeypatch.setattr(runner, "configured_models", lambda: ["gemini"])
    monkeypatch.setattr(
        runner, "start_batch", lambda ids, n, models: started.append(ids)
    )
    pending = make_producer(db, name="מאפיית הממתינה", status="pending")
    pending.slug = "ai-vis-pending"
    live = make_producer(db, name="מאפיית החיה")
    live.slug = "ai-vis-live"
    db.commit()
    headers = auth_header(_admin(db))

    r = client.post(
        "/admin/ai-visibility/runs",
        json={"slugs": ["ai-vis-pending"], "repeats": 1},
        headers=headers,
    )
    assert r.status_code == 404 and "ai-vis-pending" in r.text
    assert started == []

    r = client.post(
        "/admin/ai-visibility/runs",
        json={"slugs": ["ai-vis-live"], "repeats": 1},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    assert r.json()["started"] == ["ai-vis-live"] and len(started) == 1


def test_a_run_whose_thread_died_is_closed_and_blocks_nothing(db):
    from datetime import timedelta

    from conftest import make_producer

    from app.models import AiVisibilityRun
    from app.utils.clock import utc_now

    p = make_producer(db, name="מאפיית הבדיקה")
    old = utc_now() - timedelta(hours=1)
    dead = AiVisibilityRun(
        producer_id=p.id,
        status="running",
        questions=[],
        results=[],
        created_at=old,
        updated_at=old,
    )
    live = AiVisibilityRun(producer_id=p.id, status="running", questions=[], results=[])
    db.add_all([dead, live])
    db.commit()
    assert runner.running_run(db).id == live.id
    db.refresh(dead)
    assert dead.status == "failed" and dead.error == "interrupted"
    live.status = "done"
    db.commit()
    assert runner.running_run(db) is None


# ── Item 5 of the review: one model over its limit runs the other one ─────


def _limit_setup(db, monkeypatch, usage):
    """A live business, both models configured, and `usage` as the month's
    and day's counts ({model: {"day": n, "month": n}})."""
    from conftest import auth_header, make_producer

    started = []
    monkeypatch.setattr(runner, "configured_models", lambda: ["gemini", "claude"])
    monkeypatch.setattr(
        runner, "start_batch", lambda ids, n, models: started.append(list(models))
    )
    monkeypatch.setattr(
        runner,
        "usage",
        lambda db: {
            m: {
                **usage[m],
                "day_limit": runner.LIMITS[m]["day"],
                "month_limit": runner.LIMITS[m]["month"],
            }
            for m in usage
        },
    )
    live = make_producer(db, name="מאפיית המגבלות")
    live.slug = "ai-vis-limits"
    db.commit()
    return started, auth_header(_admin(db))


def _post(client, headers):
    return client.post(
        "/admin/ai-visibility/runs",
        json={"slugs": ["ai-vis-limits"], "repeats": 1},
        headers=headers,
    )


def test_claude_over_its_daily_limit_runs_gemini_only(client, db, monkeypatch):
    started, headers = _limit_setup(
        db,
        monkeypatch,
        {"gemini": {"day": 0, "month": 0}, "claude": {"day": 120, "month": 120}},
    )
    r = _post(client, headers)
    assert r.status_code == 200, r.text
    assert r.json()["models"] == ["gemini"]
    assert r.json()["skipped"] == [{"model": "claude", "limit": "day"}]
    assert started == [["gemini"]]


def test_gemini_over_its_monthly_limit_runs_claude_only(client, db, monkeypatch):
    started, headers = _limit_setup(
        db,
        monkeypatch,
        {"gemini": {"day": 0, "month": 4000}, "claude": {"day": 0, "month": 0}},
    )
    r = _post(client, headers)
    assert r.status_code == 200, r.text
    assert r.json()["skipped"] == [{"model": "gemini", "limit": "month"}]
    assert started == [["claude"]]


def test_both_over_the_daily_limit_refuses_and_says_daily(client, db, monkeypatch):
    started, headers = _limit_setup(
        db,
        monkeypatch,
        {"gemini": {"day": 400, "month": 400}, "claude": {"day": 120, "month": 120}},
    )
    r = _post(client, headers)
    assert r.status_code == 409, r.text
    detail = r.json()["detail"]
    assert detail["code"] == "ai_visibility_over_limit_day"
    assert "היומית" in detail["message"] and "החודשית" not in detail["message"]
    assert "Gemini" in detail["message"] and "Claude" in detail["message"]
    assert started == []


def test_both_over_the_monthly_limit_refuses_and_says_monthly(client, db, monkeypatch):
    started, headers = _limit_setup(
        db,
        monkeypatch,
        {"gemini": {"day": 0, "month": 4000}, "claude": {"day": 0, "month": 250}},
    )
    r = _post(client, headers)
    assert r.status_code == 409, r.text
    detail = r.json()["detail"]
    assert detail["code"] == "ai_visibility_over_limit_month"
    assert "החודשית" in detail["message"] and "היומית" not in detail["message"]
    assert started == []


def test_one_daily_and_one_monthly_names_each_limit(client, db, monkeypatch):
    started, headers = _limit_setup(
        db,
        monkeypatch,
        {"gemini": {"day": 400, "month": 400}, "claude": {"day": 0, "month": 250}},
    )
    r = _post(client, headers)
    assert r.status_code == 409, r.text
    detail = r.json()["detail"]
    assert detail["code"] == "ai_visibility_over_limit_mixed"
    assert detail["params"] == {"day_models": "Gemini", "month_models": "Claude"}
    assert started == []


def test_limit_hit_prefers_the_monthly_limit_when_both_are_passed(monkeypatch):
    monkeypatch.setattr(
        runner,
        "usage",
        lambda db: {
            "claude": {"day": 119, "month": 249, "day_limit": 120, "month_limit": 250}
        },
    )
    assert runner.limit_hit(None, "claude", 1) is None
    assert runner.limit_hit(None, "claude", 2) == "month"
    monkeypatch.setattr(
        runner,
        "usage",
        lambda db: {
            "claude": {"day": 119, "month": 0, "day_limit": 120, "month_limit": 250}
        },
    )
    assert runner.limit_hit(None, "claude", 2) == "day"
