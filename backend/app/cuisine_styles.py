"""
Module:   cuisine_styles
Purpose:  The one closed list of cuisine styles a business can declare
          («סגנון מטבח», MEH-4368) and how many it may pick. A new style is one
          line here plus its Hebrew label in frontend messages;
          `producers.cuisine_styles` has no CHECK on its values, so adding a
          style needs no migration.
Does NOT: Store anything (the codes live on producers.cuisine_styles, capped
          at MAX_CUISINE_STYLES by the producer_cuisine_styles_cap CHECK) or
          decide who sees the picker (the dashboard shows it to prepared-food
          businesses only).
Related:  app/diet_tags.py (the same closed-list shape),
          services/producer_listing.py `cuisine_condition` (?cuisine=).
History:  MEH-4368 (creation, Sapir 06/12/2026; copy approved on the card).
"""

from typing import Literal, get_args

CuisineStyle = Literal[
    "mizrahi",
    "mediterranean",
    "israeli_modern",
    "yemenite",
    "ashkenazi",
    "asian",
    "italian",
    "world",
]

# Display order on the dashboard and in the filter sheet.
CUISINE_STYLES: tuple[str, ...] = get_args(CuisineStyle)

# A business is one or two styles, rarely three; more would make the filter
# match everyone. Mirrored by the CHECK in revision d5b9e3f7a2c4.
MAX_CUISINE_STYLES = 3
