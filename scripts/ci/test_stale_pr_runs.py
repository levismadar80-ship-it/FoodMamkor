"""Safety regressions for the scheduled PR cleanup. No network or token needed."""
import unittest
from pathlib import Path
from unittest.mock import call, patch

import stale_pr_runs as ci


class Cleanup(unittest.TestCase):
    def setUp(self):
        repo = {"full_name": ci.REPO}
        self.run_data = dict(
            id=41, workflow_id=9, path=".github/workflows/pr-checks.yml", run_attempt=1,
            event="pull_request", status="queued", head_branch="feature/a", head_sha="old",
            repository=repo, head_repository=repo, pull_requests=[{"number": 10}],
            created_at="2020-01-01T00:00:00Z",
        )
        self.pr = dict(
            number=10, state="open", draft=False, base=dict(repo=repo, ref="staging"),
            head=dict(repo=repo, ref="feature/a", sha="new"),
        )
        self.new = dict(self.run_data, id=42, head_sha="new")

    def test_replacement(self):
        self.assertEqual(ci.reason(self.run_data, self.pr, [self.new]), "superseded")

    def test_protected_runs(self):
        for change in (
            dict(event="push"), dict(event="schedule"), dict(event="workflow_dispatch"),
            dict(path=".github/workflows/deploy.yml"), dict(status="in_progress"),
            dict(head_branch="mergify/merge-queue/a"), dict(head_repository=None),
            dict(head_repository={"full_name": "fork/repo"}), dict(run_attempt=2),
            dict(pull_requests=[]), dict(pull_requests=[{"number": 99}]),
        ):
            with self.subTest(change=change):
                self.assertIsNone(ci.reason(dict(self.run_data, **change), self.pr, [self.new]))

    def test_same_commit_and_other_bases(self):
        self.assertIsNone(ci.reason(self.new, self.pr, [dict(self.new, id=43)]))
        for ref in ("main", "feature/parent"):
            pr = dict(self.pr, base=dict(self.pr["base"], ref=ref))
            self.assertIsNone(ci.reason(self.run_data, pr, [self.new]))

    def test_replacement_must_be_live_and_match(self):
        self.assertIsNone(ci.reason(self.run_data, self.pr, []))
        for change in (
            dict(id=40), dict(workflow_id=7), dict(head_sha="different"),
            dict(status="completed", conclusion="failure"), dict(event="push"),
            dict(head_branch="feature/b"), dict(pull_requests=[]),
        ):
            with self.subTest(change=change):
                self.assertIsNone(ci.reason(self.run_data, self.pr, [dict(self.new, **change)]))

    def test_merged_without_pr_link_requires_exact_sha(self):
        r = dict(self.new, pull_requests=[])
        closed = dict(self.pr, state="closed")
        self.assertIsNone(ci.reason(r, closed, []))
        merged = dict(closed, merged_at="2026-12-20")
        self.assertEqual(ci.reason(r, merged, []), "merged")
        self.assertIsNone(ci.reason(self.run_data, merged, []))

    def test_draft_workflows_restart_on_ready(self):
        for path in ci.PATHS:
            content = (Path(__file__).resolve().parents[2] / path).read_text(encoding="utf-8")
            self.assertRegex(content, r"(?m)^ +types:.*\bready_for_review\b")
            self.assertEqual(ci.reason(dict(self.run_data, path=path), dict(self.pr, draft=True), []), "draft")

    @patch.object(ci, "api")
    def test_ready_before_cancel(self, api):
        api.side_effect = [self.run_data, dict(self.pr, head=dict(self.pr["head"], sha="old"))]
        self.assertFalse(ci.cancel(self.run_data, self.pr, "draft", force=True))
        self.assertEqual(api.call_count, 2)

    @patch.object(ci, "api")
    def test_running_before_force(self, api):
        api.return_value = dict(self.new, status="in_progress")
        self.assertFalse(ci.cancel(self.new, self.pr, "draft", force=True))
        api.assert_called_once_with("actions/runs/42")

    @patch.object(ci, "api")
    def test_only_cancel_exact_id(self, api):
        api.side_effect = [self.run_data, dict(self.pr, draft=True), None]
        self.assertTrue(ci.cancel(self.run_data, self.pr, "draft"))
        self.assertEqual(api.call_args, call("actions/runs/41/cancel", post=True))

    @patch.object(ci, "api")
    @patch.object(ci, "runs")
    def test_manual_never_writes(self, runs, api):
        runs.return_value = [self.run_data]
        api.return_value = [[dict(self.pr, draft=True)]]
        ci.sweep()
        self.assertTrue(api.called)
        self.assertFalse(any(c.kwargs.get("post") for c in api.call_args_list))

    @patch.object(ci, "api")
    @patch.object(ci, "runs")
    def test_live_heads_use_only_snapshot(self, runs, api):
        runs.return_value = [self.new]
        api.return_value = [[self.pr]]
        ci.sweep(apply=True)
        api.assert_called_once_with("pulls?state=open&per_page=100", pages=True)

    @patch.object(ci, "api")
    @patch.object(ci, "runs")
    def test_multiple_prs_same_branch_are_skipped(self, runs, api):
        runs.return_value = [self.run_data]
        api.side_effect = [[[self.pr]], [[self.pr], [dict(self.pr, number=11)]]]
        ci.sweep(apply=True)
        self.assertEqual(api.call_count, 2)

    @patch.object(ci.time, "sleep")
    @patch.object(ci, "api")
    @patch.object(ci, "runs")
    def test_force_only_after_cancel_and_fresh_draft_check(self, runs, api, sleep):
        draft = dict(self.pr, draft=True)
        runs.return_value = [self.run_data]
        api.side_effect = [[[draft]], [[draft]], self.run_data, draft, None, self.run_data, draft, None]
        ci.sweep(apply=True)
        sleep.assert_called_once_with(30)
        self.assertEqual([c.args[0] for c in api.call_args_list if c.kwargs.get("post")],
                         ["actions/runs/41/cancel", "actions/runs/41/force-cancel"])

    def test_draft_current_head_is_protected(self):
        self.assertIsNone(ci.reason(self.new, dict(self.pr, draft=True), []))

    @patch.object(ci.time, "sleep")
    @patch.object(ci, "api")
    @patch.object(ci, "runs")
    def test_api_failure_does_not_block_the_next_run(self, runs, api, sleep):
        draft = dict(self.pr, draft=True)
        runs.return_value = [dict(self.run_data, id=40), self.run_data]
        api.side_effect = [[[draft]], ValueError("bad response"), [[draft]], self.run_data,
                           draft, None, dict(self.run_data, status="completed")]
        with self.assertRaisesRegex(SystemExit, "40"):
            ci.sweep(apply=True)
        self.assertIn(call("actions/runs/41/cancel", post=True), api.call_args_list)
        self.assertEqual(sum(bool(c.kwargs.get("post")) for c in api.call_args_list), 1)
