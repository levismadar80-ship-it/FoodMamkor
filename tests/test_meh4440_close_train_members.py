"""MEH-4440: when a merge train lands, only a member that did not move on is closed."""

import importlib.util
from pathlib import Path

import pytest

PATH = Path(__file__).resolve().parents[1] / "scripts" / "pr" / "close-train-members.py"
spec = importlib.util.spec_from_file_location("close_train_members", PATH)
ctm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ctm)

TAKEN = "a" * 40
MOVED = "b" * 40


@pytest.fixture
def github(monkeypatch):
    """A fake GitHub: pulls by number, and the numbers that were closed."""
    pulls, closed = {}, []

    def api(path, *args):
        n = int(path.split("/")[1])
        if "PATCH" in args:
            closed.append(n)
        return pulls[n]

    monkeypatch.setattr(ctm, "api", api)
    return pulls, closed


def train(merged=True, base="staging"):
    body = f"## Members\n- #1 same @{TAKEN[:12]}\n- #2 moved on @{TAKEN[:12]}\n- #3 no commit\n- #4 closed @{TAKEN[:12]}\n## Evidence\n- #5 not a member @{TAKEN[:12]}\n"
    return {"merged": merged, "base": {"ref": base}, "body": body}


def member(sha=TAKEN, state="open"):
    return {"state": state, "head": {"sha": sha}}


def test_only_the_unchanged_member_is_closed(github, capsys):
    pulls, closed = github
    pulls.update({9: train(), 1: member(), 2: member(MOVED), 3: member(), 4: member(state="closed"), 5: member()})
    assert ctm.close_members("9", dry=False) == 0
    assert closed == [1]
    out = capsys.readouterr().out
    assert "#2 stays open" in out and "#3 stays open" in out


@pytest.mark.parametrize("t", [train(merged=False), train(base="main")])
def test_a_train_that_did_not_land_on_staging_closes_nothing(github, t):
    pulls, closed = github
    pulls.update({9: t, 1: member()})
    ctm.close_members("9", dry=False)
    assert closed == []


def test_self_test():
    assert ctm.self_test() == 0
