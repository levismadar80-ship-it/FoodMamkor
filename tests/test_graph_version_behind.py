"""
Module:   test_graph_version_behind
Purpose:  The weekly job warns months before Meta retires a version we pin.
Touches:  nothing (a temp tree; no network).
Does NOT: ask PyPI which version is newest.
Related:  scripts/ops/graph_version_behind.py
History:  MEH-4467 (30/12/2026: v21.0 found by chance, 3 weeks before its end).
"""

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
_spec = importlib.util.spec_from_file_location(
    "graph_version_behind", ROOT / "scripts/ops/graph_version_behind.py"
)
gvb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gvb)


def _tree(tmp_path: Path, whatsapp: str, social: str) -> Path:
    texts = {
        "backend/app/config.py": f'    whatsapp_api_version: str = "v{whatsapp}"\n',
        "backend/app/services/social_publisher.py": f'GRAPH = "https://graph.facebook.com/v{social}"\n',
    }
    for path, text in texts.items():
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(text, encoding="utf-8")
    return tmp_path


def test_only_the_old_version_is_named(tmp_path):
    (line,) = gvb.lines(27, _tree(tmp_path, "21.0", "26.0"))
    assert line.startswith("EXPIRY WARN: Graph API v21.0 in backend/app/config.py")


@pytest.mark.parametrize(("newest", "warnings"), [(29, 0), (30, 2)])
def test_it_warns_from_four_versions_behind(tmp_path, newest, warnings):
    assert len(gvb.lines(newest, _tree(tmp_path, "26.0", "26.0"))) == warnings


def test_a_version_it_cannot_find_is_an_error(tmp_path):
    with pytest.raises(ValueError, match="config.py"):
        gvb.lines(27, _tree(tmp_path, "latest", "26.0"))


def test_the_real_files_still_hold_a_version():
    assert gvb.lines(0) == []


def test_newest_comes_from_the_release_number():
    assert gvb.newest_major({"info": {"version": "27.0.2"}}) == 27
