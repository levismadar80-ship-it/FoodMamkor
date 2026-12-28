"""the approval checklist says today's rules

Revision ID: c2e7a4d9f1b6
Revises: c4e7a1d9b3f6
Create Date: 2026-12-25 19:00:00.000000+00:00

MEH-4467. Data only. The list an admin ticks before approving a business was
seeded on 21/08/2026 (d4a9c31e6f82) and still states rules that changed: a
licence does not block approval (17/11/2026), and making the food yourself is a
preference (ADR-040, 18/11/2026).

A row changes only while its text is still the seed's, so an item someone edited
in /admin/settings keeps its wording. Nothing is deleted: an item no longer
needed is retired (active = false), and past ticks keep the label they were
ticked under (producer_review_checks.label_snapshot).

Running it twice changes nothing the second time. Downgrade puts the seed's
wording back on the rows this revision wrote.
"""

# squawk-ok: updates-rows — three texts and one retired item, only where the text is still the seed's; way back: alembic downgrade writes the old wording to the same rows
# sapir-ok: https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaAFvutHmAhMxR7x3EnHE886#cmsg_012An1cYf6zVpChkmTfa5HWaKKcWBkLCsLNY7M5Qh7EsEN

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c2e7a4d9f1b6"
down_revision: Union[str, None] = "c4e7a1d9b3f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (old label, old hint, new label, new hint)
_REWORDED = [
    (
        "פרטים בסיסיים תקינים",
        "שם, עיר, טלפון, קטגוריות, תיאור ברמת מגזין",
        "פרטים בסיסיים תקינים",
        "שם, עיר, קטגוריות, דרך ליצור קשר, תיאור ברור",
    ),
    (
        "רישיון הוצלב מול מאגר משרד הבריאות",
        "שם תואם, מספר תואם, תוקף בתוקף",
        "רישיון נבדק (אם יש מספר)",
        "השם והמספר תואמים והרישיון בתוקף. בלי רישיון אפשר לאשר, רק בלי תג «מאומת»",
    ),
    (
        "שיחה קצרה בוצעה (רק אם risk גבוה או ספק)",
        None,
        "שיחה קצרה עם בית העסק (אם משהו לא ברור)",
        None,
    ),
]
_RETIRED = "החלטה מנומקת: אישור / השלמה / דחייה"
_ADDED = (
    "מייצרים או מגדלים בעצמם",
    "העדפה, לא תנאי. מי שמוכר רק מוצרים של אחרים: מקרה לגופו",
)

_ITEMS = sa.table(
    "admin_checklist_items",
    sa.column("id"),
    sa.column("position", sa.Integer),
    sa.column("label", sa.Text),
    sa.column("hint", sa.Text),
    sa.column("active", sa.Boolean),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)


def _reword(old: tuple, new: tuple) -> None:
    op.execute(
        _ITEMS.update()
        .where(_ITEMS.c.label == old[0], _ITEMS.c.hint.is_not_distinct_from(old[1]))
        .values(label=new[0], hint=new[1], updated_at=sa.func.now())
    )


def _set_active(label: str, hint: Union[str, None], active: bool) -> None:
    op.execute(
        _ITEMS.update()
        .where(
            _ITEMS.c.label == label,
            _ITEMS.c.hint.is_not_distinct_from(hint),
            _ITEMS.c.active.is_(not active),
        )
        .values(active=active, updated_at=sa.func.now())
    )


def upgrade() -> None:
    for old_label, old_hint, label, hint in _REWORDED:
        _reword((old_label, old_hint), (label, hint))
    _set_active(_RETIRED, None, False)

    # A list that went through downgrade still holds the item, retired. The
    # insert reads nothing in Python, so the revision also renders offline
    # (scripts/ci/squawk-new-revisions.sh).
    label, hint = _ADDED
    known = _ITEMS.alias("known")
    _set_active(label, hint, True)
    op.execute(
        _ITEMS.insert().from_select(
            ["id", "position", "label", "hint"],
            sa.select(
                sa.func.gen_random_uuid(),
                sa.func.coalesce(sa.func.max(_ITEMS.c.position), 0) + 10,
                sa.cast(sa.literal(label), sa.Text),
                sa.cast(sa.literal(hint), sa.Text),
            ).having(~sa.exists(sa.select(known.c.id).where(known.c.label == label))),
        )
    )


def downgrade() -> None:
    # The added item is retired, not deleted: a tick may already point at it.
    _set_active(*_ADDED, False)
    _set_active(_RETIRED, None, True)
    for old_label, old_hint, label, hint in _REWORDED:
        _reword((label, hint), (old_label, old_hint))
