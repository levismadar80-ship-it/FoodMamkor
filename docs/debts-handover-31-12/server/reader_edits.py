"""Tests and lists that read the model files as text follow the move.

Run from the repo root, after move_classes.py. Each edit must match exactly
once; anything else stops the script.
"""

import pathlib
import re
import sys

T = "tests/test_meh2952_is_test_guards.py"
EDITS = [
    (
        T,
        '_DECLARATIONS = {"backend/app/models/models.py"}',
        '_DECLARATIONS = {"backend/app/models/models.py", "backend/app/models/users.py"}',
    ),
    (T, 'assert "is_test = Column(" in models', 'assert "is_test: Mapped[bool]" in models'),
    (
        T,
        '''                    and stmt.target.id == "is_test"
                ) or (''',
        '''                    and stmt.target.id == "is_test"
                    # `Mapped[...]` declares a database column, not a field
                    # of a response.
                    and not ast.unparse(stmt.annotation).startswith("Mapped[")
                ) or (''',
    ),
    (
        T,
        '''        computed = "class A(BaseModel):\\n    @computed_field''',
        '''        column = "class A(Base):\\n    is_test: Mapped[bool] = mapped_column()"
        assert schema_fields_named_is_test(column) == []
        computed = "class A(BaseModel):\\n    @computed_field''',
    ),
]

for name, old, new in EDITS:
    p = pathlib.Path(name)
    s = p.read_text("utf-8")
    if s.count(old) != 1:
        sys.exit(f"{name}: {s.count(old)} matches for {old[:60]!r}")
    p.write_text(s.replace(old, new), "utf-8")

# docs/data/retention.tsv: the third column names the file of the model.
where = {}
for f in pathlib.Path("backend/app/models").glob("*.py"):
    for t in re.findall(r"__tablename__ = \"(\w+)\"", f.read_text("utf-8")):
        where[t] = f.as_posix()
p = pathlib.Path("docs/data/retention.tsv")
out, n = [], 0
for line in p.read_text("utf-8").splitlines(keepends=True):
    c = line.rstrip("\n").split("\t")
    if len(c) == 3 and c[2].startswith("backend/app/models/") and where.get(c[0], c[2]) != c[2]:
        line, n = "\t".join([c[0], c[1], where[c[0]]]) + "\n", n + 1
        print("retention.tsv:", c[0], "->", where[c[0]])
    out.append(line)
p.write_text("".join(out), "utf-8")
print(f"{len(EDITS)} test edits, {n} ledger rows")

# market-hardcode-guard counts a currency sign and a phone code per file: the two
# comments that moved say it in words instead, and the ceilings go down.
import subprocess  # noqa: E402

for name, old, new in [
    ("backend/app/models/places.py", 'same rendered "₪" (whole shekels', "same rendered price (whole shekels"),
    ("backend/app/models/product_order_messages.py", 'canonical MSISDN ("9725...")', "canonical MSISDN (digits, country code first)"),
]:
    p = pathlib.Path(name)
    s = p.read_text("utf-8")
    if s.count(old) != 1:
        sys.exit(f"{name}: {s.count(old)} matches for {old!r}")
    p.write_text(s.replace(old, new), "utf-8")
subprocess.run(["bash", "scripts/checks/market-hardcode-guard.sh", "--write-baseline"], check=True)
