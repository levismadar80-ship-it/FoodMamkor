#!/usr/bin/env python3
"""
Module:   install_thread_settings (MEH-4377)
Purpose:  Make this repo's hooks and permission rules load in Claude Code cloud
          threads. A thread starts in the directory that HOLDS the checkouts
          (/home/user), not in the repo, so Claude Code never reads the repo's
          .claude/settings.json there (measured 06/12/2026: a `DROP TABLE`
          command and `rm` ran; the same hook run by hand exits 2), and the
          harness sets CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS=0, so no
          folder's settings are read there. Measured 07/12: user settings do
          not load in a thread either; managed settings do, so the environment
          setup script copies this file's output to
          /etc/claude-code/managed-settings.json (security.md «Runtime
          guardrails in threads»). This writes ~/.claude/settings.json
          (or <out-dir>/.claude/settings.json), generated from the repo's file:
            - every hook command points at the repo by absolute path
            - file rules with a slash (Edit(backend/app/main.py)) are re-rooted
              under the checkouts' directory at any depth
              (//<parent>/**/backend/app/main.py), so a second checkout or a
              worktree is covered too; a bare name (Edit(.env)) keeps matching
              at any depth, as before
            - only deny and ask rules are copied, never allow: user scope
              applies everywhere, and an allow there would widen access
            - denies are added for the installed file itself and for the
              guardrail state (ledger, opt-outs), so an Edit cannot undo them
            - Stop hooks are left out unless --with-stop: the build-and-test
              Stop hook runs a full build on every turn end, which a thread
              that is mid-task (a red test written first, rule 5) cannot pass
Touches:  ~/.claude/settings.json (or <out-dir>/.claude/settings.json) and a
          marker file beside it. Nothing in the repo.
Does NOT: change any rule. The repo's .claude/settings.json stays the one
          source; this is a mechanical copy. Run by the cloud environment's
          setup script before the session starts (hooks load at startup).
Related:  .claude/hooks/agent_guardrails.py · tests/test_agent_guardrails.py ·
          .claude/rules/security.md «Runtime guardrails in threads»
"""

from __future__ import annotations

import argparse
import copy
import json
import re
import sys
from pathlib import Path

MARKER = ".generated-by-meh-4377"
FILE_TOOLS = ("Read", "Edit", "Write", "MultiEdit", "NotebookEdit")
_PROJECT_DIR_FORMS = (
    "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}",
    "$(git rev-parse --show-toplevel 2>/dev/null || pwd)",
    "${CLAUDE_PROJECT_DIR}",
    "$CLAUDE_PROJECT_DIR",
)
_RULE = re.compile(r"^({})\((.*)\)$".format("|".join(FILE_TOOLS)))


def reroot_rule(rule: str, repo: Path) -> str:
    """Re-root a repo-relative file rule under the repo's parent, any depth."""
    m = _RULE.match(rule)
    if not m:
        return rule
    tool, path = m.groups()
    if path.startswith(("//", "~/")):
        return rule
    if path.startswith("./"):
        path = path[2:]
    elif path.startswith("/"):
        path = path[1:]
    if "/" not in path.rstrip("/"):
        return f"{tool}({path})"  # gitignore: a bare name matches at any depth
    return f"{tool}(/{repo.parent.as_posix()}/**/{path})"  # "//abs" form: leading / + absolute


def rewrite_command(cmd: str, repo: Path) -> str:
    for form in _PROJECT_DIR_FORMS:
        cmd = cmd.replace(form, repo.as_posix())
    return cmd


def generate(repo: Path, out_dir: Path, with_stop: bool = False) -> dict:
    src = json.loads((repo / ".claude" / "settings.json").read_text(encoding="utf-8"))
    out = copy.deepcopy(src)
    hooks = out.get("hooks", {})
    if not with_stop:
        hooks.pop("Stop", None)
    for entries in hooks.values():
        for entry in entries:
            for h in entry.get("hooks", []):
                if h.get("type") == "command" and "command" in h:
                    h["command"] = rewrite_command(h["command"], repo)
    perms = out.get("permissions", {})
    perms.pop("allow", None)
    for key in ("deny", "ask"):
        if key in perms:
            perms[key] = list(dict.fromkeys(reroot_rule(r, repo) for r in perms[key]))
    perms["deny"] = list(
        dict.fromkeys(perms.get("deny", []) + _self_protection(out_dir))
    )
    return out


def _self_protection(out_dir: Path) -> list[str]:
    """Edit/Write/MultiEdit denies on the installed copy and the guardrail state."""
    targets = [
        f"/{(out_dir / '.claude' / 'settings.json').as_posix()}",
        f"/{(out_dir / '.claude' / MARKER).as_posix()}",
        "//mnt/project-files/agent-guardrails/**",
        "~/.claude/agent-guardrails/**",
    ]
    return [f"{tool}({t})" for t in targets for tool in ("Edit", "Write", "MultiEdit")]


def main(argv: list[str]) -> int:
    here = Path(__file__).resolve()
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=str(here.parents[2]))
    ap.add_argument(
        "--out-dir", default=None, help="default: the home directory (user settings)"
    )
    ap.add_argument("--with-stop", action="store_true")
    ap.add_argument(
        "--check",
        action="store_true",
        help="exit 1 if the installed file is missing or stale",
    )
    a = ap.parse_args(argv)

    repo = Path(a.repo).resolve()
    out_dir = Path(a.out_dir).resolve() if a.out_dir else Path.home()
    target = out_dir / ".claude" / "settings.json"
    marker = out_dir / ".claude" / MARKER
    data = (
        json.dumps(generate(repo, out_dir, a.with_stop), indent=2, ensure_ascii=False)
        + "\n"
    )

    if a.check:
        ok = target.is_file() and target.read_text(encoding="utf-8") == data
        print("installed and current" if ok else f"missing or stale: {target}")
        return 0 if ok else 1
    if out_dir == repo:
        print(
            "refusing: out-dir is the repo itself (its own settings already load there)",
            file=sys.stderr,
        )
        return 2
    if target.exists() and not marker.exists():
        print(
            f"refusing to overwrite {target}: it was not written by this installer",
            file=sys.stderr,
        )
        return 2
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(data, encoding="utf-8")
    marker.write_text(str(repo) + "\n", encoding="utf-8")
    print(
        f"wrote {target} from {repo / '.claude' / 'settings.json'}"
        + ("" if a.with_stop else " (Stop hooks left out)")
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
