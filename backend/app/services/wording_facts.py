# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   wording_facts
Purpose:  Does a rewording still say the same facts? (MEH-4467). The same
          numbers are not enough: «חלה ב-20, איסוף ב-18:00» and «חלה ב-18,
          איסוף ב-20:00» hold the same two, and «אין משלוחים» is one word away
          from «יש משלוחים».
Touches:  Nothing. Text in, yes or no out.
Does NOT: understand Hebrew. It compares what stands beside each number, day
          and «לא». In doubt it says no, and the owner's draft stays as it was.
          A swap between words it does not know is hers to catch.
Related:  services/writing_helper.py (the only caller).
History:  MEH-4467 (creation, after a review of PR 8644)
"""

from __future__ import annotations

import re
from collections.abc import Callable

from app.market import MARKET

NEAR = 3
_PREFIXES = set("ובלהמשכ")
_BREAK = "|"  # a clause ends here
_SIGN = MARKET.currency_symbol
_TOKEN = re.compile(
    r"\d+(?:[:.]\d+)*|[א-ת]+(?:[\"״'׳][א-ת]+)*|%|[.,;:!?\n()]|" + re.escape(_SIGN)
)
_ENDINGS = re.compile(r"(?:ימ|יות|ות|ה|ת)$")
_FINALS = str.maketrans("ךםןףץ", "כמנפצ")

_UNITS = {
    "price": {_SIGN, "שח", "שקל", "שקלימ"},
    "percent": {"%", "אחוז", "אחוזימ"},
    "weight": {"קג", "קילו", "גרמ", "גר", "ליטר", "מל"},
    "distance": {"קמ", "קילומטר"},
    "time": {"דקות", "דקה", "שעות", "ימימ", "שבועות", "חודשימ"},
    "people": {"איש", "אנשימ", "משתתפימ", "סועדימ", "מנות", "יחידות"},
}
_UP_TO = {"עד", "לפני", "מקסימומ", "מתחת"}
_FROM = {"מעל", "מינימומ", "החל", "לפחות", "אחרי"}
_NOT = {
    "לא", "אינ", "בלי", "ללא", "אי", "אינו", "אינה", "אינמ", "איננ", "איננו",
}  # fmt: skip
_ONLY = {"רק", "בלבד", "חוצ", "למעט", "מלבד", "אלא"}
_SHUT = ("סגור", "אזל", "נגמר", "אסור")
_TURNS = {"יש", "אבל", "אכ", "כנ"} | _ONLY
# Too common to say what a number is about.
_SMALL = {
    "של", "את", "על", "עמ", "או", "גמ", "זה", "כל", "הוא", "היא", "אנחנו",
    "אתמ", "לכמ", "אצלנו", "שלנו", "אפשר", "יש", "יומ", "ביומ", "וביומ",
}  # fmt: skip
_NO_SUBJECT = _SMALL | _NOT | set().union(*_UNITS.values())


def _word(token: str) -> str:
    return re.sub(r"[\"״'׳]", "", token).translate(_FINALS)


def _stem(word: str) -> str:
    """«והחלות» and «חלה» meet at «חל»; rough, the same on both sides."""
    while len(word) > 3 and word[0] in "ובלה":
        word = word[1:]
    return _ENDINGS.sub("", word) if len(word) > 2 else word


def _tokens(text: str) -> list[str]:
    """Words and numbers in order; a prefix alone («ב-20») is no word."""
    found = (_BREAK if t in ".,;:!?\n()" else _word(t) for t in _TOKEN.findall(text))
    return [t for t in found if t not in _PREFIXES]


def _is_subject(word: str) -> bool:
    known = set().union(*_UNITS.values())
    return word[0] in "אבגדהוזחטיכלמנסעפצקרשת" and word not in (known | _SMALL | _NOT)


def _groups(tokens: list[str], values: dict[int, str]) -> list[tuple[int, int]]:
    """Values that stand together («9 עד 14», «שלישי ושישי») are one."""
    out: list[tuple[int, int]] = []
    for at in sorted(values):
        between = tokens[out[-1][1] + 1 : at] if out else []
        if out and all(t in {"עד", "יומ", "ביומ", "וביומ"} for t in between):
            out[-1] = (out[-1][0], at)
        else:
            out.append((at, at))
    return out


def _nearest(tokens: list[str], values: dict[int, str]) -> dict[str, set[str]]:
    """For each word beside a value: the value, or values, nearest to it."""
    groups = _groups(tokens, values)
    out: dict[str, set[str]] = {}
    for at, token in enumerate(tokens):
        if at in values or not _is_subject(token):
            continue
        far = {
            g: abs(g[0] - at) if at < g[0] else abs(at - g[1])
            for g in groups
            if _BREAK not in tokens[min(at, g[1]) : max(at, g[0])]
        }
        best = min(far.values(), default=NEAR + 1)
        if best > NEAR:
            continue
        near = [g for g, d in far.items() if d == best]
        out.setdefault(_stem(token), set()).update(
            values[i] for lo, hi in near for i in range(lo, hi + 1) if i in values
        )
    return out


def _numbers_at(tokens: list[str]) -> dict[int, str]:
    return {i: t.lstrip("0") or "0" for i, t in enumerate(tokens) if t[0].isdigit()}


def _counts_what(tokens: list[str], clocks: set[str]) -> dict[str, set[str]]:
    """What each number counts, where the text says so."""
    out: dict[str, set[str]] = {}
    for at, value in _numbers_at(tokens).items():
        after = tokens[at + 1] if at + 1 < len(tokens) else ""
        kinds = {name for name, words in _UNITS.items() if after in words}
        before = set(tokens[max(0, at - 1) : at])
        if before & {"מחיר", "המחיר", "במחיר"}:
            kinds.add("price")
        if not kinds and (
            value in clocks or ":" in value or before & {"שעה", "בשעה", "משעה"}
        ):
            kinds.add("clock")
        out.setdefault(value, set()).update(kinds or {""})
    return out


def _sides(tokens: list[str]) -> dict[str, set[str]]:
    """«עד 150» or «מעל 150»."""
    out: dict[str, set[str]] = {}
    for at, value in _numbers_at(tokens).items():
        before = set(tokens[max(0, at - 2) : at])
        for name, words in (("to", _UP_TO), ("from", _FROM)):
            if before & words:
                out.setdefault(value, set()).add(name)
    return out


def _clocks(text: str) -> set[str]:
    return {h.lstrip("0") or "0" for h in re.findall(r"(?<!\d)(\d{1,2}):\d\d", text)}


def _numbers_moved(
    hers: list[str], said: list[str], clocks: tuple[set[str], set[str]]
) -> bool:
    was, now = _counts_what(hers, clocks[0]), _counts_what(said, clocks[1])
    near_was = _nearest(hers, _numbers_at(hers))
    near_now = _nearest(said, _numbers_at(said))
    side_was, side_now = _sides(hers), _sides(said)
    shared = near_was.keys() & near_now.keys()
    if any(not near_was[w] & near_now[w] for w in shared):
        return True
    for value, kinds in now.items():
        before = was.get(value, {""})
        if "" not in before and "" not in kinds and before != kinds:
            return True
        left, right = side_was.get(value, set()), side_now.get(value, set())
        if left and right and not left & right:
            return True
        if len(was) < 2 or value not in was:
            continue
        # Two numbers or more: something has to show this one did not move.
        tied = any(value in near_was[w] & near_now[w] for w in shared)
        if not (tied or (before & kinds) - {""} or left & right):
            return True
    return False


def _days_moved(
    hers: list[str], said: list[str], day_of: Callable[[str], str | None]
) -> bool:
    def near(tokens: list[str]) -> dict[str, set[str]]:
        named = {i: d for i, t in enumerate(tokens) if (d := day_of(t))}
        return _nearest(tokens, named)

    was, now = near(hers), near(said)
    return any(not was[w] & now[w] for w in was.keys() & now.keys())


def _denied(tokens: list[str]) -> tuple[int, int, list[set[str]]]:
    """How many times it says no (without and with an opening «לא,»), and what
    each no is about."""
    about: list[set[str]] = []
    opening = tokens[:1] == ["לא"] and tokens[1:2] in ([], [_BREAK])
    for at, token in enumerate(tokens):
        if token.removeprefix("ו") not in _NOT or (opening and at == 0):
            continue
        after: list[str] = []
        for t in tokens[at + 1 :]:
            if t in _TURNS or t == _BREAK or len(after) == NEAR:
                break
            if _is_subject(t):
                after.append(t)
        before = [
            t for t in tokens[max(0, at - 2) : at] if t != _BREAK and _is_subject(t)
        ]
        about.append({_stem(t) for t in after or before})
    return len(about), len(about) + opening, about


def _limits_turned(hers: list[str], said: list[str]) -> bool:
    low, high, was = _denied(hers)
    low_now, high_now, now = _denied(said)
    if max(low, low_now) > min(high, high_now) or bool(high) != bool(high_now):
        return True
    if hers[:1] == ["לא"] and said[:1] == ["כנ"]:
        return True
    left = list(now)
    for words in was if low == low_now else []:
        match = next((n for n in left if not words or not n or words & n), None)
        if match is None:
            return True
        left.remove(match)
    if bool(_ONLY & set(hers)) != bool(_ONLY & set(said)):
        return True
    return any(
        any(shut in t for t in hers) != any(shut in t for t in said) for shut in _SHUT
    )


def same_facts(
    source: str,
    answer: str,
    normal: Callable[[str], str],
    day_of: Callable[[str], str | None],
) -> bool:
    """`normal` writes numbers one way; `day_of` names a word's weekday."""
    hers, said = _tokens(normal(source)), _tokens(normal(answer))
    return not (
        _numbers_moved(hers, said, (_clocks(source), _clocks(answer)))
        or _days_moved(hers, said, day_of)
        or _limits_turned(hers, said)
    )
