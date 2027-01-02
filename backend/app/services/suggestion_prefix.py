# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   suggestion_prefix
Purpose:  The mark of a second suggestion of the same business.
Does NOT: hold a route; routers/business_suggestions.py does.
Related:  backend/app/routers/business_suggestions.py.
History:  Moved out of routers/business_suggestions.py, unchanged, because other files use it too (MEH-4467).
"""

# Prefix for the line appended to an existing lead's notes when a second
# person suggests the same business. Hebrew copy per the card's <hebrew_copy>
# (NOT yet approved by Sapir — flagged in the PR).
SECOND_SUGGESTION_PREFIX = "המלצה נוספת"
