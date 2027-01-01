"""The guard that keeps tests off the network refuses, and says so (MEH-4467)."""

import os
import socket
import subprocess
import sys
from pathlib import Path

import _net_guard
import httpx
import pytest


@pytest.mark.parametrize("url", ["https://api.resend.com/emails", "http://192.0.2.1/"])
def test_a_call_outside_is_refused_and_recorded(url):
    with pytest.raises(httpx.ConnectError):
        httpx.get(url, timeout=2)
    assert _net_guard.take_violations() == [httpx.URL(url).host]


def test_a_server_on_this_machine_is_reached():
    with socket.create_server(("127.0.0.1", 0)) as server:
        with socket.create_connection(("localhost", server.getsockname()[1]), 2):
            pass
    assert _net_guard.take_violations() == []


def test_every_test_here_is_guarded(request):
    assert "_no_outside_network" in request.fixturenames


# A suite of its own, so that a test that must fail does not fail this one.
CHILD_CONFTEST = """
import _net_guard
from _net_guard import _no_outside_network
_net_guard.install()
"""
CHILD_TESTS = """
import socket

def test_calls_out_and_hides_it():
    try:
        socket.create_connection(("mail.invalid", 443), 2)
    except OSError:
        pass

def test_after_it_calls_nobody():
    pass
"""


def test_a_call_whose_error_was_caught_still_fails_its_test(tmp_path):
    (tmp_path / "conftest.py").write_text(CHILD_CONFTEST)
    (tmp_path / "test_child.py").write_text(CHILD_TESTS)
    (tmp_path / "pytest.ini").write_text("[pytest]\n")
    run = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-rA", "-p", "no:cacheprovider"],
        cwd=tmp_path,
        env={**os.environ, "PYTHONPATH": str(Path(_net_guard.__file__).parent)},
        capture_output=True,
        text=True,
        timeout=50,
    )
    assert run.returncode == 1, run.stdout + run.stderr
    assert "ERROR test_child.py::test_calls_out_and_hides_it" in run.stdout
    assert "This test called outside servers: mail.invalid" in run.stdout
    assert "ERROR test_child.py::test_after_it_calls_nobody" not in run.stdout
