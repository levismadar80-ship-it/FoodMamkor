"""Module: _net_guard
Purpose:  A guard for Python code in the test process, not a closed network.
          A lookup or a connection from it to another machine is refused, and
          the test that asked for it fails, also when the code caught the error.
Touches:  socket.getaddrinfo and socket.socket.connect, for the whole run.
Does NOT: see compiled code that opens its own sockets (the database driver),
          child processes (the seed chain), or connect_ex and sendto.
Related:  tests/conftest.py (_no_outside_network) · tests/_db_loop_guard.py, the
          same shape · tests/test_net_guard.py
History:  MEH-4467 (creation). Ten tests called Resend, Anthropic, Google
          and IndexNow with made-up keys and passed: the code under test swallows a
          failed call. With a real key they would have acted for real.
"""

from __future__ import annotations

import ipaddress
import os
import socket
from collections.abc import Iterator
from typing import Any

import pytest

LOCAL_NAMES = {"", "localhost", "testserver", socket.gethostname()}

# A proxy hides the real address: the lookup would be of the proxy's own name.
PROXY_VARIABLES = ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY")

VIOLATIONS: list[str] = []

_real_getaddrinfo = socket.getaddrinfo
_real_connect = socket.socket.connect


def take_violations() -> list[str]:
    seen = list(VIOLATIONS)
    VIOLATIONS.clear()
    return seen


def is_local(host: Any) -> bool:
    name = host.decode() if isinstance(host, bytes) else str(host or "")
    if name in LOCAL_NAMES:
        return True
    try:
        return ipaddress.ip_address(name).is_loopback
    except ValueError:
        return False


def _is_address(host: Any) -> bool:
    try:
        ipaddress.ip_address(host.decode() if isinstance(host, bytes) else host)
    except ValueError:
        return False
    return True


def _getaddrinfo(host: Any, *args: Any, **kwargs: Any) -> Any:
    # Reading a written address asks nobody; connecting to it is refused below.
    if is_local(host) or _is_address(host):
        return _real_getaddrinfo(host, *args, **kwargs)
    VIOLATIONS.append(str(host))
    raise socket.gaierror(socket.EAI_NONAME, f"tests do not look up {host}")


def _connect(self: socket.socket, address: Any) -> None:
    if isinstance(address, tuple) and not is_local(address[0]):
        VIOLATIONS.append(str(address[0]))
        raise OSError(f"tests do not connect to {address[0]}")
    _real_connect(self, address)


def install() -> None:
    for name in PROXY_VARIABLES:
        os.environ.pop(name, None)
        os.environ.pop(name.lower(), None)
    socket.getaddrinfo = _getaddrinfo
    socket.socket.connect = _connect  # type: ignore[method-assign]  # the guard itself


@pytest.fixture(autouse=True)
def _no_outside_network() -> Iterator[None]:
    """Fail a test that called an outside server, even when the code under test
    caught the error. Replace the call in the test."""
    take_violations()
    yield
    seen = take_violations()
    if seen:
        pytest.fail(
            "This test called outside servers: "
            + ", ".join(sorted(set(seen)))
            + " (tests/_net_guard.py)"
        )
