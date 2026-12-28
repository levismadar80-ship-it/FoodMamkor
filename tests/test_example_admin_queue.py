"""The admin example rows and the list of forms use the same names (MEH-4467).

The nightly check types a business's exact name to detach or delete it, and
finds the pages by the routes the script prints. A name or a route changed on
one side only would show up as a red night, not here.
"""

from __future__ import annotations

from pathlib import Path

import pytest

import scripts.example_admin_queue as queue

ROOT = Path(__file__).resolve().parent.parent
LIST = (ROOT / "frontend" / "e2e" / "form-list.ts").read_text(encoding="utf-8")


@pytest.mark.parametrize("name", queue.NAMES.values())
def test_the_name_typed_is_the_business_name(name: str) -> None:
    assert f'": "{name}"' in LIST


def test_the_business_to_approve_is_the_one_searched_for() -> None:
    assert f"={queue.APPROVE}`" in LIST


@pytest.mark.parametrize(
    "route", [queue.DRAFT_PAGE, queue.DETACH_PAGE, queue.INVITE_PAGE]
)
def test_the_page_printed_is_the_page_listed(route: str) -> None:
    assert f'"{route}"' in LIST
