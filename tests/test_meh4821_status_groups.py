"""
Module:   test_meh4821_status_groups
Purpose:  A group of statuses ("accepted and not handed over yet", "a group buy
          that still runs") has one name in the backend, and the site imports
          it. On 01/01/2027 ("confirmed", "ready") stood under eight names in
          the server and in nine places of the site, so a new status would have
          been added to some of them only. Every status must have its place in
          the groups, and a group typed by hand again fails here by its name.
Does NOT: see a single comparison (status == "ready"), a comparison split over
          several lines of logic, or a list whose variable parts are spread in.
          A narrower group is allowed in KEPT, with its reason.
Related:  app/models/product_orders.py, app/models/rescue.py, app/constants.py
          (the groups) · scripts/server_lists.py (the site's copy).
History:  MEH-4821 (creation, 01/01/2027).
"""

import ast
import re
import sys
from collections.abc import Iterator
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "backend" / "app"
SITE = ROOT / "frontend"
sys.path.insert(0, str(ROOT / "scripts"))

import server_lists  # noqa: E402

from app import constants  # noqa: E402
from app.models import product_orders as orders  # noqa: E402
from app.models import rescue  # noqa: E402

LISTS = {name: tuple(values) for name, (_what, values) in server_lists.lists().items()}

# Every status of a kind is in exactly one of its parts.
PARTS = {
    "orders": (
        orders.PRODUCT_ORDER_STATUSES,
        [
            orders.PRODUCT_ORDER_WAITING_STATUSES,
            orders.PRODUCT_ORDER_ACCEPTED_STATUSES,
            ("handed",),
            orders.PRODUCT_ORDER_CALLED_OFF_STATUSES,
            ("no_show",),
        ],
    ),
    "group buys": (
        LISTS["GROUP_BUY_STATUSES"],
        [constants.GROUP_BUY_LIVE_STATUSES, constants.GROUP_BUY_ENDED_STATUSES],
    ),
    "bags": (
        rescue.RESCUE_ORDER_STATUSES,
        [rescue.RESCUE_ORDER_HELD_STATUSES, ("no_show", "cancelled")],
    ),
}

# The files that hold the groups themselves.
OWNERS = {
    "backend/app/constants.py",
    "backend/app/models/product_orders.py",
    "backend/app/models/rescue.py",
    "frontend/lib/server-lists.js",
}
GROUPS = {
    name: frozenset(value)
    for module in (orders, rescue, constants)
    for name, value in vars(module).items()
    if name == "NOT_A_SALE"
    or re.fullmatch(r"(PRODUCT_ORDER|RESCUE_ORDER|GROUP_BUY|SIGNUP)_\w*STATUSES", name)
    if name not in ("PRODUCT_ORDER_PAYMENT_STATUSES", "PRODUCT_ORDER_NOTICE_STATUSES")
}
STATUSES = frozenset().union(*GROUPS.values())

# (file, its statuses): why it is not one of the groups.
KEPT = {
    ("backend/app/routers/product_order_business.py", orders.PRODUCT_ORDER_STATUSES): (
        "a Literal for the API schema; it must list every status"
    ),
    ("backend/app/schemas/rescue.py", rescue.RESCUE_ORDER_STATUSES): (
        "a Literal for the API schema; it must list every status"
    ),
    ("backend/app/schemas/group_buys_requests.py", LISTS["GROUP_BUY_STATUSES"]): (
        "the owner of the list: a Literal for the API schema"
    ),
    ("backend/app/services/group_buy_state.py", ("open", "funded")): (
        "a move from one status to the other, not a group"
    ),
    ("backend/app/services/group_buy_state.py", ("funded", "fulfilled")): (
        "a move from one status to the other, not a group"
    ),
    ("frontend/lib/group-buy-transitions.js", ("fulfilled", "cancelled")): (
        "the moves out of one status, not a group"
    ),
}


def _kept(path: str, values: frozenset[str]) -> bool:
    return any(path == file and values == frozenset(group) for file, group in KEPT)


def _python_groups(source: str) -> Iterator[tuple[int, frozenset[str]]]:
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Tuple | ast.List | ast.Set):
            values = [e.value for e in node.elts if isinstance(e, ast.Constant)]
            if len(values) == len(node.elts):
                yield node.lineno, frozenset(v for v in values if isinstance(v, str))
        elif isinstance(node, ast.BoolOp):
            values = [
                c.comparators[0].value
                for c in node.values
                if isinstance(c, ast.Compare)
                and isinstance(c.ops[0], ast.Eq | ast.NotEq)
                and isinstance(c.comparators[0], ast.Constant)
            ]
            yield node.lineno, frozenset(v for v in values if isinstance(v, str))


_WORD = r'"[a-z_]+"'
_ARRAY = re.compile(rf"\[\s*{_WORD}(?:\s*,\s*{_WORD})+\s*,?\s*\]")
_CHAIN = re.compile(
    rf"([\w.?]+) (===|!==) {_WORD}(?:\s*(?:\|\||&&)\s*\1 \2 {_WORD})+", re.S
)


def _site_groups(source: str) -> Iterator[tuple[int, frozenset[str]]]:
    for pattern in (_ARRAY, _CHAIN):
        for found in pattern.finditer(source):
            line = source.count("\n", 0, found.start()) + 1
            yield line, frozenset(re.findall(r'"([a-z_]+)"', found.group(0)))


def _named(values: frozenset[str]) -> str | None:
    if len(values) < 2 or not values <= STATUSES:
        return None
    return next((name for name, group in GROUPS.items() if group == values), None)


def _typed_again() -> Iterator[str]:
    server = [(f, _python_groups) for f in APP.rglob("*.py")]
    site = [
        (f, _site_groups)
        for part in ("app", "components", "lib")
        for f in (SITE / part).rglob("*.js*")
        if f.suffix in (".js", ".jsx") and "generated" not in f.parts
    ]
    for file, read in server + site:
        path = file.relative_to(ROOT).as_posix()
        if path in OWNERS:
            continue
        for line, values in read(file.read_text(encoding="utf-8")):
            name = _named(values)
            if name and not _kept(path, values):
                yield f"{path}:{line} types {sorted(values)}: use {name}"


@pytest.mark.parametrize("kind", PARTS)
def test_every_status_has_one_place(kind: str) -> None:
    every, parts = PARTS[kind]
    assert sorted(every) == sorted(s for part in parts for s in part), (
        f"a status of {kind} was added or removed: put it in exactly one part, "
        "then read where each group is used"
    )


def test_no_group_is_typed_again() -> None:
    assert list(_typed_again()) == [], (
        "import the group (the site: @/lib/server-lists, a name without "
        "PRODUCT_; a group missing there is added in scripts/server_lists.py)"
    )


def test_every_kept_row_is_still_there() -> None:
    for path, group in KEPT:
        read = _python_groups if path.endswith(".py") else _site_groups
        found = [v for _l, v in read((ROOT / path).read_text(encoding="utf-8"))]
        assert frozenset(group) in found, f"{path}: remove its row from KEPT"


@pytest.mark.parametrize(
    ("read", "source"),
    [
        (_python_groups, 'X = ("ready", "confirmed")'),
        (_python_groups, 'ok = s == "confirmed" or s == "ready"'),
        (_site_groups, 'const X = new Set(["confirmed", "ready"]);'),
        (_site_groups, 'o?.status !== "confirmed" && o?.status !== "ready"'),
    ],
)
def test_the_check_sees_a_copy(read, source: str) -> None:  # type: ignore[no-untyped-def]
    assert [_named(v) for _line, v in read(source)] == [
        "PRODUCT_ORDER_ACCEPTED_STATUSES"
    ]


@pytest.mark.parametrize(
    ("group", "members"),
    [
        (orders.PRODUCT_ORDER_WAITING_STATUSES, {"pending", "change_proposed"}),
        (orders.PRODUCT_ORDER_ACCEPTED_STATUSES, {"confirmed", "ready"}),
        (orders.PRODUCT_ORDER_TAKEN_STATUSES, {"confirmed", "ready", "handed"}),
        (
            orders.PRODUCT_ORDER_AGREED_STATUSES,
            {"confirmed", "ready", "handed", "no_show"},
        ),
        (
            orders.PRODUCT_ORDER_CALLED_OFF_STATUSES,
            {"declined", "cancelled", "expired"},
        ),
        (orders.NOT_A_SALE, {"declined", "cancelled", "expired", "no_show"}),
        (rescue.RESCUE_ORDER_HELD_STATUSES, {"reserved", "handed"}),
        (constants.GROUP_BUY_LIVE_STATUSES, {"open", "funded"}),
        (constants.GROUP_BUY_REACHED_STATUSES, {"funded", "fulfilled"}),
        (constants.SIGNUP_ACTIVE_STATUSES, {"registered", "waitlisted"}),
    ],
)
def test_a_group_means_what_its_name_says(group, members):
    """Money, stock and who may act hang on these. A new status is a choice
    for each group, made here too."""
    assert set(group) == members
