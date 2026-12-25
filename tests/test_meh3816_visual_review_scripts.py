"""MEH-3816: the visual reviewer's two scripts pass their own self-tests.

They decide whether `Visual review` may go green, and nothing else in CI ran them.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("script", ["visual-review.py", "visual_review_api.py"])
def test_self_test_passes(script):
    r = subprocess.run(
        [sys.executable, "-I", str(ROOT / "scripts/ci" / script), "--self-test"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert r.returncode == 0, r.stdout + r.stderr
    assert "[ok]" in r.stdout


def _states(line):
    r = subprocess.run(
        ["node", str(ROOT / "scripts/ci/pr-screenshots.mjs")],
        capture_output=True,
        text=True,
        check=True,
        env={
            **os.environ,
            "PR_BODY": f"Screenshot pages: /register/producer\n{line}",
            "CHANGED_FILES": "",
            "PR_SCREENSHOTS_DRY_RUN": "1",
        },
    )
    return [
        json.loads(x.split(" ", 2)[2])
        for x in r.stdout.splitlines()
        if x.startswith("state ")
    ]


@pytest.mark.parametrize(
    ("steps", "expect"),
    [
        ('click [data-testid="a"]', [{"click": '[data-testid="a"]'}]),
        ("click text=שלום לך click #b", [{"click": "text=שלום לך"}, {"click": "#b"}]),
        (
            'fill #name with "רותי לוי, please click here" click #next',
            [
                {"fill": "#name", "value": "רותי לוי, please click here"},
                {"click": "#next"},
            ],
        ),
        (
            'fill #a with "1" fill #b with ""',
            [{"fill": "#a", "value": "1"}, {"fill": "#b", "value": ""}],
        ),
        ("click text=How to fill the form", [{"click": "text=How to fill the form"}]),
        (
            'fill #n with "חברה בע"מ" click #next',
            [{"fill": "#n", "value": 'חברה בע"מ'}, {"click": "#next"}],
        ),
        (
            'fill [aria-label="שם העסק"] with "x"',
            [{"fill": '[aria-label="שם העסק"]', "value": "x"}],
        ),
        (
            "click #a fill #n with 'x' click #next",
            [{"click": "#a"}, {"unread": "fill #n with 'x' click #next"}],
        ),
        (
            'fill #n with "x", click #next',
            [{"unread": 'fill #n with "x", click #next'}],
        ),
    ],
)
def test_a_state_line_can_type_and_click(steps, expect):
    """MEH-4467: a step that opens only after typing can be captured."""
    assert _states(f"Screenshot state: /register/producer {steps}") == [expect]


WORKFLOW = ROOT / ".github/workflows/pr-screenshots.yml"
SHA = "a" * 40
# Stands in for the GitHub CLI: answers the reads the steps make, records the posts.
FAKE_GH = f"""#!/usr/bin/env bash
case "$*" in
  *"-X POST"*) printf '%s\\n' "$*" >> "$GH_LOG" ;;
  *"--jq .head.sha"*) echo {SHA} ;;
  *"/commits/"*"/status"*) printf '%s' "${{HAD:-}}" ;;
  *files*page=1*) echo frontend/app/page.js ;;
  *"/pulls/7"*"--jq [.state"*) printf 'open\\tstaging\\to/r\\t{SHA}\\tfalse\\n' ;;
  *) : ;;
esac
"""


def _run_step(tmp_path, name, env):
    """Run one step of the workflow as GitHub would, with a fake `gh`."""
    steps = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]["capture"][
        "steps"
    ]
    script = next(s["run"] for s in steps if s.get("name") == name).replace(
        "/tmp/", f"{tmp_path}/"
    )
    gh = tmp_path / "gh"
    gh.write_text(FAKE_GH)
    gh.chmod(0o755)
    out, log = tmp_path / "out", tmp_path / "log"
    out.touch()
    log.touch()
    base = {
        "PATH": f"{tmp_path}:{os.environ['PATH']}",
        "GITHUB_REPOSITORY": "o/r",
        "GITHUB_OUTPUT": str(out),
        "GH_LOG": str(log),
        "OUT_DIR": str(tmp_path / "shots"),
        "RUN_URL": "u",
        "RUNNER_TEMP": str(tmp_path),
    }
    r = subprocess.run(
        ["bash", "-c", script],
        env={**base, **env},
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert r.returncode == 0, r.stdout + r.stderr
    return out.read_text(), log.read_text()


@pytest.mark.parametrize(
    ("event", "action", "queued", "review"),
    [
        ("pull_request", "opened", "false", "false"),
        ("pull_request", "synchronize", "false", "false"),
        ("pull_request", "synchronize", "true", "true"),
        ("pull_request", "labeled", "true", "true"),
        ("workflow_dispatch", "", "", "true"),
    ],
)
def test_the_paid_review_runs_only_on_a_queued_pr_or_by_hand(
    tmp_path, event, action, queued, review
):
    out, _ = _run_step(
        tmp_path,
        "Resolve the PR",
        {
            "GITHUB_EVENT_NAME": event,
            "EVENT_ACTION": action,
            "EVENT_PR": "7",
            "EVENT_SHA": SHA,
            "QUEUED": queued,
            "INPUT_PR": "7",
            "INPUT_PAGES": "/",
        },
    )
    assert "mode=pr" in out
    assert f"review={review}\n" in out


@pytest.mark.parametrize(
    ("ui", "shots", "review", "outcome", "state"),
    [
        ("true", "success", "false", "skipped", "pending"),
        ("true", "success", "true", "skipped", "failure"),
        ("true", "failure", "false", "skipped", "failure"),
        ("false", "skipped", "false", "skipped", "success"),
    ],
)
def test_an_unread_ui_pr_is_pending_never_green(
    tmp_path, ui, shots, review, outcome, state
):
    _, posts = _run_step(
        tmp_path,
        "Post the visual review status and comment",
        {
            "PR_NUMBER": "7",
            "HEAD_SHA": SHA,
            "UI": ui,
            "SHOTS_OUTCOME": shots,
            "REVIEW": review,
            "REVIEW_OUTCOME": outcome,
        },
    )
    assert f"state={state} " in posts
    assert posts.count("state=") == 1


@pytest.mark.parametrize("had", ["success", "failure"])
def test_a_verdict_already_on_the_head_is_not_replaced_by_pending(tmp_path, had):
    _, posts = _run_step(
        tmp_path,
        "Post the visual review status and comment",
        {
            "PR_NUMBER": "7",
            "HEAD_SHA": SHA,
            "UI": "true",
            "SHOTS_OUTCOME": "success",
            "REVIEW": "false",
            "REVIEW_OUTCOME": "skipped",
            "HAD": had,
        },
    )
    assert "state=" not in posts


def _truth(expr, steps):
    """The value of a workflow expression that only joins step results with == != && ||."""
    expr = expr.strip().removeprefix("${{").removesuffix("}}")
    expr = re.sub(
        r"steps\.(\w+)\.(outcome|outputs\.\w+)",
        lambda m: repr(steps.get(f"{m[1]}.{m[2]}", "")),
        expr,
    )
    return eval(expr.replace("&&", " and ").replace("||", " or "), {"__builtins__": {}})  # noqa: S307 -- our own workflow file


@pytest.mark.parametrize(
    ("key_reader", "subscription_reads", "result"),
    [
        ("success", False, "success"),
        ("failure", True, "success"),
        ("skipped", True, "success"),
    ],
    ids=[
        "the key answers",
        "the key's cap is used up",
        "no key, or its install failed",
    ],
)
def test_the_subscription_reads_only_when_the_key_gave_no_answer(
    key_reader, subscription_reads, result
):
    """25/12/2026: the key's monthly cap ran out and no UI PR could merge until January."""
    steps = {
        s["id"]: s
        for s in yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"][
            "capture"
        ]["steps"]
        if "id" in s
    }
    done = {
        "vr_brief.outcome": "success",
        "vr_brief.outputs.api": "true",
        "visual_reviewer_api.outcome": key_reader,
    }
    for step in ("vr_brief_subscription", "visual_reviewer"):
        ran = _truth(steps[step]["if"], done)
        assert ran is subscription_reads
        done[f"{step}.outcome"] = "success" if ran else "skipped"
    posted = next(
        s
        for s in yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"][
            "capture"
        ]["steps"]
        if s.get("name") == "Post the visual review status and comment"
    )
    assert _truth(posted["env"]["REVIEW_OUTCOME"], done) == result
    # both failing stays a failure
    if subscription_reads:
        assert (
            _truth(
                posted["env"]["REVIEW_OUTCOME"],
                {**done, "visual_reviewer.outcome": "failure"},
            )
            == "failure"
        )
