---
paths:
  - ".claude/agents/**"
  - "docs/templates/00-model-selection-guide.md"
---

# Model routing — which model and effort for which work

For Claude Code sessions in this repo. Sapir's decision, 16/11/2026. What
Anthropic recommends, and where this is stricter:
[rules-history](../../docs/rules-history/2026-12-24/root/model-routing.md).

## The rule

| Work | Model | Effort |
|---|---|---|
| The session itself: planning, code, tests, review of findings | **Opus** (`opus`) | `medium` |
| A hard bug: unfamiliar code, a flaky test, a schema or auth change | Opus | `high` |
| Opus at `high` has failed twice on the same problem | Opus | `xhigh`, for that problem only |
| Opus at `xhigh` still fails | **Fable** (`fable`), for that problem only, as a subagent (see «Keep the prompt cache»), then back to Opus | `high` |
| A subagent that searches files, reads logs or CI output or simple data (Sapir 30/12), lists routes, collects call sites | **Haiku** (`haiku`) | default |
| A subagent that has to judge what it reads: the rule-5a reviewer, a multi-file audit | **Sonnet** (`sonnet`) | default |
| The rule-5a reviewer on a RED-tier PR (ADR-016) | **Sonnet first**, narrow passes; **Opus** for what it cannot settle; no Fable (testing.md) | default |

- **Sonnet whenever it does not hurt quality (Sapir 15/12/2026):** research,
  reading, drafts, admin edits, reviews (testing.md «RED-tier PRs»). simple commits
  too. Opus where quality would drop (STANDING_RULES «Thread model»).
- **Never `max`.**
- **Fable is an escalation for a stuck problem, never a reviewer** (unless Sapir
  asks for it by name). Say in the PR body when a problem was escalated and why.
- **Two failed attempts is the trigger** (CONTEXT.md §7). Raise the effort or
  the model once, as the table says; if that fails too, stop and describe.
- **`Builder-Model:` names the model that wrote the commit** (workflow.md). An
  escalated fix is written by the escalation model and says so.
- **Keep the prompt cache** (MEH-4695). A model switch re-reads the whole
  conversation uncached; an effort change does not. Keep the session's model,
  escalate to Fable as a subagent (Agent tool, `model: fable`, a narrow brief),
  compact only between tasks. The advisor tool is on (`advisorModel` in
  `.claude/settings.json`).

## How to set it

- Session: `/model opus`, `/effort medium` (settings key `effortLevel`: `low`,
  `medium`, `high`, `xhigh`). `opus`, `sonnet`, `haiku` and `fable` are aliases.
- A repo subagent: `model:` in `.claude/agents/<name>.md`; without it a subagent
  runs on the session's model. One call: the Agent tool's `model` parameter.
- `CLAUDE_CODE_SUBAGENT_MODEL=sonnet` in `.claude/settings.json` is the default
  for a subagent with neither, but it reaches a thread only where the settings
  loaded, and it does not move Explore or Plan (they run on the session's
  model). So name the model on every Agent call by the table above.
- The rule-5a reviewer is started with an explicit `model`; moving it is
  Sapir's decision.

## Sources

Links in the history file above. Model names and defaults change with each
release: re-check this file against Anthropic's docs when a new generation ships.
`docs/templates/00-model-selection-guide.md` is about claude.ai chats; for a
Claude Code session this file wins.
