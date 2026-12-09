# MEH-1665 spelling correction: calibration, 06/12/2026

## Corpus

The names that production serves on its public API, read with GET only:

- `GET https://mehamakor.co.il/api/producers?limit=100` returned 29 businesses.
- `GET /api/producers/by-slug/<slug>` was then read for each business, for its products and categories.

That gives 278 names (business, product and category). Splitting them on non-Hebrew characters leaves 368 distinct words of 4 or more Hebrew letters.

## Typos

Each word got one typo of each of these kinds, keeping only typos that are not themselves a catalog word. That gives 1,450 cases.

- A dropped letter.
- An added י or ו.
- A neighbouring key on the Israeli (SI 1452) layout.
- Two neighbouring letters swapped.

## Method

The method is the one in `backend/app/services/spelling.py`:

1. Shortlist up to 50 names with `token <% name` (pg_trgm word_similarity).
2. Score the words of those names by optimal-string-alignment distance.
3. Accept a word at distance 1, or distance 2 when the typed word has 8 or more letters.
4. On a tie, take the word that appears more often.

A case counts as `ok` when it comes back to its original word. `wrong` means it came back to another catalog word. `none` means it was not corrected.

| Rule | ok | wrong | none |
|---|---|---|---|
| word_similarity threshold 0.2, MIN_LEN 4 (shipped) | 87.0% | 5.1% | 7.9% |
| same, plus "first letter must match" | 75.0% | 3.9% | 21.1% |
| MIN_LEN 5 | 66.6% | 2.5% | 31.0% |
| MIN_LEN 5, plus first letter | 59.8% | 2.0% | 38.2% |

On the shortlist threshold: 0.2 recovers 92% before the length rule. 0.3 recovers 83% and 0.4 recovers 71%. 0.1 recovers no more than 0.2.

The first run reported 92% / 8% / 0.3%. That run had no MIN_LEN applied to the typed word: a 5-letter word with one letter dropped was still corrected. The table above applies MIN_LEN to what was typed, as the code does.

## A real word that is not in the catalog

A word one step away from a catalog word is rewritten. The fresh reviewer found these through `/search` on the test data: «פיצה» → «פיתה», «תפוז» → «תפוח», «פלפל» → «פלאפל», «פסטו» → «פסטה», «מלוח» → «מלון».

The dropdown shows «מציגים תוצאות עבור …» and «לחפש בכל זאת» in that case. How often it happens has not been measured: production's `search_queries` cannot be read from a Claude session. Re-measure on the «חיפושים שלא מצאו כלום» card of /admin/analytics once it has real rows.
