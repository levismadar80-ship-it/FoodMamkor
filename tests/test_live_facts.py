"""scripts/ops/live_facts.py: the live site compared with itself (MEH-4821)."""

import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ops" / "live_facts.py"


def test_each_wrong_fact_is_named_and_a_right_business_is_not():
    spec = importlib.util.spec_from_file_location("live_facts", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.self_test() == 0
