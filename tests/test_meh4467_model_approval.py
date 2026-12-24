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

ON = "on\ncmsg_" + "x" * 24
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


@pytest.mark.parametrize("word", ["off", "", "On, I think", "on", "on\nSapir said so"])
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
    switch.write_text(ON)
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


def test_look_gives_the_design_brief_even_when_sapir_keeps_the_pr(tmp_path, monkeypatch, capsys):
    switch = tmp_path / "switch.txt"
    switch.write_text(ON)
    monkeypatch.setattr(model_approval, "SWITCH", switch)
    hers = {**HARMLESS, "filename": "frontend/app/[locale]/login/LoginClient.jsx"}
    monkeypatch.setattr(model_approval, "read_pr", lambda n: ({"state": "open", "base": {"ref": "staging"}, "head": {"sha": "a" * 40}}, [hers]))
    assert model_approval.run("look", ["1"]) == 0
    assert "Look verdict: OK | FIX" in capsys.readouterr().out
    monkeypatch.setattr(model_approval, "comments_of", lambda n: [])
    assert model_approval.run("answer", ["1"]) == 1
    assert "SAPIR" in capsys.readouterr().out


def test_report_counts_what_the_model_sent_back(monkeypatch, capsys):
    sha = "a" * 40
    monkeypatch.setattr(model_approval, "search", lambda q: {
        "total_count": 0 if "in:title" in q else 1, "items": [] if "in:title" in q else [{"number": 12}]})
    notes = [{"body": f"Look verdict: {v}\nCommit: {sha}\nWhy: x", "author_association": "OWNER"} for v in ("FIX", "FIX", "OK")]
    monkeypatch.setattr(model_approval, "comments_of", lambda n: notes)
    monkeypatch.setattr(model_approval, "all_pages", lambda path: [{"sha": sha}])
    monkeypatch.setattr(model_approval, "api", lambda path: {"merged": True, "state": "closed"})
    assert model_approval.report("2026-12-24") == 0
    assert "#12 look OK: merged as judged, sent back 2 times\n" in capsys.readouterr().out


@pytest.mark.parametrize("kinds, line", [
    ([("Look", "OK"), ("Model", "FIX")], "#12 FIX: merged without an OK from the model, sent back 1 times"),
    ([("Model", "OK"), ("Look", "FIX")], "#12 look FIX: merged without an OK from the model, sent back 1 times"),
    ([("Look", "OK"), ("Look", "edited")], "#12 look UNREADABLE: merged without an OK from the model"),
    ([("Look", "edited")], "#12 look UNREADABLE: merged without an OK from the model"),
])
def test_report_goes_by_the_newest_verdict_of_either_kind(monkeypatch, capsys, kinds, line):
    sha = "a" * 40
    monkeypatch.setattr(model_approval, "search", lambda q: {
        "total_count": 0 if "in:title" in q else 1, "items": [] if "in:title" in q else [{"number": 12}]})
    notes = [{"body": f"{kind} verdict: {'OK' if v == 'edited' else v}\nCommit: {sha}\nWhy: x", "author_association": "OWNER",
              "created_at": 1, "updated_at": 2 if v == "edited" else 1} for kind, v in kinds]
    monkeypatch.setattr(model_approval, "comments_of", lambda n: notes)
    monkeypatch.setattr(model_approval, "all_pages", lambda path: [{"sha": sha}])
    monkeypatch.setattr(model_approval, "api", lambda path: {"merged": True, "state": "closed"})
    assert model_approval.report("2026-12-24") == 0
    out = capsys.readouterr().out
    assert line + "\n" in out
    assert "look at: []" in out


@pytest.mark.parametrize("commit, said", [("a" * 40, "look APPROVED"), ("b" * 40, "look NOT APPROVED")])
def test_answer_says_whether_the_look_stands_and_still_refuses(tmp_path, monkeypatch, capsys, commit, said):
    switch = tmp_path / "switch.txt"
    switch.write_text(ON)
    monkeypatch.setattr(model_approval, "SWITCH", switch)
    hers = {**HARMLESS, "filename": "frontend/app/[locale]/login/LoginClient.jsx"}
    monkeypatch.setattr(model_approval, "read_pr", lambda n: ({"state": "open", "base": {"ref": "staging"}, "head": {"sha": "a" * 40}}, [hers]))
    monkeypatch.setattr(model_approval, "comments_of", lambda n: [
        {"body": f"Look verdict: OK\nCommit: {commit}\nWhy: x", "author_association": "OWNER"}])
    assert model_approval.run("answer", ["1"]) == 1
    out = capsys.readouterr().out
    assert "SAPIR" in out and said in out
