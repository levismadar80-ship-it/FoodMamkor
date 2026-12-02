"""
MEH-4167: back_check.open_session launches Safari in the simulator before
each WebDriver session attempt and retries, because the first run on a cold
simulator timed out finding Safari (run 46954206698, 02/12).

selenium is stubbed: the backend test env does not install it, and these
cases only exercise the retry loop, not WebDriver.
"""
import importlib.util
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def bc(monkeypatch):
    for name in ["selenium", "selenium.webdriver", "selenium.webdriver.common", "selenium.webdriver.common.by",
                 "selenium.webdriver.safari", "selenium.webdriver.safari.options", "selenium.webdriver.support",
                 "selenium.webdriver.support.expected_conditions", "selenium.webdriver.support.ui"]:
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    sys.modules["selenium"].webdriver = sys.modules["selenium.webdriver"]
    sys.modules["selenium.webdriver.common.by"].By = object
    sys.modules["selenium.webdriver.safari.options"].Options = object
    sys.modules["selenium.webdriver.support"].expected_conditions = sys.modules["selenium.webdriver.support.expected_conditions"]
    sys.modules["selenium.webdriver.support.ui"].WebDriverWait = object
    monkeypatch.syspath_prepend(str(ROOT / "scripts" / "ios-sim"))
    spec = importlib.util.spec_from_file_location("back_check", ROOT / "scripts" / "ios-sim" / "back_check.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    monkeypatch.setattr(mod.time, "sleep", lambda s: None)
    return mod


def _maker(failures):
    calls = {"n": 0}

    def make():
        calls["n"] += 1
        if calls["n"] <= failures:
            raise RuntimeError("The session timed out while connecting to a Safari instance")
        return "driver"
    return make, calls


def test_second_attempt_after_a_timeout_returns_the_session(bc):
    cmds = []
    make, calls = _maker(1)
    assert bc.open_session("UDID", None, run=lambda c, check: cmds.append(c), make=make) == "driver"
    assert calls["n"] == 2
    assert cmds == [
        ["xcrun", "simctl", "launch", "UDID", "com.apple.mobilesafari"],
        ["pkill", "-x", "safaridriver"],
        ["xcrun", "simctl", "terminate", "UDID", "com.apple.mobilesafari"],
        ["xcrun", "simctl", "launch", "UDID", "com.apple.mobilesafari"],
    ]


def test_three_timeouts_raise_the_last_error(bc):
    make, calls = _maker(3)
    with pytest.raises(RuntimeError, match="timed out"):
        bc.open_session("UDID", None, run=lambda c, check: None, make=make)
    assert calls["n"] == 3


def test_safari_is_launched_in_the_given_simulator_before_the_first_attempt(bc):
    cmds = []
    make, _ = _maker(0)
    bc.open_session("ABC-123", None, run=lambda c, check: cmds.append(c), make=make)
    assert cmds == [["xcrun", "simctl", "launch", "ABC-123", "com.apple.mobilesafari"]]


def test_zero_tries_is_refused(bc):
    with pytest.raises(ValueError):
        bc.open_session("UDID", None, tries=0, run=lambda c, check: None, make=lambda: "driver")
