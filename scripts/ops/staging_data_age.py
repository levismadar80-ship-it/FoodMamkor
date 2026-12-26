"""
Module:   ops/staging_data_age
Purpose:  Say when staging's demo data is older than a week, which means the
          weekly reset did not run. On 26/12/2026 every business on staging
          was 13 days old: the reset (backend/app/services/staging_reset_job.py,
          Saturday 23:00 UTC) runs inside the backend, and staging sleeps since
          13/12, so it missed 19/12 and nobody saw it (MEH-4877).
Touches:  One GET to staging's public API, the flagship demo business
          (`ruach-hasadeh`, seeded on every reset). Nothing else.
Does NOT: reset anything, log in, or read any personal data. Does NOT send the
          bypass secret anywhere but the staging host (no redirects followed,
          MEH-3607).
Exit:     0 fresh · 1 older than MAX_AGE_DAYS, or the flagship is gone ·
          2 no answer (secret missing, HTTP error, timeout).
Usage:    VERCEL_AUTOMATION_BYPASS_SECRET=... python3 scripts/ops/staging_data_age.py
          Weekly in .github/workflows/recurring-checks.yml (job staging_data).
History:  MEH-4877 (creation).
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
# The job runs Monday morning; the reset runs Saturday night, so a fresh
# flagship is 1-2 days old there. One missed reset makes it 8 or more.
MAX_AGE_DAYS = 7
TIMEOUT_S = 60
# A sleeping staging takes a while to wake; the first answer may be a 5xx.
ATTEMPTS = 3


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003
        return None


def fetch_age(secret: str) -> int | None:
    """Days since the flagship was created, or None when it is not there."""
    opener = urllib.request.build_opener(_NoRedirect)
    req = urllib.request.Request(
        f"{STAGING}/api/producers/by-slug/{FLAGSHIP}",
        headers={
            "x-vercel-protection-bypass": secret,
            "User-Agent": "mehamakor-staging-data-age",
        },
    )
    last: Exception | None = None
    for attempt in range(ATTEMPTS):
        try:
            with opener.open(req, timeout=TIMEOUT_S) as r:
                body = json.loads(r.read().decode("utf-8"))
            return body.get("days_since_created")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            last = e
        except (urllib.error.URLError, TimeoutError) as e:
            last = e
        time.sleep(20 * (attempt + 1))
    raise RuntimeError(f"no answer from staging: {last}")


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
    secret = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET", "")
    if not secret:
        print("secret not set: VERCEL_AUTOMATION_BYPASS_SECRET")
        return 2
    try:
        age = fetch_age(secret)
    except RuntimeError as e:
        print(e)
        return 2
    code, line = verdict(age)
    print(line)
    return code


if __name__ == "__main__":
    sys.exit(main())
