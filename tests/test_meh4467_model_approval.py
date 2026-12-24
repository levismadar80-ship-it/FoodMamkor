"""The fixed half of model approval (docs/ops/model-approval.md).

It runs the script's own cases, then checks on the real module that each
subject Sapir kept is refused even beside a harmless file.
"""
import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "pr" / "model-approval.py"
_spec = importlib.util.spec_from_file_location("model_approval", SCRIPT)
model_approval = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(model_approval)

HARMLESS = {"filename": "frontend/components/ProducerCard.jsx", "status": "modified", "patch": "+x", "changes": 1}


def test_own_cases_pass():
    assert model_approval.self_test() == 0


def test_a_harmless_file_alone_may_go_to_a_model():
    assert model_approval.reasons([HARMLESS]) == []


@pytest.mark.parametrize("path", [
    "backend/alembic/versions/20261224_x.py",
    "backend/app/routers/auth.py",
    "frontend/components/orders/OrderPayments.jsx",
    "frontend/app/[locale]/terms/page.jsx",
    "frontend/components/admin/WhatsappBlockedSection.jsx",
    "frontend/lib/claim-token.js",
    ".claude/rules/workflow.md",
    ".github/workflows/pr-checks.yml",
    "scripts/pr/model-approval.py",
    "docs/STANDING_RULES.md",
    "frontend/components/AccountDeleteCard.jsx",
    "frontend/lib/analytics.js",
    "tests/conftest.py",
    "tests/test_meh4454_route_access_map.py",
    "scripts/checks/coverage-ratchet-baseline.json",
])
def test_what_sapir_kept_is_never_a_models(path):
    assert model_approval.reasons([HARMLESS, {**HARMLESS, "filename": path}])


@pytest.mark.parametrize("word", ["off", "", "On, I think"])
def test_the_off_switch_stops_every_pr(tmp_path, monkeypatch, capsys, word):
    switch = tmp_path / "switch.txt"
    switch.write_text(word)
    monkeypatch.setattr(model_approval, "SWITCH", switch)
    monkeypatch.setattr(model_approval, "read_pr", lambda n: pytest.fail("read a PR while switched off"))
    assert model_approval.run("answer", ["1"]) == 1
    assert "SAPIR, every PR" in capsys.readouterr().out


@pytest.mark.parametrize("commit, code", [("a" * 40, 0), ("b" * 40, 1)])
def test_answer_approves_only_the_judged_commit(tmp_path, monkeypatch, commit, code):
    switch = tmp_path / "switch.txt"
    switch.write_text("on\n")
    monkeypatch.setattr(model_approval, "SWITCH", switch)
    monkeypatch.setattr(model_approval, "read_pr", lambda n: ({"state": "open", "base": {"ref": "staging"}, "head": {"sha": "a" * 40}}, [HARMLESS]))
    note = {"body": f"Model verdict: OK\nCommit: {commit}\nWhy: x", "author_association": "OWNER"}
    monkeypatch.setattr(model_approval, "comments_of", lambda n: [note])
    assert model_approval.run("answer", ["1"]) == code


@pytest.mark.parametrize("title, body, what", [
    ("revert(ui): drop the card (#12)", "", "reverted"),
    ('Revert "feat: card (#12)"', "", "reverted"),
    ("revert: the card", "Reverts x/y#12", "reverted"),
    ("Revert the header", "found while testing #12", "merged as judged"),
])
def test_report_sees_a_revert_in_the_forms_the_repo_uses(monkeypatch, capsys, title, body, what):
    sha = "a" * 40
    found = [{"number": 12, "title": "feat: card", "body": ""}]
    monkeypatch.setattr(model_approval, "search", lambda q: {
        "total_count": 1, "items": [{"title": title, "body": body}] if "in:title" in q else found})
    note = {"body": f"Model verdict: OK\nCommit: {sha}\nWhy: x", "author_association": "OWNER"}
    monkeypatch.setattr(model_approval, "comments_of", lambda n: [note])
    monkeypatch.setattr(model_approval, "all_pages", lambda path: [{"sha": sha}])
    monkeypatch.setattr(model_approval, "api", lambda path: {"merged": True, "state": "closed"})
    assert model_approval.report("2026-12-24") == 0
    assert f"#12 OK: {what}\n" in capsys.readouterr().out
