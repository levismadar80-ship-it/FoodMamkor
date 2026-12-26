"""scripts/ci/untested_refusals.py: a refusal no test ran must fail CI (MEH-4467)."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
from coverage import CoverageData

REPO = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "untested_refusals", REPO / "scripts" / "ci" / "untested_refusals.py"
)
assert _spec and _spec.loader
guard = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(guard)

FILE = "backend/app/x.py"


def _missed(code: str, ran: set[int] = frozenset(), path: str = FILE) -> list[int]:
    _total, missed = guard.untested({path: code}, {path: set(ran)})
    return [int(spot.split("  ")[0].rsplit(":", 1)[1]) for spot in missed]


@pytest.mark.parametrize(
    "line",
    [
        "raise HTTPException(status_code=403, detail='no')",
        "raise HTTPException(401, 'no')",
        "raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS)",
        "raise fastapi.HTTPException(503)",
        "raise HTTPException(status_code=403) from None",
        "return JSONResponse({'e': 1}, status_code=403)",
        "return JSONResponse({'e': 1}, 401)",
        "raise HTTPException(status_code=status.HTTP_403_FORBIDDEN if x else 409)",
        "raise HTTPException(status_code=404 if x else 503)",
        "await _send_error(send, 503, 'busy')",
    ],
)
def test_each_way_to_refuse_is_seen(line):
    code = f"async def f():\n    {line}\n"
    assert _missed(code) == [2]
    assert _missed(code, {2}) == []


@pytest.mark.parametrize(
    "line",
    [
        "raise HTTPException(status_code=404, detail='403 401')",
        "raise HTTPException(status_code=409)",
        "return JSONResponse({'code': 403}, status_code=200)",
        "return JSONResponse(403)",
        "raise RuntimeError('x')",
    ],
)
def test_other_answers_are_not_refusals(line):
    assert _missed(f"def f():\n    {line}\n") == []


def test_a_server_that_refuses_to_start_counts_only_in_the_start_up_files():
    code = "def f():\n    raise RuntimeError('x')\n"
    assert _missed(code, path="backend/app/startup.py") == [2]
    assert _missed(code, path="backend/app/config.py") == [2]


def test_every_call_to_a_helper_is_its_own_refusal():
    code = (
        "def _no():\n    return HTTPException(status_code=403)\n"
        "def a():\n    raise _no()\n"
        "def b():\n    raise _no()\n"
    )
    assert _missed(code, {2, 4}) == [6]


def test_a_refusal_built_once_counts_where_it_is_raised():
    # The first line runs on import, so counting it would always pass.
    for name in ("NO", "NO: HTTPException"):
        code = f"{name} = HTTPException(status_code=403)\ndef f():\n    raise NO\n"
        assert _missed(code, {1}) == [3]


def test_a_statement_over_several_lines_is_reached_by_any_of_them():
    code = "def f():\n    raise HTTPException(\n        status_code=403,\n    )\n"
    assert _missed(code, {3}) == []
    assert _missed(code, {1}) == [2]


def test_an_exception_needs_a_reason():
    body = "    raise HTTPException(status_code=403)"
    assert _missed(f"def f():\n{body}  # guard-ok: the driver never does this\n") == []
    assert _missed(f"def f():\n    # guard-ok: a race\n{body}\n") == []
    assert _missed(f"def f():\n{body}  # guard-ok:\n") == [2]
    # A reason on one refusal does not cover the next one.
    assert _missed(f"def f():\n{body}  # guard-ok: a race\n{body}\n") == [3]


def _coverage(tmp_path, lines) -> str:
    tmp_path.mkdir(exist_ok=True)
    data = CoverageData(basename=str(tmp_path / "cov"))
    data.add_lines(lines)
    data.write()
    return str(tmp_path / "cov")


def test_a_real_refusal_that_did_not_run_fails_and_names_its_line(tmp_path, capsys):
    """Over the real server code, with everything run except one real check."""
    app_files = {
        str(p): range(1, len(p.read_text(encoding="utf-8").splitlines()) + 1)
        for p in (REPO / "backend" / "app").rglob("*.py")
    }
    assert guard.main(["--data", _coverage(tmp_path / "all", app_files)]) == 0

    auth = REPO / "backend" / "app" / "auth.py"
    text = auth.read_text(encoding="utf-8").splitlines()
    at = next(i for i, x in enumerate(text, 1) if '"Admin access required"' in x)
    app_files[str(auth)] = [
        n for n in app_files[str(auth)] if not at - 2 <= n <= at + 2
    ]
    assert guard.main(["--data", _coverage(tmp_path / "one", app_files)]) == 1
    out = capsys.readouterr().out
    assert "1 never run in a test" in out
    assert "backend/app/auth.py:" in out


def test_a_run_that_measured_nothing_fails(tmp_path):
    assert guard.main(["--data", str(tmp_path / "missing")]) == 1
    assert guard.main(["--data", _coverage(tmp_path / "e", {"/other/x.py": [1]})]) == 1
