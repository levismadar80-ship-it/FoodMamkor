"""Every button in our emails is a filled table cell, not a padded link:
classic Outlook ignores the padding of a link, and the button shrank there to
bare text on a thin strip (real-screens check 23/12).

The emails are built by the real builders; the second test reads the services
for a button drawn by hand, which the first cannot see.
"""

import re
from pathlib import Path

import pytest

from app.services import email_layout

SERVICES = Path(email_layout.__file__).parent
CELL = re.compile(
    r'<td align="center" bgcolor="(#\w+)" style="[^"]*mso-padding-alt:11px 28px;">'
    r'<a href="([^"]+)" [^>]*>([^<]+)</a></td>'
)


@pytest.mark.parametrize(
    "primary, fill", [(True, email_layout.BRAND), (False, "#ffffff")]
)
def test_the_cell_carries_the_colour_and_the_space(primary, fill):
    row = email_layout.button("https://x.example/a?b=1&c=2", "לצפייה", primary)
    assert CELL.findall(row) == [(fill, "https://x.example/a?b=1&amp;c=2", "לצפייה")]


def test_buttons_that_stand_together_are_one_width_and_one_height():
    """Two labels of different length used to give two widths, and a button
    took its height from the text around it (24/12)."""
    html = email_layout.text_to_html(
        "מהמקור - נושא",
        "שורה.\n\nלבחירת סיסמה חדשה: https://x.example/a\nליצירת קשר: https://x.example/b",
    )
    assert [label for _, _, label in CELL.findall(html)] == [
        "לבחירת סיסמה חדשה",
        "ליצירת קשר",
    ]
    tables = re.findall(
        r'<table role="presentation" align="center".*?</table>', html, re.S
    )
    assert len(tables) == 1 and tables[0].count("display:block") == 2
    assert html.count("line-height:22px") == 2


# A link drawn as a button in a service's source, and what stands before it.
BY_HAND = re.compile(r"(.{0,300})<a href=[^>]*?[;\"' ]padding:1\d", re.S)


def test_a_button_drawn_by_hand_puts_its_space_on_the_cell_too():
    """The approval email keeps its own table (test_meh2151_approval_email_cta
    pins its shape); any other hand-drawn button has to do what it does."""
    links = {
        f"{path.name}:{n}": before
        for path in sorted(SERVICES.glob("*.py"))
        for n, before in enumerate(BY_HAND.findall(path.read_text("utf-8")))
    }
    assert links, "no hand-drawn button found: the probe reads nothing"
    assert [where for where, b in links.items() if "mso-padding-alt" not in b] == []
