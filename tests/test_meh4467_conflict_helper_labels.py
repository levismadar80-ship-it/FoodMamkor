"""A job that labels or comments on a PR holds the right that needs.

GitHub answers 403 to a label on a PR when the job holds only `issues: write`.
The conflict helper had that, so it never took a conflicting PR off the queue,
and asked for the same proposal again after every merge (MEH-4467).
"""

import re
from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).parents[1] / ".github" / "workflows"
# A write to a PR's own labels or comments, by the number the job was given.
ON_A_PR = re.compile(
    r'gh api -X (?:POST|DELETE) "repos/\$REPO/issues/\$N/(?:labels|comments)'
)


def _jobs_writing_on_a_pr():
    for path in sorted(WORKFLOWS.glob("*.yml")):
        flow = yaml.safe_load(path.read_text(encoding="utf-8"))
        for name, job in flow["jobs"].items():
            if any(
                ON_A_PR.search(step.get("run", "")) for step in job.get("steps", [])
            ):
                yield (
                    f"{path.name}:{name}",
                    job.get("permissions", flow.get("permissions")),
                )


def test_jobs_that_label_a_pr_may_do_it():
    jobs = dict(_jobs_writing_on_a_pr())
    assert "sync-generated-conflicts.yml:propose" in jobs
    refused = [
        job for job, rights in jobs.items() if rights.get("pull-requests") != "write"
    ]
    assert refused == []
