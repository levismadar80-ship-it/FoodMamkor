"""Take the solved backend rows out of import-direction-baseline.txt. Only deletes: a wrong-way
import that is not in the list stays a warning. Frontend rows are left alone. Repo root."""
import pathlib, sys
sys.path.insert(0, "scripts/checks/lib")
import import_direction as d
root = pathlib.Path(".")
now = d.wrong_way(root, d.tracked(root))
p = root / d.BASELINE
old = p.read_text("utf-8").splitlines(keepends=True)
new = [x for x in old if not x.startswith("backend/") or x.strip() in now]
p.write_text("".join(new), "utf-8")
b = [k for k in now if k.startswith("backend/")]
print(f"baseline {len(old)} -> {len(new)} lines; backend wrong-way now {len(b)}; not in the list: {[k for k in b if k + chr(10) not in new]}")
