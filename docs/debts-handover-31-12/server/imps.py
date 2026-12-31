import ast,collections,re
from pathlib import Path
B=Path("/home/user/FoodMamkor/backend/app")
rows=[l.split(" -> ") for l in (Path("/home/user/FoodMamkor/scripts/checks/import-direction-baseline.txt")).read_text().splitlines() if " -> " in l and l.startswith("backend")]
d=collections.defaultdict(lambda: collections.defaultdict(set))
for a,b in rows:
    src=Path("/home/user/FoodMamkor")/a; mod=b.replace("backend/","").replace("/",".").strip()
    t=ast.parse(src.read_text())
    for n in ast.walk(t):
        if isinstance(n,ast.ImportFrom) and n.module:
            if n.module==mod:
                for x in n.names: d[mod][x.name].add(src.stem)
            elif mod.startswith(n.module+"."):
                last=mod.split(".")[-1]
                for x in n.names:
                    if x.name==last:
                        al=x.asname or x.name
                        for m in re.findall(rf"\b{al}\.(\w+)",src.read_text()): d[mod][m].add(src.stem)
for m in sorted(d,key=lambda m:-len(set().union(*d[m].values()))):
    print("##",m,len(set().union(*d[m].values())))
    for n,u in sorted(d[m].items()): print("   ",n,"<-",", ".join(sorted(u)))
