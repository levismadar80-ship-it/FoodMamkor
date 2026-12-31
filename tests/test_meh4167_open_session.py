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


class _Page:
    def __init__(self, info=None, exc=None):
        self.info, self.exc = info, exc

    def execute_script(self, script):
        if self.exc:
            raise self.exc
        return self.info


def test_a_failure_prints_where_the_page_was(bc, capsys):
    bc.describe_page(_Page({"url": "https://mehamakor.co.il/he/producers", "cards": 0}))
    err = capsys.readouterr().err
    assert '"url": "https://mehamakor.co.il/he/producers"' in err and '"cards": 0' in err


def test_an_unreadable_page_is_said_so(bc, capsys):
    bc.describe_page(_Page(exc=RuntimeError("no session")))
    assert "could not read the page — no session" in capsys.readouterr().err


def test_no_driver_prints_nothing(bc, capsys):
    bc.describe_page(None)
    assert capsys.readouterr().err == ""


def test_a_page_that_does_not_answer_is_given_up_on(bc, capsys, monkeypatch):
    import threading
    gate = threading.Event()

    class Hung:
        def execute_script(self, script):
            gate.wait(5)

    monkeypatch.setattr(bc, "PAGE_READ_S", 0.2)
    bc.describe_page(Hung())
    gate.set()
    assert "no answer in 0.2 s" in capsys.readouterr().err


class _Opts:
    def set_capability(self, k, v):
        pass


class _Driver(_Page):
    def save_screenshot(self, path):
        pass

    def quit(self):
        pass


def test_main_names_the_step_and_the_error_type(bc, capsys, monkeypatch, tmp_path):
    class TimeoutException(Exception):
        pass

    def stuck(driver, base, path, grid, scroll_y, t0):
        bc.STEP["name"] = f"{path}: open the 3rd card"
        raise TimeoutException()

    monkeypatch.setattr(bc, "Options", _Opts)
    monkeypatch.setattr(bc, "open_session", lambda udid, opts: _Driver({"url": "u", "cards": 23}))
    monkeypatch.setattr(bc, "start_recording", lambda *a: (None, 0.0))
    monkeypatch.setattr(bc, "one_round", stuck)
    monkeypatch.setattr(sys, "argv", ["back_check", "--udid", "X", "--out", str(tmp_path)])
    assert bc.main() == 2
    err = capsys.readouterr().err
    assert "step \"/producers: open the 3rd card\" — TimeoutException" in err
    assert '"cards": 23' in err


def test_the_card_is_clicked_from_the_page(bc, monkeypatch):
    class Link:
        def __init__(self, href):
            self.href = href

        def get_attribute(self, name):
            return self.href

        def is_displayed(self):
            return True

        def click(self):
            raise AssertionError("WebDriver click does not navigate in the simulator (run 3)")

    # two links per card (image, name), as ProducerCard renders them
    links = [Link(f"/p{i // 2}") for i in range(6)]

    class Driver:
        def __init__(self):
            self.current_url, self.scripts = "https://x/producers", []

        def get(self, url):
            pass

        def find_elements(self, by, css):
            return links

        def execute_script(self, script, *args):
            self.scripts.append((script, args))
            if script == "arguments[0].click()":
                self.current_url = "https://x/producers/p3"

        def back(self):
            self.current_url = "https://x/producers"

    class Wait:
        def __init__(self, driver, timeout):
            self.driver = driver

        def until(self, cond):
            return cond(self.driver) if callable(cond) else True

    monkeypatch.setattr(bc, "WebDriverWait", Wait)
    monkeypatch.setattr(bc, "EC", types.SimpleNamespace(presence_of_element_located=lambda loc: None,
                                                       visibility_of_element_located=lambda loc: None))
    monkeypatch.setattr(bc, "By", types.SimpleNamespace(CSS_SELECTOR="css", TAG_NAME="tag"))
    d = Driver()
    bc.one_round(d, "https://x", "/producers", "producers-grid", 900, bc.time.monotonic())
    assert ("arguments[0].click()", (links[4],)) in d.scripts  # the 3rd card, not the 2nd card's image
