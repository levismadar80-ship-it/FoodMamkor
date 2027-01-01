"""The example rows of the windows and the list of windows use the same names (MEH-4467).

The nightly check opens every window by these routes and names, and one of them
exists only from a number of businesses the site decides. A change on one side
only would show up as a red night, not here.
"""

from __future__ import annotations

import re
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

import scripts.example_windows as windows

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
LIST = (FRONTEND / "e2e" / "window-list.ts").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    "name",
    [
        windows.PENDING_ORDER,
        windows.FULL_PAGE,
        windows.ONE_PLACE,
        windows.INVITED_PAGE,
        windows.DATES,
        windows.STAFF,
        f"/{windows.VIDEO_SHOP}",
    ],
)
def test_the_name_added_is_the_name_listed(name: str) -> None:
    assert f'"{name}"' in LIST


def test_the_page_without_an_owner_is_the_one_the_form_opens() -> None:
    forms = (FRONTEND / "e2e" / "form-list.ts").read_text(encoding="utf-8")
    line = next(row for row in forms.splitlines() if "OwnershipRequestModal" in row)
    assert f'at: "/{windows.NO_OWNER_SHOP}"' in line


def test_the_shop_without_an_account_has_the_text_its_line_stands_under() -> None:
    """The line is part of «אודות», which the page draws only for a business
    with a description (ProducerSections.jsx)."""
    added: list[Any] = []
    windows.no_owner(SimpleNamespace(add=added.append, flush=lambda: None))
    assert added[0].description


@pytest.mark.parametrize("name", [windows.SALE_PRODUCT, windows.BAG_CODE])
def test_the_row_pressed_is_the_row_added(name: str) -> None:
    assert re.search(rf'"[^"]* {re.escape(name)}"', LIST)


def test_enough_businesses_for_the_match_questions() -> None:
    source = (FRONTEND / "lib" / "personal-match.js").read_text(encoding="utf-8")
    assert re.search(rf"= {windows.MATCH_FROM};", source)


def test_a_database_that_is_not_local_is_refused(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def refuse() -> None:
        raise SystemExit("not local")

    monkeypatch.setattr(windows, "_refuse_remote", refuse)
    monkeypatch.setattr(windows, "SessionLocal", lambda: pytest.fail("opened"))
    with pytest.raises(SystemExit):
        windows.main()
