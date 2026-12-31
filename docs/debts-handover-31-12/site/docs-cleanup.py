#!/usr/bin/env python3
"""Documents nobody links: move what is open, link what stays, list what goes (MEH-4467).

Run from the repo root on a fresh staging:
  python3 docs-cleanup.py > /tmp/to-delete.txt
  xargs -a /tmp/to-delete.txt git rm -q --
The script edits the living documents and prints the files to delete; it deletes nothing itself.
"""
import pathlib
import re
import subprocess
import sys

HERE = pathlib.Path(__file__).parent
rows = [l.rstrip("\n").split("\t") for l in (HERE / "docs-decisions.tsv").read_text(encoding="utf-8").splitlines()]
gone = [r[0] for r in rows if r[2] == "DELETE" and pathlib.Path(r[0]).exists()]


def edit(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    if s.count(old) != 1:
        sys.exit(f"{path}: {s.count(old)} places for {old[:60]!r}")
    p.write_text(s.replace(old, new), encoding="utf-8")


# A document that a living file started to name since the list was made stays.
for g in list(gone):
    name = pathlib.Path(g).name
    out = subprocess.run(["git", "grep", "-lwF", name, "--", ".", ":!docs/archive", ":!docs/rules-history",
                          ":!docs/CHANGELOG.md", ":!HANDOFF.md", ":!docs/audits/README.md"], capture_output=True, text=True).stdout.split("\n")
    hits = [h for h in out if h and h not in gone]
    exact = [h for h in hits if re.search(rf"(?<![\w-]){re.escape(name)}", pathlib.Path(h).read_text(encoding="utf-8"))]
    if exact:
        print(f"stays, named in {exact[0]}: {g}", file=sys.stderr)
        gone.remove(g)

# 1. Open findings → docs/TECH_DEBT.md
OPEN = [
    ("The admin's «back» from a business form goes to `/admin?tab=producers`; `/admin` reads no `tab`, so it lands on the home of the admin", "`components/admin/ProducerForm.jsx`, `admin/producers/new`, `admin/producers/[id]/edit`", "Next change to the admin form"),
    ("A recipe of a business that is not approved yet says «approved and published», while its public page answers 404", "`components/RecipeStatusBadge.jsx`, `services/offer_supply.py`", "Needs a wording"),
    ("The event form says only after sending that an event waits for the business's approval", "`producer/dashboard/events/new/page.js`", "Next change to the event form"),
    ("The «see it on the page» link is missing from the edit cards for hours, delivery, prices, categories, kashrut and places", "`producer/dashboard/edit/`", "Next change to the edit page"),
    ("The list on `/producers` with a filter reads up to 100 businesses and has no next page", "`components/ProducersClient.jsx` `FILTER_LIMIT`", "A filter that finds more than 80 businesses"),
    ("Text under 14px: forgot-password link, the cookie banner's buttons, the new-link line of reset-password, «clear all» on `/producers`", "`LoginClient.jsx`, `CookieBanner.jsx`, `ResetPasswordClient.jsx`, `ProducersClient.jsx`", "The next pass over text sizes"),
    ("A map pin has `role=button`; nothing makes the Space key open it", "`components/MapComponent.jsx`", "Next accessibility pass"),
    ("The distance on a card does not say that it is from a chosen town", "`components/ProducerCard.jsx`", "Next change to the card"),
    ("The privacy policy promises a copy of the reader's data; there is no download, so a request is answered by hand", "`messages/he.json`, `backend/app/routers/`", "The first such request"),
    ("Signing up as a business reads only a name and a phone from the link that invited it", "`RegisterProducerClient.jsx`", "Next change to the sign-up"),
    ("A WhatsApp click is stored without the part of the page it came from (MEH-1219)", "`backend/app/models/analytics.py`", "When the clicks are used for a decision"),
    ("`/producers` has no ItemList data for search engines, and the business guides have no Article data", "`producers/page.jsx`, `components/GuideArticle.jsx`", "Next SEO pass"),
    ("`/login` and `/register` are both blocked in robots.txt and marked noindex; a crawler that may not enter cannot read the mark", "`frontend/public/robots.txt`", "If one of them shows up in Google"),
    ("The browser asks for the events menu gate on every load, so CI can still meet the request limit (MEH-2947)", "`lib/use-events-nav-gate.js`", "The next red run for this reason"),
    ("Browser tests that skip when there is no data; the ruling of 17/11 says they should fail", "`e2e/flows/15-map-markers.spec.ts`, `e2e/visual/badge-tooltip-collision.spec.ts`, `parity.spec.ts`", "Next change to these files"),
    ("Whether the run that repeats changed browser tests ten times should block was to be decided two weeks after 06/12", "`.github/workflows/e2e.yml` `e2e-burn-in`", "Now"),
    ("The real-iPhone check is not a required check on `main`", "`.github/workflows/ios-safari-check.yml`; the ruleset", "Sapir's decision"),
    ("`token_guard.py` has no line in the hooks' README, and two texts still say that `check-bash-safety.sh` lets a command through without `jq` (it blocks)", "`.claude/hooks/README.md`, `check-artifact-location.sh`", "The next time Sapir changes a hook"),
    ("The VRT baseline guard finds the PR's base by its own copy of `lib/pr-base.sh`", "`scripts/checks/vrt-baseline-sync-guard.sh`", "Next change to that guard"),
    ("Two security details with low risk: a cookie fingerprint is compared with `!=`, and the age of Apple's keys is measured by the wall clock", "`backend/app/auth.py`, `services/oauth_verifiers.py`", "Next change to sign-in"),
    ("ADR-029 asks for a scan of production for demo data before a release (`backend/scripts/check_no_demo_data.py`); the step is not in the release list since 07/11, and nothing runs it", "`docs/RELEASE_CHECKLIST.md`", "The next change to the release script"),
    ("Ideas that were never built or refused: pairing of businesses that go together, a pickup day of several businesses, a tour of the dashboard (MEH-290)", "`docs/ROADMAP.md` does not name them", "The next look at the roadmap"),
]
table = "\n".join(f"| {a} | {b} | {c} |" for a, b, c in OPEN)
edit("docs/TECH_DEBT.md", "## Other lists of known gaps (not copied here)\n",
     "## Found open in old audits (29/12/2026)\n\n"
     "133 documents that no living file named were read against the code and deleted (MEH-4467); git keeps them.\n"
     "What was still open in them moved here. Read in the code, not tried in a browser.\n\n"
     f"| Item | Where | Due when |\n|---|---|---|\n{table}\n\n"
     "## Other lists of known gaps (not copied here)\n")

# 2. What stays is reachable → docs/ARCHITECTURE.md §4
keep = [r for r in rows if r[2] == "KEEP" and not r[0].startswith(("docs/archive/", "docs/release/", "docs/rules-history/", "docs/decisions/ADR"))]
links = "\n".join(f"- [`{r[0][5:]}`](./{r[0][5:]}): {r[1][0].lower() + r[1][1:] if not r[1][:2].isupper() else r[1]}" for r in sorted(keep) if pathlib.Path(r[0]).exists())
edit("docs/ARCHITECTURE.md", "\n---\n\n## 5. Every inventory in the repo",
     "\n### Kept for the reason, the measurement or the incident\n\n"
     "Not rules, and not kept up to date: each says what was true on its day.\n\n"
     f"{links}\n\n---\n\n## 5. Every inventory in the repo")

# 3. ADR-029 had no row in the index, and its release step fell out of the list
adr = next(r for r in rows if r[0].endswith("ADR-029-demo-data-staging-only.md"))
p = pathlib.Path("docs/decisions/README.md")
s = p.read_text(encoding="utf-8")
if "ADR-029-" not in s:
    m = re.search(r"^\| \[028\].*\n", s, re.M)
    head = pathlib.Path(adr[0]).read_text(encoding="utf-8")
    date = re.search(r"\*\*Date:\*\*\s*(\d{4}-\d\d-\d\d)", head).group(1)
    row = f"| [029](./ADR-029-demo-data-staging-only.md) | Demo data lives on staging only; production holds real, approved businesses | Accepted | {date} | MEH-1199 |"
    p.write_text(s[: m.end()] + row + "\n" + s[m.end():], encoding="utf-8")

# 4. Rows of the patch register whose document goes
reg = pathlib.Path("docs/ci/patch-register.tsv")
names = {re.sub(r"\.patch\.md$", "", pathlib.Path(g).name) for g in gone if g.startswith("docs/ci/")}
reg.write_text("".join(l for l in reg.read_text(encoding="utf-8").splitlines(True) if l.split("\t")[0] not in names), encoding="utf-8")
# a .diff goes with the document that was its only reader
for d in pathlib.Path("docs/ci").glob("*.diff"):
    if d.stem in names:
        gone.append(d.as_posix())


# 6. Sapir's rule of 29/12. The file is at its cap, so its opening says the same in fewer words.
edit("docs/STANDING_RULES.md", """Sapir works from more than one Claude account, and project memory and project
files belong to one account. **This file is where her standing working rules
live**, read by any session on any account. Why each rule exists, with her words:
[history]""", """Sapir works from several Claude accounts; memory and project files belong to one.
**Her standing working rules live here**, for every session. Why:
[history]""")
edit("docs/STANDING_RULES.md", """- What a specific business is waiting for (page offers, drafts, replies) is
  state, not a rule: it lives in the leads sheet `mehamekor_producers`, never
  here.
""", """- What a business is waiting for (offers, drafts, replies) is state: it lives in
  the leads sheet `mehamekor_producers`, never here.
- **A decision that rests on how small food businesses work** takes examples
  from that sheet, not only big platforms (29/12: «אתה צריך תמיד לקחת דוגמה
  מהגיליון שלנו»). No names: public repo.
""")
edit("docs/STANDING_RULES.md", """an account: an uploaded copy goes stale and
  shadows the repo one. Both accounts work in a project connected to this repo.""", """an account: the copy goes stale,
  shadows ours.""")
edit("docs/STANDING_RULES.md", """She approved one home: the repo,""", """One home: the repo,""")
edit("docs/STANDING_RULES.md", """Change that file in a
  PR, then paste it into the project.""", """Change it in a PR,
  then paste it.""")
print("\n".join(gone))
