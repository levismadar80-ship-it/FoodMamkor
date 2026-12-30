"""The guard that keeps tests off the network refuses, and says so (MEH-4467)."""

import socket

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
