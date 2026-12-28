"""
Module:   city_compare.py
Purpose:  Find places that compare a town as plain text. One town has several
          spellings, so such a place misses rows (25/12/2026: a customer who
          asked to hear when a business reaches «בנימינה» got no email when it
          added «בנימינה-גבעת עדה»; twelve more places had the same fault).
          The same for a phone: an admin who typed «050-123-4567» did not find
          the business saved as «+972501234567».
Touches:  nothing. Reads backend/app and frontend/{app,components,lib}.
Does NOT: read towns inside raw SQL text, a comparison made after the town was
          copied to a variable, one inside a database constraint, or an
          order's `customer_phone` and the other columns that hold one
          notation only (ONE_NOTATION).
Related:  backend/app/data/cities.py (town_key, city_variants),
          backend/app/services/listing_delivery_filters.py (_city_matches),
          frontend/lib/order-delivery-days.js (cityMatchKey),
          backend/app/services/producer_duplicates.py (phone_key),
          backend/app/utils/phone.py, frontend/lib/phone.js (marketNational).
History:  MEH-4467 (creation).
"""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
COLUMNS = {"city", "delivery_city", "phone", "secondary_phone"}
SAFE = {
    "town_key",
    "city_key",
    "city_variants",
    "canonical_city",
    "_city_matches",
    "phone_key",
    "canonical_il_msisdn",
    "_phone_holds",
}
# Tables whose `phone` is written only in the one international notation.
ONE_NOTATION = {"ProductOrderPhoneCode", "ProducerCustomerNote", "UserPhoneOtpToken"}
SQL_TESTS = {"ilike", "like", "in_", "contains", "startswith"}
OK = re.compile(r"guard-ok:\s*\S")
JS = re.compile(
    r"\.(?:city|phone)\s*[!=]==?\s*(?!null|undefined|[\"'])"
    r"|[!=]==?\s*[\w.?\[\]]+\??\.(?:city|phone)\b"
)


def _town(node: ast.AST) -> bool:
    """The value of `node` is a town or a phone, also inside lower() / strip()."""
    if isinstance(node, ast.Attribute):
        table = getattr(node.value, "id", None)
        return node.attr in COLUMNS and table not in ONE_NOTATION
    if isinstance(node, ast.BoolOp):
        return any(map(_town, node.values))
    if isinstance(node, ast.Call):
        inner = [node.func.value] if isinstance(node.func, ast.Attribute) else []
        return any(map(_town, [*node.args, *inner]))
    return False


def _safe(node: ast.AST) -> bool:
    names = (getattr(n, "id", getattr(n, "attr", None)) for n in ast.walk(node))
    return any(name in SAFE for name in names)


def python_hits(source: str) -> list[int]:
    hits = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Compare):
            sides = [node.left, *node.comparators]
            fixed = any(isinstance(s, ast.Constant) for s in sides)
            bad = any(map(_town, sides)) and not fixed
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            bad = node.func.attr in SQL_TESTS and _town(node.func.value)
        else:
            continue
        if bad and not _safe(node):
            hits.append(node.lineno)
    return hits


def js_hits(source: str) -> list[int]:
    return [
        n
        for n, line in enumerate(source.splitlines(), 1)
        if JS.search(line) and not re.search(r"cityMatchKey|phoneKey|marketNational|typeof|^\s*(\*|//)", line)
    ]


def excused(lines: list[str], n: int) -> bool:
    return any(OK.search(line) for line in lines[max(0, n - 2) : n + 1])


def scan(path: Path) -> list[int]:
    source = path.read_text(encoding="utf-8")
    if not any(word in source for word in (".city", "delivery_city", "phone")):
        return []
    hits = python_hits(source) if path.suffix == ".py" else js_hits(source)
    return [n for n in hits if not excused(source.splitlines(), n)]


def self_test() -> bool:
    bad_py = [
        "q.filter(P.city == city)",
        "row.city.strip().lower() == target",
        "func.lower(func.coalesce(L.city, '')) == _norm(city)",
        "P.city.ilike(like, escape=E)",
        "func.lower(L.city).contains(x)",
        "row.city in wanted",
        "body.phone != lead.phone",
        "P.phone.ilike(like)",
    ]
    good_py = [
        "town_key(a.city) == wanted",
        "func.lower(P.city).in_(city_variants(city))",
        "P.city != ''",
        "P.city.isnot(None)",
        "names.append(row.city)",
        "phone_key(a.phone) == phone_key(b.phone)",
        "Order.customer_phone == phone",
        "ProductOrderPhoneCode.phone == phone",
    ]
    bad_js = ["offer.city === cityFilter", "if (city !== prev?.city) x()", "a.phone === b.phone"]
    good_js = [
        "cityMatchKey(a.city) === cityMatchKey(b)",
        'typeof it.city === "string"',
        "setCity(row.city)",
    ]
    return (
        all(python_hits(s) for s in bad_py)
        and not any(python_hits(s) for s in good_py)
        and all(js_hits(s) for s in bad_js)
        and not any(js_hits(s) for s in good_js)
    )


def main() -> int:
    if not self_test():
        print("city-compare: self-test failed, the result is void.")
        return 1
    if "--self-test" in sys.argv:
        return 0
    files = list((ROOT / "backend/app").rglob("*.py"))
    for folder in ("app", "components", "lib"):
        base = ROOT / "frontend" / folder
        files += [
            p
            for p in base.rglob("*.js*")
            if p.suffix in (".js", ".jsx") and "generated" not in p.parts
        ]
    found = [(p, n) for p in sorted(files) for n in scan(p)]
    if not files:
        print("city-compare: no files read, the result is void.")
        return 1
    for path, line in found:
        print(f"{path.relative_to(ROOT)}:{line}")
    if found:
        print(
            "A town or a phone is compared as plain text, so its other spellings are missed.\n"
            "Town: town_key(a) == town_key(b); in SQL _city_matches(column, city);\n"
            "in JavaScript cityMatchKey(a) === cityMatchKey(b).\n"
            "Phone: phone_key(a) == phone_key(b); in JavaScript marketNational(a).\n"
            "Compared as text on purpose? `guard-ok: <reason>` on the line or next to it."
        )
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
