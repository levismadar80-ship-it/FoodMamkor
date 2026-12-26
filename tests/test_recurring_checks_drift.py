"""scripts/ops/recurring_checks_drift.py: a scheduled workflow with no register row is named."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "drift", ROOT / "scripts/ops/recurring_checks_drift.py"
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def _setup(tmp_path, register_text):
    wf = tmp_path / "wf"
    wf.mkdir()
    (wf / "nightly.yml").write_text("on:\n  schedule:\n    - cron: '0 3 * * *'\n")
    (wf / "pr.yml").write_text("on:\n  pull_request:\n")
    reg = tmp_path / "reg.md"
    reg.write_text(register_text)
    return wf, reg


def test_unlisted_scheduled_workflow_is_named(tmp_path):
    wf, reg = _setup(tmp_path, "| uptime | `.github/workflows/uptime.yml` |")
    assert mod.missing(wf, reg) == ["nightly.yml"]


def test_listed_scheduled_workflow_passes(tmp_path):
    wf, reg = _setup(tmp_path, "| nightly | `.github/workflows/nightly.yml` |")
    assert mod.missing(wf, reg) == []


def test_one_script_in_two_schedules_is_named(tmp_path):
    wf, reg = _setup(tmp_path, "")
    for name in ("a.yml", "b.yml"):
        (wf / name).write_text(
            "on:\n  schedule:\n    - cron: '1 1 * * *'\nrun: python scripts/ops/links.py\n"
        )
    assert mod.repeated(wf, reg) == ["scripts/ops/links.py: a.yml + b.yml"]


def test_a_script_run_on_push_too_is_not_a_repeat(tmp_path):
    wf, reg = _setup(tmp_path, "")
    (wf / "nightly.yml").write_text(
        "on:\n  schedule:\n    - cron: '1 1 * * *'\nrun: python scripts/ops/links.py\n"
    )
    (wf / "pr.yml").write_text(
        "on:\n  pull_request:\nrun: python scripts/ops/links.py\n"
    )
    assert mod.repeated(wf, reg) == []


def test_two_register_rows_for_one_script_are_named(tmp_path):
    row = "| {} | what | `scripts/ops/links.py` | GitHub | on | issue |"
    wf, reg = _setup(tmp_path, row.format("links") + "\n" + row.format("outside links"))
    assert mod.repeated(wf, reg) == ["scripts/ops/links.py: links + outside links"]


def test_real_repo_is_in_sync():
    assert mod.main() == 0
