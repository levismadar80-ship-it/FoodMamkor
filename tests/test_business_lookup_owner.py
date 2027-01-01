"""MEH-4467: one function finds a business by its id or answers the 404.

Eleven routers had their own copy, and as many again wrote it out inside the
route, with three wordings of one message. `producer_queries.get_producer_or_404`
is the one answer; the last test here fails on the next copy.
"""

import re
import uuid
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import event

from app.api_errors import detail_text
from app.services.producer_queries import get_producer_or_404

from conftest import make_producer

APP = Path(__file__).resolve().parents[1] / "backend" / "app"


@pytest.mark.parametrize("missing", [None, uuid.uuid4()])
@pytest.mark.parametrize("lock", [False, True])
def test_a_missing_business_is_one_404(db, missing, lock):
    with pytest.raises(HTTPException) as refused:
        get_producer_or_404(db, missing, lock=lock)
    assert refused.value.status_code == 404
    assert refused.value.detail["code"] == "business_not_found"
    assert detail_text(refused.value.detail) == "בית עסק לא נמצא"


@pytest.mark.parametrize("lock", [False, True])
def test_the_row_is_held_only_when_asked(db, lock):
    shop = make_producer(db)
    db.commit()
    seen = []

    def note(_conn, _cursor, statement, *_rest):
        seen.append(statement)

    event.listen(db.get_bind(), "before_cursor_execute", note)
    try:
        assert get_producer_or_404(db, shop.id, lock=lock).id == shop.id
    finally:
        event.remove(db.get_bind(), "before_cursor_execute", note)
    assert any("FOR UPDATE" in s for s in seen) is lock


_COPY = re.compile(
    r"(\w+) = \(?\s*db\.(?:query\(Producer\)\s*"
    r"\.filter\(Producer\.id == [\w.]+\)\s*(?:\.with_for_update\(\)\s*)?"
    r"\.first\(\)|get\(Producer, [\w.]+\))(?:\s*if [\w.]+(?:\s*else None)?)?\s*\)?\n"
    r"(?:\s*#[^\n]*\n)*"
    r"\s*if (?:not \1|\1 is None):\s*\n"
    r"\s*raise (?:business_not_found|HTTPException\([^\n]*\n?[^\n]*404)"
)

# Another answer on purpose: links and invites whose page explains the link
# (moved with their own flow, not here), and three that name another thing.
_OWN_ANSWER = {
    "routers/admin_kashrut.py": 1,  # the certificate form's own message
    "routers/group_buys.py": 1,  # the group's owner, not the business
    "routers/producer_claim.py": 2,
    "routers/producer_draft_preview.py": 2,
    "routers/producer_owner_detach.py": 1,
    "routers/producer_owner_invite.py": 1,
    "routers/testimonials.py": 1,  # a gone business hides the screenshot
    "services/admin_products.py": 1,  # the third of producer_claim.py, moved
    "services/kashrut_cert_proxy.py": 1,  # a picture URL: no reason given
    "services/producer_queries.py": 1,  # the owner itself
}


def test_nothing_looks_a_business_up_by_itself():
    assert _COPY.search(
        "p = db.query(Producer).filter(Producer.id == x).first()\n"
        "    if p is None:\n        raise business_not_found()"
    )
    found: dict[str, int] = {}
    for path in APP.rglob("*.py"):
        hits = len(_COPY.findall(path.read_text(encoding="utf-8")))
        if hits:
            found[path.relative_to(APP).as_posix()] = hits
    extra = {f: n for f, n in found.items() if n > _OWN_ANSWER.get(f, 0)}
    assert extra == {}, "use app.services.producer_queries.get_producer_or_404"
