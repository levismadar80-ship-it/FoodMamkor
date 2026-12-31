"""MEH-4467 — scripts/mutation/sample.py plants faults in recent lines. A fault
in a comment or a text would always be «missed», and a run whose tests did not
start must never read as «noticed» or as clean.
"""

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "mutation_sample", ROOT / "scripts/mutation/sample.py"
)
sample = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sample)


def _broken(file, source, lines=None):
    every = set(range(1, source.count("\n") + 2))
    return [f.broken.strip() for f in sample.faults_in(file, source, lines or every)]


def test_a_condition_is_turned_around():
    assert _broken("a.py", "if x == y:\n    return True\n") == [
        "if x != y:",
        "return False",
    ]
    assert _broken("a.jsx", "const ok = a && b;\n") == ["const ok = a || b;"]


@pytest.mark.parametrize(
    "file, source",
    [
        ("a.py", "# x == y\n"),
        ("a.py", 'say = "x == y"\n'),
        ("a.py", '"""One\nx == y\n"""\n'),
        ("a.py", "if not x == y:\n    logger.info('no')\n"),
        ("a.jsx", "// a && b\n"),
        ("a.jsx", "const s = `a && b`;\n"),
        ("a.jsx", '<div className={a && "b"}>\n'),
    ],
)
def test_text_comments_and_log_lines_are_left_alone(file, source):
    assert _broken(file, source) == []


def test_only_the_lines_asked_for_are_broken():
    assert _broken("a.py", "a == b\nc == d\n", {2}) == ["c != d"]


def test_added_lines_are_read_from_a_diff():
    diff = (
        "+++ b/backend/app/x.py\n@@ -3,0 +4,2 @@ def f\n+a\n+b\n@@ -9 +12 @@\n-c\n+d\n"
        "+++ /dev/null\n@@ -1,2 +0,0 @@\n-gone\n"
    )
    assert sample.added_lines(diff) == {"backend/app/x.py": {4, 5, 12}}


def test_the_monthly_set_and_generated_code_are_not_sampled():
    assert sample._is_ours("backend/app/services/upload_rules.py")
    assert not sample._is_ours("backend/app/pricing.py")
    assert sample._is_ours("frontend/lib/x.js")
    assert not sample._is_ours("frontend/lib/generated/x.js")
    assert not sample._is_ours("frontend/__tests__/x.test.jsx")


@pytest.mark.parametrize(
    "code, out, result",
    [
        (1, "1 failed, 3 passed in 2.10s", "noticed"),
        (2, "1 failed, 3 passed in 2.10s", "noticed"),
        (0, "4 passed, 1 skipped in 2.10s", "missed"),
        (1, "3 errors in 0.50s", "no answer"),
        (0, "", "no answer"),
        (None, "....", "no answer"),
    ],
)
def test_what_pytest_said(code, out, result):
    assert sample.read_pytest(code, out).result == result


@pytest.mark.parametrize(
    "code, out, result",
    [
        (1, "\x1b[2m      Tests \x1b[22m 1 failed | 3 passed (4)", "noticed"),
        (0, " Test Files  2 passed (2)\n      Tests  4 passed (4)", "missed"),
        (0, "No test files found, exiting with code 0", "no tests"),
        (1, "Error: Cannot find module 'vitest'", "no answer"),
        (None, "      Tests  4 passed (4)", "no answer"),
    ],
)
def test_what_vitest_said(code, out, result):
    assert sample.read_vitest(code, out).result == result


def test_the_file_is_put_back_when_the_run_breaks(tmp_path, monkeypatch):
    source = tmp_path / "x.py"
    source.write_text("a == b\n", encoding="utf-8")
    seen = []

    def stop(_file):
        seen.append(source.read_text(encoding="utf-8"))
        raise SystemExit(2)

    monkeypatch.setattr(sample, "ROOT", tmp_path)
    monkeypatch.setattr(sample, "_git", lambda *_: "")
    monkeypatch.setattr(sample, "ask_the_tests", stop)
    with pytest.raises(SystemExit):
        sample.try_fault(sample.Fault("x.py", 1, "a != b"))
    assert seen == ["a != b\n"]
    assert source.read_text(encoding="utf-8") == "a == b\n"


def test_tests_that_already_fail_make_the_run_void(monkeypatch):
    fault = sample.Fault("backend/app/x.py", 1, "")
    said = {"result": "noticed"}
    monkeypatch.setattr(
        sample, "ask_the_tests", lambda _f: sample.Answer(said["result"])
    )
    assert not sample.controls_hold([fault])
    said["result"] = "missed"
    assert sample.controls_hold([fault])


def test_the_nearest_tests_of_a_site_file_come_first():
    assert sample.site_tests("lib/money.js")[0] == "__tests__/money.test.js"
    assert len(sample.site_tests("lib/errors.js")) == sample.SITE_TESTS
    assert sample.site_tests("lib/no-such-file.js") == []
