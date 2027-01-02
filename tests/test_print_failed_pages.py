"""
Module:   test_print_failed_pages
Purpose:  scripts/ci/print-failed-pages.sh prints the page of every failed
          attempt, cannot be steered by text on that page, and never fails the
          job it reports on.
Related:  .github/workflows/e2e.yml
History:  MEH-4821 (creation).
"""

import subprocess
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/ci/print-failed-pages.sh"


def run(*args: object) -> str:
    done = subprocess.run(["bash", str(SCRIPT), *map(str, args)], capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stderr
    return done.stdout


def attempt(results: Path, name: str, text: str) -> None:
    (results / name).mkdir(parents=True)
    (results / name / "error-context.md").write_text(text, encoding="utf-8")


def test_each_failed_attempt_is_printed_with_the_servers_errors(tmp_path: Path) -> None:
    attempt(tmp_path, "order-webkit", "- heading ההזמנה אושרה")
    attempt(tmp_path, "order-webkit-retry1", "- text second try")
    log = tmp_path / "next.log"
    log.write_text("GET / 200\n ⨯ Error: read failed 503\n  digest: '12'\n", encoding="utf-8")
    out = run(tmp_path, log)
    assert "failed attempts with a page to show: 2" in out
    assert "::group::order-webkit\n- heading ההזמנה אושרה" in out
    assert "second try" in out
    assert "read failed 503" in out


def test_a_green_run_and_a_missing_log_say_so(tmp_path: Path) -> None:
    out = run(tmp_path / "none", tmp_path / "no.log")
    assert "failed attempts with a page to show: 0" in out
    assert "is empty or missing" in out


def test_text_of_the_page_is_never_a_workflow_command(tmp_path: Path) -> None:
    attempt(tmp_path, "a", "::error::made up\n##[error]made up\n")
    lines = run(tmp_path).splitlines()
    assert not [line for line in lines if line.startswith(("::error", "##["))]


def test_many_failures_are_cut_and_the_rest_counted(tmp_path: Path) -> None:
    for n in range(11):
        attempt(tmp_path, f"t{n:02}", "\n".join(["line"] * 500))
    out = run(tmp_path)
    assert out.count("::group::") == 8
    assert "3 more are not printed" in out
    assert len(out.splitlines()) < 2100


def test_contact_details_and_tokens_are_not_printed(tmp_path: Path) -> None:
    token = "a1B2" * 12
    attempt(tmp_path, "a", f"dana@example.com 050-1234567 +972501234567 /v/{token} 45 ₪ 12:30\n")
    log = tmp_path / "next.log"
    log.write_text(f"Error: no mail to dana@example.com, {token}\n", encoding="utf-8")
    out = run(tmp_path, log)
    for private in ("dana@", "1234567", token):
        assert private not in out
    assert "45 ₪ 12:30" in out
