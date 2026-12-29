# Local PR evidence preflight

After committing the changes you intend to propose, run:

```bash
bash scripts/ci/pr-evidence-preflight.sh /path/to/pr-body.md origin/staging
```

Pass the local base ref or commit explicitly. This command never fetches: sync
the base separately first. It checks the committed diff from the local merge
base to HEAD and rejects changes to tracked files that are still uncommitted.
Untracked files do not enter that diff.

An optional third argument is a file with one label per line. An optional
fourth argument is an existing PR's positive integer number (pass `""` for
the third argument when omitting labels). The number preserves the existing
business-types guard's historical warning boundary. A new PR does not need
either optional argument.

The preflight reuses the PR evidence, Big sites, real-data, business-types,
three-screens and Hebrew-copy guards already run by CI. It also checks the Linear reference
with the same guard as CI. If the PR references unfinished work with
`Refs MEH-N`, include a `Remaining:` line explaining what is still open. It does not fetch screenshot URLs,
validate reviewer identity or judge whether evidence is accurate. Check that
the current PR's screenshots show the changed state and are accessible to
reviewers, read the real-data results, and still run all required CI.

When a non-deleted workflow changes, the command also runs
[`actionlint`](https://github.com/rhysd/actionlint/blob/main/docs/usage.md)
against only the changed workflow files. Install
[the upstream v1.7.12 release](https://github.com/rhysd/actionlint/releases/tag/v1.7.12)
locally and put it on PATH; the preflight never downloads tools. If a workflow
changed but actionlint is missing, preflight fails rather than implying lint
passed.

```bash
bash scripts/ci/pr-evidence-preflight-self-test.sh
```

The self-test uses a disposable local Git repository with synthetic evidence
and a mock actionlint; it does not validate GitHub-hosted execution.
