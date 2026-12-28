"""MEH-4448 — scripts/mutation/changed.py picks the mutants of what a branch
changed. Too few would pass a PR whose change no test checks, so each case
says what must be in, and the whole-file cases come first.
"""

import importlib.util
import json
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _load(name: str):
    spec = importlib.util.spec_from_file_location(
        f"mutation_{name}", ROOT / f"scripts/mutation/{name}.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


changed, report = _load("changed"), _load("report")

OLD = '''"""Fees."""
import os
from app.x import rate

LIMIT = 5


def fee(n):
    """The fee."""
    return n * rate()


def cap(n):
    return min(n, LIMIT)


class Month:
    size = 30

    def days(self):
        return self.size
'''


@pytest.mark.parametrize(
    ("before", "after"),
    [
        ("LIMIT = 5", "LIMIT = 6"),
        ("size = 30", "size = 31"),
        ("class Month:", "class Month(dict):"),
        ("from app.x import rate", "from app.y import rate"),
        ("import os\n", ""),
        ("LIMIT = 5\n", "LIMIT = 5\nfrom app.z import LIMIT\n"),
        ("import os\n", "import os\nfrom app.z import min\n"),
        ("def cap(n):", "def min(*a):\n    return 0\n\n\ndef cap(n):"),
        ("LIMIT = 5\n", "LIMIT = 5\nif os.name:\n    LIMIT = 7\n"),
        # Removed or renamed: no mutant is left under the old name.
        ("def days(self):", "def length(self):"),
        ("def cap(n):", "def ceiling(n):"),
    ],
)
def test_a_change_outside_a_function_brings_the_whole_file(before, after):
    assert OLD.count(before) == 1
    assert changed.changed_functions(OLD, OLD.replace(before, after)) is None


def test_a_method_an_unchanged_method_calls():
    # `days` moves from the base class into Month: `total` did not change, but
    # it now runs another function.
    base = "class Month(Base):\n    def total(self):\n        return self.days()\n"
    own = base + "\n    def days(self):\n        return 30\n"
    assert changed.changed_functions(base, own) is None
    assert changed.changed_functions(own, base) is None
    renamed = own.replace("def days", "def length")
    assert changed.changed_functions(own, renamed) is None


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("from app.x import rate", "from app.y import rate"),
        ("from app.x import rate", "rate = None"),
        ("from app.x import rate", "def rate():\n    return 1"),
    ],
)
def test_lines_whose_order_decides_the_name(first, second):
    body = "\n\n\ndef fee(n):\n    return n * rate()\n"
    old, new = f"{first}\n{second}{body}", f"{second}\n{first}{body}"
    assert changed.changed_functions(old, new) is None


def test_imports_sorted_another_way_change_nothing():
    swapped = OLD.replace(
        "import os\nfrom app.x import rate", "from app.x import rate\nimport os"
    )
    assert swapped != OLD
    assert changed.changed_functions(OLD, swapped) == set()


@pytest.mark.parametrize(
    ("before", "after", "names"),
    [
        ("return n * rate()", "return n + rate()", {"x_fee"}),
        ("def cap(n):", "def cap(n, m=1):", {"x_cap"}),
        ("def cap(n):", "@cached\ndef cap(n):", {"x_cap"}),
        ("return self.size", "return self.size + 1", {"xǁMonthǁdays"}),
        ("class Month:", "def new():\n    return 1\n\n\nclass Month:", {"x_new"}),
        ("import os\n", "import os\nimport json\n", set()),
        ('"""The fee."""', '"""The fee, before tax."""  # a note', set()),
    ],
)
def test_a_change_inside_brings_that_function_only(before, after, names):
    assert OLD.count(before) == 1
    assert changed.changed_functions(OLD, OLD.replace(before, after)) == names


def test_the_names_match_the_keys_mutmut_writes():
    keys = [
        "app.pricing.x_fee__mutmut_1",
        "app.pricing.x_fee__mutmut_12",
        "app.pricing.x_fee_cap__mutmut_1",
        "app.pricing.xǁMonthǁdays__mutmut_1",
    ]
    assert changed.select(keys, {"x_fee"}) == keys[:2]
    assert changed.select(keys, {"xǁMonthǁdays"}) == keys[3:]
    assert changed.select(keys, set()) == []
    assert changed.select(keys, None) == keys


def _git(root: Path, *args: str) -> None:
    who = ["-c", "user.name=t", "-c", "user.email=t@example.com"]
    subprocess.run(["git", "-C", str(root), *who, *args], check=True)


def test_from_a_branch_to_the_report(tmp_path, capsys):
    app = tmp_path / "backend/app"
    app.mkdir(parents=True)
    (tmp_path / "backend/pyproject.toml").write_text(
        '[tool.mutmut]\nonly_mutate = ["app/a.py", "app/b.py"]\n'
    )
    (app / "a.py").write_text(OLD)
    (app / "b.py").write_text(OLD)
    _git(tmp_path, "init", "-q", "-b", "base")
    _git(tmp_path, "add", ".")
    _git(tmp_path, "commit", "-q", "-m", "one")
    (app / "a.py").write_text(OLD.replace("n * rate()", "n + rate()"))
    mutants = tmp_path / "backend/mutants"
    for name in ("a", "b"):
        codes = {f"app.{name}.x_fee__mutmut_1": 1, f"app.{name}.x_cap__mutmut_1": None}
        (mutants / "app").mkdir(parents=True, exist_ok=True)
        (mutants / f"app/{name}.py").write_text(OLD)
        (mutants / f"app/{name}.py.meta").write_text(
            json.dumps({"exit_code_by_key": codes})
        )
    scope = mutants / "scope.txt"
    args = ["--root", str(tmp_path), "--base", "base", "--out", str(scope)]
    assert changed.main(args) == 0
    assert scope.read_text() == "app.a.x_fee__mutmut_1"
    out = capsys.readouterr().out
    assert "app/a.py: x_fee (1 mutants)" in out and "1 of 4 mutants" in out

    # The report counts that one: the unchecked rest is not its business, and a
    # line that explains a survivor elsewhere is not called out of date.
    explained = tmp_path / "survivors.txt"
    explained.write_text("app/b.py::cap: a => b  ## equivalent: a reason\n")
    base = ["--mutants", str(mutants), "--survivors", str(explained)]
    assert report.main([*base, "--only", str(scope)]) == 0
    out = capsys.readouterr().out
    assert "TOTAL | 1 | 1 |" in out and "STALE" not in out
    assert report.main(base) == 2  # the whole set was not checked

    # One of the change's own mutants was not checked: not a pass.
    scope.write_text("app.a.x_fee__mutmut_1\napp.a.x_cap__mutmut_1")
    assert report.main([*base, "--only", str(scope)]) == 2
    assert "MUTATION INCOMPLETE" in capsys.readouterr().out


def test_an_unknown_base_is_a_failure_not_an_empty_scope(tmp_path, capsys):
    _git(tmp_path, "init", "-q")
    args = ["--root", str(tmp_path), "--base", "nowhere", "--out", str(tmp_path / "s")]
    assert changed.main(args) == 2
    assert "MUTATION RUN FAILED" in capsys.readouterr().out
    assert not (tmp_path / "s").exists()
