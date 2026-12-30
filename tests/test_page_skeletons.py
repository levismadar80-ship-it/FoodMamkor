"""Every page skeleton reads the way its two readers need it (MEH-4467).

scripts/ci/visual-review.py and scripts/checks/whole-screen-guard.sh find a
skeleton by its `Routes:` line; one they cannot read is silently no check.
Rules: docs/page-skeletons/README.md.
"""

import re
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "frontend/app/[locale]"
FILES = sorted(
    p for p in (ROOT / "docs/page-skeletons").glob("*.md") if p.name != "README.md"
)
PAGES = {
    # A folder in round brackets is not part of the address.
    "/" + "/".join(d for d in p.relative_to(APP).parts[:-1] if not d.startswith("("))
    for p in APP.rglob("page.[jt]s*")
}
CAP = 4000  # what visual-review.py reads of one file


def routes(path: Path) -> list[str]:
    line = re.search(r"^Routes:(.*)$", path.read_text(encoding="utf-8"), re.M)
    return re.findall(r"`(/[^`]*)`", line[1]) if line else []


def test_the_order_page_has_one():
    assert "order.md" in {p.name for p in FILES}


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_a_skeleton_names_real_pages_and_numbers_its_parts(path):
    text = path.read_text(encoding="utf-8")
    assert len(text) <= CAP, "longer than the reviewer reads"
    assert routes(path), "no `Routes:` line"
    missing = [r for r in routes(path) if r not in PAGES]
    assert not missing, f"no such page: {missing}"
    parts = re.findall(r"^## (\d+)\. .+\n(.*)$", text, re.M)
    assert [int(n) for n, _ in parts] == list(range(1, len(parts) + 1)) and len(
        parts
    ) > 1
    assert all("?" in question for _, question in parts), (
        "a part with no question under its title"
    )
    assert "## מה לא נכנס, ולמה" in text and "## מול מה הושווה" in text


def test_a_page_has_one_skeleton():
    twice = [
        r for r, n in Counter(r for p in FILES for r in routes(p)).items() if n > 1
    ]
    assert not twice
