"""MEH-4467: scripts/ci/pytest_never_ran.py tells an approved skip from one nobody approved."""

import importlib.util
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("pytest_never_ran", ROOT / "scripts" / "ci" / "pytest_never_ran.py")
never_ran = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(never_ran)

ROWS = [("test_fuzz.py", "RUN_FUZZ is not set")]


def _found(cases: str) -> list[str]:
    return [name for name, _ in never_ran.unapproved(ET.fromstring(f"<testsuite>{cases}</testsuite>"), ROWS)]


def test_a_missing_package_is_found_and_a_test_that_ran_is_not():
    skipped = '<skipped type="pytest.skip" message="could not import \'numpy\'"/>'
    assert _found(f'<testcase classname="tests.test_swipe" name="test_a">{skipped}</testcase><testcase classname="tests.test_swipe" name="test_b"/>') == [
        "tests.test_swipe.test_a"
    ]


def test_an_approved_reason_holds_for_its_own_file_only():
    whole_file = '<testcase classname="" name="tests.{0}"><skipped message="collection skipped">Skipped: RUN_FUZZ is not set</skipped></testcase>'
    assert _found(whole_file.format("test_fuzz") + whole_file.format("test_other")) == ["tests.test_other"]


def test_an_expected_failure_ran_so_it_is_not_a_skip():
    assert _found('<testcase classname="tests.test_x" name="t"><skipped type="pytest.xfail" message="a known gap"/></testcase>') == []


def test_every_pytest_row_of_the_real_list_names_a_test_file_that_exists():
    rows = never_ran.approved(never_ran.LIST.read_text(encoding="utf-8"))
    assert rows
    assert [file for file, _ in rows if not (ROOT / "tests" / file).exists()] == []
