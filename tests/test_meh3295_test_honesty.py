"""MEH-3295 — self-test for scripts/checks/lib/test_honesty.py.

Runs the REAL scanner (imported from its path, never a copy) on synthetic
files, then on real repo files whose answer is known, so a scanner that went
blind would go red here instead of reporting a clean repo.
"""

import importlib.util
import textwrap
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "test_honesty", ROOT / "scripts/checks/lib/test_honesty.py"
)
th = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(th)


def _scan(tmp_path, body):
    p = tmp_path / "test_x.py"
    p.write_text(textwrap.dedent(body), encoding="utf-8")
    return [k for k, _ in th.scan_python(p, "tests/test_x.py")]


def test_a_test_that_only_calls_the_code_is_flagged(tmp_path):
    assert _scan(tmp_path, "def test_a():\n    f()\n") == [
        "no-verify tests/test_x.py::test_a"
    ]


def test_assert_raises_mock_assert_and_raise_each_count(tmp_path):
    src = """
    import pytest
    def test_a():
        assert f()
    def test_b():
        with pytest.raises(ValueError):
            f()
    def test_c(m):
        m.assert_called_once_with(1)
    def test_d():
        if f():
            raise AssertionError("x")
    """
    assert _scan(tmp_path, src) == []


def test_a_helper_that_asserts_counts_through_two_levels(tmp_path):
    src = """
    def _inner(x):
        assert x
    def _outer(x):
        _inner(x)
    def test_a():
        _outer(f())
    """
    assert _scan(tmp_path, src) == []


def test_the_no_assert_comment_is_the_escape_hatch(tmp_path):
    src = "def test_a():\n    f()  # no-assert: not raising is the contract\n"
    assert _scan(tmp_path, src) == []


def test_skip_without_card_and_lax_xfail_are_flagged(tmp_path):
    src = """
    import pytest
    @pytest.mark.skip(reason="later")
    def test_a():
        assert f()
    @pytest.mark.skip(reason="tracked in MEH-1")
    def test_b():
        assert f()
    @pytest.mark.xfail(reason="MEH-2")
    def test_c():
        assert f()
    @pytest.mark.xfail(strict=True, reason="MEH-3")
    def test_d():
        assert f()
    """
    assert _scan(tmp_path, src) == [
        "skip-no-card tests/test_x.py::test_a",
        "xfail-not-strict tests/test_x.py::test_c",
    ]


def test_vitest_only_and_uncarded_skip_are_flagged(tmp_path):
    p = tmp_path / "x.test.js"
    p.write_text(
        'it.only("a", () => {});\n'
        'it.skip("b", () => {});\n'
        '// MEH-9\nit.skip("c", () => {});\n',
        encoding="utf-8",
    )
    assert [k for k, _ in th.scan_js(p, "x.test.js")] == [
        "only x.test.js:1",
        "skip-no-card x.test.js::b",
    ]


def test_class_skip_module_skip_and_imperative_skip_are_flagged(tmp_path):
    src = """
    import pytest
    pytestmark = [pytest.mark.skip(reason="later")]
    @pytest.mark.skip(reason="later")
    class TestA:
        def test_x(self):
            assert f()
    class TestB:
        def test_x(self):
            f()
    def test_s():
        pytest.skip("not here")
        assert f()
    def test_t():
        pytest.skip("MEH-9 not here")
        assert f()
    """
    assert sorted(_scan(tmp_path, src)) == [
        "no-verify tests/test_x.py::TestB.test_x",
        "skip-no-card tests/test_x.py::TestA",
        "skip-no-card tests/test_x.py::pytestmark",
        "skip-no-card tests/test_x.py::test_s",
    ]


def test_a_product_call_named_like_a_check_does_not_count(tmp_path):
    src = """
    import pytest
    def test_a(c):
        c.get("/x")
        checkpoint()
        verify_token_cached()
        check_ok(c)
        pytest.approx(1)
    def test_b(m):
        m.assertEqual(1, 1)
    def test_c(m):
        expect_ok(m)
    """
    assert _scan(tmp_path, src) == ["no-verify tests/test_x.py::test_a"]


def test_vitest_skipif_each_and_wrapped_titles_are_flagged(tmp_path):
    p = tmp_path / "x.test.js"
    p.write_text(
        "it.only.each([1])('a %s', () => {});\n"
        "it.skipIf(cond)('b', () => {});\n"
        "it.skip(\n  'c',\n  () => {},\n);\n"
        "// it.skip('d') in a comment is not a skip\n",
        encoding="utf-8",
    )
    assert [k for k, _ in th.scan_js(p, "x.test.js")] == [
        "only x.test.js:1",
        "skip-no-card x.test.js::b",
        "skip-no-card x.test.js::c",
    ]


def test_main_fails_on_a_new_finding_and_on_a_grown_baseline(tmp_path, capsys):
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests/test_x.py").write_text(
        "def test_a():\n    f()\n", encoding="utf-8"
    )
    key = "no-verify tests/test_x.py::test_a"
    bl = tmp_path / "bl.txt"
    bl.write_text("# header\n", encoding="utf-8")
    assert th.main(["x", str(tmp_path), str(bl)]) == 1
    bl.write_text(f"# header\n{key}\n", encoding="utf-8")
    assert th.main(["x", str(tmp_path), str(bl)]) == 0
    base = tmp_path / "base.txt"
    base.write_text("# header\n", encoding="utf-8")
    assert th.main(["x", str(tmp_path), str(bl), str(base)]) == 1
    assert "baseline grew" in capsys.readouterr().out
    base.write_text(f"{key}\n", encoding="utf-8")
    assert th.main(["x", str(tmp_path), str(bl), str(base)]) == 0


# ── anchored to real repo files ────────────────────────────────────────────


def _real(rel):
    return {k for k, _ in th.scan_python(ROOT / rel, rel)}


def _real_edited(tmp_path, rel, old, new):
    """The real file's text with one known fix undone, scanned under its own
    name. The real files are clean now (MEH-4467 emptied the baseline), so
    the positive cases are anchored on their real text, minus the fix."""
    src = (ROOT / rel).read_text(encoding="utf-8")
    assert src.count(old) == 1, f"{rel} no longer carries the anchor text"
    p = tmp_path / Path(rel).name
    p.write_text(src.replace(old, new), encoding="utf-8")
    return {k for k, _ in th.scan_python(p, rel)}


def test_real_file_module_skip_is_seen_without_its_card(tmp_path):
    rel = "tests/test_fuzz_schemathesis.py"
    key = f"skip-no-card {rel}::pytestmark"
    assert key not in _real(rel)
    assert key in _real_edited(tmp_path, rel, '"MEH-780: opt-in', '"opt-in')


def test_real_file_helper_assert_is_followed():
    # `_near()` holds the asserts; the tests only call it.
    assert _real("tests/test_meh2669_city_centroid_bundled.py") == set()


def test_real_file_call_only_test_is_seen(tmp_path):
    rel = "tests/test_meh3010_chat_global_cap.py"
    key = f"no-verify {rel}::test_assistant_message_keeps_the_wider_limit"
    assert key not in _real(rel)
    fixed = (
        '    msg = ChatMessage(role="assistant", content="א" * 1500)\n'
        "    assert len(msg.content) == 1500\n"
        "    with pytest.raises(ValidationError):\n"
        '        ChatMessage(role="assistant", content="א" * 2001)\n'
    )
    bare = '    ChatMessage(role="assistant", content="א" * 1500)\n'
    assert key in _real_edited(tmp_path, rel, fixed, bare)


def test_the_whole_repo_scan_sees_thousands_of_tests(tmp_path):
    # Control: a scanner pointed at the wrong root finds nothing and "passes".
    # The repo holds only what its baseline lists, so the control is the real
    # tests/ tree copied with one call-only test added: exactly that one is new.
    import shutil

    py = sorted((ROOT / "tests").rglob("test_*.py"))
    assert len(py) > 300
    baseline = (ROOT / "scripts/checks/test-honesty-baseline.txt").read_text("utf-8")
    known = set(baseline.splitlines())
    assert [k for k, _, _ in th.scan(ROOT) if k not in known] == []
    shutil.copytree(
        ROOT / "tests", tmp_path / "tests", ignore=shutil.ignore_patterns("__pycache__")
    )
    (tmp_path / "tests" / "test_zz_probe.py").write_text(
        "def test_a():\n    f()\n", encoding="utf-8"
    )
    found = th.scan(tmp_path)
    assert [k for k, _, _ in found if k not in known] == [
        "no-verify tests/test_zz_probe.py::test_a"
    ]


# ---------- MEH-4467: three more ways to pass without checking ----------


def test_an_assert_that_cannot_fail_is_flagged(tmp_path):
    for line in (
        "assert True",
        'assert (f() == 1, "message")',
        "assert f() or True",
        "assert len(f()) >= 0",
        "assert q.count() >= 0",
    ):
        found = _scan(tmp_path, f"def test_a():\n    {line}\n")
        assert found == ["always-true tests/test_x.py::test_a"], line
    assert _scan(tmp_path, "def test_a():\n    assert f() >= 0\n") == []


def test_one_check_for_success_and_refusal_is_flagged(tmp_path):
    both = "def test_a():\n    assert r.status_code in (200, 422)\n"
    assert _scan(tmp_path, both) == ["mixed-status tests/test_x.py::test_a"]
    for same_side in ("(200, 201)", "(401, 403)"):
        src = f"def test_a():\n    assert r.status_code in {same_side}\n"
        assert _scan(tmp_path, src) == [], same_side


def test_a_clock_read_while_the_file_is_imported_is_flagged(tmp_path):
    src = """
    import pytest
    TOMORROW = israel_today() + DAY
    def _day(n):
        return israel_today() + n * DAY
    @pytest.mark.parametrize("day", [_day(1)])
    def test_a(day, now=utc_now()):
        assert day
    """
    assert _scan(tmp_path, src) == [
        "clock-at-import tests/test_x.py::israel_today()",
        "clock-at-import tests/test_x.py::_day(1)",
        "clock-at-import tests/test_x.py::utc_now()",
    ]


def test_a_clock_read_inside_the_test_or_in_a_lambda_is_not_flagged(tmp_path):
    src = """
    TOMORROW = lambda: israel_today() + DAY
    def _day():
        return israel_today()
    def test_a():
        assert f(_day(), TOMORROW())
    """
    assert _scan(tmp_path, src) == []
