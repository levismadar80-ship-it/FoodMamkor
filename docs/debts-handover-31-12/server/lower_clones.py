"""Take the solved backend pairs out of clone-baseline.txt and say beside each one that stays why
it stays. Only deletes or lowers; frontend rows are left alone. Repo root."""
import pathlib, sys
sys.path.insert(0, "scripts/checks/lib")
import clone_ratchet as c
R, S = "backend/app/routers/", "backend/app/services/"
WHY = {
    R + "auth.py|" + R + "auth_register_producer.py": "sign-in code: merged only with its own security review",
    R + "auth_register_producer.py|" + R + "producer_claim.py": "sign-in code: merged only with its own security review",
    S + "experience_moderation.py|" + S + "producer_recipe_moderation.py": "two prompts for two kinds of text, each tuned on its own",
    S + "page_freshness.py|" + S + "weekly_owner_summary.py": "a monthly and a weekly email, each with its own rule for who gets it",
}
root = pathlib.Path(".")
now = c.clone_pairs(root, [f for f in c.tracked_sources(root) if f.startswith("backend/")])
p = root / "scripts/checks/clone-baseline.txt"
out, before = [], 0
for line in p.read_text("utf-8").splitlines(keepends=True):
    if " backend/" not in line or line.startswith("#"):
        out.append(line)
        continue
    before += 1
    n, pair = line.strip().split(" ", 1)
    if pair in now:
        if pair in WHY:
            out.append(f"# stays: {WHY[pair]}\n")
        out.append(f"{min(int(n), now[pair])} {pair}\n")
        if now[pair] > int(n):
            print("GREW", pair, n, "->", now[pair])
listed = {x.strip().split(" ", 1)[1] for x in out if not x.startswith("#") and " " in x}
new = [k for k in now if k not in listed]
p.write_text("".join(out), "utf-8")
print(f"backend pairs {before} -> {len(now)}; not in the list: {new}")
sys.exit(bool(new))
