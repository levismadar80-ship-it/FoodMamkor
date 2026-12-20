#!/usr/bin/env python3
"""
Module:   pr_skills_gate
Purpose:  PreToolUse gate on creating a pull request: every repo
          skill named on the body's `Skills:` line must have run in THIS
          session (recorded by agent_guardrails.py mark-skill). Blocks (exit 2)
          a line that names a skill the session never ran.
Why:      workflow rule 43 asks for `Skills: <names>`, and the CI guards
          (skills-line-guard.sh, hebrew-copy-skills-guard.sh) check only that
          the names are written. Measured 11/12/2026 on the merged PRs since
          14/11: 95 of ~1,050 named lines say themselves that the skill was not
          run. Sapir chose to block at PR creation (11/12, decision card).
Touches:  reads $AGENT_GUARD_DIR/sessions/<id>.skills (agent_guardrails.py) and
          a body file the command names. Writes nothing.
Does NOT: check that a PR names the RIGHT skills (the CI guards do), a PR
          opened by hand in the browser, or a later EDIT of the body (another
          session may edit it). Forms it cannot read pass: `gh pr create -F`,
          `--body-file=path`, `body="$(cat f)"`, curl. A name followed by «n/a», «not run»,
          «not invoked» or «לא» is an honest no and is not checked. Fail-open
          when the tool call carries no session id or no body it can read.
Related:  .claude/hooks/agent_guardrails.py (session_skills, mark-skill) ·
          .claude/settings.json PreToolUse · tests/test_pr_skills_gate.py
History:  11/12/2026 creation (Sapir chose «לחסום ביצירת ה-PR»).
          19/12/2026 (MEH-4731): also blocks a PR whose changed files need a
          skill (.claude/required-skills.json) that this session never ran,
          whatever its Skills: line says. 30 days of merged PRs showed
          web-design-guidelines on 2 and israeli-privacy-shield skipped on
          17% of the PRs that named it. Path-triggered required checks, as in
          policy-bot and OPA PR checks; fail-open when git cannot list the
          changed files.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from agent_guardrails import session_skills

REPO = HERE.parents[1]

# A PR is created or edited by `gh api .../pulls` (POST) or `.../pulls/<n>`
# (PATCH), by `gh pr create|edit`, or by a GitHub MCP tool.
# Only CREATING a PR is gated: a later edit (an E2E quote, rule 40) may come
# from another session that never ran the skills (rule-5a review, 11/12).
PR_CMD = re.compile(r"repos/[^\s'\"]+/pulls(?![/\w?])|\bgh\s+pr\s+create\b")
MCP_PR_TOOL = re.compile(r"create_pull_request$")
SKILLS_LINE = re.compile(
    r"^[ \t>*_-]*Skills\**\s*:\s*(.+)$", re.MULTILINE | re.IGNORECASE
)
HONEST_NO = re.compile(r"^\W{0,3}(n/a|not\b|none\b|לא\b)", re.IGNORECASE)


def known_skills() -> set[str]:
    """Repo skills and commands: the names the Skill tool can run."""
    names = set()
    sk = REPO / ".claude" / "skills"
    if sk.is_dir():
        names |= {p.name for p in sk.iterdir()}
    cmd = REPO / ".claude" / "commands"
    if cmd.is_dir():
        names |= {p.stem for p in cmd.glob("*.md")} | {
            p.name for p in cmd.iterdir() if p.is_dir()
        }
    return names


def claimed(line: str, known: set[str]) -> list[str]:
    """The skill each comma/semicolon item of the line starts with, minus the
    items marked as not run. Only an item's FIRST word counts, so prose such
    as «ran an audit by hand» never claims `audit` (rule-5a review, 11/12)."""
    if re.match(r"\W*(none|n/a)\b", line, re.IGNORECASE):
        return []  # «none fit — …»: names after it are prose, not claims
    out = []
    for item in re.split(r"[,;]", line):
        m = re.match(r"\s*[`*]*([a-z0-9][a-z0-9:-]*[a-z0-9])`?(.*)$", item)
        if not m:
            continue
        name = m.group(1).split(":")[-1]
        if name in known and name not in out and not HONEST_NO.match(m.group(2)):
            out.append(name)
    return out


def _body_from_bash(cmd: str, cwd: str = "") -> str:
    """The PR body a Bash command sends: a file it names (relative to the
    session's cwd), else the command itself, which also holds a heredoc that
    writes that file earlier in the same command."""
    try:
        words = shlex.split(cmd)
    except ValueError:
        words = cmd.split()
    for i, w in enumerate(words):
        path = None
        if w.startswith("body=@"):
            path = w[len("body=@") :]
        elif w == "--body-file" and i + 1 < len(words):
            path = words[i + 1]
        if path:
            p = Path(path)
            if not p.is_absolute() and cwd:
                p = Path(cwd) / p
            try:
                return p.read_text(encoding="utf-8")
            except OSError:
                return cmd
        if w.startswith("body="):
            return w[len("body=") :]
        if w in ("--body", "-b") and i + 1 < len(words) and "create" in words[:i]:
            return words[i + 1]
    return cmd


def pr_body(payload: dict) -> str | None:
    """The body of a PR create/edit call, or None when the call is not one."""
    tool = payload.get("tool_name") or ""
    ti = payload.get("tool_input") or {}
    if tool == "Bash":
        cmd = str(ti.get("command") or "")
        if not PR_CMD.search(cmd):
            return None
        return _body_from_bash(cmd, str(payload.get("cwd") or ""))
    if MCP_PR_TOOL.search(tool):
        return str(ti.get("body") or "")
    return None


def changed_files(cwd: str) -> list[str] | None:
    """Files the branch changes against staging, or None when git cannot
    tell (shallow clone, no remote): the required-skills check then passes.
    PR_SKILLS_GATE_CHANGED (newline-separated) overrides it, for tests."""
    forced = os.environ.get("PR_SKILLS_GATE_CHANGED")
    if forced is not None:
        return [f for f in forced.splitlines() if f.strip()]
    try:
        out = subprocess.run(
            ["git", "diff", "--name-only", "origin/staging...HEAD"],
            cwd=cwd or None, capture_output=True, text=True, timeout=20,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    return [f for f in out.stdout.splitlines() if f.strip()]


def required_skills(files: list[str]) -> dict[str, str]:
    """{skill: why} for every row of .claude/required-skills.json whose
    prefixes and suffixes match one of the files."""
    try:
        rows = json.loads(
            (REPO / ".claude" / "required-skills.json").read_text(encoding="utf-8")
        )["required"]
    except (OSError, ValueError, KeyError):
        return {}
    need: dict[str, str] = {}
    for r in rows:
        pre = tuple(r.get("prefixes") or ())
        suf = tuple(r.get("suffixes") or ())
        if any(f.startswith(pre) and (not suf or f.endswith(suf)) for f in files):
            need[r["skill"]] = r.get("why", "")
    return need


def check(payload: dict) -> int:
    body = pr_body(payload)
    sid = payload.get("session_id") or ""
    if body is None or not sid:
        return 0
    ran = {s.split(":")[-1] for s in session_skills(sid)}
    files = changed_files(payload.get("cwd") or "")
    need = required_skills(files) if files else {}
    skipped = {k: v for k, v in need.items() if k not in ran}
    if skipped:
        print(
            "Blocked by the PR skills gate (MEH-4731): this branch changes files that need "
            + "; ".join(f"{k} ({v})" for k, v in skipped.items())
            + ", and this session never ran "
            + ("it" if len(skipped) == 1 else "them")
            + ". Run each with the Skill tool, apply what it finds, and retry."
            + " A «not run» on the Skills: line does not count here.",
            file=sys.stderr,
        )
        return 2
    m = SKILLS_LINE.search(body)
    if not m:
        return 0  # no line: skills-line-guard.sh reds it in CI
    names = claimed(m.group(1), known_skills())
    missing = [n for n in names if n not in ran]
    if not missing:
        return 0
    print(
        "Blocked by the PR skills gate (rule 43): the Skills: line names "
        + ", ".join(missing)
        + " but this session never ran "
        + ("it" if len(missing) == 1 else "them")
        + ". Run each with the Skill tool and retry, or write «<name> not run — <why>»"
        + " on the line. Ran in this session: "
        + (", ".join(sorted(ran)) or "none"),
        file=sys.stderr,
    )
    return 2


def main() -> int:
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    except ValueError:
        return 0
    return check(payload)


if __name__ == "__main__":
    sys.exit(main())
