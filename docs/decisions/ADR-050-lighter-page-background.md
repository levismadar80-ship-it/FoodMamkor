# ADR-050: The page background is a lighter cream

**Status:** Accepted
**Date:** 2026-12-28
**Deciders:** Sapir
**Source:** MEH-4467, Sapir's pick on a decision card with four pictures of the same business page

## Context
The page background `#F5F0E8` was a LOCK. While redesigning the business page on a
computer Sapir asked to try another background. She compared today's cream, a light
cream, white and a light green on one real page, and picked the light cream.

## Decision
`background` is `#FBF8F2` on every page of the site, at every width. It is still
never pure white.

## Consequences
**Positive:**
- Food photos look cleaner, and every text colour gains contrast (the page is lighter).
**Negative:**
- White cards stand out less from the page: `surface-card` `#FFFEFB` is closer to it.
**Mitigations:**
- Cards keep their hairline `border` `#E5DFD3`, which is now easier to see on the page.

What does not change: dark mode, `background-alt`, the cream seed of the logo, and the
emails (`email_layout.py`), whose frame has its own approved look.

## Alternatives considered
- White `#FFFFFF`: rejected, the cards almost disappear and the site looks like any app.
- Light green `#EEF2EA`: rejected, bread, honey and pastry look colder on it.
- Keep `#F5F0E8`: rejected by Sapir, it looks darker than the others beside a photo.
