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

import pytest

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
    current = cat.DOC.read_text(encoding="utf-8")
    block = cat.generated_block(current, cat.TL_BEGIN, cat.TL_END)
    assert block == cat.build_test_layers(), (
        "the test-layers table in docs/CI_CATALOG.md is out of date. Regenerate with:\n"
        "  python scripts/ci/ci_catalog.py"
    )


def test_the_doc_does_not_change_with_the_number_of_tests(monkeypatch: pytest.MonkeyPatch) -> None:
    """Counts in the doc put every PR with a new test on the same lines: on
    25/12/2026 one batch of seven landed and ten queued PRs conflicted on them."""
    docs, printed = [], []
    for n in (11, 12):
        monkeypatch.setattr(cat, "layer_files", lambda *_args, n=n, **_kw: n)
        docs.append(cat.build_test_layers())
        printed.append(cat.layer_counts(cat.layer_rows()))
    assert docs[0] == docs[1]
    assert ": 11\n" in printed[0] and ": 12\n" in printed[1]


# ── the guards table (every script in scripts/checks/) ──────────────────────


def test_purpose_is_read_from_every_header_shape() -> None:
    p = cat.purpose_of
    assert p("#!/bin/sh\n# Module:   a\n# Purpose:  Fail when a page of the site that people open every day has\n"
             "#           no row in the list. It reads the tree.\n# Does NOT: x\n") == (
        "Fail when a page of the site that people open every day has no row in the list."
    )
    assert p("/**\n * Purpose:  Stop it.\n *           Because of B.\n */") == "Stop it. Because of B."
    assert p('"""\nModule:   m\nPurpose:  Block until the push is\n          live.\nTouches:  nothing\n"""') == (
        "Block until the push is live."
    )
    assert p("# Purpose:  WARN until BLOCK_FROM, BLOCKING from that date. A PR names its skills.\n") == (
        "A PR names its skills."
    )
    assert p("# a guard with no header line\n") == ""
    long = p("# Purpose:  " + "word " * 200 + "\n")
    assert long.endswith("…") and len(long) <= cat.MAX_PURPOSE + 1


def test_guards_say_who_runs_them(tmp_path: Path) -> None:
    checks, wf = tmp_path / "checks", tmp_path / "wf"
    checks.mkdir()
    wf.mkdir()
    for name in ("run-all.sh", "a-guard.sh", "ratchet.mjs", "by-hand.py", "helper.py", "x.test.mjs", "base.txt"):
        (checks / name).write_text("# Purpose:  Fail on it.\n", encoding="utf-8")
    (checks / "a-guard.sh").write_text("# see by-hand.py\npython3 helper.py\n", encoding="utf-8")
    (checks / "helper.py").write_text('"""\nPurpose:  Help.\nRelated:  by-hand.py\n"""\n', encoding="utf-8")
    (wf / "pr.yml").write_text("run: npm run lint:it # by-hand.py\n", encoding="utf-8")
    pkg = tmp_path / "package.json"
    pkg.write_text('{"scripts": {"lint:it": "node ../checks/ratchet.mjs", "lint": "eslint ."}}', encoding="utf-8")

    rows = cat.guards(checks, wf, pkg)
    assert {g.file: g.run_by for g in rows} == {
        "a-guard.sh": "Repo guards",
        "ratchet.mjs": "`pr.yml`",
        "by-hand.py": "ידני",  # named only in comments, so nothing runs it
    }
    assert "scripts/checks/a-guard.sh: no `Purpose:` line" in "\n".join(cat.guard_problems(rows))
    assert cat.guard_problems([]) != []


def test_a_check_says_what_it_cannot_see(tmp_path: Path) -> None:
    (tmp_path / "a-guard.sh").write_text("# Purpose:  Fail on it.\n", encoding="utf-8")
    (tmp_path / "a-guard.sh").chmod(0o755)
    said = "\n".join(cat.guard_problems(cat.guards(tmp_path, tmp_path, tmp_path / "x")))
    assert "a-guard.sh: no `Does NOT:` line" in said
    for line in ("# Does NOT: read emails.", "#   KNOWN LIMITS: one line.", " * Does NOT: run."):
        assert cat.says_its_limits(f"x\n{line}\n"), line
    assert not cat.says_its_limits('echo "Does NOT: run"\n')


def test_a_script_named_only_in_a_message_still_gets_a_row(tmp_path: Path) -> None:
    (tmp_path / "manual.py").write_text("x = 1\n", encoding="utf-8")
    (tmp_path / "a-guard.sh").write_text('# Purpose:  Fail.\necho "run python3 manual.py"\n', encoding="utf-8")
    rows = cat.guards(tmp_path, tmp_path, tmp_path / "none.json")
    assert [g.file for g in rows] == ["a-guard.sh", "manual.py"]
    said = "\n".join(cat.guard_problems(rows))
    assert "a-guard.sh: not executable" in said and "manual.py: no `Purpose:`" in said
    (tmp_path / "a-guard.sh").chmod(0o755)
    assert "not executable" not in "\n".join(cat.guard_problems(cat.guards(tmp_path, tmp_path, tmp_path / "x")))


def test_every_guard_has_a_purpose_and_a_row() -> None:
    rows = cat.guards()
    assert cat.guard_problems(rows) == []
    listed = {g.file for g in rows}
    on_disk = {p.name for p in cat.GUARDS.glob("*.sh")} - {"run-all.sh"}
    assert len(on_disk) > 100 and on_disk <= listed
    current = cat.DOC.read_text(encoding="utf-8")
    assert cat.generated_block(current, cat.G_BEGIN, cat.G_END) == cat.render_guards(rows), (
        "the guards table in docs/CI_CATALOG.md is out of date. Regenerate with:\n"
        "  python scripts/ci/ci_catalog.py"
    )
