# Model routing — which model and effort for which work

For Claude Code sessions in this repo. Sapir's decision, 16/11/2026. Checked
against Anthropic's documentation on 17/11/2026 (sources at the end); where a
line below is house policy and not Anthropic's recommendation, it says so.

## The rule

| Work | Model | Effort |
|---|---|---|
| The session itself: planning, code, tests, review of findings | **Opus** (`opus`) | `medium` |
| A hard bug: unfamiliar code, a flaky test, a schema or auth change | Opus | `high` |
| Opus at `high` has failed twice on the same problem | Opus | `xhigh`, for that problem only |
| Opus at `xhigh` still fails | **Fable** (`fable`), for that problem only, as a subagent (see «Keep the prompt cache»), then back to Opus | `high` |
| A subagent that searches files, reads logs or CI output, lists routes, collects call sites | **Haiku** (`haiku`) | default |
| A subagent that has to judge what it reads: the rule-5a reviewer, a multi-file audit | **Sonnet** (`sonnet`) | default |
| The rule-5a reviewer on a RED-tier PR (ADR-016) | **Sonnet first**, in narrow passes (testing.md «RED-tier PRs»); **Fable** only when needed, as that section says | default |

- **Sonnet whenever it does not hurt quality (Sapir 15/12/2026).** A thread
  or subagent whose work Sonnet does as well (research, reading, drafts,
  admin edits) runs on Sonnet; Opus where quality would drop. A thread that
  commits stays on Opus (STANDING_RULES «Thread model»), and reviews start on
  Sonnet (testing.md «RED-tier PRs»).
- **Never `max`.** House policy. Anthropic's wording is "reserve for frontier
  problems"; nothing in this repo is one.
- **Fable is an escalation, never a starting point**, the RED-tier reviewer
  included since 15/12/2026 (Sapir's card: «Sonnet קודם, Fable רק כשצריך»;
  before that the RED reviewer started on Fable, MEH-3271,
  `docs/decisions/rulings-2026-11-17.md` §א8). House policy, stricter
  than Anthropic's (move up when results at `xhigh` still fall short). Say in
  the PR body when a problem was escalated and why.
- **Two failed attempts is the trigger** (CONTEXT.md §7). Raise the effort or
  the model once, as the table says; if that fails too, stop and describe.
- **`Builder-Model:` names the model that wrote the commit** (workflow.md). An
  escalated fix is written by the escalation model and says so.

## Keep the prompt cache (MEH-4695, Sapir 16/12/2026)

Every request re-sends the whole conversation, and the API reuses only an
unchanged prefix. Each model has its own cache, so switching the session's
model re-reads the whole conversation uncached (code.claude.com/docs/en/prompt-caching).

- **Pick the session's model at the start and keep it.** Do not `/model` in
  the middle of a task. On Opus 5.5 and Sonnet 5.5 a change of effort keeps
  the cache, so raising the effort (the table above) costs nothing extra.
- **Escalate to Fable as a subagent, never by switching the session.** The
  Agent tool with `model: fable`, given only the question and the files it
  needs (the same narrow brief as testing.md «RED-tier PRs»). A subagent has
  its own cache and leaves the session's cache intact.
- **The advisor tool** (`advisorModel`, code.claude.com/docs/en/advisor) lets
  the session consult a stronger model at decision points without a switch,
  and toggling it keeps the cache. It is set in `.claude/settings.json`, which
  is Sapir's to change: `docs/ci/advisor-security-guidance.patch.md`.
- **Compact at a break between tasks**, not mid-task: a compaction rebuilds
  the cache once.

## How to set it

- Session model: `/model opus` (or `--model`, or `model` in settings). `opus`,
  `sonnet`, `haiku` and `fable` are aliases for the current version of each.
- Session effort: `/effort medium`. The settings key `effortLevel` accepts
  `low`, `medium`, `high`, `xhigh` and not `max`.
- A repo subagent: `model:` in its `.claude/agents/<name>.md` frontmatter
  (an alias, a full model id, or `inherit`). The five agents here are on
  `sonnet`. Without the field a subagent runs on the session's model.
- One call: the Agent tool's `model` parameter (an alias). This is how a
  search or log-reading subagent is put on Haiku.
- The default for a subagent started with no model and no `model:` field:
  `CLAUDE_CODE_SUBAGENT_MODEL=sonnet` in `.claude/settings.json` `env`
  (MEH-4467, 09/12). Both of those win over it, and without
  `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` it does not move Explore or Plan
  (code.claude.com/docs/en/sub-agents «Choose a model»). It is set since
  PR #6336 (Sapir's word, 10/12/2026), but it reaches a thread only where the
  settings loaded: with no `/etc/claude-code/managed-settings.json`, name the
  model on every Agent call by the table above. The rule-5a reviewer
  is started with an explicit `model`, as before this default, so the default
  never picks it; moving it is Sapir's decision (09/12, «אל תחליף עדיין»).
- The built-in Explore and Plan agents run on the session's model. They are
  not cheaper unless the call names a model.

## What Anthropic says, for comparison

The table matches Anthropic's docs (Opus default, Haiku for simple subagent
work, `high`/`xhigh` for unfamiliar bugs and schema changes) except where a
line says "house policy". The 17/11 reading is in
[docs/rules-history/2026-11-21/root/model-routing.md](../../docs/rules-history/2026-11-21/root/model-routing.md).

## Sources

- https://code.claude.com/docs/en/model-config
- https://code.claude.com/docs/en/sub-agents
- https://code.claude.com/docs/en/best-practices
- https://platform.claude.com/docs/en/about-claude/models/choosing-a-model
- https://platform.claude.com/docs/en/build-with-claude/effort

Model names and defaults change with each release. Re-check this file against
those pages when a new model generation ships.

`docs/templates/00-model-selection-guide.md` is about which model to ask in a
claude.ai chat, a different question. For a Claude Code session this file wins.
