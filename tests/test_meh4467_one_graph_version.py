"""
Module:   test_meh4467_one_graph_version
Purpose:  Every Meta Graph call in the backend asks one version, set in one
          line of code, so the weekly check and the probe see what production
          really asks.
Touches:  nothing (reads source files).
Does NOT: ask Meta or PyPI anything (scripts/ops/graph_version_behind.py).
Related:  backend/app/services/whatsapp.py (GRAPH_VERSION),
          tests/test_graph_version_behind.py.
History:  MEH-4467 (01/01/2027: production asked v21.0 from Railway's
          WHATSAPP_API_VERSION while the repo and social posts were on v26.0).
"""

import re
from pathlib import Path

APP = Path(__file__).parents[1] / "backend" / "app"
HOME = APP / "services" / "whatsapp.py"

# Reads source on purpose: a second pin is a line of code that nothing runs
# until Meta retires it (testing-specs «A test runs the code»: config shape).
# A Graph address with a version in it, or the old env-driven setting.
SECOND_PIN = re.compile(r"graph\.facebook\.com/v\d+|whatsapp_api_version|\bGRAPH_VERSION\s*=")


def _offenders() -> list[str]:
    found = []
    for path in sorted(APP.rglob("*.py")):
        if path == HOME or path.name == "config.py":
            # config.py still declares the unused field; removing it is Sapir's.
            continue
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if SECOND_PIN.search(line):
                found.append(f"{path.relative_to(APP)}:{number}: {line.strip()}")
    return found


def test_no_second_graph_version_in_the_backend():
    assert _offenders() == [], "set the Graph version only in services/whatsapp.py"


def test_the_one_version_is_a_plain_literal():
    text = HOME.read_text(encoding="utf-8")
    assert re.search(r'^GRAPH_VERSION = "v\d+\.0"$', text, re.MULTILINE)
    assert "whatsapp_api_version" not in text


def test_the_pattern_sees_the_shapes_it_forbids():
    assert SECOND_PIN.search('GRAPH = "https://graph.facebook.com/v21.0"')
    assert SECOND_PIN.search("f'{settings.whatsapp_api_version}'")
    assert SECOND_PIN.search('GRAPH_VERSION = "v22.0"')
    assert not SECOND_PIN.search("from app.services.whatsapp import GRAPH_VERSION")
