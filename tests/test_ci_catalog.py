"""docs/CI_CATALOG.md is the one page of automated checks, made from
`.github/workflows/` plus the hand-written `docs/ci/catalog.tsv`.

A workflow added, removed or retriggered without regenerating the page goes
red here. Regenerate:  python scripts/ci/ci_catalog.py

Source-text by nature (it documents the workflow files, testing.md MEH-3531):
nothing in a workflow runs here.
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("ci_catalog", REPO / "scripts" / "ci" / "ci_catalog.py")
assert _spec and _spec.loader
cat = importlib.util.module_from_spec(_spec)
sys.modules["ci_catalog"] = cat
_spec.loader.exec_module(cat)


def test_parser_reads_every_trigger_shape(tmp_path: Path) -> None:
    (tmp_path / "a.yml").write_text(
        'name: "Alpha"\n"on":\n  pull_request:\n    branches: [staging, main]\n'
        "    types:\n      - opened\n      - labeled # why\n    paths:\n      - 'x/**'\n"
        "  schedule:\n    - cron: \"0 6 * * 0\" # Sunday\n    # - cron: '1 1 1 1 1'\n"
        "  workflow_run:\n    workflows: [\"E2E Tests\"]\n  workflow_dispatch:\n"
        "concurrency:\n  group: g\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n"
        "jobs:\n  one:\n    name: One\n    steps: []\n  two:\n    steps: []\n",
        encoding="utf-8",
    )
    (tmp_path / "b.yml").write_text("on: push\njobs:\n  x:\n    steps: []\n", encoding="utf-8")
    (tmp_path / "c.yml").write_text("on: [push, pull_request]\njobs: {}\n", encoding="utf-8")

    a, b, c = cat.workflows(tmp_path)
    assert a.name == "Alpha" and a.jobs == 2 and a.cancels_older == "רק ב-PR"
    pr, sched, run, manual = a.events
    assert (pr.name, pr.branches, pr.types, pr.paths) == (
        "pull_request", ["staging", "main"], ["opened", "labeled"], True,
    )
    assert sched.crons == ["0 6 * * 0"]  # the commented cron is not read
    assert run.workflows == ["E2E Tests"]
    assert manual.name == "workflow_dispatch"
    assert (b.name, [e.name for e in b.events], b.cancels_older) == ("b.yml", ["push"], "—")
    assert [e.name for e in c.events] == ["push", "pull_request"]


def test_parser_is_anchored_on_the_real_tree() -> None:
    """A parser that reads nothing renders an empty page and the drift test
    still passes; these facts were checked by hand on 03/12/2026."""
    wfs = {w.file: w for w in cat.workflows()}
    uptime = wfs["uptime.yml"]
    assert uptime.name == "Uptime probe"
    assert [e.crons for e in uptime.events if e.name == "schedule"] == [["*/30 * * * *"]]
    e2e = wfs["e2e.yml"]
    assert e2e.cancels_older == "רק ב-PR"
    pr = next(e for e in e2e.events if e.name == "pull_request")
    assert "labeled" in pr.types and pr.branches == ["staging", "main"]
    assert wfs["staging-smoke.yml"].events[0].name == "workflow_dispatch"  # quoted "on":
    assert wfs["pr-checks.yml"].jobs > 10


def test_every_real_cron_line_is_read() -> None:
    """A `cron:` in a shape the parser does not know would vanish silently."""
    files = sorted(cat.WORKFLOWS.glob("*.y*ml"))
    counted = sum(
        bool(re.match(r"^\s*-\s*cron:", line))
        for p in files
        for line in p.read_text(encoding="utf-8").splitlines()
    )
    read = sum(len(e.crons) for w in cat.workflows() for e in w.events)
    assert counted > 0 and read == counted


def test_registry_problems_name_each_gap() -> None:
    w = cat.Workflow("a.yml", "A", [], 1, "—")
    good = dict(zip(cat.REGISTRY_COLUMNS, ["a.yml", cat.LAYERS[0], "x", "y", "לא", "active"]))
    assert cat.registry_problems([w], {"a.yml": good}) == []
    assert cat.registry_problems([w], {}) == ["a.yml: no row in docs/ci/catalog.tsv"]
    gone = {**good, "file": "b.yml"}
    assert "b.yml names a workflow that is gone" in cat.registry_problems([w], {"a.yml": good, "b.yml": gone})[0]
    bad = {**good, "layer": "אחר", "checks": ""}
    problems = cat.registry_problems([w], {"a.yml": bad})
    assert any("empty checks" in p for p in problems)
    assert any("layer 'אחר'" in p for p in problems)


def test_every_workflow_has_one_registry_row() -> None:
    assert cat.registry_problems(cat.workflows(), cat.registry()) == []


def test_catalog_doc_matches_the_workflows() -> None:
    current = cat.DOC.read_text(encoding="utf-8")
    assert cat.generated_block(current) == cat.build(), (
        "docs/CI_CATALOG.md is out of date: a workflow or docs/ci/catalog.tsv "
        "changed. Regenerate with:\n  python scripts/ci/ci_catalog.py"
    )


def test_an_unknown_trigger_shape_is_an_error_not_a_silent_drop(tmp_path: Path) -> None:
    """Both sides of the drift test come from this parser, so a shape it skips
    would leave the page wrong and the test green. It must raise instead."""
    import pytest

    shapes = {
        "flow.yml": "on: {push: {branches: [staging]}}\njobs: {}\n",
        "tags.yml": "on:\n  push:\n    tags: ['v*']\njobs: {}\n",
        "multiline.yml": "on:\n  push:\n    branches: [\n      staging]\njobs: {}\n",
        "indent.yml": "on:\n    push:\n        branches: [staging]\njobs: {}\n",
    }
    for name, text in shapes.items():
        path = tmp_path / name
        path.write_text(text, encoding="utf-8")
        with pytest.raises(cat.UnknownShape):
            cat.parse_workflow(path)


def test_job_level_concurrency_is_named(tmp_path: Path) -> None:
    workflow = tmp_path / "job-concurrency.yml"
    workflow.write_text(
        "name: Job concurrency\non: push\njobs:\n  deploy:\n"
        "    concurrency:\n      group: deploy\n      cancel-in-progress: true\n"
        "    steps: []\n",
        encoding="utf-8",
    )
    assert cat.parse_workflow(workflow).cancels_older == "ברמת job"


def test_deploy_catalog_shows_pr_only_cancellation() -> None:
    assert cat.parse_workflow(cat.WORKFLOWS / "deploy.yml").cancels_older == "רק ב-PR"


def test_deploy_concurrency_is_shared_only_by_same_pr() -> None:
    workflow = (cat.WORKFLOWS / "deploy.yml").read_text(encoding="utf-8")
    block = workflow.split("\nconcurrency:\n", 1)[1].split("\n\n", 1)[0]
    group, cancel = block.splitlines()
    assert "github.event_name == 'pull_request'" in group
    assert "format('deploy-pr-{0}', github.event.pull_request.number)" in group
    assert "format('deploy-{0}', github.run_id)" in group
    assert cancel.strip() == "cancel-in-progress: ${{ github.event_name == 'pull_request' }}"


# ── test layers (MEH-4248) ──────────────────────────────────────────────────


def test_layer_problems_name_each_gap(tmp_path: Path) -> None:
    wf = tmp_path / "wf"
    wf.mkdir()
    (wf / "a.yml").write_text(
        "jobs:\n  x:\n    name: Unit tests (vitest ${{ matrix.shard }}/${{ 3 }})\n"
        "    steps:\n      - name: Repo guards\n",
        encoding="utf-8",
    )
    (tmp_path / "t").mkdir()
    (tmp_path / "t" / "one.test.js").write_text("", encoding="utf-8")
    good = {"level": "L0", "layer": "u", "glob": "t/*.test.js", "catches": "c", "job": "Unit tests (vitest)", "when": "w"}
    assert cat.layer_problems([good], tmp_path, wf) == []
    assert cat.layer_files(good, tmp_path) == 1
    cases = {
        "level": {**good, "level": "L9"},
        "matches no file": {**good, "glob": "t/*.spec.ts"},
        "is in no workflow": {**good, "job": "Unit tests (jest)"},
        "in no workflow": {**good, "job": "Repo guards"},  # a step name, not a job
        "empty catches": {**good, "catches": ""},
    }
    for cue, row in cases.items():
        problems = cat.layer_problems([row], tmp_path, wf)
        assert len(problems) == 1 and cue in problems[0], (cue, problems)


def test_every_test_layer_row_resolves() -> None:
    assert cat.layer_problems(cat.layer_rows()) == []


def test_test_layer_counts_are_read_from_the_real_tree() -> None:
    """An empty glob renders 0 and the drift test still passes; these floors
    were measured on 03/12/2026 (1,237 vitest, 720 pytest, 118 E2E files)."""
    counts = {r["layer"]: cat.layer_files(r) for r in cat.layer_rows()}
    vitest = next(n for k, n in counts.items() if "vitest" in k)
    pytest_ = next(n for k, n in counts.items() if "pytest" in k)
    assert vitest > 1000 and pytest_ > 500


def test_test_layers_doc_matches_the_tree() -> None:
    """Counts are masked: a PR that adds a test file must not go red here."""
    current = cat.DOC.read_text(encoding="utf-8")
    block = cat.generated_block(current, cat.TL_BEGIN, cat.TL_END)
    assert cat.mask_counts(block) == cat.mask_counts(cat.build_test_layers()), (
        "the test-layers table in docs/CI_CATALOG.md is out of date. Regenerate with:\n"
        "  python scripts/ci/ci_catalog.py"
    )


def test_mask_counts_hides_numbers_and_nothing_else() -> None:
    block = cat.build_test_layers()
    n = next(c for c in map(cat.layer_files, cat.layer_rows()) if c)
    bumped = block.replace(f"| {n} |", f"| {n + 1} |", 1)
    assert bumped != block and cat.mask_counts(bumped) == cat.mask_counts(block)
    renamed = block.replace("Repo guards", "Repo guardz")
    assert cat.mask_counts(renamed) != cat.mask_counts(block)
    dashed = block.replace(f"| {n} |", "| — |", 1)
    assert cat.mask_counts(dashed) != cat.mask_counts(block)  # a count becoming «—» is drift
