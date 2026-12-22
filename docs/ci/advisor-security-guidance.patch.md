> **Status: DECISION — waits for Sapir (as-of 16/12/2026).** `.claude/settings.json`
> is Sapir's to change (workflow rule 32, `Edit(.claude/settings.json)` is denied).
> Register row: `advisor-security-guidance` in `docs/ci/patch-register.tsv`.

# Advisor + security-guidance plugin in `.claude/settings.json` (MEH-4695)

Two settings from the Claude Code docs that save usage. The rule half of this
card is already in `.claude/rules/model-routing.md` «Keep the prompt cache» and
`.claude/claude-security-guidance.md`; only the settings wait here.

## What to add

Merge these three keys into `.claude/settings.json` (keep every existing key):

```json
{
  "advisorModel": "opus",
  "enabledPlugins": {
    "security-guidance@claude-plugins-official": true
  },
  "env": {
    "CLAUDE_CODE_SUBAGENT_MODEL": "sonnet",
    "ENABLE_CODE_SECURITY_REVIEW": "0"
  }
}
```

## What each does

- **`advisorModel`** (code.claude.com/docs/en/advisor): the session consults a
  stronger model at decision points (before an approach, on a repeated error,
  before calling a task done) instead of switching models. A model switch
  re-reads the whole conversation uncached; toggling the advisor keeps the
  cache. Advisor calls count toward the plan's usage. With an Opus session the
  accepted advisors are Opus or Fable; Sonnet subagents inherit it.
  `"fable"` instead of `"opus"` is a stronger advisor, but on some plans Fable
  bills to usage credits, so `opus` is the default here. Experimental.
- **`enabledPlugins`** (code.claude.com/docs/en/security-guidance): on every
  edit, a pattern check for risky code (`eval(`, `.innerHTML =`,
  `dangerouslySetInnerHTML`, `pickle`, edits under `.github/workflows/`). No
  model call, no usage. It reads `.claude/claude-security-guidance.md`.
  From the official Anthropic marketplace, available on all plans.
- **`ENABLE_CODE_SECURITY_REVIEW=0`**: turns off the plugin's model reviews
  (end of each turn and each commit). They run on Opus and would spend usage on
  every turn; `/security-review` and the rule-5a reviewer already cover review.

## Where it takes effect

- **Sapir's PC (Remote Control threads):** the repo's settings load. The
  plugin also needs one install per clone:
  `claude plugin install security-guidance@claude-plugins-official --scope project`.
- **Cloud threads:** only through the managed-settings copy that the setup
  script writes (`.claude/rules/security.md` «Runtime guardrails in threads»),
  and a cloud session does not load plugins that are not installed there. So
  in the cloud the advisor may apply and the plugin will not, unless the setup
  script also installs it. Check with `/advisor` in a fresh thread.

## How to check after applying

1. `grep -c '"advisorModel"' .claude/settings.json` prints `1`; move the
   register row to `applied`.
2. In a session on the PC: the notice `Advisor Tool (experimental) is on`
   appears, and `/plugin` lists `security-guidance` as enabled.
3. Ask the session to add `el.innerHTML = x` to a scratch file outside the
   repo's test globs: the plugin's warning appears in the next step.
