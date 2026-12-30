"""
Module:   test_meh4440_batch_body_edit
Purpose:  a body edit on a Mergify batch PR starts no PR Checks job and does
          not replace the three checks the queue waits for (MEH-4440, 23/12/2026).
Touches:  reads .github/workflows/pr-checks.yml and .mergify.yml.
Does NOT: run GitHub Actions: it evaluates the root jobs' `if` and `name`
          expressions with a small stand-in for the operators they use.
Related:  scripts/ci/ci_catalog.py (job_names reads the same names)
"""
import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = yaml.safe_load((ROOT / ".github/workflows/pr-checks.yml").read_text(encoding="utf-8"))
JOBS = WORKFLOW["jobs"]
BATCH = "mergify/merge-queue/dewy-croquette-4a9e78"
FEATURE = "feature/meh-4440-x"


def _eval(expr: str, action: str, login: str, head: str):
    """GitHub's expression as Python: ==, &&, ||, !, startsWith, always(), cancelled()."""
    values = {
        "github.event.action": action,
        "github.event_name": "pull_request",
        "github.event.pull_request.user.login": login,
        "github.head_ref": head,
        "github.event.pull_request.number": 1 if head == BATCH else 2,
        "github.workflow": "PR Checks",
        "github.sha": "abc",
        "github.ref": "refs/pull/1/merge",
        "github.base_ref": "staging",
        "github.event.pull_request.draft": head.startswith("mergify/"),
    }
    py = expr
    for key in sorted(values, key=len, reverse=True):
        py = re.sub(rf"{re.escape(key)}(?![\w.])", repr(values[key]), py)
    py = py.replace("&&", " and ").replace("||", " or ").replace("!=", "≠")
    py = py.replace("!", " not ").replace("≠", "!=")
    py = re.sub(r"\bfalse\b", "False", re.sub(r"\btrue\b", "True", py))
    return eval(py, {"startsWith": str.startswith, "always": lambda: True, "cancelled": lambda: False, "format": str.format})  # noqa: S307 - our own workflow file


def _run(text: str, *event):
    """A `name:` or `if:` value with each ${{ }} part evaluated."""
    if text.startswith("${{") and text.endswith("}}") and text.count("${{") == 1:
        return _eval(text[3:-2].strip(), *event)
    return re.sub(r"\$\{\{(.*?)\}\}", lambda m: str(_eval(m.group(1).strip(), *event)), text)


ROOTS = [k for k, j in JOBS.items() if not j.get("needs")] + ["ci-gate"]


@pytest.mark.parametrize("job", ROOTS)
def test_a_batch_body_edit_starts_no_job(job):
    assert "if" in JOBS[job], f"{job} starts on every event"
    assert not _run(JOBS[job]["if"], "edited", "mergify[bot]", BATCH)


@pytest.mark.parametrize("job", ROOTS)
@pytest.mark.parametrize(
    "event",
    [
        ("opened", "mergify[bot]", BATCH),
        ("synchronize", "mergify[bot]", BATCH),
        ("labeled", "mergify[bot]", BATCH),
        ("edited", "someone", FEATURE),
        ("edited", "someone", BATCH),
        ("synchronize", "someone", FEATURE),
    ],
)
def test_every_other_event_still_runs_it(job, event):
    assert _run(JOBS[job]["if"], *event)


def test_jobs_with_needs_wait_for_a_root_that_is_skipped():
    for key, job in JOBS.items():
        needs = job.get("needs")
        if needs and key != "ci-gate":
            assert "changes" in ([needs] if isinstance(needs, str) else needs), key
            cond = str(job.get("if", ""))
            if "cancelled()" in cond or "always()" in cond:
                assert "needs.changes.outputs." in cond, f"{key} runs although Paths filter was skipped"


def test_the_queue_does_not_read_the_skipped_run():
    waited = set(re.findall(r"check-success=(?:@github-actions/)?(.+)", (ROOT / ".mergify.yml").read_text(encoding="utf-8")))
    edit = ("edited", "mergify[bot]", BATCH)
    normal = ("synchronize", "mergify[bot]", BATCH)
    names = {k: j["name"] for k, j in JOBS.items() if "matrix" not in j["name"]}
    assert waited & {_run(n, *normal) for n in names.values()} == {"CI gate (required)", "Repo guards", "Full checks"}
    assert not waited & {_run(n, *edit) for n in names.values()}
    # GitHub may post a skipped job under its unevaluated name; that must miss too.
    assert not waited & {n for n in names.values()}


def test_a_body_edit_never_replaces_a_waiting_label_run():
    """One lane keeps one pending run: an edit that does nothing must not take
    the place of the label run that reads a do-not-merge mark."""
    lane = lambda *event: _run(WORKFLOW["concurrency"]["group"], *event)  # noqa: E731
    assert lane("labeled", "mergify[bot]", BATCH) == lane("opened", "mergify[bot]", BATCH)
    assert lane("edited", "mergify[bot]", BATCH) != lane("labeled", "mergify[bot]", BATCH)
    assert lane("edited", "someone", FEATURE) == lane("labeled", "someone", FEATURE)


def test_a_red_leg_ends_the_batch_and_nothing_else_does():
    """MEH-4467: the queue reads each leg's own red instead of waiting for CI
    gate, and only of legs that CI gate would fail on anyway."""
    rules = yaml.safe_load((ROOT / ".mergify.yml").read_text(encoding="utf-8"))["queue_rules"]
    ((red, cancelled),) = [
        c["or"] for r in rules for c in r["merge_conditions"] if isinstance(c, dict) and "check-failure" in str(c)
    ]
    assert red.startswith("-check-failure~=^")
    # Mergify lists a cancelled check as failed too: with one, CI gate decides.
    assert cancelled == red.replace("-check-failure", "check-cancelled", 1)
    matcher = re.compile(red.split("~=", 1)[1])
    needed = set(JOBS["ci-gate"]["needs"])
    shards = {"pytest-shard", "frontend-vitest-shard"}  # needed through `pytest` and `frontend-vitest`
    hit = {k for k, j in JOBS.items() if matcher.search(j["name"])}
    assert hit <= needed | shards
    assert hit >= shards | {"frontend-knip", "frontend-tsc-strict", "backend-mypy", "lint-backend", "build", "pytest", "frontend-vitest"}


def test_nothing_merges_while_the_nightly_suites_read_staging():
    """The quiet hours open before the nightly's own cron and close after it."""
    rules = yaml.safe_load((ROOT / ".mergify.yml").read_text("utf-8"))["queue_rules"]
    e2e = yaml.safe_load((ROOT / ".github/workflows/e2e.yml").read_text("utf-8"))
    # PyYAML reads the key `on` as True.
    daily = [c["cron"].split() for c in e2e[True]["schedule"] if c["cron"].endswith("* * *")]
    for rule in rules:
        [quiet] = [c for c in rule["merge_conditions"] if str(c).startswith("schedule")]
        start, end = re.fullmatch(r"schedule!=(\d\d:\d\d)-(\d\d:\d\d)\[UTC\]", quiet).groups()
        for minute, hour, *_ in daily:
            assert start < f"{int(hour):02}:{int(minute):02}" < end
