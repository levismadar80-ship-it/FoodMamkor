"""scripts/ops/recurring_checks_drift.py: a scheduled workflow with no register row is named."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("drift", ROOT / "scripts/ops/recurring_checks_drift.py")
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


def test_real_repo_is_in_sync():
    assert mod.main() == 0
