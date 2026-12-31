"""List per router: names imported the wrong way, whether each is a route, and its closure in the module."""
import ast,sys,pathlib,collections
B=pathlib.Path("backend"); 
def mods(p):
    return ".".join(p.relative_to(B).with_suffix("").parts)
need=collections.defaultdict(lambda: collections.defaultdict(set))
for p in (B/"app").rglob("*.py"):
    m=mods(p)
    layer=m.split(".")[1] if "." in m else ""
    if layer not in("routers","services","models","utils","schemas") or p.name=="__init__.py": continue
    t=ast.parse(p.read_text())
    alias={}
    for n in ast.walk(t):
        if isinstance(n,ast.ImportFrom) and n.module and n.module.startswith("app.routers"):
            for a in n.names:
                if n.module=="app.routers": alias[a.asname or a.name]="app.routers."+a.name
                else: need[n.module][a.name].add(m)
    for n in ast.walk(t):
        if isinstance(n,ast.Attribute) and isinstance(n.value,ast.Name) and n.value.id in alias:
            need[alias[n.value.id]][n.attr].add(m)
def top(p):
    t=ast.parse(p.read_text()); d={}
    for n in t.body:
        if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef)): d[n.name]=n
        elif isinstance(n,ast.Assign):
            for x in n.targets:
                if isinstance(x,ast.Name): d[x.id]=n
        elif isinstance(n,ast.AnnAssign) and isinstance(n.target,ast.Name): d[n.target.id]=n
    return t,d
def route(n): return isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and any("router" in ast.unparse(x) for x in n.decorator_list)
for r in sorted(need):
    p=B/(r.replace(".","/")+".py")
    if not p.exists(): print("??",r);continue
    t,d=top(p)
    print(f"\n{r} ({len(p.read_text().splitlines())})")
    for name,who in sorted(need[r].items()):
        if name not in d: print("  -",name,"NOT DEFINED HERE",[w[4:] for w in who]);continue
        seen=set();st=[name]
        while st:
            x=st.pop()
            if x in seen: continue
            seen.add(x)
            for n in ast.walk(d[x]):
                if isinstance(n,ast.Name) and n.id in d and n.id not in seen: st.append(n.id)
        routes=[x for x in seen if route(d[x]) or x=="router"]
        size=sum((d[x].end_lineno-d[x].lineno+1) for x in seen)
        print("  -",name,"ROUTE" if route(d[name]) else "", f"lines={size}", "deps:",sorted(seen-{name}), "ROUTEDEPS:"+str(routes) if routes else "","<-",[w[4:] for w in sorted(who)])
