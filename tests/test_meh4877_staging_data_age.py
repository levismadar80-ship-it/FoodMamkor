"""MEH-4877: the weekly staging check says when the demo data is older than a
week (the reset did not run) or the flagship business is gone, and stays quiet
on fresh data. An answer that is not our API's is «could not measure», and the
bypass secret never reaches the output: the workflow posts it in a public
issue. The network is replaced here."""

from __future__ import annotations

import importlib.util
import io
import json
import urllib.error
from pathlib import Path

import pytest

_PATH = Path(__file__).resolve().parents[1] / "scripts" / "ops" / "staging_data_age.py"
_SPEC = importlib.util.spec_from_file_location("staging_data_age", _PATH)
assert _SPEC and _SPEC.loader
age_check = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(age_check)


def test_fresh_data_passes() -> None:
    code, line = age_check.verdict(1)
    assert code == 0
    assert "fresh" in line


def test_the_last_fresh_day_still_passes() -> None:
    assert age_check.verdict(age_check.MAX_AGE_DAYS)[0] == 0


def test_one_missed_reset_fails() -> None:
    # 26/12/2026: every business was 13 days old.
    code, line = age_check.verdict(13)
    assert code == 1
    assert "did not run" in line


def test_a_missing_flagship_fails() -> None:
    code, line = age_check.verdict(None)
    assert code == 1
    assert age_check.FLAGSHIP in line


def test_no_secret_is_no_answer(monkeypatch) -> None:
    monkeypatch.delenv("VERCEL_AUTOMATION_BYPASS_SECRET", raising=False)
    assert age_check.main() == 2


_OUR_404 = {"detail": {"code": "business_not_found", "message": "x"}}


def _run(monkeypatch, capsys, answer) -> tuple[int, str, int]:
    """main() with every attempt getting `answer` (status, body) or an exception."""
    calls = []

    class Opener:
        def open(self, req, timeout):  # noqa: ANN001, ANN202
            calls.append(req)
            if isinstance(answer, Exception):
                raise answer
            status, body = answer
            if status != 200:
                raise urllib.error.HTTPError("u", status, "m", {}, io.BytesIO(body))
            return io.BytesIO(body)

    monkeypatch.setenv("VERCEL_AUTOMATION_BYPASS_SECRET", "s3cret-value\n")
    monkeypatch.setattr(age_check.urllib.request, "build_opener", lambda *_: Opener())
    monkeypatch.setattr(age_check.time, "sleep", lambda _s: None)
    code = age_check.main()
    assert calls[0].get_header("X-vercel-protection-bypass") == "s3cret-value"
    return code, capsys.readouterr().out, len(calls)


def _run_fresh(monkeypatch, capsys, copies: int, live: object) -> tuple[int, str]:
    """main() on fresh data, with `copies` copies beside 100 demo businesses."""
    rows = [{"slug": f"demo-{n}"} for n in range(100)]
    rows += [{"slug": f"shop-{n}{age_check.COPY_SUFFIX}"} for n in range(copies)]

    class Opener:
        def open(self, req, timeout):  # noqa: ANN001, ANN202
            url, secret = req.full_url, req.get_header("X-vercel-protection-bypass")
            assert (secret is None) == url.startswith(age_check.LIVE)
            if "by-slug" in url:
                body: object = {"days_since_created": 1}
            elif url.startswith(age_check.LIVE):
                body = live
            else:
                offset = int(url.rsplit("=", 1)[1])
                body = rows[offset : offset + 100]
            return io.BytesIO(json.dumps(body).encode())

    monkeypatch.setenv("VERCEL_AUTOMATION_BYPASS_SECRET", "s3cret-value")
    monkeypatch.setattr(age_check.urllib.request, "build_opener", lambda *_: Opener())
    code = age_check.main()
    return code, capsys.readouterr().out


@pytest.mark.parametrize(("copies", "expected"), [(34, 0), (28, 0), (27, 3), (0, 3)])
def test_missing_copies_of_the_published_businesses_fail(
    monkeypatch, capsys, copies, expected
) -> None:
    code, out = _run_fresh(monkeypatch, capsys, copies, {"count": 34})
    assert code == expected
    assert f"{copies} copies of 34" in out


@pytest.mark.parametrize("live", [{}, [], {"count": None}, {"count": 0}])
def test_a_live_count_that_is_not_ours_is_not_measured(
    monkeypatch, capsys, live
) -> None:
    code, out = _run_fresh(monkeypatch, capsys, 34, live)
    assert code == 2
    assert "could not count" in out


def test_the_copy_script_writes_the_suffix_this_check_counts() -> None:
    source = (_PATH.parents[2] / "backend/scripts/copy_live_businesses.py").read_text(
        "utf-8"
    )
    assert f'SLUG_SUFFIX = "{age_check.COPY_SUFFIX}"' in source


def test_an_old_age_from_staging_fails(monkeypatch, capsys) -> None:
    body = json.dumps({"days_since_created": 13}).encode()
    code, out, calls = _run(monkeypatch, capsys, (200, body))
    assert (code, calls) == (1, 1)
    assert "13 days" in out


def test_our_own_404_means_the_flagship_is_gone(monkeypatch, capsys) -> None:
    code, out, _ = _run(monkeypatch, capsys, (404, json.dumps(_OUR_404).encode()))
    assert code == 1
    assert age_check.FLAGSHIP in out


@pytest.mark.parametrize(
    "answer",
    [
        (200, b"<html>login</html>"),
        (200, b"{}"),
        (200, b"[]"),
        (404, b'{"status":"error","code":404,"message":"Application not found"}'),
        (404, b"<html>"),
        (503, b""),
        ConnectionResetError("reset"),
    ],
)
def test_an_unusable_answer_is_retried_then_not_measured(
    monkeypatch, capsys, answer
) -> None:
    code, out, calls = _run(monkeypatch, capsys, answer)
    assert (code, calls) == (2, age_check.ATTEMPTS)
    assert "could not measure" in out


def test_an_error_that_quotes_the_secret_is_not_printed(monkeypatch, capsys) -> None:
    error = ValueError("Invalid header value b's3cret-value'")
    code, out, _ = _run(monkeypatch, capsys, error)
    assert code == 2
    assert "s3cret" not in out
    assert "ValueError" in out
