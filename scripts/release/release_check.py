#!/usr/bin/env python3
"""The check after a release, without anyone remembering it (MEH-4448, docs/SLO.md).

  python scripts/release/release_check.py            decide, and open or close the issue
  python scripts/release/release_check.py --dry-run  decide and print only

.github/workflows/release-check.yml runs it every hour. It asks Sentry for the
requests of each production release, and when the newest one is 30 minutes to 24
hours old it compares it with the last release that met the targets, by the
limits in reliability.py.

ROLL BACK opens one GitHub issue assigned to the repo owner. WATCH does so only
when it still holds two hours after the release: the first hour is few samples.
KEEP within the targets closes it, also after the first day or a roll-back.
Slow answers have a second suspect besides the code: Railway may have put the
release on a slower machine. The readiness check does the same small work in
every release, so when it slowed down too, the issue says to redeploy first.
One release is reported once per verdict, however often its rates cross a limit.
No answer (Sentry refused the token, sent nothing, or stopped receiving
requests) opens its own issue and exits 2; it never reads as «fine».

Needs SENTRY_RELEASE_READ_TOKEN (read-only, docs/ACCESS.md) and, without
--dry-run, `gh` with issues: write. It never rolls anything back.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, NamedTuple

from reliability import BASE, FIELDS, MAX_ERROR_RATE, MAX_SLOW_RATE, MIN_REQUESTS, Counts, after_release

EVENTS_URL = "https://us.sentry.io/api/0/organizations/df7d71a2ad7a/events/"
READINESS = "is_transaction:true environment:production project:mehamakor-backend transaction:/health/readiness"
READINESS_MS = "p50(span.duration)"
MIN_READINESS = 50  # Sentry's estimate, about 5 recorded; monitors ask every minute
SLOW_MACHINE = 1.5  # 28/12: 49 ms against 30. Normal releases on like machines: 28 to 34
COUNT_FIELDS: list[str] = json.loads(FIELDS)
FIRST, LAST = "min(timestamp)", "max(timestamp)"

HOUR = 3600
MIN_AGE = HOUR / 2  # the deploy settles and caches fill
MAX_AGE = 24 * HOUR  # after a day the hourly Sentry alerts cover it
WATCH_AGE = 2 * HOUR
SILENT_AFTER = 6 * HOUR  # no request at all for this long: Sentry is not receiving

TITLE = "בדיקה אחרי גרסה: יותר שגיאות או איטיות"
NO_ANSWER_TITLE = "בדיקה אחרי גרסה: אין תשובה מ-Sentry"
OWNER = "levismadar80-ship-it"


class CheckError(Exception):
    """No answer about the release. Never read as «fine»."""


class Release(NamedTuple):
    sha: str
    counts: Counts
    first: float
    last: float


class Result(NamedTuple):
    action: str  # none | open | close
    line: str
    sha: str = ""
    verdict: str = ""
    old_sha: str = ""
    slow_only: bool = False  # the verdict is about speed, not failures
    machine: str = ""  # why the machine is the first suspect, or empty


def on_target(c: Counts) -> bool:
    return c.error_rate <= MAX_ERROR_RATE and c.slow_rate <= MAX_SLOW_RATE


def rows_to_releases(rows: list[dict[str, Any]]) -> list[Release]:
    out = []
    for row in rows:
        if not row.get("release"):
            continue
        try:
            counts = Counts(*(int(row[f] or 0) for f in COUNT_FIELDS))
            out.append(Release(row["release"], counts, float(row[FIRST]), float(row[LAST])))
        except (KeyError, TypeError, ValueError) as exc:
            raise CheckError(f"Sentry's answer changed shape ({exc!r}): {row}") from exc
    return out


def decide(releases: list[Release], now: float) -> Result:
    if not releases:
        raise CheckError("Sentry returned no production release: check the token's project access")
    # By the last request, not the first: after a roll-back the older release is live again.
    new = max(releases, key=lambda r: r.last)
    if now - new.last > SILENT_AFTER:
        raise CheckError(f"no production request in Sentry for {(now - new.last) / HOUR:.0f} hours")
    age = now - new.first
    name = f"release {new.sha[:9]}, {age / HOUR:.1f} hours old"
    if age < MIN_AGE:
        return Result("none", f"too early: {name}")
    earlier = [r for r in releases if r is not new and r.counts.requests >= MIN_REQUESTS]
    if not earlier:
        raise CheckError(f"no earlier release with {MIN_REQUESTS} requests to compare with")
    # Not simply the one before: a fix that is as bad as the release it fixes would read as KEEP.
    old = max([r for r in earlier if on_target(r.counts)] or earlier, key=lambda r: r.last)
    verdict, why = after_release(old.counts, new.counts)
    line = f"{verdict}: {why} ({name}, compared with {old.sha[:9]})"
    action = "none"
    if verdict == "KEEP" and on_target(new.counts):
        action = "close"
    elif age <= MAX_AGE and (verdict == "ROLL BACK" or (verdict == "WATCH" and age >= WATCH_AGE)):
        action = "open"
    slow_only = why.startswith("slow answers") and new.counts.error_rate <= MAX_ERROR_RATE
    return Result(action, line, new.sha, verdict, old.sha, slow_only)


def slow_machine(rows: list[dict[str, Any]], new: str, old: str) -> str:
    """The readiness times when the new release's are much longer, else empty."""
    try:
        ms = {r["release"]: float(r[READINESS_MS]) for r in rows if int(r["count()"]) >= MIN_READINESS}
    except (KeyError, TypeError, ValueError) as exc:
        raise CheckError(f"Sentry's readiness answer changed shape ({exc!r})") from exc
    if new not in ms or old not in ms or ms[new] < SLOW_MACHINE * ms[old]:
        return ""
    return f"/health/readiness {ms[old]:.0f} ms -> {ms[new]:.0f} ms"


def with_machine(result: Result, token: str) -> Result:
    """Adds the machine to a finding about speed. No answer here never hides the finding."""
    if result.action != "open" or not result.slow_only:
        return result
    try:
        rows = fetch(token, ["release", "count()", READINESS_MS, LAST], READINESS)
        return result._replace(machine=slow_machine(rows, result.sha, result.old_sha))
    except CheckError as exc:
        print(f"::warning::the machine's speed was not checked: {exc}")
        return result


def fetch(token: str, fields: list[str], query: str) -> list[dict[str, Any]]:
    params = [("field", f) for f in fields]
    params += [("dataset", "spans"), ("statsPeriod", "30d"), ("per_page", "100"), ("sort", f"-{LAST}"), ("query", query)]
    req = urllib.request.Request(
        f"{EVENTS_URL}?{urllib.parse.urlencode(params)}", headers={"Authorization": f"Bearer {token}"}
    )
    for attempt in (1, 2, 3):
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                rows: list[dict[str, Any]] = json.load(res)["data"]
                return rows
        except urllib.error.HTTPError as exc:
            if exc.code < 500 and exc.code != 429:
                raise CheckError(f"Sentry answered HTTP {exc.code}: {exc.read(300).decode(errors='replace')}") from exc
            error: Exception = exc
        except (OSError, ValueError, KeyError) as exc:
            error = exc
        if attempt < 3:
            time.sleep(20)
    # The type only: urllib puts a malformed Authorization header, token and all, in the message.
    raise CheckError(f"Sentry did not answer after 3 tries ({type(error).__name__})")


def gh(*args: str) -> str:
    done = subprocess.run(["gh", *args], check=False, capture_output=True, text=True)
    if done.returncode:
        # Raised, not returned: an API error must not read as «no issue is open».
        raise RuntimeError(f"gh {args[0]} {args[1]} failed: {done.stderr.strip()}")
    return done.stdout


def own_issues(title: str) -> list[dict[str, Any]]:
    """Newest first. Only issues this workflow wrote: the repo is public, and anyone can copy a title."""
    found: list[dict[str, Any]] = json.loads(gh(
        "issue", "list", "--state", "all", "--app", "github-actions", "--limit", "30",
        "--search", f'"{title}" in:title sort:created-desc', "--json", "number,title,body,state",
    ))
    return [i for i in found if i["title"] == title]


def close(title: str, note: str) -> str:
    still_open = [i for i in own_issues(title) if i["state"] == "OPEN"]
    for issue in still_open:
        gh("issue", "close", str(issue["number"]), "--comment", note)
    return f"closed {', '.join('#' + str(i['number']) for i in still_open)}" if still_open else "no issue is open"


def report(result: Result) -> str:
    """Open, update or close the finding's issue. A verdict already reported for this release is silent."""
    if result.action == "none":
        return "no issue change"
    if result.action == "close":
        return close(TITLE, result.line)
    issues = own_issues(TITLE)
    marks = {v: f"<!-- {result.sha} {v} -->" for v in ("WATCH", "ROLL BACK")}
    same = next((i for i in issues if any(m in i["body"] for m in marks.values())), None)
    if same and (marks["ROLL BACK"] in same["body"] or marks[result.verdict] in same["body"]):
        if same["state"] == "OPEN":
            return f"already reported in #{same['number']}"
        gh("issue", "reopen", str(same["number"]))
        return f"reopened #{same['number']}"
    todo = (
        "גם בדיקת התקינות של השרת נהיתה איטית, ולכן החשוד הראשון הוא המחשב של Railway ולא הקוד. "
        f"ההמלצה היא להפעיל מחדש את אותה גרסה ולמדוד שוב אחרי שעה (`{result.machine}`). "
        "אם היא עדיין איטית, חוזרים לגרסה הקודמת לפי `docs/release/ROLLBACK.md`. ספיר מחליטה."
        if result.machine
        else "ההמלצה היא לחזור לגרסה הקודמת. שיחה בפרויקט מכינה את החזרה לפי `docs/release/ROLLBACK.md`, וספיר מחליטה."
        if result.verdict == "ROLL BACK"
        else "עוד לא סיבה לחזור אחורה. שיחה בפרויקט בודקת אילו דפים איטיים או נכשלים."
    )
    body = "\n".join([
        marks[result.verdict], f"@{OWNER} אחרי הגרסה האחרונה האתר איטי יותר או מחזיר יותר שגיאות.", "",
        f"`{result.line}`", "", todo, "",
        "הבדיקה רצה כל שעה, וה-issue נסגר לבד כשהמצב חוזר לתקין. הסבר: `docs/SLO.md`.",
    ])
    issue = same or next((i for i in issues if i["state"] == "OPEN"), None)
    if issue is None:
        return gh("issue", "create", "--title", TITLE, "--assignee", OWNER, "--body", body).strip()
    number = str(issue["number"])
    if issue["state"] != "OPEN":
        gh("issue", "reopen", number)
    # The comment is what reaches her phone. Before the edit: the mark says «already told».
    gh("issue", "comment", number, "--body", f"@{OWNER} {result.line}\n\n{todo}")
    gh("issue", "edit", number, "--body", body)
    return f"updated #{number}"


def report_no_answer(why: str) -> str:
    still_open = next((i for i in own_issues(NO_ANSWER_TITLE) if i["state"] == "OPEN"), None)
    if still_open:
        return f"already reported in #{still_open['number']}"
    body = "\n".join([
        f"@{OWNER} הבדיקה שאחרי גרסה לא קיבלה תשובה מ-Sentry, ולכן היא לא יודעת אם הגרסה תקינה.", "",
        f"`{why}`", "",
        "אם כתוב HTTP 401 או 403, המפתח `SENTRY_RELEASE_READ_TOKEN` בוטל או הוחלף, וההוראות ב-`docs/ACCESS.md` §9. "
        "ה-issue נסגר לבד כש-Sentry עונה.",
    ])
    return gh("issue", "create", "--title", NO_ANSWER_TITLE, "--assignee", OWNER, "--body", body).strip()


def main() -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").split("\n", maxsplit=1)[0])
    ap.add_argument("--dry-run", action="store_true")
    dry_run = ap.parse_args().dry_run
    token = os.environ.get("SENTRY_RELEASE_READ_TOKEN", "").strip()
    try:
        if not token:
            raise CheckError("SENTRY_RELEASE_READ_TOKEN is not set (docs/ACCESS.md)")
        rows = fetch(token, ["release", *COUNT_FIELDS, FIRST, LAST], BASE)
        result = with_machine(decide(rows_to_releases(rows), time.time()), token)
    except CheckError as exc:
        print(f"::error::release check has no answer: {exc}")
        if not dry_run:
            print(report_no_answer(str(exc)))
        return 2
    print(result.line)
    if result.machine:
        print(f"the machine is the first suspect: {result.machine}")
    if dry_run:
        print(f"dry run, would do: {result.action}")
    else:
        close(NO_ANSWER_TITLE, "Sentry answers again.")
        print(report(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
