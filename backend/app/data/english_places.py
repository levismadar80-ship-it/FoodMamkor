"""
Module:   english_places
Purpose:  Read a town typed in English («Haifa», «Petach Tikvah») as the Hebrew
          name it is stored under, so the English site's town field and search
          find it.
          Also the shown English name of a stored town, for an email to a
          buyer who ordered in English (shown_in_english, as cityLabel does
          on the site).
Does NOT: translate a page (frontend/lib/city-label.js) or build page
          addresses (slug_utils, whose place_names_en.json holds slugs). It
          never invents a town: a name it does not know answers nothing.
Related:  app/data/place_names_shown_en.json — a copy of
          frontend/data/place-names-en.json, which the backend cannot read at
          runtime. Held equal by tests/test_english_places.py.
          Read by app/services/natural_search.py, app/routers/search.py and
          app/routers/cities.py.
History:  MEH-3637 (creation); MEH-4467 (shown_in_english).
"""

import json
import re
from functools import lru_cache
from pathlib import Path

from app.data.cities import canonical_city

_FILE = Path(__file__).resolve().parent / "place_names_shown_en.json"

# Longest English name in words («Baqa al-Gharbiyye» folds to three).
MAX_WORDS = 4
# Under three letters a prefix says nothing («Be», «Ka»).
MIN_PREFIX = 3

_LATIN = re.compile(r"[a-z]", re.IGNORECASE)
_HEBREW = re.compile(r"[א-ת]")
_QUOTES = re.compile(r"['’‘`׳\"]")
_SEPARATORS = re.compile(r"[\s\-־–—()]+")
# One sound, several spellings: Zikhron / Zichron, Tzfat / Zfat, Ashqelon.
_SOUNDS = (
    ("ch", "h"),
    ("kh", "h"),
    ("tz", "z"),
    ("ts", "z"),
    ("ph", "f"),
    ("q", "k"),
    ("w", "v"),
)
_DOUBLED = re.compile(r"(.)\1+")
_FINAL_H = re.compile(r"([aeo])h\b")
_IYA = re.compile(r"iya\b")
_WORDS = {"kefar": "kfar", "bet": "beit", "beth": "beit", "kiriat": "kiryat"}

# Names people use that no spelling rule reaches.
_ALSO_CALLED = {
    "Akko": "עכו",
    "Akka": "עכו",
    "Tzfat": "צפת",
    "Tsefat": "צפת",
    "Sfat": "צפת",
    "Tveria": "טבריה",
    "Tverya": "טבריה",
    "Beersheba": "באר שבע",
    "Elat": "אילת",
    "Jaffa": "תל אביב-יפו",
    "Yafo": "תל אביב-יפו",
    "Herzelia": "הרצליה",
    "Zichron": "זכרון יעקב",
    "Rishon": "ראשון לציון",
    # Regions, as app/data/regions.py REGION_WORDS writes them.
    "Galilee": "הגליל",
    "Galil": "הגליל",
    "Golan": "הגולן",
    "Golan Heights": "הגולן",
    "Negev": "הנגב",
    "Center": "המרכז",
    "Centre": "המרכז",
    "Krayot": "הקריות",
    "Jezreel Valley": "עמק יזרעאל",
}
# «תא» is the display list's key for «ת"א»; as a prefix it reaches «תאשור».
_NOT_A_NAME = frozenset({"תא"})


def fold_english(value: str) -> str:
    """One comparison form for the ways an English name is spelled."""
    text = _SEPARATORS.sub(" ", _QUOTES.sub("", value.lower())).strip()
    text = text.removeprefix("the ")
    text = " ".join(_WORDS.get(word, word) for word in text.split())
    for written, sound in _SOUNDS:
        text = text.replace(written, sound)
    text = _DOUBLED.sub(r"\1", text)
    return _IYA.sub("ia", _FINAL_H.sub(r"\1", text))


@lru_cache(maxsize=1)
def _index() -> dict[str, tuple[str, ...]]:
    """Folded English name -> the stored Hebrew names it can mean."""
    places = json.loads(_FILE.read_text(encoding="utf-8"))["places"]
    index: dict[str, list[str]] = {}
    pairs = [(en, he) for he, en in places.items()] + list(_ALSO_CALLED.items())
    for english, hebrew in pairs:
        if hebrew in _NOT_A_NAME:
            continue
        name = canonical_city(hebrew) or hebrew
        names = index.setdefault(fold_english(english), [])
        if name not in names:
            names.append(name)
    return {key: tuple(names) for key, names in index.items()}


_PLACE_QUOTES = re.compile(r"""['"׳״’`)]""")
_KIRYAT = re.compile(r"(^| )(קרי)י(?=ת( |$))")


@lru_cache(maxsize=1)
def _shown() -> dict[str, str]:
    places: dict[str, str] = json.loads(_FILE.read_text(encoding="utf-8"))["places"]
    return places


def shown_in_english(place: str) -> str:
    """A town, or an address that ends with «, <town>» (address_line writes it
    so), with the town's English name as the English site shows it; unchanged
    when the town is not on the list. The street stays as it was written.
    A place whose own Hebrew name ends in «ב» and its town («דוכן בחיפה») is
    not followed by the town (address_line), which leaves a reader of English
    without it: the town is added after the name.
    REUSES: frontend/lib/city-label.js:26 — the keys are folded there the same
    way (foldPlace)."""
    street, comma, city = place.rpartition(", ")
    key = re.sub(r"[\s(\-־–—]+", " ", _PLACE_QUOTES.sub("", city)).strip()
    key = _KIRYAT.sub(r"\1\2", key)
    if key in _shown():
        return street + comma + _shown()[key]
    words = key.split(" ")
    for start in range(1, len(words)):  # the longest name first
        said = " ".join(words[start:])
        if said.startswith("ב") and said[1:] in _shown():
            return f"{place}, {_shown()[said[1:]]}"
    return place


def is_english(value: str | None) -> bool:
    text = value or ""
    return bool(_LATIN.search(text)) and not _HEBREW.search(text)


def places_named(value: str | None) -> tuple[str, ...]:
    """The Hebrew names of exactly this English name; () when unknown."""
    if not value or not is_english(value):
        return ()
    return _index().get(fold_english(value), ())


def places_starting(value: str | None, limit: int = 20) -> list[str]:
    """Hebrew names whose English name starts with `value`, the exact one
    first — what an autocomplete needs while the person is still typing."""
    if not value or not is_english(value):
        return []
    typed = fold_english(value)
    if len(typed) < MIN_PREFIX:
        return []
    out: list[str] = []
    for key in sorted(k for k in _index() if k.startswith(typed)):
        out.extend(name for name in _index()[key] if name not in out)
    return out[:limit]
