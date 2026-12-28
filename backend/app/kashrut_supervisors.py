# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   kashrut_supervisors
Purpose:  The one closed list of the bodies a business can name in «מי משגיח»
          (MEH-4467). The code is the badge_code of the request row; a new body
          is one line in SupervisorCode plus its name in SUPERVISOR_NAMES.
Does NOT: Say that a business is kosher. A supervising body without a rabbinate
          certificate is a fact about who supervises, nothing more (Kashrut
          (Prohibition of Deceit) Law 1983, sections 3 to 5); or show or filter
          anything (services/kashrut_supervision.py).
Related:  app/cuisine_styles.py (the same closed-list shape) ·
          app/services/trust_tier.py (STANDALONE_CODES) ·
          scripts/shared_constants.py (the site reads the same list).
History:  MEH-4467 (creation, Sapir 25/12/2026).
"""

from typing import Literal, get_args

SupervisorCode = Literal[
    "sup-edah-charedit",
    "sup-beit-yosef",
    "sup-landa",
    "sup-rubin",
    "sup-machpud",
    "sup-sheerit-israel",
    "sup-chatam-sofer",
    "sup-kehilot",
    "sup-belz",
    "sup-tzohar",
]

# The bodies the filter offers, in display order.
SUPERVISOR_CODES: tuple[str, ...] = get_args(SupervisorCode)

# A body that is not on the list: its name is typed on the request row
# (kashrut_badge_requests.supervisor_name) and it is never a filter option.
OTHER_SUPERVISOR = "sup-other"

# Proper names, the same in every language of the site.
SUPERVISOR_NAMES: dict[str, str] = {
    "sup-edah-charedit": "בד״ץ העדה החרדית",
    "sup-beit-yosef": "בד״ץ בית יוסף",
    "sup-landa": "הרב לנדא",
    "sup-rubin": "הרב רובין",
    "sup-machpud": "יורה דעה (הרב מחפוד)",
    "sup-sheerit-israel": "בד״ץ שארית ישראל",
    "sup-chatam-sofer": "בד״ץ חתם סופר",
    "sup-kehilot": "בד״ץ קהילות",
    "sup-belz": "בד״ץ בעלז",
    "sup-tzohar": "צהר",
}

ALL_SUPERVISOR_CODES = frozenset({*SUPERVISOR_CODES, OTHER_SUPERVISOR})

# The ones that count for «מהדרין ומעלה», on top of a rabbinate certificate.
STRICT_SUPERVISOR_CODES = frozenset(SUPERVISOR_CODES) - {"sup-tzohar"}

MAX_SUPERVISOR_NAME = 80

# How many typed names may wait for the admin at once, per business.
MAX_PENDING_OTHER = 5
