import pathlib, re
p=pathlib.Path("backend/app/models/catalog.py"); s=p.read_text("utf-8")
s=re.sub(r"(from app\.models\.product_prices import \w+)  # (noqa: PLC0415 — the service imports this model|cycle: it imports models)", r"\1  # noqa: PLC0415 — it imports this model", s)
for f in ("product_sale","product_multi_buy"): s=s.replace(f"or None (services/{f}.py).","or None (models/product_prices.py).").replace(f"None = now (services/{f}.py).","None = now (models/product_prices.py).")
p.write_text(s,"utf-8")
