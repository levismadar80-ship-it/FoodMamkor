#!/usr/bin/env python3
"""passive_scan.py: read the live site's answers the way a security scanner does.

    python3 scripts/ops/passive_scan.py [--out DIR] [--brief]
    python3 scripts/ops/passive_scan.py --read DIR/report.json    # judge a finished scan again
    python3 scripts/ops/passive_scan.py --self-test

Runs OWASP ZAP (Apache-2.0) in Docker over a fixed list of public addresses:
the sitemap plus a few pages that are not in it. PASSIVE only: one plain GET
per address, no spider, no form, no attack request, and a wait after each list
page (about 5 minutes in all) so visitors do not feel it. ZAP looks at the headers,
cookies and HTML that came back.

Why (Sapir 25/12/2026, MEH-4467): CodeQL reads the code and dependency-audit
reads the libraries. Nothing looked at what the running site sends out: a
header that a config change dropped, a cookie without Secure, a server version
in an error page.

A kind of finding that was read and accepted is in
scripts/ops/passive_scan_accepted.tsv, with the reason. Everything else is new.
The repo and its logs are public, so CI passes --brief: how many, never what.
Whoever fixes it runs the script without --brief on their own machine.

Exit: 0 nothing new, 1 new findings, 2 no verdict (the scan did not run, or the
site did not answer it).
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

SITE = "https://mehamakor.co.il"
# Pages the sitemap leaves out on purpose, public API answers, and a 404.
EXTRA = [
    "/login",
    "/register",
    "/cart",
    "/en",
    "/api/producers",
    "/api/categories",
    "/api/health",
    "/sw.js",
    "/no-such-page-404",
]
# Pinned: the digest of zaproxy/zap-stable on 25/12/2026.
IMAGE = (
    "zaproxy/zap-stable@sha256:"
    "d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c"
)
ACCEPTED = Path(__file__).with_name("passive_scan_accepted.tsv")
# ZAP reports the site's CSP on every run. Without it the pages were not read:
# a challenge page, an outage, an empty import.
CANARY = "10055"
MIN_PAGES = 40
# A list page (/producers/region/south) that is not in the cache makes the
# site's server read the API some 26 times, and the API allows it a fixed number
# a minute. On 25/12/2026 this scan, at full speed, made the region, category
# and holiday pages answer 500 to visitors too (MEH-4467). DO NOT remove the wait.
LIST_PAGES = SITE + "/producers"
WAIT_SECONDS = 15

PLAN = """\
env:
  contexts:
    - name: site
      urls: ["{site}"]
      includePaths: ["{site}.*"]
  parameters: {{failOnError: true, progressToStdout: true}}
jobs:
  - type: passiveScan-config
    parameters: {{scanOnlyInScope: true, maxAlertsPerRule: 10}}
{reads}
  - type: passiveScan-wait
    parameters: {{maxDuration: 5}}
    tests:
      - type: stats
        name: pages read
        statistic: stats.code.200
        site: "{site}"
        operator: ">="
        value: {least}
        onFail: error
  - type: report
    parameters: {{template: traditional-json, reportDir: /zap/wrk, reportFile: report.json}}
"""


def addresses(sitemap: str) -> list[str]:
    """Every sitemap address once. English twins are left out: same code."""
    found = re.findall(r"<loc>([^<]+)</loc>", sitemap)
    pages = [u for u in found if not u.startswith(SITE + "/en")]
    return list(dict.fromkeys(pages + [SITE + path for path in EXTRA]))


def reads(urls: list[str]) -> dict[str, list[str]]:
    """File name -> its addresses: each list page alone, then all the others."""
    lists = [u for u in urls if u.startswith(LIST_PAGES)]
    files = {f"list-{n}.txt": [url] for n, url in enumerate(lists)}
    return {**files, "urls.txt": [u for u in urls if u not in lists]}


def plan(files: dict[str, list[str]]) -> str:
    """ZAP's plan: read one file, wait, read the next."""
    wait = f"\n  - type: delay\n    parameters: {{time: '{WAIT_SECONDS}'}}\n"
    steps = [
        f"  - type: import\n    parameters: {{type: url, fileName: /zap/wrk/{name}}}"
        for name in files
    ]
    total = sum(map(len, files.values()))
    return PLAN.format(site=SITE, reads=wait.join(steps), least=total * 9 // 10)


def answers(urls: list[str]) -> int:
    """How many of the first pages answer 200, asked before the scan."""
    good = 0
    for url in [u for u in urls if not u.startswith(LIST_PAGES)][:5]:
        try:
            with urllib.request.urlopen(url, timeout=20) as response:  # noqa: S310 — our own https site
                good += response.status == 200
        except (urllib.error.URLError, TimeoutError):
            pass
    return good


def zap_command(out: Path) -> list[str]:
    command = ["docker", "run", "--rm", "--network", "host"]
    command += ["-u", str(os.getuid()), "-e", "HOME=/tmp", "-v", f"{out}:/zap/wrk"]
    # -dir: the user of a CI machine is not in the image's list of users, so Java
    # finds no home for it, and ZAP stopped before the first page («Unable to
    # create home directory: /zap/?/.ZAP/», MEH-4467, 29/12/2026).
    command += [IMAGE, "zap.sh", "-cmd", "-silent", "-dir", "/tmp/zap"]
    command += ["-autorun", "/zap/wrk/plan.yaml"]
    proxy = re.fullmatch(r"http://([^:/]+):(\d+)/?", os.environ.get("HTTPS_PROXY", ""))
    if proxy:
        for key, value in (("host", proxy[1]), ("port", proxy[2]), ("enabled", "true")):
            command += ["-config", f"network.connection.httpProxy.{key}={value}"]
    return command


def scan(out: Path) -> str | None:
    """Run ZAP into `out`; the reason when there is no report."""
    try:
        with urllib.request.urlopen(SITE + "/sitemap.xml", timeout=30) as response:  # noqa: S310 — our own https site
            urls = addresses(response.read().decode())
    except (urllib.error.URLError, TimeoutError) as error:
        return f"the sitemap did not load: {error}"
    if len(urls) < MIN_PAGES:
        return f"the sitemap listed {len(urls)} pages, expected at least {MIN_PAGES}"
    if answers(urls) == 0:
        return "none of the first pages answered 200"
    files = reads(urls)
    for name, batch in files.items():
        (out / name).write_text("\n".join(batch) + "\n")
    (out / "plan.yaml").write_text(plan(files))
    try:
        done = subprocess.run(
            zap_command(out), capture_output=True, text=True, timeout=1500
        )
    except (subprocess.TimeoutExpired, FileNotFoundError) as error:
        return f"ZAP did not run: {type(error).__name__}"
    (out / "zap.log").write_text(done.stdout + done.stderr)
    if not (out / "report.json").exists():
        # With no report there are no findings to leak, so CI may show why.
        why = " / ".join((done.stdout + done.stderr).strip().splitlines()[-3:])
        return f"ZAP wrote no report (exit {done.returncode}): {why}"
    if done.returncode != 0:
        return (
            f"ZAP did not read enough pages (exit {done.returncode}); see {out}/zap.log"
        )
    return None


def accepted() -> dict[str, str]:
    with ACCEPTED.open(encoding="utf-8") as handle:
        rows = csv.DictReader(handle, delimiter="\t")
        return {row["rule"]: row["why_accepted"] for row in rows}


def judge(report: dict, known: dict[str, str]) -> tuple[int, list[str]]:
    """(exit code, one line per new finding)."""
    alerts = [a for site in report.get("site", []) for a in site.get("alerts", [])]
    if CANARY not in {a["pluginid"] for a in alerts}:
        return 2, [
            "the site's own headers are not in the report: the pages were not read"
        ]
    new = [a for a in alerts if a["alertRef"] not in known]
    lines = [
        f"{a['alertRef']} {a['riskdesc']} | {a['name']} | {a['instances'][0]['uri']}"
        for a in new
    ]
    return (1 if new else 0), lines


def self_test() -> int:
    def alert(ref: str) -> dict:
        page = [{"uri": SITE}]
        rule = ref.split("-")[0]
        return {
            "pluginid": rule,
            "alertRef": ref,
            "riskdesc": "Low",
            "name": "n",
            "instances": page,
        }

    known = {CANARY + "-6": "read"}
    cases = [
        ("only what was accepted", [alert(CANARY + "-6")], 0),
        ("a new kind of finding", [alert(CANARY + "-6"), alert("10011")], 1),
        ("a weaker CSP is new, though CSP is known", [alert(CANARY + "-10")], 1),
        ("the pages were not read", [alert("10011")], 2),
        ("an empty report", [], 2),
    ]
    wrong = [
        n for n, a, want in cases if judge({"site": [{"alerts": a}]}, known)[0] != want
    ]
    locs = f"<loc>{SITE}/map</loc><loc>{SITE}/en/map</loc><loc>{SITE}/map</loc>"
    if addresses(locs)[:2] != [SITE + "/map", SITE + "/login"]:
        wrong.append("the address list")
    region = SITE + "/producers/region/"
    files = reads([SITE + "/map", region + "south", region + "north"])
    if [len(batch) for batch in files.values()] != [1, 1, 1] or (
        plan(files).count("type: delay") != 2
    ):
        wrong.append("a list page is read without a wait after it")
    if not re.search(r" -dir /tmp/\w+ ", " ".join(zap_command(Path("/x")))):
        wrong.append("ZAP is not told where to keep its own files")
    if any(not why.strip() for why in accepted().values()) or not any(
        rule.startswith(CANARY) for rule in accepted()
    ):
        wrong.append(
            "passive_scan_accepted.tsv: a row without a reason, or no canary row"
        )
    print("self-test FAIL: " + "; ".join(wrong) if wrong else "self-test PASS")
    return 1 if wrong else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--out", type=Path)
    parser.add_argument("--read", type=Path)
    parser.add_argument("--brief", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        return self_test()
    source = args.read
    if source is None:
        out = (args.out or Path(tempfile.mkdtemp(prefix="passive-scan-"))).resolve()
        out.mkdir(parents=True, exist_ok=True)
        (out / "report.json").unlink(missing_ok=True)
        problem = scan(out)
        if problem:
            print(f"NO VERDICT: {problem}")
            return 2
        source = out / "report.json"
    code, lines = judge(json.loads(source.read_text()), accepted())
    if code == 2:
        print(f"NO VERDICT: {lines[0]}")
    elif code == 1 and args.brief:
        print(
            f"{len(lines)} new kinds of finding. Read them with: python3 scripts/ops/passive_scan.py"
        )
    elif code == 1:
        print("\n".join(["New, not in passive_scan_accepted.tsv:", *lines]))
    else:
        print("Nothing new.")
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:  # noqa: BLE001 - a crash is no verdict, not a finding
        print(f"NO VERDICT: {type(error).__name__}: {error}")
        sys.exit(2)
