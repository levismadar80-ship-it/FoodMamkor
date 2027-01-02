# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   primary_location_rules
Purpose:  The two refusals about a business's main place.
Does NOT: hold a route; routers/producer_me.py does.
Related:  backend/app/routers/producer_me.py.
History:  Moved out of routers/producer_me.py, unchanged, because other files use it too (MEH-4467).
"""

# MEH-1938 follow-up (Sapir, 02/09) — the single-primary invariant speaks with
# ONE voice. Both the demote arm and the delete arm of the locations CRUD are
# the same rule seen from two sides, so they share this exact string; a second
# wording (or a second status code) would read to a client as a second rule.
# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md.
ONE_PRIMARY_REQUIRED = "חובה מיקום ראשי אחד"


# Promotion is branch-only. `pickup` and `market_stand` are the secondary
# layer (MEH-1412) and cannot answer "where is the business".
#
# The second sentence is load-bearing and was added on Sapir's copy ruling
# (rule 22): the prohibition alone leaves a delivery-only owner stuck, since
# she flags her only pickup point and is told no with no way forward. It names
# the legitimate state MEH-213 already recognises instead. Mirrored for the UI
# as settings.locations.errors.primary_must_be_branch in he.json + en.json.
PRIMARY_MUST_BE_BRANCH = (
    "המיקום הראשי חייב להיות סניף. "
    "אם אין לעסק כתובת פיזית, אפשר להשאיר את המיקום הראשי ריק."
)


# MEH-1943 chunk 1: `{code, message, params}` (the MEH-1164 / MEH-1940 shape).
# `message` is the approved sentence above, word for word, so a consumer that
# still renders `detail.message` shows exactly what it showed before; the
# frontend maps the `code` to settings.locations.errors.<code> (he + en).
ONE_PRIMARY_REQUIRED_DETAIL = {
    "code": "one_primary_required",
    "message": ONE_PRIMARY_REQUIRED,
    "params": {},
}


PRIMARY_MUST_BE_BRANCH_DETAIL = {
    "code": "primary_must_be_branch",
    "message": PRIMARY_MUST_BE_BRANCH,
    "params": {},
}
