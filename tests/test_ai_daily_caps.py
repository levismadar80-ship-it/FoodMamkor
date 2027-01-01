"""
Module:   test_ai_daily_caps
Purpose:  MEH-3497 — every route a business can press to make a paid AI
          generation call carries a PER-BUSINESS DAILY cap, not only a
          per-IP hourly one. A per-IP limit resets with a second phone or a
          new IP; a business-keyed daily limit does not. The guard walks the
          whole app, so the next AI button is caught the day it lands
          instead of on the invoice.
Touches:  every mounted route · every module under backend/app that calls
          the Anthropic SDK (`.messages.create(`) or `ai_text.ask(`.
Related:  routers/product_describe.py (`_business_key`, the reference
          pattern) · routers/menu_import.py (manual `limiter.limiter.hit`) ·
          MEH-3498 (global daily ceiling, covers visitor chat + moderation).
History:  MEH-3497 (creation; found POST /producers/me/bio/generate and
          POST /producers/me/product-groups/suggest with per-IP limits only).

Each guard runs a CONTROL first, so a walker that silently finds nothing
fails loudly instead of passing green (testing.md).
"""

from __future__ import annotations

import ast
import importlib.util
import os
import re
import sys
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("ENV", "test")

# REUSES: tests/test_meh3022_resource_caps.py — load the route collector.
_SPEC = importlib.util.spec_from_file_location(
    "action_map", ROOT / "scripts" / "release" / "action_map.py"
)
am = importlib.util.module_from_spec(_SPEC)
sys.modules.setdefault("action_map", am)
_SPEC.loader.exec_module(am)

from app.rate_limit import get_real_client_ip, limiter  # noqa: E402

APP = ROOT / "backend" / "app"
CALLS_AI = re.compile(r"\.messages\.(create|stream|parse)\(|ai_text\.ask\(")

# Every module that calls the model is classified here. A new one fails
# test_every_ai_module_is_classified until someone decides which it is.
GENERATION = {
    # A business (or its admin) presses a button and pays for a generation.
    # MEH-3902: the owner's dashboard assistant; 150/day per business, and a
    # tighter 20/day for the page fill / product read it runs (HEAVY_DAILY).
    # MEH-2109: the model call moved from chat_owner to this module; it runs
    # only inside a chat_owner turn, under the same caps.
    "app.services.owner_assistant_turn",
    "app.services.bio_generator",
    "app.services.description_writer",
    "app.services.faq_page_check",
    "app.services.form_filler",
    "app.services.group_suggester",
    "app.services.menu_reader",
    "app.services.page_filler",
    # MEH-4013: a product photo in the assistant; the same 20/day per business
    # (chat_owner._heavy_allowed), spent by the reader after the site ceiling.
    "app.services.product_photo_reader",
    "app.services.reply_writer",
    "app.services.writing_helper",
}
NOT_GENERATION = {
    "app.routers.health": "the key check: one output token, its answer never shown",
    # Fast-model moderation verdict on a save. Bounded by the write route's
    # own rate limit and the per-business row caps (MEH-3022); the global
    # daily ceiling is MEH-3498.
    "app.services.approved_edit_moderation": "moderation on save",
    # MEH-3619: the call experience_moderation and producer_recipe_moderation
    # share (they no longer call the model themselves).
    "app.services.moderation_common": "moderation on save (shared helper)",
    "app.services.producer_risk": "moderation on save",
    "app.services.review_public_writes": "moderation of a review / reply on save",
    # MEH-3034: the check of a review photo before it is stored. Sign-in
    # required, 15/hour (REVIEW_PHOTO_LIMIT); a full ceiling must not wave an
    # unchecked photo through, so it stays out of the ceiling like the text.
    "app.services.review_photos": "moderation of a review photo on upload",
    # Visitor chat: no business to key on; per-IP 10/min + 30/hour, the
    # global daily ceiling is MEH-3498.
    "app.routers.chat": "visitor chat, global ceiling MEH-3498",
    "app.services.chat_intent_router": "visitor chat, global ceiling MEH-3498",
    # The shared helper itself; its callers are classified above.
    "app.services.ai_text": "shared helper",
    # MEH-4238: admin-only certificate reading in the approval dialog
    # (require_admin, 20/minute); shares the global "menu" daily tier.
    "app.services.kashrut_cert_reader": "admin-only certificate reading, global menu tier",
    # AI-visibility test (13/12/2026): admin-only (require_admin), at most 10
    # businesses a batch, one batch at a time; hard day/month call limits summed
    # from ai_visibility_runs (ai_visibility_runner.LIMITS), plus the global
    # "fast" tier before every Claude call.
    "app.services.ai_visibility_runner": "admin-only test, own hard call limits + global fast tier",
    # MEH-4124 v2: «ספרו במילים» on the public pricing calculator. No business
    # to key on (read before sign-up); per-IP 5/hour + 15/day, global ceiling.
    "app.services.pricing_reader": "public pricing calculator, per-IP + global ceiling MEH-3498",
    # MEH-4341: a visitor's search that found nothing. No business to key on;
    # /producers is per-IP limited, and the "search" tier of ai_budget caps
    # it at 500 a day on top of the global "fast" ceiling.
    "app.services.llm_query_fallback": "zero-result search, own 500/day ceiling + global fast tier",
}

# Generation routes anyone may call before an account exists: no business to
# key on. Each needs a per-IP daily limit AND its own site-wide daily share
# (ai_budget.allow_share, MEH-4457); the test below holds both.
OPEN_ROUTES = {
    "/register/producer/import/read": "MEH-297: menu photo read during sign-up",
}

# The reference route: capped per business per day since MEH-3401.
CONTROL_CAPPED = "/producers/me/product-description/suggest"


def _modname(p: Path) -> str:
    return "app." + ".".join(p.relative_to(APP).with_suffix("").parts)


SRC = {_modname(p): p.read_text(encoding="utf-8") for p in APP.rglob("*.py")}


@lru_cache(None)
def _info(mod: str):
    tree = ast.parse(SRC[mod])
    names: dict[str, tuple[str, str]] = {}
    mods: dict[str, str] = {}
    for n in ast.walk(tree):  # imports inside functions count too
        if isinstance(n, ast.ImportFrom) and n.module and n.module.startswith("app"):
            for a in n.names:
                cand = f"{n.module}.{a.name}"
                if cand in SRC:
                    mods[a.asname or a.name] = cand
                else:
                    names[a.asname or a.name] = (n.module, a.name)
        elif isinstance(n, ast.Import):
            for a in n.names:
                if a.name.startswith("app") and a.asname:
                    mods[a.asname] = a.name
    funcs: dict[str, ast.AST] = {}
    for n in ast.walk(tree):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            funcs.setdefault(n.name, n)
    return names, mods, funcs


def _reaches_generation(mod: str, func: str, seen: set) -> bool:
    """True when `mod.func` calls the model from a GENERATION module,
    following names, module attributes and same-module helpers."""
    return _reaches(
        mod,
        func,
        lambda m, node: (
            m in GENERATION
            and bool(CALLS_AI.search(ast.get_source_segment(SRC[m], node) or ""))
        ),
        seen,
    )


def _has_business_daily_cap(mod: str, func: str) -> bool:
    for lim in limiter._route_limits.get(f"{mod}.{func}", []):
        if lim.key_func is not get_real_client_ip and "day" in str(lim.limit):
            return True
    # menu_import keys its daily count by producer_id by hand.
    node = _info(mod)[2].get(func)
    seg = ast.get_source_segment(SRC[mod], node) if node is not None else ""
    return "limiter.limiter.hit(" in (seg or "")


def _has_open_route_caps(mod: str, func: str) -> bool:
    per_ip_day = any(
        lim.key_func is get_real_client_ip and "day" in str(lim.limit)
        for lim in limiter._route_limits.get(f"{mod}.{func}", [])
    )
    node = _info(mod)[2].get(func)
    seg = ast.get_source_segment(SRC[mod], node) if node is not None else ""
    return per_ip_day and "ai_budget.allow_share(" in (seg or "")


def _generation_routes():
    routes = am.collect_routes(am.load_app())
    out = []
    for r in routes:
        mod = "app.routers." + r.module
        if mod in SRC and _reaches_generation(mod, r.func, set()):
            out.append((r, mod))
    return out


def test_every_ai_module_is_classified():
    calling = {m for m, s in SRC.items() if CALLS_AI.search(s)}
    # CONTROL: the walker sees the known model callers.
    assert {"app.services.description_writer", "app.routers.chat"} <= calling
    unclassified = calling - GENERATION - set(NOT_GENERATION)
    assert not unclassified, (
        f"New module(s) call the AI model: {sorted(unclassified)}. Add each to "
        "GENERATION (needs a per-business daily cap on its routes) or to "
        "NOT_GENERATION with the reason."
    )
    stale = (GENERATION | set(NOT_GENERATION)) - calling
    assert not stale, f"Classified but no longer calls the model: {sorted(stale)}"


def test_every_business_ai_generation_route_has_a_daily_cap():
    found = _generation_routes()
    paths = {r.path for r, _ in found}
    # CONTROL: the known capped route is found, and passes the check.
    assert CONTROL_CAPPED in paths, (
        f"walker lost the control route; found {sorted(paths)}"
    )
    ctl = next((r, m) for r, m in found if r.path == CONTROL_CAPPED)
    assert _has_business_daily_cap(ctl[1], ctl[0].func)
    owner = [(r, m) for r, m in found if "require_admin" not in r.deps]
    assert len(owner) >= 5, f"expected >=5 business AI routes, found {len(owner)}"
    missing = sorted(
        f"{','.join(sorted(r.methods))} {r.path}"
        for r, m in owner
        if not _has_business_daily_cap(m, r.func)
        and not (r.path in OPEN_ROUTES and _has_open_route_caps(m, r.func))
    )
    assert set(OPEN_ROUTES) <= paths, "stale OPEN_ROUTES entry"
    assert not missing, (
        "AI generation route(s) without a per-business daily cap: "
        f"{missing}. Add `@limiter.limit('<N>/day', key_func=_business_key)` "
        "(routers/product_describe.py) on top of the per-IP hourly limit."
    )


def _per_url_daily_caps(routes) -> list[str]:
    """Daily caps with their own key, on a path with a parameter, that slowapi
    counts per URL: each review, form or address gets the whole cap again."""
    return sorted(
        f"{','.join(sorted(r.methods))} {r.path}"
        for r in routes
        if "{" in r.path
        and any(
            lim.key_func is not get_real_client_ip
            and "day" in str(lim.limit)
            and not lim.scope
            for lim in limiter._route_limits.get(f"app.routers.{r.module}.{r.func}", [])
        )
    )


def test_a_per_business_daily_cap_is_not_counted_per_url():
    """MEH-4467: 30 suggested replies a day per business was 30 per review."""
    routes = am.collect_routes(am.load_app())
    # CONTROL: the check sees a cap of this kind on a path with a parameter.
    seen = [
        r.path
        for r in routes
        if "{" in r.path
        and any(
            lim.scope and "day" in str(lim.limit)
            for lim in limiter._route_limits.get(f"app.routers.{r.module}.{r.func}", [])
        )
    ]
    assert "/reviews/{review_id}/reply/suggest" in seen, seen
    wrong = _per_url_daily_caps(routes)
    assert not wrong, (
        f"Daily cap(s) counted per URL, not per business: {wrong}. "
        "Use limiter.shared_limit(<cap>, scope=..., key_func=...)."
    )


# ---------------------------------------------------------------------------
# MEH-3498 — the site-wide daily ceiling (services/ai_budget.py).
# ---------------------------------------------------------------------------

DIRECT_CALL = re.compile(r"\.messages\.(create|stream|parse)\(")
_MODEL_METHODS = {"create", "stream", "parse"}
_FUNCS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)

# Modules whose model call does NOT spend the ceiling, and why. Moderation
# keeps running above it (the card); the chat's intent call spends its own
# unit in routers/chat.py `_live_data_context`, before it calls choose_lookup().
BUDGET_EXEMPT = {
    "app.routers.health": "the key check: one output token, cached for a minute",
    "app.services.approved_edit_moderation": "moderation on save",
    "app.services.moderation_common": "moderation on save",
    "app.services.producer_risk": "moderation on save",
    "app.services.review_public_writes": "moderation on save",
    "app.services.review_photos": "moderation of a review photo on upload (MEH-3034)",
    "app.services.chat_intent_router": "spent by its caller, routers/chat.py _live_data_context",
}

# The reference: the shared helper behind two owner tools.
CONTROL_BUDGETED = ("app.services.ai_text", "ask")


def _own_nodes(func):
    """Nodes of `func` itself, parents attached, not descending into nested defs."""
    out, stack = [], [func]
    while stack:
        node = stack.pop()
        for child in ast.iter_child_nodes(node):
            child._parent = node  # type: ignore[attr-defined]
            if isinstance(child, _FUNCS):
                continue
            out.append(child)
            stack.append(child)
    return out


def _is_model_call(n) -> bool:
    f = n.func if isinstance(n, ast.Call) else None
    return (
        isinstance(f, ast.Attribute)
        and f.attr in _MODEL_METHODS
        and isinstance(f.value, ast.Attribute)
        and f.value.attr == "messages"
    )


def _is_used_budget_call(n) -> bool:
    """An ai_budget.allow(...) call whose result is read (not a bare statement)."""
    f = n.func if isinstance(n, ast.Call) else None
    return (
        isinstance(f, ast.Attribute)
        and f.attr == "allow"
        and isinstance(f.value, ast.Name)
        and f.value.id == "ai_budget"
        and not isinstance(getattr(n, "_parent", None), ast.Expr)
    )


def _unbudgeted_calls(mod: str) -> list[str]:
    """Functions in `mod` that call the model with no used ai_budget.allow of their own."""
    out = []
    for fn in ast.walk(ast.parse(SRC[mod])):
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        own = _own_nodes(fn)
        if any(map(_is_model_call, own)) and not any(map(_is_used_budget_call, own)):
            out.append(fn.name)
    return out


def test_the_budget_walker_tells_budgeted_from_unbudgeted():
    """Self-test on synthetic modules: a comment, a bare call and a nested def
    must not count as spending the ceiling."""
    cases = {
        "ok": "def f(c):\n    if not ai_budget.allow('fast'):\n        return None\n    return c.messages.create()\n",
        "comment": "def f(c):\n    # ai_budget.allow('fast')\n    return c.messages.create()\n",
        "bare": "def f(c):\n    ai_budget.allow('fast')\n    return c.messages.create()\n",
        "nested": "def f(c):\n    def g():\n        return 1\n    return c.messages.create()\n",
        "inner_only": "def f(c):\n    def g():\n        return ai_budget.allow('fast')\n    return c.messages.create()\n",
    }
    for name, src in cases.items():
        SRC[f"_selftest.{name}"] = src
    try:
        verdict = {n: _unbudgeted_calls(f"_selftest.{n}") for n in cases}
    finally:
        for name in cases:
            SRC.pop(f"_selftest.{name}")
    assert verdict["ok"] == []
    assert verdict["comment"] == ["f"]
    assert verdict["bare"] == ["f"]
    assert verdict["nested"] == ["f"]
    assert verdict["inner_only"] == ["f"]


def test_every_model_call_spends_the_site_wide_ceiling():
    direct = {m for m, s in SRC.items() if DIRECT_CALL.search(s)}
    # CONTROL: the walker sees the reference call and judges it budgeted.
    mod, func = CONTROL_BUDGETED
    assert mod in direct, "walker lost the control module"
    assert func not in _unbudgeted_calls(mod)
    assert len(direct - set(BUDGET_EXEMPT)) >= 6, sorted(direct)
    stale = set(BUDGET_EXEMPT) - direct
    assert not stale, f"Exempt but no longer calls the model: {sorted(stale)}"
    missing = sorted(
        f"{m}.{f}" for m in direct - set(BUDGET_EXEMPT) for f in _unbudgeted_calls(m)
    )
    assert not missing, (
        f"Model call(s) outside the site-wide ceiling: {missing}. Call "
        "`ai_budget.allow(<tier>)` before the call and answer as if the key "
        "were missing when it is False, or add the module to BUDGET_EXEMPT "
        "with the reason (services/ai_budget.py, MEH-3498)."
    )


# ── MEH-4457: an open route that reaches the model spends the site ceiling ──
#
# The classification above is per MODULE. moderation_common is «moderation on
# save», exempt from ai_budget by design (MEH-3498), but POST
# /experiences/validate reached it with no save and no sign-in, so a stranger
# could spend the model with only a per-IP limit. This check is per ROUTE.

AI_MODULES = GENERATION | set(NOT_GENERATION)
SIGN_IN = {
    "get_current_user",
    "require_admin",
    "require_producer",
    "require_verified_producer",
}

# Open routes allowed to reach the model without ai_budget, and why.
OPEN_AI_EXEMPT: dict[str, str] = {
    "/health/ai": "one output token, cached for a minute whoever asks (MEH-4467)",
    # The business's own sign-up: the model runs the risk check on the row
    # being saved (producer_risk), which is save moderation (MEH-3498 keeps it
    # out of the ceiling so a full ceiling never waves a business through).
    # Bounded by 10/hour per IP and a per-email cap (MEH-624, MEH-1635).
    "/auth/register/producer": "save moderation of a new business; per-IP + per-email caps",
    # MEH-4821: the same risk check, when an owner takes the page the admin
    # prepared. It runs only after a live link the admin minted and the emailed
    # code, and the accept spends the link: once per hand-over.
    "/auth/owner-invite/accept": "save moderation of a claimed draft; one run per admin-minted link",
}


def _reaches(mod: str, func: str, pred, seen: set) -> bool:
    """True when `mod.func`, or anything it calls (names, module attributes,
    same-module helpers), is a function node for which `pred(mod, node)`
    holds. Same walk as `_reaches_generation` above, with the test passed in."""
    if (mod, func) in seen or mod not in SRC:
        return False
    seen.add((mod, func))
    names, mods, funcs = _info(mod)
    node = funcs.get(func)
    if node is None:
        return False
    if pred(mod, node):
        return True
    for n in ast.walk(node):
        if (
            isinstance(n, ast.Attribute)
            and isinstance(n.value, ast.Name)
            and n.value.id in mods
        ):
            if _reaches(mods[n.value.id], n.attr, pred, seen):
                return True
        elif isinstance(n, ast.Name) and (
            (n.id in funcs and n.id != func and _reaches(mod, n.id, pred, seen))
            or (n.id in names and _reaches(*names[n.id], pred, seen))
        ):
            return True
    return False


def _calls_model(mod: str, node) -> bool:
    return mod in AI_MODULES and bool(
        CALLS_AI.search(ast.get_source_segment(SRC[mod], node) or "")
    )


def _spends_budget(mod: str, node) -> bool:
    """A real call `ai_budget.allow(...)` / `allow_share(...)` in the body:
    an AST Call, so a comment or a string naming it does not count."""
    return any(
        isinstance(n, ast.Call)
        and isinstance(n.func, ast.Attribute)
        and n.func.attr in ("allow", "allow_share")
        and isinstance(n.func.value, ast.Name)
        and n.func.value.id == "ai_budget"
        for n in ast.walk(node)
    )


def _open_ai_routes():
    out, unseen = [], []
    for r in am.collect_routes(am.load_app()):
        mod = "app.routers." + r.module
        if set(r.deps) & SIGN_IN:
            continue
        if mod not in SRC:
            unseen.append(f"{r.path} ({r.module})")
        elif _reaches(mod, r.func, _calls_model, set()):
            out.append((r, mod))
    return out, unseen


def test_every_open_route_that_reaches_the_model_spends_the_site_ceiling():
    found, unseen = _open_ai_routes()
    # An open route outside app/routers/ would not be walked at all.
    assert not unseen, f"open routes the walker cannot read: {unseen}"
    paths = {r.path for r, _ in found}
    # CONTROLS, each of which voids every pass below if it fails:
    # the visitor chat is open, reaches the model and spends the ceiling;
    assert "/chat" in paths, f"walker lost /chat; found {sorted(paths)}"
    chat = next((r, m) for r, m in found if r.path == "/chat")
    assert _reaches(chat[1], chat[0].func, _spends_budget, set())
    # the save moderation helper reaches the model and spends nothing, so the
    # spend predicate can say no (red half of the instrument).
    assert _reaches(
        "app.services.moderation_common", "run_fast_verdict", _calls_model, set()
    )
    assert not _reaches(
        "app.services.moderation_common", "run_fast_verdict", _spends_budget, set()
    )
    missing = sorted(
        f"{','.join(sorted(r.methods))} {r.path}"
        for r, m in found
        if r.path not in OPEN_AI_EXEMPT
        and not _reaches(m, r.func, _spends_budget, set())
    )
    assert not missing, (
        "Route(s) anyone may call reach the AI model without the site-wide "
        f"daily ceiling: {missing}. Call ai_budget.allow(<tier>) before the "
        "model (services/ai_budget.py), or add the path to OPEN_AI_EXEMPT "
        "with the reason."
    )
    stale = sorted(set(OPEN_AI_EXEMPT) - paths)
    assert not stale, (
        f"OPEN_AI_EXEMPT names routes that no longer reach the model openly: {stale}"
    )


def test_validate_over_the_ceiling_answers_without_the_model(client, db, monkeypatch):
    """Behaviour, not shape: with the day's ceiling spent, the pre-check
    returns the no-hint answer and never reaches the model."""
    import app.routers.experiences as experiences_router
    from tests.conftest import auth_header, make_user

    headers = auth_header(make_user(db, email="host@example.com"))

    calls: list[object] = []
    monkeypatch.setattr(experiences_router.ai_budget, "allow", lambda tier: False)
    monkeypatch.setattr(
        experiences_router,
        "validate_experience",
        lambda *a, **k: calls.append(a) or {"status": "FLAGGED"},
    )
    res = client.post(
        "/experiences/validate", json={"title": "סדנת אפייה"}, headers=headers
    )
    assert res.status_code == 200
    assert res.json()["status"] == "APPROVED"
    assert calls == []
    # Control: under the ceiling the model's verdict comes through.
    monkeypatch.setattr(experiences_router.ai_budget, "allow", lambda tier: True)
    res = client.post(
        "/experiences/validate", json={"title": "סדנת אפייה"}, headers=headers
    )
    assert res.json()["status"] == "FLAGGED" and len(calls) == 1
