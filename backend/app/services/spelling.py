"""
Module:   spelling
Purpose:  Correct a misspelt search word to a word that is in the catalog
          («גבינע» → «גבינה», «עזים» → «עיזים», «שוקולט» → «שוקולד»), for a
          search that found nothing. Used by the hero dropdown's fallback
          chain (routers/search.py) and, since MEH-4562, by the results page
          (/producers?q=, search_service.search_result), before its
          meaning-based fallback; both show «מציגים תוצאות עבור …».
Touches:  products, producers, categories (read: name), with pg_trgm.
Does NOT: change what an exact query finds or how it ranks — it only runs
          after the query found nothing. The results page does not drop
          words (MEH-4095); only the dropdown does.
Related:  app/services/natural_search.py (fallback_queries),
          app/services/producer_listing.py (_token_search_filter, is_business),
          revision 20261206_1400_b7d3e9a1c5f2 (pg_trgm + the name indexes).
History:  MEH-1665 (creation, Sapir's go 06/12/2026). MEH-4562: two words
          typed without the space between them («שמןזית» → «שמן זית»).

How a word is corrected
-----------------------
1. Only a product word of the query as natural_search reads it
   (ParsedQuery.text_words): a city, region, delivery / pickup phrase or
   filler word («קרוב») is never touched. Of those, only a Hebrew word of
   MIN_LEN letters or more (punctuation inside it, «לחם-מחמצט», skips it), and
   only one that matches nothing at all on its own (the MEH-1664 per-token
   match): a real word that is merely absent from this combination stays.
2. Candidate names: the CANDIDATES live-business product, business and
   category names closest to it (`word <% name`, word_similarity >=
   SHORTLIST, ordered by word_similarity; the *_name_trgm GIN indexes can
   serve it, at today's few hundred rows Postgres seq-scans).
3. The words of those names are scored by edit distance (insert, delete,
   substitute, or swap two neighbours = 1). A word is accepted at distance 1,
   or 2 when the typed word has LONG_LEN letters or more (4 and 8 are
   Algolia's documented defaults, minWordSizefor1Typo / minWordSizefor2Typos).
   Ties go to the word that appears in more names. In a word under SHORT_LEN
   letters a changed letter counts only when the two sound alike (ט/ת) or are
   neighbours on the keyboard (MEH-4821: «קסדה» showed results for «קאדה»).
4. MEH-4562, checked before step 3 (it needs no edit): a word may be two to
   MAX_RUN catalog words typed without the spaces («שמןזית»). It is split
   only into words that stand next to each other in one candidate name
   («שמן זית כתית»), so a real word is never cut into unrelated ones. Final
   letters are ignored in the comparison («שמנזית» → «שמן זית»). A joined
   word with one מש"ה כל"ב prefix letter is split without it («בשמןזית» →
   «שמן זית»), as the listing search reads a prefixed word.

Calibration and its limits (06/12/2026, qa-artifacts/MEH-1665/calibration.md)
-----------------------------------------------------------------------------
The card asked for calibration on real zero-result rows of `search_queries`;
production's table cannot be read from a Claude session, so the calibration
used the 278 product / business / category names production serves on its
public API, and 1,450 generated typos of their 368 words of 4+ letters (a
dropped letter, an added י/ו, a neighbour key, two swapped letters). Result:
87% back to the original word, 5% to another catalog word at the same
distance («אגוס» → «אגס», not «אגוז»), 8% left alone. SHORTLIST 0.2 (0.3 and
0.4 recovered fewer, 0.1 no more). Not measured: a REAL word that is not in
the catalog is also rewritten when a catalog word is one step away («פיצה» →
«פיתה», neighbour keys; «תפוז» → «תפוח» no longer, MEH-4821); the dropdown says so («מציגים תוצאות עבור …») and
offers «לחפש בכל זאת». Re-calibrate on the zero-result card of
/admin/analytics once it has real rows.
"""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

from sqlalchemy import Boolean, ColumnElement, func, literal, select, union_all
from sqlalchemy.orm import Session

from app.models import Category, Producer, ProducerCategory, Product
from app.services.natural_search import parse_query
from app.utils.hebrew_search import MAX_TOKENS, normalise, strip_hebrew_prefix

MIN_LEN = 4
LONG_LEN = 8
SHORT_LEN = 6  # under it, one changed letter must be a likely slip (MEH-4821)
SHORTLIST = 0.2
CANDIDATES = 30
MIN_PART = 2  # «יין», «שמן», «זית» are 3; two letters is the floor of a word
MAX_RUN = 4  # words typed without spaces that are put back (MEH-4562)

# Final letters read as regular ones when comparing a joined word (MEH-4562):
# mid-token, «שמנזית» is typed with a regular נ.
_UNFINAL = str.maketrans("ךםןףץ", "כמנפצ")

_HEBREW_WORD = re.compile(r"[א-ת]+")
_SPLIT = re.compile(r"[^א-ת]+")


def edit_distance(a: str, b: str) -> int:
    """Optimal string alignment distance: insert, delete, substitute, or swap
    two neighbouring letters, each 1."""
    rows = [list(range(len(b) + 1))]
    for i in range(1, len(a) + 1):
        row = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            row[j] = min(
                rows[i - 1][j] + 1,
                row[j - 1] + 1,
                rows[i - 1][j - 1] + (a[i - 1] != b[j - 1]),
            )
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                row[j] = min(row[j], rows[i - 2][j - 2] + 1)
        rows.append(row)
    return rows[-1][-1]


# Hebrew letters that sound the same, so one is written for the other.
_SOUND_ALIKE = ("אהע", "טת", "כקח", "בו", "סשצ", "דט")
# The Israeli keyboard, row by row; each row sits half a key to the right of
# the one above it, so a key touches two keys of the row above.
_KEY_ROWS = ("/'קראטוןםפ", "שדגכעיחלךף", "זסבהנמצתץ")


def _slip_pairs() -> frozenset[frozenset[str]]:
    pairs = {frozenset((a, b)) for group in _SOUND_ALIKE for a in group for b in group}
    for r, row in enumerate(_KEY_ROWS):
        above = _KEY_ROWS[r - 1] if r else ""
        for i, key in enumerate(row):
            pairs |= {frozenset((key, near)) for near in row[i + 1 : i + 2]}
            pairs |= {frozenset((key, near)) for near in above[i : i + 2]}
    return frozenset(pairs)


_SLIPS = _slip_pairs()


def _is_other_word(token: str, word: str) -> bool:
    """A short word that differs in one letter nobody writes or hits for the
    other («קסדה» / «קאדה») is another word, not a misspelling. A missing,
    extra or swapped letter is always a slip."""
    if len(token) >= SHORT_LEN or len(token) != len(word):
        return False
    # «גבינע» / «גבינת»: a word ending in the «ה» sound, in its «of» form.
    if token[:-1] == word[:-1] and token[-1] in "אהע" and word[-1] == "ת":
        return False
    changed = [frozenset(pair) for pair in zip(token, word) if pair[0] != pair[1]]
    return len(changed) == 1 and changed[0] not in _SLIPS


def best_word(token: str, names: list[str]) -> str | None:
    """The closest word in `names` within the allowed distance, or None."""
    max_distance = 2 if len(token) >= LONG_LEN else 1
    counts = Counter(w for name in names for w in _SPLIT.split(name) if w)
    scored = []
    for word, count in counts.items():
        if word == token or abs(len(word) - len(token)) > max_distance:
            continue
        distance = edit_distance(token, word)
        if distance <= max_distance and not _is_other_word(token, word):
            scored.append((distance, -count, word))
    return min(scored)[2] if scored else None


def best_split(token: str, names: list[str]) -> str | None:
    """`token` as two or more words that stand next to each other in one of
    `names` («שמןזית» → «שמן זית», «שמןזיתכתית» → «שמן זית כתית»), or None.
    Final letters are ignored when comparing, so a word typed with its
    regular last letter mid-token still matches («שמנזית»). A token that
    does not split as typed is tried without one prefix letter, and split
    without it («בשמןזית» → «שמן זית»). Ties go to the run found in more
    names, then to fewer words."""
    found = _split_runs(token, names)
    if not found:
        stripped = strip_hebrew_prefix(token)
        if stripped != token:
            # Without the typed letter the match is a guess, so every word must
            # have 3 letters: «שמלחים» is not «מלח ים» (review). One prefix
            # letter only («ובשמןזית» stays), like the listing's own rule.
            found = _split_runs(stripped, names, min_part=3)
    scored = [(-count, run.count(" "), run) for run, count in found.items()]
    return min(scored)[2] if scored else None


def _split_runs(token: str, names: list[str], min_part: int = MIN_PART) -> Counter[str]:
    """Each run of 2..MAX_RUN consecutive words of a name that spells
    `token` (finals ignored), with how many names hold it."""
    key = token.translate(_UNFINAL)
    runs: Counter[str] = Counter()
    for name in names:
        words = [w for w in _SPLIT.split(name) if w]
        found = set()
        for size in range(2, MAX_RUN + 1):
            for start in range(len(words) - size + 1):
                run = words[start : start + size]
                if all(len(w) >= min_part for w in run) and (
                    "".join(run).translate(_UNFINAL) == key
                ):
                    found.add(" ".join(run))
        runs.update(found)  # once per name
    return runs


def _candidate_names(db: Session, token: str) -> list[str]:
    from app.services.producer_listing import is_business

    word = literal(token)

    def close(column: Any) -> ColumnElement[bool]:
        return word.op("<%", return_type=Boolean)(column)

    def similarity(column: Any) -> tuple[ColumnElement[float], ColumnElement[float]]:
        # The closest word first, then the closest whole name («גבינה» before
        # «גבינות 12»), so the LIMIT keeps the likeliest names.
        return (
            func.word_similarity(word, column).desc(),
            func.similarity(word, column).desc(),
        )

    products = (
        select(Product.name.label("name"))
        .join(Producer, Producer.id == Product.producer_id)
        .where(
            is_business(),
            Product.on_public_page(),  # MEH-3926
            close(Product.name),
        )
        .order_by(*similarity(Product.name))
        .limit(CANDIDATES)
    )
    producers = (
        select(Producer.name.label("name"))
        .where(is_business(), close(Producer.name))
        .order_by(*similarity(Producer.name))
        .limit(CANDIDATES)
    )
    categories = (
        select(Category.name.label("name"))
        .where(
            close(Category.name),
            select(ProducerCategory.producer_id)
            .join(Producer, Producer.id == ProducerCategory.producer_id)
            .where(ProducerCategory.category_id == Category.id, is_business())
            .exists(),
        )
        .order_by(*similarity(Category.name))
        .limit(CANDIDATES)
    )
    union = union_all(
        products.subquery().select(),
        producers.subquery().select(),
        categories.subquery().select(),
    )
    return [row[0] for row in db.execute(union) if row[0]]


def _matches_anything(db: Session, token: str) -> bool:
    from app.services.producer_listing import _token_search_filter, is_business

    return (
        db.query(Producer.id)
        .filter(is_business(), _token_search_filter(db, token))
        .limit(1)
        .first()
        is not None
    )


def _targets(query: str) -> list[str]:
    parsed = parse_query(query)
    product_words = set(parsed.text_words)
    # «בלי בותנים»: the word after «בלי» may be the misspelt one (MEH-4467).
    product_words |= {g.words[-1] for g in parsed.groups if g.kind == "without"}
    targets: list[str] = []
    for word in normalise(query).split():
        if (
            word in product_words
            and len(word) >= MIN_LEN
            and _HEBREW_WORD.fullmatch(word)
            and word not in targets
        ):
            targets.append(word)
    return targets[:MAX_TOKENS]


def correct_query(db: Session, query: str) -> str | None:
    """`query` with each misspelt product word replaced by its catalog word,
    every other word kept as typed; None when no word changed (or the
    database is not Postgres)."""
    if db.get_bind().dialect.name != "postgresql":
        return None
    targets = _targets(query)
    if not targets:
        return None
    fixes: dict[str, str] = {}
    # A savepoint: the lowered threshold is local to it, and if a query fails
    # the rollback undoes it and the real error surfaces (a restore in a
    # `finally` would run on an aborted transaction and hide it).
    with db.begin_nested():
        previous = db.execute(
            select(func.current_setting("pg_trgm.word_similarity_threshold"))
        ).scalar_one()
        db.execute(
            select(
                func.set_config(
                    "pg_trgm.word_similarity_threshold", str(SHORTLIST), True
                )
            )
        )
        for token in targets:
            if _matches_anything(db, token):
                continue
            names = _candidate_names(db, token)
            # A split needs no edit, so it comes before a fuzzy fix: «תהקמומיל»
            # is «תה קמומיל», not «קמומיל» two edits away (MEH-4562 review).
            fixed = best_split(token, names) or best_word(token, names)
            if fixed:
                fixes[token] = fixed
        db.execute(
            select(func.set_config("pg_trgm.word_similarity_threshold", previous, True))
        )
    if not fixes:
        return None
    return " ".join(fixes.get(w, w) for w in normalise(query).split())
