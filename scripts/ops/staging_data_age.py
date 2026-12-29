"""
Module:   ops/staging_data_age
Purpose:  Say when staging's demo data is older than a week, which means the
          weekly reset did not run. On 26/12/2026 every business on staging
          was 13 days old: the reset (backend/app/services/staging_reset_job.py,
          Saturday 23:00 UTC) runs inside the backend, and staging sleeps since
          13/12, so it missed 19/12 and nobody saw it (MEH-4877).
          Then, on fresh data: whether the copies of the published businesses
          are there (MEH-4878). The copy step never fails the reset, so this
          is where a live site that did not answer it is seen.
Touches:  GETs only: staging's flagship demo business (`ruach-hasadeh`,
          seeded on every reset) and its listing, the live site's count.
Does NOT: reset anything, log in, or read any personal data. Does NOT send the
          bypass secret anywhere but the staging host (no redirects followed,
          MEH-3607).
Exit:     0 fresh · 1 older than MAX_AGE_DAYS, or the flagship is gone ·
          2 could not measure (secret missing, HTTP error, timeout, an answer
          that is not our API's) · 3 fresh, but copies are missing.
Usage:    VERCEL_AUTOMATION_BYPASS_SECRET=... python3 scripts/ops/staging_data_age.py
          Weekly in .github/workflows/recurring-checks.yml (job staging_data).
History:  MEH-4877 (creation); MEH-4878 (the copies).
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request

STAGING = "https://staging.mehamakor.co.il"
FLAGSHIP = "ruach-hasadeh"
LIVE = "https://mehamakor.co.il"
# copy_live_businesses.py SLUG_SUFFIX; a test holds the two together.
COPY_SUFFIX = "-copy"
# Businesses join and leave between Saturday night and Monday.
COPIES_FLOOR = 0.8
PAGE_SIZE = 100
MAX_PAGES = 20
# The job runs Monday morning; the reset runs Saturday night, so a fresh
# flagship is 1-2 days old there. One missed reset makes it 8 or more.
MAX_AGE_DAYS = 7
TIMEOUT_S = 60
# A sleeping staging takes a while to wake; the first answer may be a 5xx.
ATTEMPTS = 3


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003
        return None


class NoMeasure(Exception):
    """Staging gave no usable answer. The text is ours, never a library's: the
    workflow posts it in a public issue, and http.client puts a rejected header
    value (the bypass secret) in its own message."""


def _is_our_404(raw: bytes) -> bool:
    """True for our API's «no such business», not a 404 of Vercel or Railway."""
    try:
        return json.loads(raw)["detail"]["code"] == "business_not_found"
    except (ValueError, KeyError, TypeError):
        return False


def _age_in(raw: bytes) -> int:
    try:
        age = json.loads(raw)["days_since_created"]
    except (ValueError, KeyError, TypeError):
        age = None
    if type(age) is not int:
        raise NoMeasure("a 200 answer without days_since_created")
    return age


def _ask_once(opener: urllib.request.OpenerDirector, secret: str) -> int | None:
    req = urllib.request.Request(
        f"{STAGING}/api/producers/by-slug/{FLAGSHIP}",
        headers={
            "x-vercel-protection-bypass": secret,
            "User-Agent": "mehamakor-staging-data-age",
        },
    )
    try:
        with opener.open(req, timeout=TIMEOUT_S) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        if e.code == 404 and _is_our_404(e.read()):
            return None
        raise NoMeasure(f"HTTP {e.code}") from None
    return _age_in(raw)


def fetch_age(secret: str) -> int | None:
    """Days since the flagship was created, or None when our API says it is
    not there. Raises NoMeasure when no attempt got a usable answer."""
    opener = urllib.request.build_opener(_NoRedirect)
    last = ""
    for attempt in range(ATTEMPTS):
        if attempt:
            time.sleep(20 * attempt)
        try:
            return _ask_once(opener, secret)
        except NoMeasure as e:
            last = str(e)
        except Exception as e:  # noqa: BLE001 - only the type may be printed
            last = type(e).__name__
    raise NoMeasure(f"could not measure staging data: {last}")


def _json(opener: urllib.request.OpenerDirector, url: str, headers: dict) -> object:
    req = urllib.request.Request(
        url, headers={"User-Agent": "mehamakor-staging-data-age", **headers}
    )
    try:
        with opener.open(req, timeout=TIMEOUT_S) as r:
            return json.loads(r.read())
    except Exception as e:  # noqa: BLE001 - only the type may be printed
        raise NoMeasure(f"could not count the copies: {type(e).__name__}") from None


def fetch_copies(secret: str) -> tuple[int, int]:
    """(copies listed on staging, businesses listed on the live site)."""
    opener = urllib.request.build_opener(_NoRedirect)
    slugs: list[str] = []
    try:
        for page in range(MAX_PAGES):
            rows = _json(
                opener,
                f"{STAGING}/api/producers?limit={PAGE_SIZE}&offset={page * PAGE_SIZE}",
                {"x-vercel-protection-bypass": secret},
            )
            slugs += [str(row["slug"]) for row in rows]
            if len(rows) < PAGE_SIZE:
                break
        # No bypass header here: the secret goes to staging only.
        live = int(_json(opener, f"{LIVE}/api/producers/count", {})["count"])
    except (TypeError, KeyError, ValueError):
        raise NoMeasure("could not count the copies: an unknown answer") from None
    if live <= 0:
        raise NoMeasure("could not count the copies: the live site counts none")
    return sum(slug.endswith(COPY_SUFFIX) for slug in slugs), live


def copies_verdict(copies: int, live: int) -> tuple[int, str]:
    if copies < live * COPIES_FLOOR:
        return 3, (
            f"staging has {copies} copies of {live} published businesses: "
            "backend/scripts/copy_live_businesses.py did not finish. "
            "Its last lines in the reset's log say why"
        )
    return 0, f"staging has {copies} copies of {live} published businesses"


def verdict(age: int | None) -> tuple[int, str]:
    if age is None:
        return (
            1,
            f"the demo business {FLAGSHIP} is not on staging: the reset or a seed step failed",
        )
    if age > MAX_AGE_DAYS:
        return 1, (
            f"staging data is {age} days old (limit {MAX_AGE_DAYS}): the weekly reset did not run. "
            "Run it from Railway (docs/DEPLOYMENT.md «Resetting staging data») and find out why it stopped"
        )
    return 0, f"staging data is {age} days old: fresh"


def main() -> int:
    secret = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET", "").strip()
    if not secret:
        print("secret not set: VERCEL_AUTOMATION_BYPASS_SECRET")
        return 2
    try:
        age = fetch_age(secret)
    except NoMeasure as e:
        print(e)
        return 2
    code, line = verdict(age)
    print(line)
    if code:
        return code
    try:
        code, line = copies_verdict(*fetch_copies(secret))
    except NoMeasure as e:
        print(e)
        return 2
    print(line)
    return code


if __name__ == "__main__":
    sys.exit(main())
