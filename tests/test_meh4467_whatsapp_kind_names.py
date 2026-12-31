"""Every WhatsApp template has a name in words on the admin's failures page.

The page (frontend/lib/whatsapp-kind.js) drops the version (and _parcel) and looks the rest
up in admin.whatsapp_failures.kinds, or in admin.emails.kinds for a message the
email log names too (frontend/lib/whatsapp-kind-emails.json); a template with no name there would read
«הודעה אחרת». Adding a template class fails here until it has a name.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from app.services import whatsapp_button_templates, whatsapp_templates
from app.services.whatsapp_templates import WhatsAppTemplate

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
MESSAGES = FRONTEND / "messages"


def _template_names() -> set[str]:
    return {
        cls.name
        for cls in (
            *vars(whatsapp_templates).values(),
            *vars(whatsapp_button_templates).values(),
        )
        if isinstance(cls, type)
        and issubclass(cls, WhatsAppTemplate)
        and hasattr(cls, "name")
    }


@pytest.mark.parametrize("locale", ["he", "en"])
def test_every_template_has_a_name(locale):
    data = json.loads((MESSAGES / f"{locale}.json").read_text(encoding="utf-8"))
    kinds = set(data["admin"]["whatsapp_failures"]["kinds"])
    same = json.loads((FRONTEND / "lib/whatsapp-kind-emails.json").read_text("utf-8"))
    assert set(same.values()) <= set(data["admin"]["emails"]["kinds"])
    names = {re.sub(r"(_parcel)?_v\d+$", "", n) for n in _template_names()}
    assert len(names) > 15  # the walk found the classes
    assert names | {"text", "other"} == kinds | set(same)
