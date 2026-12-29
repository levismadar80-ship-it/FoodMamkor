"""scripts/release/release_check.py (MEH-4448): when it speaks, and to whom.

The limits themselves are tested in test_meh4448_reliability_script.py. Here:
which release is «new» and which is «before», no answer is never «fine», and
the issue is opened once, updated on a change and closed on KEEP.
"""

import io
import json
import sys
import urllib.error
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "release"))

import release_check as rc
from reliability import Counts

NOW = 1_797_980_841.0
H = 3600


def release(sha, first_h, last_h, requests=5000, errors=0, slow=0):
    return rc.Release(sha, Counts(requests, errors, slow), NOW - first_h * H, NOW - last_h * H)


OLD = release("old", 40, 1, 40000, 0, 20)


@pytest.mark.parametrize(
    ("new", "action", "verdict"),
    [
        (release("new", 1, 0, 5190), "close", "KEEP"),
        (release("new", 1, 0, 1920, 50, 130), "open", "ROLL BACK"),
        (release("new", 1.9, 0, 5000, 60, 0), "none", "WATCH"),
        (release("new", 2, 0, 5000, 60, 0), "open", "WATCH"),
        (release("new", 1, 0, 300), "none", "NOT ENOUGH DATA"),
        (release("new", 0.49, 0, 1920, 900, 0), "none", ""),
        (release("new", 0.5, 0, 1920, 900, 0), "open", "ROLL BACK"),
        (release("new", 24, 0, 1920, 900, 0), "open", "ROLL BACK"),
        (release("new", 24.1, 0, 1920, 900, 0), "none", "ROLL BACK"),
        (release("new", 30, 0, 5190), "close", "KEEP"),
        (release("new", 1, 0, 900, 0, 20), "none", "KEEP"),
    ],
)
def test_what_it_does_for_each_verdict_and_age(new, action, verdict):
    got = rc.decide([OLD, new], NOW)
    assert (got.action, got.verdict) == (action, verdict)


def test_after_a_roll_back_the_old_release_is_live_and_the_issue_closes():
    bad = release("bad", 3, 1, 1920, 900, 0)
    older = release("older", 90, 40, 9000)
    assert rc.decide([older, release("old", 40, 0), bad], NOW).action == "close"


def test_a_fix_as_bad_as_the_release_it_fixes_is_not_kept():
    bad = release("bad", 5, 1, 5000, 90, 0)
    got = rc.decide([release("old", 40, 5), bad, release("new", 1, 0, 5000, 85, 0)], NOW)
    assert got.verdict == "WATCH"
    assert "compared with old" in got.line


def test_with_no_healthy_release_at_all_an_equally_bad_one_does_not_close_the_issue():
    bad = release("bad", 5, 1, 5000, 90, 0)
    assert rc.decide([bad, release("new", 1, 0, 5000, 85, 0)], NOW).action == "none"


def test_the_next_release_is_compared_with_the_live_one_not_the_rolled_back_one():
    bad = release("bad", 5, 4, 1920, 900, 0)
    got = rc.decide([release("old", 40, 1), bad, release("new", 1, 0, 1920, 900, 0)], NOW)
    assert got.verdict == "ROLL BACK"
    assert "compared with old" in got.line


def test_a_release_with_little_traffic_is_not_the_baseline():
    tiny = release("tiny", 2, 1.1, 499, 200, 0)
    got = rc.decide([release("old", 40, 2), tiny, release("new", 1, 0, 1920, 900, 0)], NOW)
    assert "compared with old" in got.line


@pytest.mark.parametrize(
    "releases",
    [[], [release("new", 1, 0)], [release("old", 90, 40), release("new", 20, 6.1)]],
    ids=["nothing", "no earlier release", "Sentry went silent"],
)
def test_no_answer_is_an_error_not_silence(releases):
    with pytest.raises(rc.CheckError):
        rc.decide(releases, NOW)


def row(**over):
    base = {"release": "abc", "count()": 10, rc.COUNT_FIELDS[1]: None, rc.COUNT_FIELDS[2]: 2.0, rc.FIRST: 1.0, rc.LAST: 2.0}
    return base | over


def test_rows_null_counts_are_zero_and_requests_with_no_release_are_left_out():
    got = rc.rows_to_releases([row(), row(release=None), row(release="")])
    assert got == [rc.Release("abc", Counts(10, 0, 2), 1.0, 2.0)]


def test_a_changed_answer_is_an_error():
    with pytest.raises(rc.CheckError, match="changed shape"):
        rc.rows_to_releases([row(**{rc.FIRST: "yesterday"})])


TOKEN = "secret-value"


@pytest.fixture
def github(monkeypatch):
    """A fake GitHub that keeps its issues, so a second run meets what the first one wrote."""
    calls, issues = [], []

    def fake(*args):
        calls.append(args)
        verb = args[1]
        if verb == "list":
            title = args[args.index("--search") + 1].split('"')[1]
            return json.dumps([i for i in reversed(issues) if title in i["title"]])
        if verb == "create":
            issues.append({"number": len(issues) + 1, "title": args[3], "body": args[-1], "state": "OPEN"})
            return "https://github.com/x/y/issues/1\n"
        issue = issues[int(args[2]) - 1]
        if verb == "edit":
            issue["body"] = args[-1]
        elif verb in ("close", "reopen"):
            issue["state"] = "CLOSED" if verb == "close" else "OPEN"
        return ""

    monkeypatch.setattr(rc, "gh", fake)
    return calls, issues


def verbs(calls):
    return [c[1] for c in calls if c[1] != "list"]


def run_main(monkeypatch, answer, *argv, token=TOKEN):
    """main() with Sentry answering `answer`: rows, or an exception to raise."""
    tries = []

    def urlopen(*_args, **_kwargs):
        tries.append(1)
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(json.dumps({"data": answer}).encode())

    monkeypatch.setattr(rc.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(rc.time, "sleep", lambda _s: None)
    monkeypatch.setattr(rc.time, "time", lambda: NOW)
    monkeypatch.setenv("SENTRY_RELEASE_READ_TOKEN", token)
    monkeypatch.setattr(sys, "argv", ["release_check.py", *argv])
    return rc.main(), len(tries)


def http_error(code):
    return urllib.error.HTTPError(rc.EVENTS_URL, code, "no", None, io.BytesIO(b"detail"))


BAD_ROWS = [
    {"release": r.sha, **dict(zip(rc.COUNT_FIELDS, r.counts, strict=True)), rc.FIRST: r.first, rc.LAST: r.last}
    for r in (OLD, release("new", 1, 0, 1920, 50, 130))
]


def speeds(new_ms, count=600):
    return [
        {"release": "old", "count()": 7000, rc.READINESS_MS: 30.0},
        {"release": "new", "count()": count, rc.READINESS_MS: new_ms},
    ]


@pytest.mark.parametrize(
    ("rows", "suspect"),
    [
        (speeds(48.8), True),  # 28/12, release 1.5.52
        (speeds(45), True),
        (speeds(44), False),
        (speeds(48.8, count=49), False),
        (speeds(48.8)[1:], False),
        ([], False),
    ],
)
def test_a_much_slower_readiness_check_points_at_the_machine(rows, suspect):
    assert bool(rc.slow_machine(rows, "new", "old")) is suspect


def sentry(monkeypatch, counts, readiness):
    """Sentry answers the counts first, then the readiness times. Returns the queries it got."""
    asked = []

    def fetch(_token, _fields, query):
        asked.append(query)
        answer = counts if query == rc.BASE else readiness
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(rc, "fetch", fetch)
    return asked


def rows_of(*releases):
    return [
        {"release": r.sha, **dict(zip(rc.COUNT_FIELDS, r.counts, strict=True)), rc.FIRST: r.first, rc.LAST: r.last}
        for r in releases
    ]


SLOW = rows_of(OLD, release("new", 1, 0, 1920, 0, 200))
FAILING = rows_of(OLD, release("new", 1, 0, 1920, 50, 200))


@pytest.mark.parametrize(
    ("counts", "readiness", "redeploy", "asked"),
    [
        (SLOW, speeds(48.8), True, 2),
        (SLOW, speeds(31), False, 2),
        (SLOW, rc.CheckError("503"), False, 2),
        (FAILING, speeds(48.8), False, 1),
    ],
    ids=["slow machine", "slow code", "no answer about the machine", "failures too"],
)
def test_a_slow_machine_gets_a_redeploy_first_and_the_rest_a_roll_back(
    monkeypatch, github, counts, readiness, redeploy, asked
):
    monkeypatch.setattr(rc.time, "time", lambda: NOW)
    monkeypatch.setenv("SENTRY_RELEASE_READ_TOKEN", TOKEN)
    monkeypatch.setattr(sys, "argv", ["release_check.py"])
    queries = sentry(monkeypatch, counts, readiness)
    assert rc.main() == 0
    assert len(queries) == asked
    body = github[1][0]["body"]
    assert "ROLLBACK.md" in body
    assert ("להפעיל מחדש" in body) is redeploy


def test_a_bad_release_goes_from_sentry_to_an_issue(monkeypatch, github):
    assert run_main(monkeypatch, BAD_ROWS) == (0, 1)
    assert verbs(github[0]) == ["create"]
    assert github[1][0]["title"] == rc.TITLE


def test_a_dry_run_never_touches_github(monkeypatch, github, capsys):
    assert run_main(monkeypatch, BAD_ROWS, "--dry-run")[0] == 0
    assert run_main(monkeypatch, http_error(401), "--dry-run")[0] == 2
    assert github[0] == []
    assert "would do: open" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("answer", "tries"),
    [
        (http_error(401), 1),
        (http_error(503), 3),
        (http_error(429), 3),
        (urllib.error.URLError("down"), 3),
        (ValueError(f"Invalid header value b'Bearer {TOKEN}'"), 3),
        ([], 1),
    ],
    ids=["401", "503", "429", "network", "bad header", "no rows"],
)
def test_no_answer_exits_2_reports_once_and_never_prints_the_token(monkeypatch, github, capsys, answer, tries):
    assert run_main(monkeypatch, answer) == (2, tries)
    assert run_main(monkeypatch, answer)[0] == 2
    assert verbs(github[0]) == ["create"]
    assert github[1][0]["title"] == rc.NO_ANSWER_TITLE
    assert TOKEN not in capsys.readouterr().out + github[1][0]["body"]


def test_the_no_answer_issue_closes_when_sentry_answers(monkeypatch, github):
    run_main(monkeypatch, http_error(503))
    run_main(monkeypatch, BAD_ROWS)
    assert [i["state"] for i in github[1]] == ["CLOSED", "OPEN"]


def test_a_missing_token_exits_2(monkeypatch, github):
    assert run_main(monkeypatch, BAD_ROWS, token=" ") == (2, 0)


def test_a_failed_gh_call_is_an_error_not_an_empty_list(monkeypatch):
    failed = rc.subprocess.CompletedProcess([], 1, "", "HTTP 403")
    monkeypatch.setattr(rc.subprocess, "run", lambda *_a, **_k: failed)
    with pytest.raises(RuntimeError, match="HTTP 403"):
        rc.own_issues(rc.TITLE)


ROLL = rc.Result("open", "ROLL BACK: numbers", "sha1", "ROLL BACK")
WATCH = rc.Result("open", "WATCH: numbers", "sha1", "WATCH")
KEEP = rc.Result("close", "KEEP: numbers", "sha1", "KEEP")
NONE = rc.Result("none", "too early")


@pytest.mark.parametrize(
    ("results", "want"),
    [
        ([NONE], []),
        ([KEEP], []),
        ([ROLL, ROLL], ["create"]),
        ([WATCH, ROLL, WATCH, ROLL], ["create", "comment", "edit"]),
        ([WATCH, KEEP, WATCH, KEEP], ["create", "close", "reopen", "close"]),
        ([WATCH, KEEP, ROLL], ["create", "close", "reopen", "comment", "edit"]),
        ([ROLL, ROLL._replace(sha="sha2")], ["create", "comment", "edit"]),
        ([ROLL, KEEP, ROLL._replace(sha="sha2")], ["create", "close", "create"]),
    ],
)
def test_each_verdict_of_a_release_is_told_once(github, results, want):
    for result in results:
        rc.report(result)
    assert verbs(github[0]) == want


def test_the_owner_is_assigned_and_only_the_workflows_own_issues_count(github):
    rc.report(ROLL)
    listed, created = github[0]
    assert listed[listed.index("--app") + 1] == "github-actions"
    assert created[created.index("--assignee") + 1] == rc.OWNER
    assert f"@{rc.OWNER}" in created[-1]


def test_an_issue_with_a_longer_title_is_not_ours(github):
    github[1].append({"number": 1, "title": f"{rc.TITLE} (copy)", "body": "<!-- sha1 ROLL BACK -->", "state": "OPEN"})
    rc.report(ROLL)
    assert verbs(github[0]) == ["create"]
