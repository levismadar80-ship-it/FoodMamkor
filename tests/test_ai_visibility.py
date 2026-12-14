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
