"""
Module:   test_brand_colors
Purpose:  scripts/brand_colors.py: a stale or hand-written colour is reported, and one run after a token change rewrites every copy.
Does NOT: check this repo's own files; scripts/checks/brand-colors-guard.sh does
          on every PR.
Related:  scripts/brand_colors.py.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "brand_colors", ROOT / "scripts/brand_colors.py"
)
assert _spec and _spec.loader
brand_colors = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(brand_colors)

OLD, NEW = "2e6853", "127155"
VALUES = {
    name: f"{i:06x}" for i, name in enumerate(brand_colors.TOKEN_OF, 0xA0B0C0)
} | {"BRAND": OLD}
OLD_BG, NEW_BG = "fbf8f2", "f0f1f2"
# What each background copy looks like in the repo, with the old value.
BACKGROUND_LINES = {
    "mcp_apps": f"--green:#{OLD};--cream:#{OLD_BG};",
    "options": f"body {{ background: #{OLD_BG}; }}",
    "manifest": f'"background_color": "#{OLD_BG}"',
    "offline": f"body{{margin:0;background:#{OLD_BG}}}",
    "worker": f"color-scheme:light dark;--bg:#{OLD_BG};--card:#fffefb",
}
GREEN_ONLY = "frontend/app/globals.css"
DOC = "docs/BRAND.md"
LOGO = "frontend/public/logo.svg"
QUOTING_TEST = "tests/test_mail.py"


def _put(root: Path, name: str, text: str) -> None:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    subprocess.run(["git", "add", name], cwd=root, check=True)


def _set_tokens(root: Path, **changed: str) -> None:
    colors = {
        key: f"#{changed.get(name, VALUES[name])}"
        for name, key in brand_colors.TOKEN_OF.items()
    } | {"background": f"#{changed.get('background', OLD_BG)}"}
    _put(
        root, brand_colors.TOKENS, json.dumps({"theme": {"extend": {"colors": colors}}})
    )


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    _set_tokens(tmp_path)
    owner = "".join(f'{name} = "#{value}"\n' for name, value in VALUES.items())
    _put(tmp_path, brand_colors.OWNER, owner)
    for name in brand_colors.COPIES:
        _put(tmp_path, name, f"a #{OLD.upper()} b %23{OLD}\n")
    for name in brand_colors.BACKGROUND_COPIES:
        line = next(v for k, v in BACKGROUND_LINES.items() if k in name)
        green = f"a #{OLD.upper()} b %23{OLD}\n" if name in brand_colors.COPIES else ""
        _put(tmp_path, name, green + line)
    for name in brand_colors.DOCS:
        _put(tmp_path, name, f"cream background `#{OLD_BG.upper()}`, body #abcdef\n")
    _put(tmp_path, LOGO, f'<path fill="#{OLD}"/>')
    _put(tmp_path, QUOTING_TEST, f'assert "#{OLD}" in html\n')
    return tmp_path


def test_a_repo_in_sync_has_no_problems(repo: Path) -> None:
    assert brand_colors.problems(repo) == []
    assert brand_colors.write(repo) == []


@pytest.mark.parametrize(
    "name",
    [
        "infra/new/worker.js",
        "frontend/public/new.html",
    ],
)
def test_a_new_hand_written_green_is_reported(repo: Path, name: str) -> None:
    _put(repo, name, f"color:#{OLD.upper()}")
    found = brand_colors.problems(repo)
    assert len(found) == 1 and found[0].startswith(f"{name}: ")


def test_a_token_change_is_reported_and_one_run_rewrites_every_copy(repo: Path) -> None:
    _set_tokens(repo, BRAND=NEW)
    assert len(brand_colors.problems(repo)) == 1 + len(brand_colors.COPIES)

    changed = brand_colors.write(repo)

    assert set(changed) == {brand_colors.OWNER, *brand_colors.COPIES, QUOTING_TEST}
    assert brand_colors.problems(repo) == []
    assert (repo / GREEN_ONLY).read_text() == f"a #{NEW} b %23{NEW}\n"
    assert OLD in (repo / LOGO).read_text(), "the logo is changed only on Sapir's word"


def test_a_copy_edited_by_hand_is_reported(repo: Path) -> None:
    _put(repo, GREEN_ONLY, "a #000000 b\n")
    assert brand_colors.problems(repo) == [
        f"{GREEN_ONLY}: does not hold the brand green #{OLD}"
    ]


def test_a_background_change_reaches_every_copy_and_not_the_emails(repo: Path) -> None:
    """28/12: the background changed and the status page and four documents did not."""
    _set_tokens(repo, background=NEW_BG)
    copies = {*brand_colors.BACKGROUND_COPIES, *brand_colors.DOCS}
    assert len(brand_colors.problems(repo)) == len(copies)

    assert set(brand_colors.write(repo)) == copies

    assert brand_colors.problems(repo) == []
    for name in copies:
        text = (repo / name).read_text()
        assert OLD_BG not in text.lower() and NEW_BG in text.lower(), name
    assert "#abcdef" in (repo / DOC).read_text(), "no token's name stands before it"


@pytest.mark.parametrize(
    ("line", "stale"),
    [
        ("| `muted` | `#6B6860` | Secondary text |", True),
        ("- muted: #6b6860", True),
        ("`muted #6B6860` on cream", True),
        ("| `fg-muted` | `#6B6860` |", False),
        ("the old #6B6860 was muted", False),
    ],
)
def test_a_document_with_an_old_token_value_is_reported(
    repo: Path, line: str, stale: bool
) -> None:
    _set_tokens(repo, SMALL_PRINT=VALUES["SMALL_PRINT"], MUTED="6b6860")
    owner = (repo / brand_colors.OWNER).read_text()
    _put(repo, brand_colors.OWNER, owner.replace(VALUES["MUTED"], "6b6860"))
    _put(repo, DOC, line)
    found = brand_colors.problems(repo)
    assert found == ([f"{DOC}: holds an old value of a colour token"] if stale else [])


def test_a_new_hand_written_background_is_reported(repo: Path) -> None:
    _put(repo, "infra/new/worker.js", f"background:#{OLD_BG}")
    found = brand_colors.problems(repo)
    assert len(found) == 1 and found[0].startswith("infra/new/worker.js: a new copy")


def test_a_background_copy_that_moved_is_reported(repo: Path) -> None:
    name = "extensions/add-to-mehamakor/options.html"
    _put(repo, name, f"a #{OLD} b\n")
    assert [line.split(":")[0] for line in brand_colors.problems(repo)] == [name]


def test_two_tokens_that_trade_values_do_not_overwrite_each_other(repo: Path) -> None:
    _set_tokens(repo, TEXT=VALUES["MUTED"], MUTED=VALUES["TEXT"])
    brand_colors.write(repo)
    assert brand_colors.problems(repo) == []


@pytest.mark.parametrize(
    ("source", "found"),
    [
        ("x = f'<p style=\"color:#1C1A17;\">{y}</p>'", ["#1C1A17"]),
        ("p(text, 13, '#666')", ["#666"]),
        ("s = 'border:1px solid #ccc;'", ["#ccc"]),
        ("s = 'color: #888'", ["#888"]),
        ("s = 'הזמנה #305 מוכנה'", []),
        ('"""The old near-black #1C1A17."""\n# and #2e6853\nx = 1', []),
    ],
)
def test_a_colour_in_an_email_is_found_and_prose_is_not(
    source: str, found: list[str]
) -> None:
    assert [color for _line, color in brand_colors.colors_in_python(source)] == found


def test_a_hand_written_colour_in_the_backend_is_reported(repo: Path) -> None:
    _put(repo, "backend/app/services/new_mail.py", 'x = 1\ny = "color:#1c1a17;"\n')
    found = brand_colors.problems(repo)
    assert len(found) == 1
    assert found[0].startswith("backend/app/services/new_mail.py:2: #1c1a17 ")
