"""
Module:   test_meh4440_cancelled_run_gates
Purpose:  a cancelled run of a staging PR leaves no gate job waiting for a
          runner, and every other run still gets its verdict (MEH-4440).
Touches:  reads .github/workflows/{pr-checks,e2e,deploy}.yml.
Does NOT: run GitHub Actions: it evaluates each job's `if` with a small
          stand-in for the operators they use.
Related:  tests/test_meh4440_batch_body_edit.py (same idea, other event)
"""
import re
from pathlib import Path

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[1] / ".github/workflows"
JOBS = [
    ("pr-checks.yml", "ci-gate"),
    ("pr-checks.yml", "full-checks"),
    ("e2e.yml", "e2e-gate"),
    ("e2e.yml", "e2e-report"),
    ("deploy.yml", "deploy-gate"),
]
BATCH = "mergify/merge-queue/dewy-croquette-4a9e78"
FEATURE = "feature/meh-4440-x"
NAMES = r"(?:github|needs|vars)(?:\.[\w*-]+)+"


def _runs(workflow: str, job: str, *, cancelled: bool, on=("pull_request", "staging", BATCH), leg="failure") -> bool:
    """Whether the job's `if` lets it start, once its needs have ended."""
    event, base, head = on
    jobs = yaml.safe_load((WORKFLOWS / workflow).read_text(encoding="utf-8"))["jobs"]
    values = {
        "github.event_name": event,
        "github.base_ref": base,
        "github.head_ref": head,
        "github.event.action": "opened",
        "github.event.pull_request.draft": head == BATCH,
        "github.event.pull_request.labels.*.name": ["merge-queue", "run-e2e"],
        "needs.changes.result": "success",
        "needs.filter.result": "success",
        "needs.e2e.result": leg,
        "needs.changes.outputs.full": "true",
    }
    expr = re.sub(r"^\$\{\{|\}\}$", "", jobs[job]["if"].strip())
    # Quoted text first, so a name inside a string is left alone.
    parts = re.split(r"('[^']*')", expr)
    for i in range(0, len(parts), 2):
        part = re.sub(NAMES, lambda m: repr(values.get(m.group(0), "")), parts[i])
        part = part.replace("&&", " and ").replace("||", " or ")
        parts[i] = re.sub(r"!(?!=)", " not ", part)
    scope = {
        "always": lambda: True,
        "cancelled": lambda: cancelled,
        "startsWith": str.startswith,
        "contains": lambda items, item: item in items,
    }
    return bool(eval(" ".join("".join(parts).split()), scope))  # noqa: S307 - our own workflow files


@pytest.mark.parametrize("head", [BATCH, FEATURE])
@pytest.mark.parametrize(("workflow", "job"), JOBS)
def test_a_cancelled_staging_pr_run_starts_no_gate(workflow, job, head):
    assert not _runs(workflow, job, cancelled=True, on=("pull_request", "staging", head))


@pytest.mark.parametrize("head", [BATCH, FEATURE])
@pytest.mark.parametrize("leg", ["success", "failure"])
@pytest.mark.parametrize(("workflow", "job"), JOBS)
def test_a_live_run_still_gets_its_verdict(workflow, job, leg, head):
    assert _runs(workflow, job, cancelled=False, leg=leg, on=("pull_request", "staging", head))


@pytest.mark.parametrize(("workflow", "job"), JOBS)
def test_a_cancelled_release_run_still_says_so(workflow, job):
    assert _runs(workflow, job, cancelled=True, on=("pull_request", "main", FEATURE))


@pytest.mark.parametrize("cancelled", [False, True])
def test_the_staging_push_and_the_nightly_keep_their_gate(cancelled):
    for event in ("push", "schedule"):
        assert _runs("e2e.yml", "e2e-gate", cancelled=cancelled, on=(event, "", ""))
