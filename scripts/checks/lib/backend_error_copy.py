"""
Module:   backend_error_copy
Purpose:  Hold MEH-1943 with a machine check: copy a person reads in an API
          error lives in frontend/messages/*.json under `error.api.<code>`, the
          backend sends `api_error_detail(code, message, **params)`, and the
          raw Hebrew sentences still written in backend/app only go down.
Touches:  nothing — reads backend/app/**/*.py and frontend/messages/{he,en}.json.
Does NOT: check that a raw `detail=` in routers is Hebrew — that is R1 in
          scripts/checks/lib/prose_rules.py. E5 finds a quoted label that is
          nowhere on the site; it cannot tell that a label exists on another
          screen than the one the error appears on.
Related:  backend/app/api_errors.py (the helper), frontend/lib/errors.js
          `defaultCodeResolver` (the reader), scripts/checks/
          backend-error-copy-baseline.txt (the ratchet).
History:  MEH-1943 (creation; 16/12 E2 checks arguments, not equality;
          22/12 E4 validators, E5 quoted labels).

THE RULES
  E1 no-leak — a raw Hebrew detail (a str literal, an f-string, or a module
     constant of either, given to HTTPException) may not
       (a) quote a UI label («…», “…”, "…", '…') — the label lives in he.json,
           so the sentence that names it goes there too: api_error_detail;
       (b) carry an English word that is not a brand or a file format;
       (c) interpolate a collection, an exception or a str() of one
           ({', '.join(X)}, {sorted(X)}, {exc}).
     Escape hatch: `guard-ok: <reason>` on the line or ±1.
  E2 code-home — every api_error_detail("code", "message", **params) names a
     literal snake_case code with an `error.api.<code>` key in he.json and
     en.json; every argument those two templates read (next-intl ICU, plurals
     included) is a keyword the call passes; every `{name}` in the fallback
     `message` is one too (Python `str.format` fills it). The fallback does
     NOT have to equal he.json — the site renders he.json from the code
     (components/ApiErrorCopyBridge.jsx), so the text has one home (16/12;
     before, E2 demanded word-for-word equality, which made two homes and
     broke on the first plural). Every `error.api.*` key is emitted by some
     call.
  E3 ratchet — per file, the count of raw Hebrew details may not rise above
     backend-error-copy-baseline.txt; a file not listed may carry none. When a
     count falls, its line is lowered in the same PR (a stale line fails, MEH-4467).
  E4 validator-leak — a Hebrew `ValueError("…")` (a Pydantic validator's
     sentence, which the site prints as is) follows E1 (b) and (c): no internal
     word, no list of enum keys. Use validation_messages.not_in_list /
     invalid_value, which put those in `ctx`. Quoting a label is allowed there,
     because E5 checks it.
  E5 live-label — a «label» quoted by an error (he/en.json LABEL_TABLES, a
     Hebrew ValueError, a fallback `message`, a `*_MESSAGE` / `*_DETAIL` /
     `*_ERROR` constant) is the text of some he.json /
     en.json key outside those tables. A renamed label turns this red instead
     of leaving the error pointing at a button that is gone. Labels of other
     products (Google Sheets, Excel) are in EXTERNAL_LABELS.

USAGE
  python3 scripts/checks/lib/backend_error_copy.py              # check the repo
  python3 scripts/checks/lib/backend_error_copy.py --self-test
  python3 scripts/checks/lib/backend_error_copy.py --write-baseline
"""
from __future__ import annotations

import ast
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BACKEND = "backend/app"
BASELINE = Path("scripts/checks/backend-error-copy-baseline.txt")
HE_JSON = Path("frontend/messages/he.json")
EN_JSON = Path("frontend/messages/en.json")
HELPER = "api_error_detail"

HEBREW = re.compile("[֐-׿]")
QUOTED = re.compile(
    r"«[^»]+»|“[^”]+”"
    r'|(?<![֐-׿])"[^"]{2,}"(?![֐-׿])'
    r"|(?:^|(?<=[\sלבכהושמ]))'[֐-׿][^']*'(?=$|[\s.,:;—)])"
)
ASCII_WORD = re.compile(r"[A-Za-z][A-Za-z_]+")
# Brands and formats a person knows by their English name.
ALLOWED_WORDS = {
    "Google", "Apple", "WhatsApp", "Meta", "Instagram", "Facebook", "Waze",
    "JPG", "JPEG", "PNG", "WebP", "GIF", "HEIC", "PDF", "CSV", "MB", "KB",
    "Excel", "URL", "SMS", "PayBox", "Bit", "Cloudinary",
}
# E4: a validator's example of what to type.
VALIDATOR_WORDS = ALLOWED_WORDS | {"https", "http", "Place", "place_id"}
LINK = re.compile(r"https?://[A-Za-z0-9./]*")
# E5: the tables that hold error copy, and labels that are not ours.
LABEL_TABLES = (("error", "api"), ("dashboard", "producer", "delivery", "errors"))
EXTERNAL_LABELS = {
    # Google Sheets, Excel and the header row of the owner's own file
    "שיתוף", "כל מי שיש לו את הקישור", "שמירה בשם", "CSV UTF-8",
    "שם", "מחיר", "יחידה", "במלאי", "תיאור", "מק״ט",
    "Anyone with the link", "Save As", "name", "price", "unit", "in stock", "sku",
}
LABEL = re.compile(r"«([^»{}]+)»")
TEMPLATE_FIELD = re.compile(r"\{\w+\}")  # str.format fills it
CONSTANT_NAME = re.compile(r"^[A-Z][A-Z0-9_]*_(MESSAGE|DETAIL|ERROR)$")
PLACEHOLDER = re.compile(r"\{(\w+)\}")
ICU_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*|[0-9]+")
ICU_BRANCHING = {"plural", "select", "selectordinal"}
ICU_FORMAT_TYPES = {"number", "date", "time"} | ICU_BRANCHING
PY_FIELD = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def icu_args(text: str) -> set[str]:
    """The argument names a next-intl (ICU MessageFormat) template reads.

    Checks argument references and the supported ICU structure; this is not
    a complete next-intl grammar validator. An apostrophe
    quotes only before a brace (ICU's optional-apostrophe mode), so a Hebrew
    geresh (צ'יפס) is plain text.
    """
    names: set[str] = set()

    def ws(i: int) -> int:
        while i < len(text) and text[i].isspace():
            i += 1
        return i

    def message(i: int, nested: bool) -> int:
        while i < len(text):
            c = text[i]
            if c == "'" and i + 1 < len(text) and text[i + 1] == "'":
                i += 2
            elif c == "'" and i + 1 < len(text) and text[i + 1] in "{}#":
                end = text.find("'", i + 1)
                i = len(text) if end < 0 else end + 1
            elif c == "{":
                i = argument(i + 1)
            elif c == "}":
                if not nested:
                    raise ValueError(f"unmatched '}}' at {i}")
                return i
            else:
                i += 1
        if nested:
            raise ValueError("unclosed '{'")
        return i

    def argument(i: int) -> int:
        i = ws(i)
        m = ICU_NAME.match(text, i)
        if not m:
            raise ValueError(f"argument without a name at {i}")
        names.add(m.group(0))
        i = ws(m.end())
        if i < len(text) and text[i] == "}":
            return i + 1
        if i >= len(text) or text[i] != ",":
            raise ValueError(f"expected ',' or '}}' after {m.group(0)!r}")
        i = ws(i + 1)
        t = ICU_NAME.match(text, i)
        if not t:
            raise ValueError(f"argument {m.group(0)!r} without a type")
        kind = t.group(0)
        if kind not in ICU_FORMAT_TYPES:
            raise ValueError(f"unknown argument type {kind!r}")
        i = ws(t.end())
        if i < len(text) and text[i] == "}":
            if kind in ICU_BRANCHING:
                raise ValueError(f"{kind} without cases")
            return i + 1
        if i >= len(text) or text[i] != ",":
            raise ValueError(f"expected ',' after type {t.group(0)!r}")
        i += 1
        if t.group(0) not in ICU_BRANCHING:  # {n, number, ::currency/ILS}
            end = text.find("}", i)
            if end < 0:
                raise ValueError("unclosed '{'")
            return end + 1
        selectors: set[str] = set()
        seen_offset = False
        while True:
            i = ws(i)
            if i >= len(text):
                raise ValueError("unclosed plural/select")
            if text[i] == "}":
                if "other" not in selectors:
                    raise ValueError(f"{kind} requires an other case")
                return i + 1
            start = i
            while i < len(text) and not text[i].isspace() and text[i] != "{":
                i += 1
            if i == start:
                raise ValueError(f"case selector missing at {i}")
            selector = text[start:i]
            if re.fullmatch(r"offset:\d+", selector):
                if selectors or seen_offset or kind == "select":
                    raise ValueError("offset must occur once before plural cases")
                seen_offset = True
                continue
            if selector in selectors:
                raise ValueError(f"duplicate case selector {selector!r}")
            if kind != "select" and not re.fullmatch(r"(?:zero|one|two|few|many|other|=-?\d+(?:\.\d+)?)", selector):
                raise ValueError(f"invalid plural selector {selector!r}")
            selectors.add(selector)
            i = ws(i)
            if i >= len(text) or text[i] != "{":
                raise ValueError(f"case {text[start:i]!r} without a message")
            i = message(i + 1, nested=True) + 1

    message(0, nested=False)
    return names


def format_fields(text: str) -> set[str]:
    """The field names Python `str.format` fills in `text` (ValueError if it cannot)."""
    import string
    out = set()
    for _, field, spec, conversion in string.Formatter().parse(text):
        if field is not None:
            if not PY_FIELD.fullmatch(field) or spec or conversion is not None:
                raise ValueError(f"field {{{field}}} is not a plain name")
            out.add(field)
    return out
LEAKY_CALLS = {"join", "sorted", "list", "str", "repr", "set", "tuple"}
LEAKY_NAMES = {"exc", "e", "err", "error"}


def _suppressed(source: str, line: int) -> bool:
    lines = source.splitlines()
    return any("guard-ok:" in chunk for chunk in lines[max(0, line - 2): line + 1])


def _text(node: ast.AST) -> str | None:
    """The constant text of a str literal, f-string or `+` of them."""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        left, right = _text(node.left), _text(node.right)
        return None if left is None or right is None else left + right
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod):
        return _text(node.left)  # "…%s" % x
    if (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == "format"
    ):
        return _text(node.func.value)  # "…{}".format(x)
    if isinstance(node, ast.JoinedStr):
        return "".join(
            v.value for v in node.values
            if isinstance(v, ast.Constant) and isinstance(v.value, str)
        )
    return None


def _leaky_interpolation(node: ast.AST) -> str | None:
    for sub in ast.walk(node):
        if not isinstance(sub, ast.FormattedValue):
            continue
        for inner in ast.walk(sub.value):
            if isinstance(inner, ast.Call):
                name = getattr(inner.func, "id", getattr(inner.func, "attr", ""))
                if name in LEAKY_CALLS:
                    return f"{{{name}(…)}}"
            if isinstance(inner, ast.Name) and inner.id in LEAKY_NAMES:
                return f"{{{inner.id}}}"
    return None


def _module_constants(tree: ast.Module) -> dict[str, ast.AST]:
    """Names assigned a value anywhere in the file (module constants and
    function locals alike); the first assignment wins."""
    out: dict[str, ast.AST] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target = node.targets[0]
            if isinstance(target, ast.Name):
                out.setdefault(target.id, node.value)
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value:
            out.setdefault(node.target.id, node.value)
    return out


def _detail_of(call: ast.Call) -> ast.AST | None:
    detail = next((k.value for k in call.keywords if k.arg == "detail"), None)
    if detail is None and len(call.args) >= 2:
        detail = call.args[1]
    return detail


def constants_imported(
    source: str, of_module: dict[str, dict[str, ast.AST]]
) -> dict[str, ast.AST]:
    """The constants `source` takes from other modules, by what it writes:
    `NAME` after `from app.x import NAME`, `x.NAME` after `from app import x`.
    `of_module`: module path -> its constants."""
    out: dict[str, ast.AST] = {}
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.ImportFrom):
            continue
        for alias in node.names:
            used = alias.asname or alias.name
            if alias.name in of_module.get(node.module or "", {}):
                out[used] = of_module[node.module][alias.name]
            for name, value in of_module.get(f"{node.module}.{alias.name}", {}).items():
                out[f"{used}.{name}"] = value
    return out


def scan(source: str, imported: dict[str, ast.AST] | None = None) -> tuple[list[tuple[int, ast.AST, str]], list[tuple[int, str, str, frozenset[str] | None]]]:
    """(raw Hebrew details as (line, node, text), helper calls as
    (line, code, message, keyword names — None when a **splat hides them))."""
    tree = ast.parse(source)
    consts = {**(imported or {}), **_module_constants(tree)}
    raw: list[tuple[int, ast.AST, str]] = []
    coded: list[tuple[int, str, str, frozenset[str] | None]] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        name = getattr(node.func, "id", getattr(node.func, "attr", ""))
        if name == HELPER:
            code = _text(node.args[0]) if node.args else None
            msg = _text(node.args[1]) if len(node.args) > 1 else None
            kw: frozenset[str] | None = frozenset(k.arg for k in node.keywords if k.arg)
            if any(k.arg is None for k in node.keywords):
                kw = None
            coded.append((node.lineno, code or "", msg or "", kw))
            continue
        if name != "HTTPException":
            continue
        detail = _detail_of(node)
        if detail is None:
            continue
        line = node.lineno
        if isinstance(detail, (ast.Name, ast.Attribute)):
            # a module constant, here or in another module: read its text
            detail = consts.get(ast.unparse(detail), detail)
        text = _text(detail)
        if text is not None and HEBREW.search(text):
            raw.append((line, detail, text))
    return raw, coded


def leaks(text: str, node: ast.AST) -> list[str]:
    found = []
    quoted = QUOTED.search(text)
    if quoted:
        found.append(f"quotes a UI label {quoted.group(0)} — move it to he.json error.api.<code> via api_error_detail")
    words = [w for w in ASCII_WORD.findall(text) if w not in ALLOWED_WORDS]
    if words:
        found.append(f"English/internal word {words[0]!r} in a Hebrew sentence")
    leak = _leaky_interpolation(node)
    if leak:
        found.append(f"interpolates {leak} — an internal value at a person; put it in params")
    return found


def error_constants(source: str) -> dict[str, ast.AST]:
    """Module-level `*_MESSAGE` / `*_DETAIL` / `*_ERROR` constants with Hebrew in
    them: error copy a second module imports, which no call in this file shows."""
    return {
        name: node
        for name, node in _module_constants(ast.parse(source)).items()
        if CONSTANT_NAME.search(name) and any(HEBREW.search(t) for t in _strings_in(node))
    }


def _strings_in(node: ast.AST) -> list[str]:
    return [
        n.value for n in ast.walk(node)
        if isinstance(n, ast.Constant) and isinstance(n.value, str)
    ]


def validator_sentences(
    source: str, imported: dict[str, ast.AST] | None = None
) -> list[tuple[int, ast.AST, str]]:
    """Every Hebrew `ValueError(...)` as (line, node, text). `imported` holds
    the error constants of the other modules, by name."""
    tree = ast.parse(source)
    consts = {**(imported or {}), **_module_constants(tree)}
    out = []
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and node.args
                and getattr(node.func, "id", "") == "ValueError"):
            continue
        arg = node.args[0]
        if (isinstance(arg, ast.Call) and isinstance(arg.func, ast.Attribute)
                and arg.func.attr == "format"):
            arg = arg.func.value  # MSG.format(...): read MSG
        if isinstance(arg, ast.Name) and arg.id in consts:
            arg = consts[arg.id]
        text = _text(arg)
        # `"…: " + ", ".join(X)`: _text gives up on the call, the leak is there
        if text is None:
            text = " ".join(
                c.value for c in ast.walk(arg)
                if isinstance(c, ast.Constant) and isinstance(c.value, str)
            )
        if HEBREW.search(text):
            out.append((node.lineno, arg, text))
    return out


def validator_leaks(text: str, node: ast.AST) -> list[str]:
    """E4: E1 (b) and (c) for a validator's sentence."""
    found = []
    words = [w for w in ASCII_WORD.findall(TEMPLATE_FIELD.sub("", LINK.sub("", text)))
             if w not in VALIDATOR_WORDS]
    if words:
        found.append(f"English/internal word {words[0]!r} in a validator's sentence")
    joined = any(
        isinstance(n, ast.Call) and getattr(n.func, "attr", "") == "join"
        for n in ast.walk(node)
    )
    leak = _leaky_interpolation(node) or ("{join(…)}" if joined else None)
    if leak:
        found.append(f"interpolates {leak} — use validation_messages.not_in_list / invalid_value")
    return found


def _walk_strings(node: object, path: tuple[str, ...] = ()):
    if isinstance(node, dict):
        for key, value in node.items():
            yield from _walk_strings(value, (*path, key))
    elif isinstance(node, str):
        yield path, node


def dead_labels(messages: dict) -> tuple[list[tuple[str, str]], set[str]]:
    """((key, label) quoted in LABEL_TABLES but on no screen, live labels)."""
    strings = list(_walk_strings(messages))
    def in_table(path: tuple[str, ...]) -> bool:
        return any(path[: len(t)] == t for t in LABEL_TABLES)
    live = {text.strip() for path, text in strings if not in_table(path)} | EXTERNAL_LABELS
    dead = [
        (".".join(path), label)
        for path, text in strings if in_table(path)
        for label in LABEL.findall(text) if label not in live
    ]
    return dead, live


def load_baseline(text: str) -> dict[str, int]:
    out = {}
    for raw in text.splitlines():
        if not raw.strip() or raw.startswith("#"):
            continue
        count, path = raw.split(None, 1)
        out[path.strip()] = int(count)
    return out


def check(root: Path) -> tuple[list[str], list[str], dict[str, int]]:
    """(failures, notices, per-file raw counts)."""
    fails: list[str] = []
    notes: list[str] = []
    counts: dict[str, int] = {}
    emitted: dict[str, str] = {}
    he_all = json.loads((root / HE_JSON).read_text())
    en_all = json.loads((root / EN_JSON).read_text())
    he_api = he_all["error"].get("api", {})
    en_api = en_all["error"].get("api", {})
    gone = "is the text of no key on the site — the label was renamed, or name it as the screen does"
    he_dead, he_live = dead_labels(he_all)
    for name, dead in ((HE_JSON, he_dead), (EN_JSON, dead_labels(en_all)[0])):
        fails.extend(f"{name}:1: E5 {key} quotes «{label}», which {gone}" for key, label in dead)
    paths = sorted((root / BACKEND).rglob("*.py"))
    imported: dict[str, ast.AST] = {}
    for path in paths:
        rel = path.relative_to(root).as_posix()
        for name, node in error_constants(path.read_text()).items():
            imported.setdefault(name, node)
            fails.extend(f"{rel}:{node.lineno}: E5 {name} quotes «{label}», which {gone}"
                         for text in _strings_in(node)
                         for label in LABEL.findall(text) if label not in he_live)
    of_module = {
        path.relative_to(root / "backend").with_suffix("").as_posix().replace("/", "."): _module_constants(ast.parse(path.read_text()))
        for path in paths
    }
    for path in paths:
        rel = path.relative_to(root).as_posix()
        source = path.read_text()
        raw, coded = scan(source, constants_imported(source, of_module))
        if raw:
            counts[rel] = len(raw)
        for line, node, text in raw:
            if _suppressed(source, line) or _suppressed(source, getattr(node, "lineno", line)):
                continue
            for why in leaks(text, node):
                fails.append(f"{rel}:{line}: E1 {why}")
        for line, node, text in validator_sentences(source, imported):
            if not _suppressed(source, line):
                fails.extend(f"{rel}:{line}: E4 {why}" for why in validator_leaks(text, node))
            fails.extend(f"{rel}:{line}: E5 quotes «{label}», which {gone}"
                         for label in LABEL.findall(text) if label not in he_live)
        for line, code, msg, params in coded:
            fails.extend(f"{rel}:{line}: E5 quotes «{label}», which {gone}"
                         for label in LABEL.findall(msg) if label not in he_live)
            fails.extend(f"{rel}:{line}: E2 {why}" for why in check_call(code, msg, params, he_api, en_api))
            if re.fullmatch(r"[a-z][a-z0-9_]*", code):
                emitted[code] = rel
    for key in sorted(set(he_api) | set(en_api)):
        if key not in emitted:
            fails.append(f"{HE_JSON}:1: E2 error.api.{key} is emitted by no {HELPER} call — a dead key")
    baseline = load_baseline((root / BASELINE).read_text())
    for rel, count in sorted(counts.items()):
        allowed = baseline.get(rel, 0)
        if count > allowed:
            fails.append(
                f"{rel}:1: E3 {count} raw Hebrew details, baseline {allowed} — new error copy "
                f"goes through {HELPER} + he.json error.api.<code> (MEH-1943)"
            )
        elif count < allowed:
            fails.append(f"{BASELINE}:1: {rel} is down to {count} (baseline {allowed}) — run --write-baseline")
    for rel in sorted(set(baseline) - set(counts)):
        if baseline[rel]:
            fails.append(f"{BASELINE}:1: {rel} has no raw Hebrew details left — run --write-baseline")
    return fails, notes, counts


def check_call(code: str, msg: str, params: frozenset[str] | None,
               he_api: dict, en_api: dict) -> list[str]:
    """E2 for one api_error_detail call; returns the reasons it fails."""
    if not re.fullmatch(r"[a-z][a-z0-9_]*", code):
        return [f"{HELPER} needs a literal snake_case code first"]
    out = []
    try:
        fields = format_fields(msg)
    except ValueError as exc:
        fields = set()
        out.append(f"fallback message is not a plain str.format sentence ({exc}) — "
                   "plurals go in he.json error.api.{code} only")
    if params is not None and fields - params:
        out.append(f"fallback message reads {sorted(fields - params)} but the call does not pass them")
    for lang, table in (("he", he_api), ("en", en_api)):
        if code not in table:
            out.append(f"code {code!r} has no {lang}.json error.api.{code}")
            continue
        try:
            args = icu_args(table[code])
        except ValueError as exc:
            out.append(f"{lang}.json error.api.{code} is not a valid next-intl template: {exc}")
            continue
        if params is not None and args - params:
            out.append(f"{lang}.json error.api.{code} reads {sorted(args - params)}, "
                       f"which the call does not pass in params")
    return out


def self_test() -> int:
    bad = 0

    def expect(label: str, cond: bool) -> None:
        nonlocal bad
        print(("ok   " if cond else "FAIL ") + label)
        bad += not cond

    src = (
        'from fastapi import HTTPException\n'
        'MSG = "מחיר «עד» חסר"\n'
        'raise HTTPException(422, detail=MSG)\n'
        'raise HTTPException(422, detail="בקשה לbadge זה")\n'
        "raise HTTPException(422, detail=f\"חייב להיות: {', '.join(X)}\")\n"
        'raise HTTPException(422, detail=f"נכשל: {exc}")\n'
        'raise HTTPException(422, detail="התחברות עם Google לא פעילה")\n'
        'raise HTTPException(422, detail="המחיר בש\\"ח לא תקין")\n'
        'raise HTTPException(422, detail="צ\'יפס לא זמין")\n'
        'raise HTTPException(422, detail=f"נשארו {left} יחידות")\n'
        'raise HTTPException(422, detail=api_error_detail("x_y", "שלום"))\n'
        'raise HTTPException(422, detail="נכשל %s" % x)\n'
        'raise HTTPException(422, detail="נכשל {}".format(x))\n'
        'def f():\n'
        '    msg = "שגיאה מקומית"\n'
        '    raise HTTPException(422, detail=msg)\n'
    )
    raw, coded = scan(src)
    by_line = {line: leaks(text, node) for line, node, text in raw}
    expect("constant with «label» is followed and flagged (a)", any("UI label" in w for w in by_line.get(3, [])))
    expect("English word flagged (b)", any("'badge'" in w for w in by_line.get(4, [])))
    expect("join interpolation flagged (c)", any("join" in w for w in by_line.get(5, [])))
    expect("exc interpolation flagged (c)", any("{exc}" in w for w in by_line.get(6, [])))
    expect("brand name passes", by_line.get(7) == [])
    expect('gershayim (ש"ח) is not a quote', by_line.get(8) == [])
    expect("geresh (צ'יפס) is not a quote", by_line.get(9) == [])
    expect("plain count interpolation passes", by_line.get(10) == [])
    expect("raw count = 11: % and .format and a function local are counted, the helper call is not", len(raw) == 11)
    elsewhere = {"app.services.link": _module_constants(ast.parse('_GONE = "הקישור לא תקף"\n'))}
    refusal = "from app.services.link import _GONE as G\nraise HTTPException(404, detail=G)\n"
    expect("a refusal whose text another module holds is counted",
           [t for _, _, t in scan(refusal, constants_imported(refusal, elsewhere))[0]] == ["הקישור לא תקף"])
    by_module = "from app.services import link\nraise HTTPException(404, detail=link._GONE)\n"
    expect("and when the module itself is imported",
           len(scan(by_module, constants_imported(by_module, elsewhere))[0]) == 1)
    expect("control: without the import it is not seen", scan(refusal)[0] == [])
    shared = error_constants('BAD_MESSAGE = "אין כזה cert_url"\nOTHER = "שלום"\n')
    expect("an error constant is collected, another constant is not", set(shared) == {"BAD_MESSAGE"})
    for call in ("BAD_MESSAGE", "BAD_MESSAGE.format(x=1)"):
        seen = validator_sentences(f"from m import BAD_MESSAGE\nraise ValueError({call})\n", shared)
        expect(f"imported {call} is followed (E4)",
               len(seen) == 1 and any("cert_url" in w for w in validator_leaks(seen[0][2], seen[0][1])))
    expect("helper call read as (code, message, params)", coded == [(11, "x_y", "שלום", frozenset())])
    # E2 (16/12): arguments, not equality.
    plural_he = {"slot": "נשארו {count, plural, one {מקום אחד} other {# מקומות}} ל{name}"}
    plural_en = {"slot": "{count, plural, one {One spot} other {# spots}} left for {name}"}
    expect("ICU args of a plural template", icu_args(plural_he["slot"]) == {"count", "name"})
    expect("geresh is text, not a quote", icu_args("צ'יפס {n} פעמים") == {"n"})
    expect("plural with offset: parses", icu_args("{n, plural, offset:1 =0 {אף אחד} other {# ועוד {who}}}") == {"n", "who"})
    for invalid in (
        "{n, plural, one {x}}", "{n, plural}", "{n, bogus}",
        "{n, plural, other {x} other {y}}",
        "{n, plural, offset:1 offset:2 other {x}}",
        "{n, select, offset:1 other {x}}",
        "{n, plural, bad {x} other {y}}",
    ):
        expect(f"unsupported ICU structure rejected: {invalid}", any(
            "not a valid" in w for w in check_call("slot", "x", frozenset({"n"}),
                                                    {"slot": invalid}, {"slot": "x"})))
    for invalid in ("{name:{width}}", "{name!r}", "{name:>10}", "{0}"):
        expect(f"non-plain fallback rejected: {invalid}", any(
            "str.format" in w for w in check_call("slot", invalid, frozenset({"name", "width"}),
                                                  {"slot": "x"}, {"slot": "x"})))
    expect("plain fallback that differs from he.json passes",
           check_call("slot", "אין מספיק מקומות ל{name}", frozenset({"count", "name"}), plural_he, plural_en) == [])
    expect("he.json argument the call does not send fails",
           any("['count']" in w for w in check_call("slot", "x", frozenset({"name"}), plural_he, plural_en)))
    expect("plural syntax in the Python fallback fails",
           any("str.format" in w for w in check_call("slot", plural_he["slot"], frozenset({"count", "name"}), plural_he, plural_en)))
    expect("fallback placeholder not passed fails",
           any("['city']" in w for w in check_call("slot", "ב{city}", frozenset({"count", "name"}), plural_he, plural_en)))
    expect("missing en key fails",
           any("en.json" in w for w in check_call("slot", "x", frozenset({"count", "name"}), plural_he, {})))
    expect("broken ICU fails", any("not a valid" in w for w in check_call(
        "slot", "x", frozenset({"count"}), {"slot": "{count, plural, one {x}"}, plural_en)))
    expect("**splat skips the argument check",
           check_call("slot", "x", None, plural_he, plural_en) == [])
    # E4 / E5 (22/12)
    val = validator_sentences(
        'raise ValueError(f"סוג חייב להיות: {\', \'.join(X)}")\n'
        'raise ValueError("סוג חייב להיות: " + ", ".join(X))\n'
        'raise ValueError("cert_url לא תקין")\n'
        'raise ValueError("הקישור צריך להתחיל ב-https://")\n'
        'raise ValueError("not for a person")\n'
        'raise ValueError(f"אפשר עד {MAX} תווים")\n'
    )
    hit = {line: bool(validator_leaks(text, node)) for line, node, text in val}
    expect("E4: f-string join, + join and a field name fail; https and a count pass",
           hit == {1: True, 2: True, 3: True, 4: False, 6: False})
    dead, _ = dead_labels({"error": {"api": {"a": "לחצו «שמירה»", "b": "לחצו «שמור»", "c": "«שמור»"}},
                           "form": {"save": "שמירה"}})
    expect("E5: a label on a screen passes, a renamed one fails, a label quoted by another error is no proof",
           dead == [("error.api.b", "שמור"), ("error.api.c", "שמור")])
    # Anchored to real repo files (MEH-1909): the checker must see what is there.
    real = (ROOT / "backend/app/services/owner_products.py").read_text()
    _, real_coded = scan(real)
    expect("real file: owner_products.py emits product_price_max_needs_min",
           any(c == "product_price_max_needs_min" for _, c, _, _ in real_coded))
    real_he = json.loads((ROOT / HE_JSON).read_text())["error"]["api"]
    expect("real he.json: product_price_max_needs_min parses as ICU",
           isinstance(icu_args(real_he["product_price_max_needs_min"]), set))
    auth_raw, _ = scan((ROOT / "backend/app/routers/auth.py").read_text())
    # 15, was 20: three of them now read one constant (SIGN_IN_OVER_DETAIL, MEH-4467).
    expect("real file: routers/auth.py still has >= 15 raw Hebrew details", len(auth_raw) >= 15)
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    fails, notes, counts = check(ROOT)
    if "--write-baseline" in argv:
        lines = ["# Raw Hebrew HTTPException details per file (MEH-1943). Only goes down.",
                 "# count<SPACE>path — regenerate with backend_error_copy.py --write-baseline."]
        lines += [f"{n} {p}" for p, n in sorted(counts.items())]
        (ROOT / BASELINE).write_text("\n".join(lines) + "\n")
        print(f"wrote {BASELINE}: {sum(counts.values())} details in {len(counts)} files")
        return 0
    for line in notes:
        print(line)
    for line in fails:
        print(line)
    print(f"backend-error-copy: {sum(counts.values())} raw Hebrew details in {len(counts)} files")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
