"""MEH-4455: the values of a bookkeeping stamp on a business row.

A send stamp (weekly summary, freshness email) is not a page edit, so it must
not move ``Producer.updated_at``, which feeds the sitemap ``<lastmod>`` and
«עודכן לאחרונה». A Core ``update()`` applies the column's ``onupdate`` unless
the statement sets the column itself; setting it to its own value holds it,
as ``semantic_search.py`` does.
"""

from typing import Any

from app.models import Producer


def send_stamp(**columns: Any) -> dict[str, Any]:
    """``.values(**send_stamp(weekly_summary_sent_at=now))``."""
    return {**columns, "updated_at": Producer.updated_at}
