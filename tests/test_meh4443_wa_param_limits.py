"""MEH-4443: text sent on to WhatsApp fits what Meta accepts.

Meta fails a whole template send (132000) when a body parameter holds a
newline, a tab or a run of spaces, and caps the rendered body at 1024
characters. `send_template` answers False without raising, so the message
just never leaves. Every template class flattens and caps its own fields;
these tests build each class with the worst text an owner can type and read
what would be sent.
"""

from __future__ import annotations

import re

import pytest

from app.services import whatsapp_templates as wt
from app.services.whatsapp_template_bodies import META_BODIES

TEMPLATES = sorted(
    (
        c
        for c in vars(wt).values()
        if isinstance(c, type)
        and issubclass(c, wt.WhatsAppTemplate)
        and c is not wt.WhatsAppTemplate
    ),
    key=lambda c: c.__name__,
)

# What an owner pastes into a free-text box: lines, tabs, a space run, Hebrew
# with niqqud, an emoji family, and far more than any cap.
OWNER_TEXT = ("שָׁלוֹם\tלכולם\r\n\n" + "     👨‍👩‍👧 מוצר טרי " * 200).strip()


# A link, a button payload or a code stops working when cut, so it is never
# shortened, even past the cap (MEH-4443 review).
LONG_LINK = "/producers/" + "a" * 600


def _value(name: str, text: str) -> str:
    return LONG_LINK if name in wt.UNCUT_FIELDS else text


def _sent_params(template: wt.WhatsAppTemplate) -> list[str]:
    out: list[str] = []
    for component in template.to_components():
        for param in component.get("parameters", []):  # type: ignore[union-attr]
            if param.get("type") == "text":
                out.append(param["text"])
    return out


def _rendered(template: wt.WhatsAppTemplate, body: str) -> str:
    for i, name in enumerate(type(template).model_fields, start=1):
        body = body.replace("{{" + str(i) + "}}", getattr(template, name))
    return body


def test_every_template_class_is_listed() -> None:
    assert len(TEMPLATES) >= 20, [c.__name__ for c in TEMPLATES]


@pytest.mark.parametrize("cls", TEMPLATES, ids=lambda c: c.__name__)
def test_owner_text_becomes_a_param_meta_accepts(
    cls: type[wt.WhatsAppTemplate],
) -> None:
    template = cls(**{name: _value(name, OWNER_TEXT) for name in cls.model_fields})
    for text in _sent_params(template):
        assert not re.search(r"[\n\r\t]| {2,}", text), text[:80]
        assert text == LONG_LINK or len(text) <= cls.param_max_len
    body = META_BODIES.get(cls.name)
    if body is not None and cls.model_fields:
        assert len(_rendered(template, body)) <= wt.WA_BODY_MAX_LEN


@pytest.mark.parametrize("cls", TEMPLATES, ids=lambda c: c.__name__)
def test_short_text_is_sent_unchanged(cls: type[wt.WhatsAppTemplate]) -> None:
    template = cls(**{name: "מאפיית הגליל" for name in cls.model_fields})
    assert all(text == "מאפיית הגליל" for text in _sent_params(template))


@pytest.mark.parametrize(
    "cls",
    [c for c in TEMPLATES if wt.UNCUT_FIELDS & set(c.model_fields)],
    ids=lambda c: c.__name__,
)
def test_links_payloads_and_codes_are_never_cut(cls: type[wt.WhatsAppTemplate]) -> None:
    template = cls(**{name: _value(name, OWNER_TEXT) for name in cls.model_fields})
    for name in wt.UNCUT_FIELDS & set(cls.model_fields):
        assert getattr(template, name) == LONG_LINK


def test_a_cut_keeps_letters_and_emoji_whole() -> None:
    # The cut steps back over niqqud and over a joined emoji instead of
    # leaving half of either before the «…».
    assert wt.flatten_wa_param("שָׁלוֹם עולם", 3) == "…"
    assert wt.flatten_wa_param("ab👨‍👩‍👧cd", 6) == "ab…"
    assert wt.flatten_wa_param("מוצר   טרי\nמהשדה", 550) == "מוצר טרי מהשדה"


def test_literal_braces_in_business_name_are_not_rendered_as_parameters():
    body = META_BODIES[wt.ProducerChangesRequestedV1.name]
    # Placeholder-looking text is transmitted as a literal parameter.
    values = ["עסק {{2}}", "א" * 550]
    assert len(re.sub(r"\{\{([12])\}\}", lambda m: values[int(m[1]) - 1], body)) <= 1024
    template = wt.ProducerChangesRequestedV1(
        **dict(zip(wt.ProducerChangesRequestedV1.model_fields, values))
    )
    assert _sent_params(template) == values
