"""Shared slug utilities used across admin, producer_me, and import service."""

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

RESERVED_SLUGS: frozenset[str] = frozenset(
    {
        # App navigation routes
        "about",
        "monitoring",  # MEH-2976: Sentry tunnel route (frontend next.config.js)
        "map",
        "events",
        "neighbor",
        "search",
        "pricing",  # MEH-2109: /pricing 308s to /join/pricing (next.config.js)
        "categories",
        "category",
        # Auth routes
        "login",
        "register",
        "logout",
        "signup",
        "forgot-password",
        "reset-password",
        "auth",
        # MEH-2322: owner-claim link landing page (/claim/<token>).
        "claim",
        # MEH-3896: the short draft-preview (/v/<code>) and claim (/c/<code>)
        # links.
        "v",
        "c",
        # MEH-2974: owner-invite link landing page (/owner-invite/<token>).
        "owner-invite",
        # MEH-3526: order-staff invite landing page (/staff-invite/<token>).
        "staff-invite",
        # Owner MCP (refs MEH-2109): the AI-app consent page /oauth/authorize.
        "oauth",
        # Site routes that never reached this list (found 03/12 by
        # tests/test_reserved_slugs_cover_site_routes.py): /order, /draft-preview.
        "order",
        "draft-preview",
        # MEH-3393: page-freshness confirm page (/freshness/confirm).
        "freshness",
        # MEH-2109: the public MCP server docs page (/mcp).
        "mcp",
        # User/producer account routes
        "settings",
        "profile",
        "me",
        "dashboard",
        # Producer management
        "producer",
        "producers",
        # MEH-2461: public organizer pages live at /organizers/{slug}.
        "organizers",
        "stories",  # MEH-3994: /stories/{slug} (frontend lib/slug.js RESERVED)
        # MEH-2576: the frontend rewrites a deleted business's URL here.
        "business-gone",
        # MEH-3248: the confirmation page after an account deletion.
        "account-deleted",
        # Admin
        "admin",
        # Content/legal
        "privacy",
        "terms",
        "contact",
        # Features
        "favorites",
        "group-buys",
        "experiences",
        # Technical
        "api",
        # MEH-1324 audit — live routes claimable as slugs (directions B+C)
        "accessibility",
        "dev",
        "discover",
        "join",
        "messages",
        "newsletter",
        "p",
        "publish",
        "rate",
        "ref",
        "share",
        "upgrade",
        "verify-email",
        # MEH-3079: the weekly-summary unsubscribe page (/unsubscribe/weekly).
        "unsubscribe",
        # MEH-3336 (review): static routes the frontend already reserves
        # (lib/slug.js RESERVED) but this list did not. Latin slugs from an
        # Instagram handle made them reachable ("@home", "@rescue").
        "delivery-waitlist",
        "home",
        "recommend",
        "registration",
        "rescue",
        # MEH-3609: the signed-in lists. /my-orders (MEH-3525) was missing too.
        "my-orders",
        "my-group-buys",
    }
)


def slugify(text: str) -> str:
    """Generate a URL-safe slug. **The single owner** — `admin.py::_slugify` and
    `producer_import.py::_slugify` are now aliases of this function, not copies.

    MEH-2020 replaced the old "keep anything `\\w` matches" behaviour with an
    explicit script allowlist, because `\\w` is Unicode-aware in Python 3 and so
    the old class accepted **every** script silently: "мосты", "農場" and the
    Cyrillic homograph "аbоut" all passed through unchanged. Nobody chose that;
    it was the default behaviour of a character class. The ruling picked
    **Hebrew + Arabic + Latin + digits + hyphen** — Arabic because a
    Hebrew-language URL and an Arabic-language URL are the same argument for a
    local Israeli directory, and Cyrillic/CJK out because they are not local
    business languages and are where the homograph vector measured on 15/08
    lives.

    **Nothing here transliterates, and nothing ever did** (MEH-1813). No
    `unidecode`, no `any-ascii`, no PyICU, no character map — Hebrew is kept
    verbatim, "חוות הדגן" → "חוות-הדגן". One docstring claiming otherwise was the
    only thing in the repo that looked like transliteration existed, and MEH-1812
    costed an `/en` search option against it before anyone measured. Carried
    forward here because it is the kind of absence a reader cannot grep for.

    **This function STRIPS; it does not reject.** It is the *generator*, used to
    mint a slug from a business name, and a name carrying an emoji must not 422
    the whole registration. Rejection is a separate question asked of an
    explicitly *supplied* slug — see `rejected_characters`.

    **The `֐-׿` range is NOT redundant. Do not remove it.** 81 of the 112
    codepoints in `U+0590-U+05FF` are not `\\w` (ניקוד, maqaf `־`, geresh `׳`,
    gershayim `״`, …) and survive only because it is here; dropping it rewrites
    the public URL of any business whose name carries one. Written here as
    **literal characters** — the form that is easiest to delete by eye while
    "tidying". MEH-2021 · `tests/test_slugify_charclass_equivalence.py`.

    Accepts a non-string (an Excel cell from the import path) via `str(text)`.
    Normalises to NFC first, so a decomposed "é" and a precomposed one produce
    the same slug rather than two different public URLs.

    **Returns "" when nothing survives** — "!!!" → "". The empty string is not a
    slug and must not be stored: `_ensure_unique_slug` passes an empty base
    straight through, which is why the approval path coerces it with `or None`
    (MEH-1817) rather than writing "" into a column whose NULL is load-bearing
    for the `/producer/{uuid}` fallback.

    Output is capped at 100 characters.
    """
    if not text:
        return ""
    s = unicodedata.normalize("NFC", str(text)).strip().lower()
    s = re.sub(r"\s+", "-", s)
    # MEH-2020: explicit allowlist — Latin (incl. Latin-1/Extended letters),
    # digits, hyphen, the whole Hebrew block, Arabic + Arabic Supplement.
    # Everything else (Cyrillic, CJK, Greek, symbols, emoji) is dropped.
    s = re.sub(r"[^a-z0-9\u00C0-\u024F֐-׿\u0600-\u06FF\u0750-\u077F\-]", "", s)
    s = re.sub(r"-+", "-", s).strip("-")
    return s[:100]


def rejected_characters(text: str) -> list[str]:
    """The characters an explicitly-supplied slug carries that the allowlist bars.

    MEH-2020 — the ruling says disallowed scripts are **rejected, not filtered**,
    and that distinction only makes sense for a slug a human typed. `slugify`
    would silently turn "мосты" into "" and then mint something unrelated from
    the business name; the admin who typed it would never learn why. So the
    supplied-slug paths ask this first and 422 with the offending characters.

    Returns a sorted, de-duplicated list — empty means "every character is
    inside the allowlist". Whitespace is not a rejection: `slugify` legitimately
    turns it into a hyphen.
    """
    if not text:
        return []
    # Case is preserved deliberately: the list goes into a 422 the admin reads,
    # and naming a character they did not type ("ｍ" for a typed "Ｍ") is a small
    # lie in an error message whose whole job is to say what to remove.
    s = unicodedata.normalize("NFC", str(text)).strip()
    s = re.sub(r"\s+", "-", s)
    bad = re.findall(r"[^a-zA-Z0-9\u00C0-\u024F֐-׿\u0600-\u06FF\u0750-\u077F\-]", s)
    return sorted(set(bad))


def is_reserved(candidate: str) -> bool:
    """Reserved-slug check under NFKC + casefold, not raw string equality.

    MEH-2020, layer (b) of the homograph decision. `RESERVED_SLUGS` was a bare
    `in` against a frozenset of ASCII literals, so anything that merely *looked*
    like a reserved word slipped past — measured 15/08 with the Cyrillic
    "аbоut", and equally with the fullwidth "ａbout" (U+FF41), which NFKC folds
    to a plain "a".

    The charset allowlist above closes the Cyrillic half by refusing the script
    outright. This closes the compatibility half, which the allowlist cannot see:
    fullwidth Latin normalises *into* the allowlist, so it has to be folded
    before the comparison rather than after.

    No confusables library. Narrowing to three scripts does the bulk of the work
    and Hebrew, Arabic and Latin are not visually confusable with one another —
    a dependency would buy the remainder at a cost the ruling declined.
    """
    if not candidate:
        return False
    return unicodedata.normalize("NFKC", str(candidate)).casefold() in RESERVED_SLUGS


# ---------------------------------------------------------------------------
# MEH-3336 — Latin slugs. A producer URL is now short and ASCII
# ("sandra-perot"), because a Hebrew slug is percent-encoded when a link is
# shared (%D7%A1%D7%A0...) and most of our links travel through WhatsApp.
# `slugify` above is unchanged: it still owns the MEH-2020 allowlist that
# `tests/test_slugify_charclass_equivalence.py` pins, and the admin-update
# path still normalises a typed slug with it before the Latin check.
# ---------------------------------------------------------------------------

LATIN_SLUG_MAX = 40
_LATIN_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

# A transliteration SUGGESTION. Hebrew is written without vowels, so a
# letter-by-letter map turns "משק דביר כפר נטר" into "mshk-dbir-kpr-ntr"
# (03/12/2026, the approval dialog). Three layers, first match wins:
#   1. place names: the official English name of every Israeli locality
#      (data/place_names_en.json, CBS spelling via israel-geolocation),
#      matched as a whole phrase: "כפר נטר" → "kfar-netter";
#   2. common words in business names (_HE_WORDS): "משק" → "meshek";
#   3. letter rules, loosely after the Academy of the Hebrew Language's
#      simple romanisation: ח → h, a soft ב/כ/פ (not word-initial) → v/kh/f,
#      and an "e" where a word has no written vowel to read.
# The admin still confirms (or retypes) the result in the approval dialog.
_HE_LATIN: dict[str, str] = {
    "ב": "b", "ג": "g", "ד": "d", "ה": "h", "ו": "v", "ז": "z", "ח": "h",
    "ט": "t", "י": "y", "כ": "k", "ך": "kh", "ל": "l", "מ": "m", "ם": "m",
    "נ": "n", "ן": "n", "ס": "s", "פ": "p", "ף": "f", "צ": "tz", "ץ": "tz",
    "ק": "k", "ר": "r", "ש": "sh", "ת": "t", "א": "", "ע": "",
    # Placeholders for ג' / ז' / צ' (see _latin_slug_from_text).
    "װ": "j", "ױ": "zh", "ײ": "ch",
}  # fmt: skip
_HE_SOFT: dict[str, str] = {"ב": "v", "כ": "kh", "פ": "f"}
_HE_LETTER = re.compile(r"[א-תװ-ײ]")
_VOWELS = frozenset("aeiou")

# Words that recur in business names, spelled the way Israelis write them in
# Latin letters. A suggestion list, not a dictionary of Hebrew: add a word when
# the letter rules read it badly.
_HE_WORDS: dict[str, str] = {
    "משק": "meshek", "משקי": "meshek", "חוות": "havat", "חווה": "hava",
    "כפר": "kfar", "קיבוץ": "kibbutz", "מושב": "moshav", "בית": "beit",
    "גן": "gan", "גני": "ganei", "הר": "har", "עמק": "emek", "נחל": "nahal",
    "עין": "ein", "גבעת": "givat", "רמת": "ramat", "שדה": "sde",
    "נווה": "neve", "כרם": "kerem", "מטע": "mata", "של": "shel",
    "מאפיית": "maafiyat", "מאפייה": "maafiya", "מאפה": "maafe",
    "מאפים": "maafim", "מטבח": "mitbah", "מעדניית": "maadaniyat",
    "מעדנייה": "maadaniya", "לחם": "lehem", "דבש": "dvash", "דגן": "dagan",
    "גבינות": "gvinot", "גבינה": "gvina", "יקב": "yekev", "יין": "yayin",
    "שמן": "shemen", "זית": "zayit", "זיתים": "zeitim", "פרי": "pri",
    "פירות": "perot", "ירקות": "yerakot", "טבע": "teva", "אורגני": "organi",
    "אורגניים": "organiyim", "שוק": "shuk", "עוגות": "ugot",
    "עוגיות": "ugiyot", "שוקולד": "shokolad", "קפה": "kafe",
    "תבלינים": "tavlinim", "חלב": "halav", "עזים": "izim", "ביצים": "beitzim",
    "דגים": "dagim", "משפחת": "mishpahat", "אחים": "ahim", "טבעוני": "tivoni",
    "בריא": "bari", "חומוס": "hummus", "מכוורת": "mikhveret",
}  # fmt: skip

_PLACES_FILE = Path(__file__).resolve().parent / "data" / "place_names_en.json"


@lru_cache(maxsize=1)
def _place_slugs() -> dict[tuple[str, ...], str]:
    """Hebrew place name (as a word tuple) → Latin slug. Read once."""
    try:
        raw = json.loads(_PLACES_FILE.read_text(encoding="utf-8"))["places"]
    except (OSError, ValueError, KeyError):
        return {}
    return {tuple(he.split()): en for he, en in raw.items()}


def _phonemes(word: str) -> list[str]:
    out: list[str] = []
    n = len(word)
    for i, ch in enumerate(word):
        prev_he = i > 0 and bool(_HE_LETTER.match(word[i - 1]))
        next_he = i + 1 < n and bool(_HE_LETTER.match(word[i + 1]))
        if not _HE_LETTER.match(ch):
            out.append(ch)  # a digit
        elif ch in "אע":
            out.append("" if prev_he else "a")
        elif ch == "ה" and prev_he and not next_he:
            out.append("a")
        elif ch == "ו" and (word[i - 1 : i] == "ו" or word[i + 1 : i + 2] == "ו"):
            # "וו" is a consonant v, written once.
            if word[i - 1 : i] != "ו":
                out.append("v")
        elif ch == "ו" and prev_he and next_he:
            out.append("o")
        elif ch == "י" and prev_he and next_he:
            out.append("i")
        elif ch in _HE_SOFT and i > 0:
            out.append(_HE_SOFT[ch])
        else:
            out.append(_HE_LATIN[ch])
    return [p for p in out if p]


def _with_vowels(ph: list[str]) -> str:
    """Add the "e" Hebrew leaves unwritten: between the consonants of a word
    with no written vowel (משק → meshek), after an opening cluster of three
    (סנדרה → sendra), and inside a closing pair (יובל → yovel)."""
    is_v = [p[0] in _VOWELS for p in ph]
    if len(ph) < 2:
        return "".join(ph)
    if not any(is_v):
        return "e".join(ph)
    out = list(ph)
    first_v = is_v.index(True)
    if first_v >= 3:
        out[0] = out[0] + "e"
    if not is_v[-1] and not is_v[-2] and len(ph) >= 3:
        out[-2] = out[-2] + "e"
    return "".join(out)


def _transliterate_word(word: str) -> str:
    if not _HE_LETTER.search(word):
        return word
    if word in _HE_WORDS:
        return _HE_WORDS[word]
    # The article ה: "הדגן" → "hadagan", "התומים" → "hatomim".
    if word[0] == "ה" and len(word) >= 4:
        rest = word[1:]
        return "ha" + (_HE_WORDS.get(rest) or _with_vowels(_phonemes(rest)))
    return _with_vowels(_phonemes(word))


def _latin_slug_from_text(text: str) -> str:
    s = unicodedata.normalize("NFKD", str(text or "")).lower()
    # Drop niqqud / combining marks and Latin accents (é → e).
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    # A geresh after ג / ז / צ marks a borrowed sound (ג'ינג'ר → jinjer). The
    # pair becomes one placeholder letter so the vowel rules see one consonant.
    s = re.sub(r"ג['׳]", "װ", s)
    s = re.sub(r"ז['׳]", "ױ", s)
    s = re.sub(r"[צץ]['׳]", "ײ", s)
    s = re.sub(r"[\"'׳״]", "", s)
    s = re.sub(r"[\s_\-־]+", " ", s)
    words = s.split()
    places = _place_slugs()
    parts: list[str] = []
    i = 0
    while i < len(words):
        for size in (4, 3, 2, 1):
            phrase = tuple(words[i : i + size])
            # A one-word place never shadows the word list (נווה → neve).
            if size == 1 and phrase[0] in _HE_WORDS:
                continue
            if len(phrase) == size and phrase in places:
                parts.append(places[phrase])
                i += size
                break
        else:
            parts.append(re.sub(r"[^a-z0-9]", "", _transliterate_word(words[i])))
            i += 1
    return re.sub(r"-+", "-", "-".join(parts)).strip("-")


def cap_slug(slug: str, limit: int = LATIN_SLUG_MAX) -> str:
    """Cut at the last hyphen that fits, so a slug never ends mid-word."""
    if len(slug) <= limit:
        return slug
    cut = slug[:limit]
    if "-" in cut and slug[limit] != "-":
        cut = cut.rsplit("-", 1)[0]
    return cut.strip("-")


def handle_from_instagram(instagram: str | None) -> str:
    """'@Sandra.Perot', 'instagram.com/sandra_perot/' → 'sandra-perot'."""
    if not instagram:
        return ""
    s = str(instagram).strip()
    s = re.sub(r"^https?://", "", s, flags=re.I)
    s = re.sub(r"^(www\.)?instagram\.com/", "", s, flags=re.I)
    s = s.split("?")[0].strip("/").lstrip("@")
    # MEH-3336 (review): only a real handle counts. A post URL ("p/Cx…"), a
    # different host (m.instagram.com, linktr.ee) or anything else falls back
    # to the business name instead of minting a nonsense public slug.
    if not re.fullmatch(r"[A-Za-z0-9._]{1,30}", s):
        return ""
    s = re.sub(r"[._]+", "-", s)
    return cap_slug(_latin_slug_from_text(s))


def latin_slug(name: str | None, *, instagram: str | None = None) -> str:
    """MEH-3336 — the suggested Latin slug for a business.

    The Instagram handle wins when there is one (it is the name the business
    already chose in Latin letters); otherwise the name is transliterated.
    Returns "" when nothing Latin survives, and the caller stores NULL then
    (MEH-1817's `or None`), never "".
    """
    return handle_from_instagram(instagram) or cap_slug(
        _latin_slug_from_text(name or "")
    )


def latin_city_suffix(city: str | None) -> str:
    """The collision suffix: the business's town, transliterated."""
    return cap_slug(_latin_slug_from_text(city or ""), 20)


def is_latin_slug(candidate: str | None) -> bool:
    """a-z, 0-9 and single inner hyphens, at most LATIN_SLUG_MAX characters."""
    return bool(
        candidate
        and len(candidate) <= LATIN_SLUG_MAX
        and _LATIN_SLUG_RE.match(candidate)
    )
