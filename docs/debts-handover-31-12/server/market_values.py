"""
Module:   market_values
Purpose:  Server code that writes ₪, the site's domain, the country or the clock by hand reads it
          from app/market.py. The text that comes out is the same.
Run:      from the repo root, after the other steps. An edit that does not match stops it.
Does NOT: touch comments and docstrings, which explain and do not decide anything.
"""
import pathlib
import re
import subprocess
import sys

A = pathlib.Path("backend/app")
EDITS = {
    "services/chat_intent_router.py": [
        ('"You route questions for the chat of mehamakor.co.il,', 'f"You route questions for the chat of {MARKET.site_domain},')
    ],
    "services/experience_moderation.py": [("(₪2,000 לשעה)", "({MARKET.currency_symbol}2,000 לשעה)")],
    "services/mcp_owner_orders.py": [
        ('"final_total_agorot (1 ₪ = 100 agorot).', 'f"final_total_agorot (1 {MARKET.currency_symbol} = 100 agorot).')
    ],
    "services/mcp_customer_tools.py": [('"Mehamakor (mehamakor.co.il) is', 'f"Mehamakor ({MARKET.site_domain}) is')],
    "services/mcp_owner_tools.py": [
        ('"You are connected to ONE business on Mehamakor (mehamakor.co.il),', 'f"You are connected to ONE business on Mehamakor ({MARKET.site_domain}),')
    ],
    "services/mcp_protocol.py": [('"Mehamakor (mehamakor.co.il) is', 'f"Mehamakor ({MARKET.site_domain}) is')],
    "services/prepay_refunds.py": [
        (
            """lines.append(f"• {who}: {'מקדמה' if dep else shekels_text(agorot) + ' ₪'}")""",
            """paid = "מקדמה" if dep else f"{shekels_text(agorot)} {MARKET.currency_symbol}"
            lines.append(f"• {who}: {paid}")""",
        )
    ],
    "services/product_import.py": [
        ('''_PRICE_NOISE = re.compile(r"[₪\\s]|ש\\"ח|ש״ח")''', '''_PRICE_NOISE = re.compile(rf"[{MARKET.currency_symbol}\\s]|ש\\"ח|ש״ח")''')
    ],
    "startup.py": [
        ('"[WEEKLY-SUMMARY] job registered — Sunday 08:00 Asia/Jerusalem"', '"[WEEKLY-SUMMARY] job registered — Sunday 08:00 %s", MARKET.time_zone')
    ],
}
problems = []
for name, pairs in EDITS.items():
    p = A / name
    s = p.read_text("utf-8")
    for a, b in pairs:
        if s.count(a) != 1:
            problems.append(f"{name}: {s.count(a)} matches for {a[:60]!r}")
            continue
        s = s.replace(a, b)
    if problems:
        continue
    if not re.search(r"^from app\.market import MARKET", s, re.M):
        first = re.search(r"^from app\.", s, re.M).start()
        s = s[:first] + "from app.market import MARKET\n" + s[first:]
    p.write_text(s, "utf-8")
if problems:
    sys.exit("\n".join(problems))
files = [str(A / n) for n in EDITS]
subprocess.run(["ruff", "check", "-q", *files], check=True)
subprocess.run(["ruff", "format", "-q", *files], check=True)
subprocess.run(["bash", "scripts/checks/market-hardcode-guard.sh", "--write-baseline"], check=True)
subprocess.run(["git", "add", "scripts/checks/market-hardcode-baseline.txt", *files], check=True)
