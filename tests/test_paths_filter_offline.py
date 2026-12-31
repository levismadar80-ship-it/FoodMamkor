"""MEH-4467: the paths filter of a PR reads the checkout, never GitHub's API.

On 30/12/2026 the API read broke off mid-page («other side closed») and a whole
merge batch went red with nothing wrong in it. In dorny/paths-filter an empty
`token` on a pull_request means «compare in git», and `base` must then be the
merge commit's first parent; without it the filter may fetch over the network.
"""

from pathlib import Path

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"
TOKEN = "${{ github.event_name != 'pull_request' && github.token || '' }}"


def _filter_jobs():
    for path in sorted(WORKFLOWS.glob("*.yml")):
        for name, job in (yaml.safe_load(path.read_text(encoding="utf-8")).get("jobs") or {}).items():
            steps = job.get("steps") or []
            for at, step in enumerate(steps):
                if str(step.get("uses", "")).startswith("dorny/paths-filter@"):
                    yield pytest.param(steps[:at], step["with"], id=f"{path.name}:{name}")


JOBS = list(_filter_jobs())


def test_the_filters_are_found():
    assert len(JOBS) >= 3


@pytest.mark.parametrize(("before", "options"), JOBS)
def test_a_pr_is_compared_in_git(before, options):
    assert options.get("token") == TOKEN
    assert options.get("base", "").startswith("${{ steps.base.outputs.sha")
    base = next(s for s in before if s.get("id") == "base")
    assert "git rev-parse --verify 'HEAD^1'" in base["run"]
    assert base["if"] == "github.event_name == 'pull_request'"
    checkout = [s for s in before if str(s.get("uses", "")).startswith("actions/checkout@")][-1]
    # 1 (the default) has no first parent to compare with; 0 is the whole history.
    assert checkout["with"].get("fetch-depth", 1) != 1
