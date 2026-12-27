"""scripts/ops/quality_report.py: the monthly numbers, run on a real little repository."""
import importlib.util
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("quality_report", ROOT / "scripts/ops/quality_report.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

ESLINT = "scripts/checks/eslint-ratchet-baseline.tsv"
CLONES = "scripts/checks/clone-baseline.txt"
SKELETON = {f"{p}/.keep" if "." not in p else p: "" for p in mod.PATHS}


def _commit(repo: Path, when: str, files: dict[str, str], message: str = "x") -> None:
    for name, text in files.items():
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).write_text(text, encoding="utf-8")
    env = {**os.environ, "GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when}
    subprocess.run(["git", "add", "-A"], cwd=repo, check=True, env=env)
    who = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"]
    subprocess.run(["git", *who, "commit", "-qm", message], cwd=repo, check=True, env=env)


def _run(repo: Path, monkeypatch, capsys) -> tuple[int, str]:
    monkeypatch.setattr(mod, "ROOT", repo)
    monkeypatch.setattr("sys.argv", ["quality_report.py", "--today", "2026-12-31"])
    return mod.main(), capsys.readouterr().out


def _row(report: str, label: str) -> list[str]:
    line = next(ln for ln in report.splitlines() if ln.startswith(f"| {label}"))
    return [cell.strip() for cell in line.strip("|").split("|")][1:]


def test_report_compares_with_last_month(tmp_path, monkeypatch, capsys):
    subprocess.run(["git", "init", "-q", "-b", "main", str(tmp_path)], check=True)
    tangled = "def f(a):\n" + "".join(f"    if a == {i}:\n        return {i}\n" for i in range(21))
    _commit(tmp_path, "2026-11-01T12:00:00Z", {
        "backend/app/a.py": "x = 1\n",
        "backend/app/gone.py": "x = 1\n",
        CLONES: "# header\n2 a|b\n1 a|c\n",
        ESLINT: "# header\nfrontend/lib/a.js\told/rule\t4\nfrontend/lib/b.js\told/rule\t1\n",
        **SKELETON,
    })
    _commit(tmp_path, "2026-12-20T12:00:00Z", {
        "backend/app/a.py": tangled,
        "tests/test_a.py": "x\n" * 500,
        "tests/_test_b__p01.py": "x\n",
        "tests/conftest.py": "x\n" * 90,
        "frontend/__tests__/a.test.js": "x\n" * 9,
        "frontend/e2e/flows/a.spec.ts": "x\n" * 12,
        "frontend/app/big.jsx": "//\n" * 1001,
        "frontend/lib/generated/api.ts": "//\n" * 5000,
        CLONES: "# header\n2 a|b\n",
        ESLINT: "frontend/lib/a.js\told/rule\t3\nfrontend/__tests__/a.test.js\told/rule\t50\nfrontend/lib/a.js\tnew/rule\t90\nfrontend/lib/a.js\tsonarjs/cognitive-complexity\t7\n",
    }, "Hotfix v1.0.1")
    subprocess.run(["git", "update-ref", "refs/remotes/origin/main", "HEAD"], cwd=tmp_path, check=True)

    code, report = _run(tmp_path, monkeypatch, capsys)

    assert code == 0
    assert _row(report, "קבצים מעל") == ["0", "1", "עלה ב-1, הורע"]  # the generated file is not counted
    assert _row(report, "קבצי בדיקה") == ["0", "4", "עלה ב-4"]  # conftest is not a test file
    assert _row(report, "שורות בדיקה") == ["0", "50", "עלה ב-50"]  # 522 of 1,044
    assert _row(report, "פונקציות מסובכות") == ["0", "1", "עלה ב-1, הורע"]
    assert _row(report, "זוגות קבצים") == ["2", "1", "ירד ב-1, השתפר"]
    assert _row(report, "חריגות ישנות") == ["5", "3", "ירד ב-2, השתפר"]  # new/rule and the tests brought their own debt
    assert _row(report, "נקודות סיבוך") == ["אין נתון", "7", "אין למה להשוות"]
    assert _row(report, "קוד שאף אחד") == ["אין נתון", "אין נתון", "אין למה להשוות"]
    hot = [ln for ln in report.splitlines() if ln.startswith("| `")]
    assert hot == ["| `frontend/app/big.jsx` | 1 | 1,001 |", "| `backend/app/a.py` | 2 | 43 |", "| `backend/app/gone.py` | 1 | 1 |"]
    assert "עליות לאוויר ב-30 הימים האחרונים: 1, מתוכן 1" in report


def test_the_clean_up_lists_test_files_that_repeat_each_other(tmp_path, monkeypatch, capsys):
    def body(first: int, last: int) -> str:
        return "import something_long_enough\n" + "".join(f"assert the_answer_of({i}) == {i}\n" for i in range(first, last))

    subprocess.run(["git", "init", "-q", "-b", "main", str(tmp_path)], check=True)
    _commit(tmp_path, "2026-11-01T12:00:00Z", {"tests/test_old.py": body(100, 130), "tests/test_moved.py": body(200, 230), **SKELETON})
    (tmp_path / "tests/test_old.py").unlink()
    (tmp_path / "tests/test_moved.py").rename(tmp_path / "tests/test_new_name.py")
    _commit(tmp_path, "2026-12-20T12:00:00Z", {
        "tests/test_long.py": body(0, 40),
        "tests/test_short.py": body(30, 46),  # 10 of its 16 lines are in the long one
        "tests/test_other.py": body(36, 60),  # 10 of 24 with the short one, 4 with the long
        "tests/conftest.py": body(0, 40),  # not a test file
    })

    code, report = _run(tmp_path, monkeypatch, capsys)

    assert code == 0
    assert "נוספו 3 קבצי בדיקה ונמחקו 1." in report
    assert [ln for ln in report.splitlines() if "%" in ln and ln.startswith("|")] == [
        "| 62% | `tests/test_long.py` | `tests/test_short.py` |",
        "| 62% | `tests/test_other.py` | `tests/test_short.py` |",
    ]


def test_a_source_folder_that_moved_stops_the_report(tmp_path, monkeypatch, capsys):
    subprocess.run(["git", "init", "-q", "-b", "main", str(tmp_path)], check=True)
    _commit(tmp_path, "2026-11-01T12:00:00Z", SKELETON)
    (tmp_path / "frontend/hooks/.keep").rename(tmp_path / "frontend/.moved")
    _commit(tmp_path, "2026-12-20T12:00:00Z", {})

    monkeypatch.setattr(mod, "ROOT", tmp_path)
    monkeypatch.setattr("sys.argv", ["quality_report.py", "--today", "2026-12-31"])
    assert mod.main() == 2
    out = capsys.readouterr()
    assert out.out == ""
    assert "frontend/hooks" in out.err


def test_a_shallow_checkout_says_so_instead_of_reporting(tmp_path, monkeypatch, capsys):
    full, shallow = tmp_path / "full", tmp_path / "shallow"
    subprocess.run(["git", "init", "-q", "-b", "main", str(full)], check=True)
    _commit(full, "2026-11-01T12:00:00Z", {"backend/app/a.py": "x = 1\n"})
    _commit(full, "2026-12-20T12:00:00Z", {"backend/app/a.py": "x = 2\n"})
    subprocess.run(["git", "clone", "-q", "--depth", "1", f"file://{full}", str(shallow)], check=True)

    assert _run(shallow, monkeypatch, capsys) == (2, "")


def test_real_baselines_still_have_the_shape_the_report_reads():
    snap = {p.relative_to(ROOT).as_posix(): p.read_text(encoding="utf-8") for p in (ROOT / "scripts/checks").glob("*baseline*") if p.is_file()}
    snap[".github/workflows/pr-checks.yml"] = (ROOT / ".github/workflows/pr-checks.yml").read_text(encoding="utf-8")
    now = mod.metrics(snap, set(mod.by_rule(snap, "eslint-ratchet-baseline.tsv")))
    missing = {k for k, v in now.items() if v is None} - {"frontend_complex", "test_ratio"}  # lands with the complexity ratchet; needs source, this reads baselines only
    assert not missing


def test_files_that_change_together_with_no_import_are_listed(tmp_path, monkeypatch, capsys):
    subprocess.run(["git", "init", "-q", "-b", "main", str(tmp_path)], check=True)
    _commit(tmp_path, "2026-11-01T12:00:00Z", SKELETON)
    known = {"backend/app/user.py": "from app.helper import f\n", "backend/app/helper.py": ""}
    for i in range(6):
        when = f"2026-12-{10 + i}T12:00:00Z"
        _commit(tmp_path, when, {
            "backend/app/rule.py": f"x = {i}\n",
            "frontend/lib/rule.js": f"// {i}\n",
            **{p: f"{text}y = {i}\n" for p, text in known.items()},
        })
    _commit(tmp_path, "2026-12-20T12:00:00Z", {f"backend/app/many{i}.py": "x = 1\n" for i in range(21)})

    code, report = _run(tmp_path, monkeypatch, capsys)

    assert code == 0
    together = [ln for ln in report.splitlines() if ln.startswith("| 100% | 6 |")]
    assert "| 100% | 6 | `backend/app/rule.py` | `frontend/lib/rule.js` |" in together
    assert not any("helper" in ln and "user" in ln for ln in together)  # one imports the other
    assert "many" not in "".join(together)  # one huge commit is not a habit
