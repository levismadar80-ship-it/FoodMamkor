"""Texts and patterns that market_values.py touched, as built at run time. From backend/, before and after."""
import hashlib, json, re
from unittest import mock
from app.services import chat_intent_router as c, mcp_customer_tools as a, mcp_owner_tools as b, mcp_protocol as d, mcp_owner_orders as o, product_import as p, prepay_refunds as r
out = {"route": c._router_prompt([{"name": "x", "slug": "y"}]), "a": a.INSTRUCTIONS, "b": b.INSTRUCTIONS, "d": d.INSTRUCTIONS, "p": p._PRICE_NOISE.pattern,
       "o": json.dumps([t for v in vars(o).values() if isinstance(v, list) for t in v if isinstance(t, dict)], ensure_ascii=False, default=str)}
for k, v in out.items(): print(k, len(v), hashlib.sha256(v.encode()).hexdigest()[:16])
from app.services import experience_moderation as e
seen = []
class Fake:
    def __getattr__(self, _): return self
    def create(self, **k): seen.append(json.dumps(k, ensure_ascii=False, default=str)); raise RuntimeError
import secrets
with mock.patch.object(secrets, "token_hex", lambda n: "0" * 8), mock.patch.object(e, "_get_client", lambda: Fake()):
    try: e.validate_experience({"title": "t", "price": 5})
    except Exception: pass
print("experience", len(seen), hashlib.sha256("".join(seen).encode()).hexdigest()[:16])
