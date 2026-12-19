"""scripts/ops/mcp_version_check.py reads the real lock and flags only a major bump."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("mcp_version_check", ROOT / "scripts/ops/mcp_version_check.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def test_pinned_version_found_in_real_lock():
    v = mod.pinned_version((ROOT / "backend/uv.lock").read_text(encoding="utf-8"))
    assert v is not None and v[0].isdigit()


def test_pinned_version_absent():
    assert mod.pinned_version('name = "other"\nversion = "1.0"\n') is None


def test_only_major_bump_is_a_finding(monkeypatch, capsys):
    monkeypatch.setattr(mod, "pinned_version", lambda _t: "2.3.0")

    class Resp:
        def __init__(self, v):
            self.v = v
        def __enter__(self):
            import io, json
            return io.StringIO(json.dumps({"info": {"version": self.v}}))
        def __exit__(self, *a):
            return False

    monkeypatch.setattr(mod.urllib.request, "urlopen", lambda *a, **k: Resp("2.9.1"))
    assert mod.main() == 0
    monkeypatch.setattr(mod.urllib.request, "urlopen", lambda *a, **k: Resp("3.0.0"))
    assert mod.main() == 1
    assert "3.0.0" in capsys.readouterr().out
