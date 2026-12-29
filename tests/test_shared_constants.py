"""
Module:   test_shared_constants
Purpose:  The frontend's copy of server limits and lists
          (server-constants.json, server-form-constants.json in frontend/lib)
          is never stale, and
          the old popular-categories mirror is replaced by a check that the
          registration grid's popular slugs exist.
Related:  scripts/shared_constants.py.
History:  03/12/2026 (refs MEH-2109).
"""

import importlib.util
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "shared_constants", ROOT / "scripts/shared_constants.py"
)
assert _spec and _spec.loader
gen = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gen)


def test_generated_shared_constants_are_up_to_date() -> None:
    for path, text in gen.render().items():
        assert path.read_text(encoding="utf-8") == text, (
            f"{path.name} is stale — a backend limit "
            "or list changed. Run: python scripts/shared_constants.py"
        )


def test_popular_category_slugs_exist() -> None:
    # Replaces test_category_popular_drift.py, which compared a hand copy of
    # Hebrew names; CategorySelector.jsx is keyed by slug since MEH-2139.
    # Reads the component as text: POPULAR is a registry, nothing here runs it.
    from app.services.category_slug import slug_for_name
    from seed_data import CATEGORIES

    src = (ROOT / "frontend/components/CategorySelector.jsx").read_text(
        encoding="utf-8"
    )
    m = re.search(r"const POPULAR = \[(.*?)\];", src, re.S)
    assert m, "CategorySelector.jsx: POPULAR not found"
    popular = re.findall(r'slug:\s*"([^"]+)"', m.group(1))
    assert len(popular) == 6, popular
    seeded = {slug_for_name(name) for name, _emoji in CATEGORIES}
    assert not set(popular) - seeded, (
        f"popular slugs with no seeded category: {sorted(set(popular) - seeded)}"
    )
