# MEH-4467 — token guard + subagent default in `.claude/settings.json`

State: **applied** 23/12/2026 (item 1 has been in the file since 11/12; items 2-4
were added on 23/12 with a file rebuilt from staging `668834772`, sha256
`84878b0df1e3f56d943aa02e50cf01b7ebacfcd115ed998d0009088f3afc5960`, so the diff and the hash below are
the 09/12 version). Sapir approved the change on her decision card «1+2+3»,
09/12/2026 09:51 Israel; `.claude/settings.json` is hard-denied to agents, so
Sapir pasted the file herself in the GitHub web editor (commit `75892bbb4`), and its
sha256 was checked against the value above. The text below is the 09/12 record.

**Apply only after the PR that adds `scripts/hooks/token_guard.py` is on
staging.** The hook commands skip when the file is missing (`[ -f "$G" ] ||
exit 0`), so the wrong order is harmless, but nothing is enforced until both
are in.

What it adds, nothing else:

1. `env.CLAUDE_CODE_SUBAGENT_MODEL = "sonnet"`: the model for a subagent
   started with no `model` parameter and no `model:` field. Both of those win
   over it, and without `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` it leaves Explore
   and Plan alone (code.claude.com/docs/en/sub-agents «Choose a model»,
   code.claude.com/docs/en/env-vars). **New env var, listed for Sapir.**
2. PreToolUse `Bash` → `scripts/hooks/token_guard.py bash` (blocks waits).
3. PreToolUse `Agent|Task` → `scripts/hooks/token_guard.py agent` (logs the
   model, never blocks).
4. `Edit` / `Write` / `MultiEdit` denies on `scripts/hooks/**`, so an agent
   cannot weaken the guard it is held by.

The 09/12 file, superseded by the 23/12 one, was in the project files
(`token-rules/settings.json`, sha256 `50283b2607d3d0dfb8c46947c1a6a850c8626beb047c4284a1c9ead5a7912006`). It was not the
one applied, so staging does not match that value.

Verified before handing over (09/12): `git apply --check` clean on staging
`aeb38d1ff`; the JSON parses;
`install_thread_settings.py` turns it into a managed file whose Bash hook
exits 2 on `sleep 120` and 0 when the script is absent;
`tests/test_agent_guardrails.py` 55 passed against it.

Still owed after 23/12: a line for `scripts/hooks/token_guard.py` in
`.claude/hooks/README.md` (that folder is hard-denied to agents too).

In cloud threads this works only where the hooks load; the state and the probe
are in security.md «Runtime guardrails in threads».

Known false blocks (review, 23/12; `# wait-ok: <reason>` lets one run): any loop
in a command that also has a `sleep` and a `gh` call, or a `sleep` of 20 s or
more after an unrelated loop; and `<<\EOF` heredocs whose text holds a long `sleep`.

```diff
--- a/.claude/settings.json
+++ b/.claude/settings.json
@@ -1,5 +1,8 @@
 {
   "$schema": "https://json.schemastore.org/claude-code-settings.json",
+  "env": {
+    "CLAUDE_CODE_SUBAGENT_MODEL": "sonnet"
+  },
   "hooks": {
     "PreToolUse": [
       {
@@ -134,6 +137,28 @@
             "command": "command -v python3 >/dev/null 2>&1 || { echo 'agent guardrails: python3 missing, outbound action blocked (fail-closed)' >&2; exit 2; }; python3 \"${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}/.claude/hooks/agent_guardrails.py\" gate"
           }
         ]
+      },
+      {
+        "matcher": "Bash",
+        "hooks": [
+          {
+            "type": "command",
+            "timeout": 10,
+            "_comment": "MEH-4467 token guard (Sapir 09/12, card 1+2+3): blocks a foreground wait inside the turn (sleep over 60 s, gh run watch, gh pr checks --watch, watch, a loop that polls CI) and the 4th CI-status read by one session in 10 min. Escape: '# wait-ok: <reason>' in the command, logged. Exit 2 = block. Fail-open.",
+            "command": "command -v python3 >/dev/null 2>&1 || exit 0; G=\"${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}/scripts/hooks/token_guard.py\"; [ -f \"$G\" ] || exit 0; python3 \"$G\" bash"
+          }
+        ]
+      },
+      {
+        "matcher": "Agent|Task",
+        "hooks": [
+          {
+            "type": "command",
+            "timeout": 10,
+            "_comment": "MEH-4467: records the model each subagent starts on, for the weekly usage report (scripts/usage/thread_usage_report.py). Never blocks.",
+            "command": "command -v python3 >/dev/null 2>&1 || exit 0; G=\"${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}/scripts/hooks/token_guard.py\"; [ -f \"$G\" ] || exit 0; python3 \"$G\" agent"
+          }
+        ]
       }
     ],
     "PostToolUse": [
@@ -421,7 +446,10 @@
       "MultiEdit(uv.lock)",
       "Edit(.github/workflows/**)",
       "Write(.github/workflows/**)",
-      "MultiEdit(.github/workflows/**)"
+      "MultiEdit(.github/workflows/**)",
+      "Edit(scripts/hooks/**)",
+      "Write(scripts/hooks/**)",
+      "MultiEdit(scripts/hooks/**)"
     ]
   }
 }
```
