# Train 3 — VRT baselines regenerated, reviewed (10/12/2026)

Regen run 48445254437 (vrt-update.yml, route about|login|register) rendered on
041327bf151 and pushed b06acef8c5a: about, login and register, desktop.

Cause: #6229 adds the footer link «חיבור לעוזרי AI» (/developers) under «עלינו».

Checked by pixel diff against the previous baselines, then read by eye:

| Page | Size old → new | Above the new row | Below it (shifted 32 px) |
|---|---|---|---|
| about | 1440×6842 → 1440×6874 | identical | identical |
| login | 1440×1941 → 1440×1973 | identical | identical |
| register | 1440×1947 → 1440×1979 | identical | identical |

The only change is one 32 px footer row reading «חיבור לעוזרי AI», under
«ספרו עלינו». Nothing else moved.
