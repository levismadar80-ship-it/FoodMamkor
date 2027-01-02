"""
Module:   test_meh4821_server_lists
Purpose:  A list the server owns is typed once. Where the site adds something of
          its own to each value (an icon, a colour, a link), every value has its
          entry and no entry outlives its value; and a hand edit of the
          generated file is caught without the backend.
Does NOT: compare the generated file with the backend
          (tests/test_shared_constants.py), or check the words of each value
          (frontend/__tests__/ServerCodesHaveCopy.test.js).
Related:  scripts/server_lists.py.
History:  MEH-4821 (creation, 01/01/2027).
"""

import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import server_lists  # noqa: E402

PRODUCER_EDIT = "app/[locale]/producer/dashboard/edit"

# (file under frontend/, the map in it, the server list its keys come from)
KEYED_MAPS = [
    ("app/[locale]/admin/group-buys/page.js", "STATUS_TONE", "GROUP_BUY_STATUSES"),
    (
        "app/[locale]/producer/dashboard/group-buys/page.js",
        "STATUS_TONE",
        "GROUP_BUY_STATUSES",
    ),
    ("lib/product-orders.js", "GROUP_OF", "ORDER_STATUSES"),
    ("lib/producer-status.js", "PRODUCER_STATUS_COLORS", "PRODUCER_STATUSES"),
    (
        "app/[locale]/map/components/MapPickedCardExtras.jsx",
        "CONTACT_TILE",
        "CONTACT_METHODS",
    ),
    ("components/ContactCtaVariants.jsx", "ICONS", "CONTACT_METHODS"),
    ("lib/owner-choice-lists.js", "PAYMENT", "PAYMENT_METHODS"),
    ("lib/seo.js", "PAYMENT_ACCEPTED_NAME", "PAYMENT_METHODS"),
    ("components/dashboard/edit/LocationHoursField.jsx", "WHERE_KEY_BY_KIND", "LOCATION_KINDS"),
    ("app/[locale]/admin/reports/page.js", "KIND_LABEL_KEYS", "REPORT_ITEM_KINDS"),
    ("components/icons/CategoryIcons.jsx", "CATEGORY_GLYPHS", "CATEGORY_GROUP_SLUGS"),
    ("components/rescue/RescueFilterSheet.jsx", "TYPE_ICONS", "RESCUE_BAG_TYPES"),
    ("lib/badges.js", "CODE_TO_KEY", "KASHRUT_BADGE_CODES"),
    ("lib/use-badge-code-label.js", "CERT_CODE_TO_KEY", "CERTIFICATE_CODES"),
    ("components/producer/PagePayoffsCard.jsx", "HREF", "PAGE_PAYOFF_KEYS"),
    ("components/SearchOffers.jsx", "KINDS", "SEARCH_OFFER_KINDS"),
    (
        "app/[locale]/registration/[token]/CancelRegistrationClient.jsx",
        "WORDS",
        "SIGNUP_STATUSES",
    ),
    ("app/[locale]/admin/approvals/ItemBody.jsx", "PART", "APPROVAL_KINDS"),
    ("components/CustomerQuestions.jsx", "QUESTION_HREF", "CUSTOMER_QUESTION_KEYS"),
    (
        "components/producer/OwnerAttentionCard.jsx",
        "CHECK_HREF",
        "PAGE_CONTRADICTION_KINDS",
    ),
    (f"{PRODUCER_EDIT}/cards/FaqConflict.jsx", "SUBJECT_ANCHOR", "FAQ_SUBJECTS"),
    (
        f"{PRODUCER_EDIT}/cards/ContactChannelsCard.jsx",
        "METHOD_FIELD",
        "CONTACT_METHODS",
    ),
    ("lib/group-buy-transitions.js", "ADMIN_NEXT_STATUSES", "GROUP_BUY_STATUSES"),
    (
        "app/[locale]/admin/ai-visibility/page.js",
        "RUN_TONE",
        "AI_VISIBILITY_RUN_STATUSES",
    ),
    ("lib/pricing-draft.js", "DRAFT_FIELDS", "PRICING_FIELDS"),
]

# Lists shown in an order of their own: (file, const, the server list).
SAME_VALUES = [
    ("lib/personal-match.js", "DIET_OPTIONS", "DIET_CODES"),
    (
        "components/dashboard/ProductMoreFields.jsx",
        "DIET_DEFINITION_KEYS",
        "DIET_CODES",
    ),
    (
        f"{PRODUCER_EDIT}/cards/ContactChannelsCard.jsx",
        "PRIMARY_METHODS",
        "CONTACT_METHODS",
    ),
]


def _source(path: str) -> str:
    # Source text on purpose: pytest cannot run the site's modules.
    return (ROOT / "frontend" / path).read_text(encoding="utf-8")


def _keys(path: str, name: str) -> list[str]:
    found = re.search(
        rf"^(?:export )?const {name} = (?:Object\.freeze\()?\{{\n(.*?)^\}}",
        _source(path),
        re.S | re.M,
    )
    assert found, f"{path}: {name} was renamed or moved; update KEYED_MAPS"
    # A choice list (lib/choice-lists.js) keeps its entries inside glyphs({...}).
    icons = re.search(r"\bicon: glyphs\(\{(.*?)\}\)", found.group(1), re.S)
    if icons:
        return re.findall(r"([\w-]+):", icons.group(1))
    return re.findall(r'^  "?([\w-]+)"?:', found.group(1), re.M)


ORDER_HALVES = ("ORDER_STATUSES", "ORDER_OPEN_STATUSES", "ORDER_CLOSED_STATUSES")


@pytest.mark.parametrize(("path", "name", "owner"), KEYED_MAPS)
def test_every_value_has_its_entry(path: str, name: str, owner: str) -> None:
    keys = _keys(path, name)
    values = server_lists.lists()[owner][1]
    assert sorted(keys) == sorted(values), (
        f"{path} {name} must have one entry for each value of {owner} "
        "(scripts/server_lists.py names its owner in the backend)"
    )


@pytest.mark.parametrize(("path", "name", "owner"), SAME_VALUES)
def test_a_list_in_its_own_order_has_every_value(
    path: str, name: str, owner: str
) -> None:
    found = re.search(rf"const {name} = \[(.*?)\]", _source(path), re.S)
    assert found, f"{path}: {name} was renamed or moved; update SAME_VALUES"
    # \w+ skips "" (the diet question's «none of these»).
    shown = re.findall(r'"(\w+)"', found.group(1))
    assert sorted(shown) == sorted(server_lists.lists()[owner][1])


def test_every_offer_kind_has_its_words() -> None:
    from app.services.offer_search import KIND_WORDS

    assert sorted(KIND_WORDS) == sorted(server_lists.lists()["SEARCH_OFFER_KINDS"][1])


def test_no_list_is_empty_or_repeats_a_value() -> None:
    for name, (_what, values) in server_lists.lists().items():
        assert values, name
        assert len(values) == len(set(values)), name


def test_a_hand_edit_of_the_lists_is_caught() -> None:
    text = server_lists.render()
    assert not server_lists.edited_by_hand(text)
    assert server_lists.edited_by_hand(text.replace('"fulfilled"', '"finished"'))
    assert server_lists.edited_by_hand(text + "export const MORE = [];\n")
    assert server_lists.edited_by_hand(text.replace("Do not edit", "Edit"))


def test_an_order_is_open_or_closed_never_both_or_neither() -> None:
    values = {name: server_lists.lists()[name][1] for name in ORDER_HALVES}
    both = values["ORDER_OPEN_STATUSES"] + values["ORDER_CLOSED_STATUSES"]
    assert sorted(both) == sorted(values["ORDER_STATUSES"])
