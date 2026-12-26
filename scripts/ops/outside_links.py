#!/usr/bin/env python3
"""Do the links from our pages to other sites still open? (Sapir 24/12/2026, MEH-4407)

A page of the Health Ministry or Kol Zchut moves, and our link to it opens
«not found» with nobody told. This reads every https link in the frontend's
code and messages (comments skipped), opens each one once, and prints:

  BROKEN       404, 410, or a site name that no longer exists -> exit 1
  NOT CHECKED  the site refused a robot, was slow or down -> a person looks,
               and it is never counted as working

Lychee does the same for a folder of documents; it was not used because it
also opens the links in code comments and the sample links in placeholders,
and both are most of what it would find here.

    python scripts/ops/outside_links.py            # check
    python scripts/ops/outside_links.py --list     # only print the links
"""

from __future__ import annotations

import argparse
import re
import socket
import ssl
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCAN = ("frontend/app", "frontend/components", "frontend/lib", "frontend/messages")
SUFFIXES = {".js", ".jsx", ".ts", ".tsx", ".json"}
URL = re.compile(r"https?://[^\s\"'`<>()\\{}\[\]|]+")
COMMENT = re.compile(r"/\*.*?\*/|^\s*//.*?$|(?<=[\s;,{(])//\s.*?$", re.S | re.M)
# Addresses the code talks to or matches against, and samples in placeholders:
# nobody clicks them.
SKIP = re.compile(
    r"^https?://("
    r"([^/]*\.)?mehamakor\.|localhost|127\.|schema\.org|www\.w3\.org|www\.sitemaps\.org|a\.b\b"
    r"|res\.cloudinary\.com|res$|img\.|images\.unsplash\.com|unpkg\.com|chatgpt$"
    r"|[^/]*(googleapis|clarity|posthog|sentry)\.|accounts\.google\.com/gsi|challenges\.cloudflare\.com"
    r"|appleid|api\.|tile\.|nominatim\.|wa\.me|x\.com/map|chat\.whatsapp\.com|orders\.co\.il|ontopo\.com"
    r"|(www\.)?(example|shop|erez|x|evil)\.co|bread\.jpg"
    r"|(www\.)?(instagram|tiktok|facebook|fb)\.(com|watch)/?(p/|reel/|watch|x$|hasade|erezbakery|@?$)"
    r"|docs\.google\.com/spreadsheets/d/$|whatsapp\.com/channel/$"
    r")",
    re.I,
)
AGENT = "Mozilla/5.0 (compatible; link-check)"
TIMEOUT = 20
GONE = {404, 410}


def links(root: Path = ROOT) -> dict[str, str]:
    """{url: the first file that holds it}."""
    found: dict[str, str] = {}
    for folder in SCAN:
        for file in sorted((root / folder).rglob("*")):
            if file.suffix not in SUFFIXES or not file.is_file():
                continue
            text = file.read_text(encoding="utf-8")
            if file.suffix != ".json":
                text = COMMENT.sub("", text)
            for match in URL.finditer(text):
                # A template literal: the address is only known on the page.
                if text[match.end() : match.end() + 1] in "{[" or match.group().endswith("$"):
                    continue
                url = match.group().rstrip(".,;:…")
                if "…" not in url and "." in url and not SKIP.search(url):
                    found.setdefault(url, str(file.relative_to(root)))
    return found


def verdict(url: str, opener=urllib.request.urlopen) -> tuple[str, str]:
    """("ok" | "broken" | "unknown", why)."""
    request = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept-Language": "he,en"})
    try:
        with opener(request, timeout=TIMEOUT) as answer:
            return "ok", str(answer.status)
    except urllib.error.HTTPError as error:
        return ("broken" if error.code in GONE else "unknown"), str(error.code)
    except urllib.error.URLError as error:
        if isinstance(error.reason, socket.gaierror) and error.reason.errno == socket.EAI_NONAME:
            return "broken", "the site's name no longer exists"
        return "unknown", str(error.reason)
    except (OSError, ssl.SSLError, ValueError) as error:
        return "unknown", str(error)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Open every outside link the site shows, once.")
    parser.add_argument("--list", action="store_true", help="print the links and stop")
    args = parser.parse_args(argv)
    found = links()
    if not found:
        print("ERROR: no outside link found, so nothing was checked")
        return 2
    if args.list:
        print("\n".join(f"{url}\t{file}" for url, file in sorted(found.items())))
        return 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(zip(found, pool.map(verdict, found)))
    count = {"ok": 0, "broken": 0, "unknown": 0}
    for url, (kind, why) in sorted(results, key=lambda r: r[1][0]):
        count[kind] += 1
        if kind != "ok":
            print(f"{'BROKEN' if kind == 'broken' else 'NOT CHECKED'}: {url} ({why}) in {found[url]}")
    print(f"outside-links: {len(found)} links, {count['ok']} open, {count['broken']} broken, {count['unknown']} not checked")
    if count["broken"]:
        return 1
    if not count["ok"]:
        print("ERROR: not one link could be opened, so this run says nothing about them")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
