"""
Module:   test_exception_debt
Purpose:  The weekly report names a list of exceptions that did not shrink, and
          only it (scripts/ops/exception_debt.py).
History:  MEH-4821 (creation).
"""

import importlib.util
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("exception_debt", ROOT / "scripts/ops/exception_debt.py")
debt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(debt)


def _commit(repo: Path, files: dict[str, str], when: str) -> None:
    for name, text in files.items():
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).write_text(text, encoding="utf-8")
    who = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}
    env = {**os.environ, **who, "GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when}
    for args in (["add", "-A"], ["commit", "-qm", "x", "--no-gpg-sign"]):
        subprocess.run(["git", "-C", str(repo), *args], check=True, env=env)


def test_names_the_list_that_did_not_shrink(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    register = "# head\nstuck.txt\tprobe\tx\ty\t-\nshrank.txt\tprobe\tx\ty\t-\nempty.txt\tprobe\tx\ty\t-\nkept.txt\tnote\ton purpose\na.js::ALLOWED\ttest\tx\n"
    old = {debt.REGISTER: register, "stuck.txt": "# why\na\nb\n", "shrank.txt": "a\nb\n", "empty.txt": "# none\n", "kept.txt": "a\n"}
    _commit(tmp_path, old, "2020-01-01T00:00:00Z")
    _commit(tmp_path, {"shrank.txt": "a\n", "new.txt": "a\n", debt.REGISTER: f"{register}new.txt\tprobe\tx\ty\t-\n"}, "2020-01-02T00:00:00Z")
    # Everything is older than 30 days, so the whole history is «then»: compare with the first commit by hand.
    first = subprocess.run(["git", "-C", str(tmp_path), "rev-list", "--max-parents=0", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    real = debt._git
    try:
        debt._git = lambda root, *args: first if args[0] == "rev-list" else real(root, *args)
        rows, read = debt.stuck(tmp_path, 30)
    finally:
        debt._git = real
    assert rows == [("stuck.txt", 2, 2)]
    assert read == 4
    assert "`stuck.txt`: 2 היום" in debt.report(rows, read, 30)


def test_a_ratchet_of_totals_is_read_by_its_numbers():
    assert debt.debt("no-html-button\t12\nno-html-card\t3\n", total=True) == 15
    assert debt.debt("a\n# b\n\nc\n") == 2


def test_the_register_of_this_repo_is_read():
    names = debt.listed((ROOT / debt.REGISTER).read_text(encoding="utf-8"))
    assert "scripts/checks/drawn-by-hand.tsv" in names
    assert all((ROOT / name).exists() for name in names)
