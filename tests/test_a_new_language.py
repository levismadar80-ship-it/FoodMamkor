"""
Module:   test_a_new_language
Purpose:  Adding a language is texts and entries only: a made-up one, which is
          the English texts written in Greek letters, reaches the buyer in
          every email and WhatsApp of her order with no other change. A
          sentence that stays in English letters, or in Hebrew, is one the
          code wrote by itself, and a real third language would show it too.
Touches:  the test database, through the real outbox (sends are replaced).
Does NOT: test the site's own pages: frontend/i18n/routing.js.
Related:  app/data/site_languages.py (the entry), whatsapp_template_bodies.py
          (the texts Meta holds), tests/test_english_order_emails.py
History:  MEH-4467 (creation; Sapir, 27/12/2026: adding a language must be easy)
"""

import ast
import re
import sys
from dataclasses import replace
from pathlib import Path
from types import ModuleType

import pytest

from app.data.site_languages import LANGUAGES
from app.routers import producer_me_review as review
from app.services import phone_code_send
from app.services import product_order_copy_en as english
from app.services.whatsapp_template_bodies import (
    META_BODIES_BY_LANGUAGE,
    META_BUTTONS_BY_LANGUAGE,
)
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.test_english_order_emails import (  # noqa: F401
    HEBREW,
    NAME,
    TO_BUYER,
    WAYS,
    _email,
    _order,
    mail,
)
from tests.test_english_order_whatsapp import KINDS, _send, _text
from tests.test_meh3296_order_notifications import Wire

LATIN = "abcdefghijklmnopqrstuvwxyz"
GREEK = "αβγδεζηθικλμνξοπρστυφχψωϊϋ"
_TO_GREEK = str.maketrans(LATIN + LATIN.upper(), GREEK + GREEK.upper())
# What stays as it is in any language: links, tags, and the names of the shop,
# its products and the towns (`town` in the texts file picks their names).
_KEPT = re.compile(
    r"<style.*?</style>|<title>|<[^>]+>|https?://\S+|&\w+;|\{\w*\}|\{\{\d+\}\}"
    rf"|{NAME}|Sourdough|Challah|Tomatoes|Haifa|Tel Aviv-Yafo|1 Herzl St|\S+@\S+",
    re.DOTALL,
)
_WORD = re.compile(r"[A-Za-z]{2,}")


def _greek(text):
    """The text with every letter outside {placeholders} in Greek."""
    parts = re.split(r"(\{+\w*\}+)", text)
    return "".join(
        p if p.startswith("{") else p.translate(_TO_GREEK) for p in parts
    )


class _InGreek(ast.NodeTransformer):
    def visit_Dict(self, node):
        node.values = [self.visit(value) for value in node.values]  # a key is a name
        return node

    def visit_Constant(self, node):
        if isinstance(node.value, str):
            return ast.copy_location(ast.Constant(_greek(node.value)), node)
        return node

    def visit_Subscript(self, node):
        return node

    visit_FunctionDef = visit_Subscript

    def visit_Assign(self, node):
        if getattr(node.targets[0], "id", "") == "__all__":
            return node
        return self.generic_visit(node)


@pytest.fixture(autouse=True)
def _all_on(order_messages_on):  # noqa: F811
    """Also the messages whose switch is off (MEH-4467): their texts hold too."""


@pytest.fixture
def greek(monkeypatch):
    """The three things a new language is: an entry, its texts, Meta's texts."""
    tree = _InGreek().visit(ast.parse(Path(english.__file__).read_text("utf-8")))
    texts = ModuleType("app.services.product_order_copy_el")
    exec(compile(tree, "product_order_copy_el", "exec"), texts.__dict__)  # noqa: S102
    monkeypatch.setitem(sys.modules, texts.__name__, texts)
    entry = replace(
        LANGUAGES["en"],
        rtl=False,
        brand=_greek("Mehamakor"),
        team=_greek("The Mehamakor team"),
        texts="product_order_copy_el",
        total=_greek("To pay"),
        about=_greek("about "),
        units=(_greek("kg"), _greek("g")),
    )
    monkeypatch.setitem(LANGUAGES, "el", entry)
    bodies = {k: _greek(v) for k, v in META_BODIES_BY_LANGUAGE["en"].items()}
    monkeypatch.setitem(META_BODIES_BY_LANGUAGE, "el", bodies)
    buttons = {
        name: tuple(_greek(b) for b in labels)
        for name, labels in META_BUTTONS_BY_LANGUAGE["en"].items()
    }
    monkeypatch.setitem(META_BUTTONS_BY_LANGUAGE, "el", buttons)


def _left_behind(text):
    text = _KEPT.sub(" ", text)
    return _WORD.findall(text) + HEBREW.findall(text)


@pytest.mark.parametrize("way", list(WAYS))
@pytest.mark.parametrize("kind", list(TO_BUYER))
def test_every_email_is_in_the_new_language(db, mail, greek, kind, way):
    order = _order(db, TO_BUYER[kind], buyer_locale="el", **WAYS[way])
    subject, body, html = _email(db, mail, order, kind)
    assert '<html dir="ltr" lang="el">' in html
    assert [_left_behind(part) for part in (subject, body, html)] == [[], [], []]


@pytest.mark.parametrize("way", list(WAYS))
@pytest.mark.parametrize("kind", list(KINDS))
def test_every_whatsapp_is_in_the_new_language(db, monkeypatch, greek, kind, way):
    wire = Wire(monkeypatch)
    order = _order(db, KINDS[kind], buyer_locale="el", **WAYS[way])
    _send(db, order, kind)
    ((_, template, _),) = wire.wa
    assert template.send_language == "el"
    assert _left_behind(_text(template)) == []


def test_the_phone_code_is_in_the_new_language(monkeypatch, greek):
    went = []
    monkeypatch.setattr(
        phone_code_send, "send_template", lambda _to, t, **_: went.append(t) or True
    )
    phone_code_send._send_whatsapp_otp("+972501234567", "123456", language="el")
    assert [t.send_language for t in went] == ["el"]
