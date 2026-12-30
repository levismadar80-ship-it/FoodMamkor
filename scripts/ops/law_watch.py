#!/usr/bin/env python3
"""Did a law the site relies on change? (Sapir 30/12/2026, MEH-4467)

Reads each law named in law_watch_seen.tsv from the Open Law Book
(he.wikisource.org). Its page opens with a list of every amendment, most with
a link to the official PDF, so one that is not in the tsv yet is news.

    python scripts/ops/law_watch.py            # check
    python scripts/ops/law_watch.py --accept   # after reading: mark all as seen

The quarterly issue (recurring-checks.yml) carries what it prints. An amendment
is reported every time until someone reads it and accepts it.
Volunteers keep the pages, so the official PDF decides, and a change they have
not entered yet is not seen. Two amendments in one PDF count as one. It cannot
see a new law that is not in the tsv, a bill that has not passed, or what the
regulator says.

github.com/sefer-hachukim/laws (official Knesset data, one file per law) was
compared on 30/12/2026 and not used: it has no regulations, and for 4 of the 19
laws it did not list the newest amendment that these pages already had.

Exit 0 = nothing new, 1 = a new amendment (printed), 2 = a law could not be
read and nothing new was found in the rest.
"""

from __future__ import annotations

import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path

SEEN = Path(__file__).with_name("law_watch_seen.tsv")
SITE = "https://he.wikisource.org/w/index.php"
AGENT = "Mozilla/5.0 (compatible; law-watch)"
TIMEOUT = 30
# At 4 seconds the site answered 429 for 5 of the 27 pages (30/12/2026).
PAUSE_S = 10
RETRY_WAITS_S = (30, 90)

HEADER = re.compile(r"\{\{ח:פתיח-התחלה\}\}(.*?)\{\{ח:סוגר\}\}", re.DOTALL)
AMENDMENT = re.compile(r"\{\{ח:תיבה\|([^{}|]*)\|([^{}|]*)(?:\|(https?://[^{}|\s]+))?\}\}")


def amendment_id(where: str, title: str, url: str) -> str:
    """The PDF's name, or the gazette page and title when there is no link."""
    if url:
        return url.rsplit("/", 1)[-1].removesuffix(".pdf")
    return "_".join(f"{where} {title}".split())


def amendments(page: str) -> dict[str, str]:
    """{amendment id: "title (gazette page) link"} from a law's page. Empty when
    the text is not a law's page."""
    header = HEADER.search(page)
    if not header:
        return {}
    return {
        amendment_id(where, title, url): f"{title} ({where}) {url}".strip()
        for where, title, url in AMENDMENT.findall(header.group(1))
    }


def read_seen(path: Path) -> dict[str, list[str]]:
    rows = [r for r in path.read_text(encoding="utf-8").splitlines() if r and r[0] != "#"]
    return {law: ids.split() for law, ids in (r.split("\t") for r in rows)}


def write_seen(path: Path, seen: dict[str, list[str]]) -> None:
    head = [r for r in path.read_text(encoding="utf-8").splitlines() if r.startswith("#")]
    body = [f"{law}\t{' '.join(ids)}" for law, ids in seen.items()]
    path.write_text("\n".join([*head, *body]) + "\n", encoding="utf-8")


def fetch(law: str) -> str:
    query = urllib.parse.urlencode({"action": "raw", "title": law})
    request = urllib.request.Request(f"{SITE}?{query}", headers={"User-Agent": AGENT})
    for wait in (*RETRY_WAITS_S, None):
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT) as answer:
                return answer.read().decode("utf-8")
        except (urllib.error.URLError, TimeoutError) as error:
            gone = isinstance(error, urllib.error.HTTPError) and error.code == 404
            if wait is None or gone:
                raise
        time.sleep(wait)
    raise AssertionError("unreachable")


def check(
    seen: dict[str, list[str]], read: Callable[[str], str] = fetch, pause: float = PAUSE_S
) -> tuple[dict[str, dict[str, str]], dict[str, str]]:
    """({law: its new amendments}, {law: why it could not be read})."""
    news: dict[str, dict[str, str]] = {}
    unread: dict[str, str] = {}
    for law, ids in seen.items():
        try:
            found = amendments(read(law))
        except Exception as error:  # say so, never report "nothing"
            unread[law] = str(error)
            continue
        finally:
            time.sleep(pause)
        if not found:
            unread[law] = "the page has no list of amendments"
        elif fresh := {i: text for i, text in found.items() if i not in ids}:
            news[law] = fresh
    return news, unread


def main(argv: list[str]) -> int:
    seen = read_seen(SEEN)
    news, unread = check(seen)
    for law, fresh in news.items():
        print(f"NEW  {law}")
        for text in fresh.values():
            print(f"     {text}")
    for law, why in unread.items():
        print(f"NOT CHECKED  {law}: {why}")
    print(f"{len(seen)} laws, {len(news)} changed, {len(unread)} not checked")
    if "--accept" in argv:
        write_seen(SEEN, {law: [*ids, *news.get(law, {})] for law, ids in seen.items()})
    return 1 if news else 2 if unread else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
