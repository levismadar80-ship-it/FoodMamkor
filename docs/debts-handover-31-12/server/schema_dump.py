"""Everything the ORM and the database see of the models, as sorted text.
Run from backend/ before and after a model rewrite; the two outputs must be byte-identical."""
import sys, importlib, pkgutil, io, re, builtins
_out=io.StringIO()
def print(*a): builtins.print(*a, file=_out)
sys.path.insert(0, ".")
import app.models as pkg
for m in pkgutil.iter_modules(pkg.__path__):
    importlib.import_module(f"app.models.{m.name}")
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import configure_mappers
from sqlalchemy.schema import CreateIndex, CreateTable
from app.database import Base
configure_mappers()
def dflt(d):
    if d is None: return None
    a = getattr(d, "arg", None)
    if callable(a):
        f = getattr(a, "__wrapped__", a)
        return f"{type(d).__name__}:{getattr(f,'__module__','')}.{getattr(f,'__qualname__',repr(f))}"
    return f"{type(d).__name__}:{a}"
for t in Base.metadata.tables.values():
    for d in (postgresql.dialect(), sqlite.dialect()):
        try: print(CreateTable(t).compile(dialect=d))
        except Exception as e: print("ERR", t.name, d.name, type(e).__name__)
        for i in sorted(t.indexes, key=lambda i: i.name or ""):
            try: print(CreateIndex(i).compile(dialect=d))
            except Exception as e: print("ERR", i.name, d.name, type(e).__name__)
    for c in t.columns:
        print(t.name, c.key, c.name, repr(c.type), c.nullable, c.primary_key, c.index, c.unique, c.autoincrement,
              dflt(c.default), dflt(c.onupdate), dflt(c.server_default), dflt(c.server_onupdate), c.comment, c.info, c.system, c.name.__class__.__name__,
              sorted((f.target_fullname, str(f.ondelete), str(f.name)) for f in c.foreign_keys))
for m in sorted(Base.registry.mappers, key=lambda m: m.class_.__name__):
    print("MAPPER", m.class_.__name__, sorted(m.exclude_properties or []), m.eager_defaults)
    for p in m.iterate_properties:
        n = type(p).__name__
        if n == "ColumnProperty" or hasattr(p, "columns"):
            print("  ", p.key, [c.name for c in p.columns], p.deferred, p.group, p.active_history)
        else:
            print("  ", p.key, n, p.mapper.class_.__name__, p.direction.name, p.uselist, p.lazy, sorted(map(str, p.cascade)),
                  p.back_populates, p.passive_deletes, p.viewonly, p.order_by, p.primaryjoin, p.secondaryjoin, sorted(c.name for c in p.local_columns))
sys.stdout.write(re.sub(r" at 0x[0-9a-f]+", "", _out.getvalue()))
