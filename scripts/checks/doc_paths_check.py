"""
Module:   doc_paths_check
Purpose:  Fail when a living doc names a repo path in backticks that does not
          exist, so a doc cannot keep describing code that was moved or
          deleted (MEH-4260).
Does NOT: read history docs (rules-history, overnight logs, patch docs,
          audits, plans): they record what was true then. Does NOT check
          that the prose is right — only that the path resolves.
Related:  scripts/checks/feature-docs-guard.sh (the same check for
          docs/features/) · scripts/checks/doc-paths-guard.sh (the runner).
History:  MEH-4260 (creation).
"""

from __future__ import annotations

import glob
import os
import re
import sys

# The docs people and agents read to do today's work. A doc added here is
# held to "every path resolves"; history stays out on purpose.
LIVING = [
    "CLAUDE.md",
    ".claude/rules/*.md",
    "backend/app/routers/CLAUDE.md",
    "frontend/components/CLAUDE.md",
    "docs/ADMIN.md",
    "docs/ARCHITECTURE.md",
    "docs/BACKUPS.md",
    "docs/BUG_PATTERNS.md",
    "docs/CONTRIBUTING.md",
    "docs/BRAND.md",
    "docs/CENTRAL_COMPONENTS.md",
    "docs/CONTEXT.md",
    "docs/DATA.md",
    "docs/DEPLOYMENT.md",
    "docs/DESIGN.md",
    "docs/EMERGENCY_OVERRIDE.md",
    "docs/ENVIRONMENT.md",
    "docs/EXECUTION_PROTOCOL.md",
    "docs/FEATURES.md",
    "docs/JOBS.md",
    "docs/LAUNCH_OBSERVABILITY.md",
    "docs/LOCKED_DECISIONS.md",
    "docs/MIGRATIONS.md",
    "docs/MODERATION.md",
    "docs/MONITORING.md",
    "docs/NOTIFICATIONS.md",
    "docs/RELEASE_CHECKLIST.md",
    "docs/SECRETS.md",
    "docs/SECURITY.md",
    "docs/STANDING_RULES.md",
    "docs/STATE_MACHINES.md",
    "docs/SYSTEM_MAP.md",
    "docs/TESTING.md",
    "docs/templates/*.md",
]
PATH_RE = re.compile(
    r"`((?:backend|frontend|scripts|tests|docs|\.claude|\.github|\.agents|\.ai)/[A-Za-z0-9_\-./\[\]]+)(?::[^`]*)?`"
)
# Build output and installed packages exist only after an install or a build.
GENERATED = ("frontend/node_modules", "frontend/.next", "backend/.venv")
# A doc can name a path that does not exist on purpose: an example, or a file
# created at run time. Mark that line with `doc-path-ok: <reason>`, or list
# the path here with its reason. An entry no doc uses fails the run, and so
# does one whose file now exists.
ESCAPE = "doc-path-ok:"
ALLOWED_MISSING = {
    "frontend/AGENTS.md": "written by `next dev`, gitignored (the rule says so)",
    "docs/MANUAL_TESTING.md": "the old name of the archived file, linked next to it",
    ".claude/emergency-log.json": "created by the first emergency-override entry",
    ".claude/hooks/check-autonomy-level.sh": "a hook the protocol proposes, never built",
    "frontend/e2e/flows/NN-my-feature.spec.ts": "a name template in a how-to",
}
# A path that an open PR adds, referenced by a doc that merged first. Unlike
# ALLOWED_MISSING, the entry may outlive the file's arrival (a warning, not a
# failure), because merge order is not ours to choose; remove it then.
PENDING_PR = {
    "scripts/site_route_names.py": "added by PR #5775; #5787 merged the reference first",
}
# A generated block (`<!-- BEGIN GENERATED: ... -->`) is owned by its
# generator test, which checks its own paths (and writes some of them relative
# to a sub-folder, e.g. ENVIRONMENT.md's frontend tables).
GEN_BEGIN = "<!-- BEGIN GENERATED"
GEN_END = "<!-- END GENERATED"


def root_is_repo(root: str) -> bool:
    """The self-test fixture holds only a few docs; the real tree holds all."""
    return os.path.isdir(os.path.join(root, ".git")) or os.path.isfile(
        os.path.join(root, ".git")
    )


def broken(root: str, used: set[str] | None = None) -> list[str]:
    out = []
    for pattern in LIVING:
        docs = sorted(glob.glob(os.path.join(root, pattern)))
        if not docs and root_is_repo(root):
            out.append(f"LIVING entry matches no file, remove or fix it: {pattern}")
        for doc in docs:
            rel_doc = os.path.relpath(doc, root)
            generated = False
            with open(doc, encoding="utf-8") as fh:
                for n, line in enumerate(fh, 1):
                    if GEN_BEGIN in line:
                        generated = True
                    elif GEN_END in line:
                        generated = False
                    if generated or ESCAPE in line:
                        continue
                    for m in PATH_RE.finditer(line):
                        path = m.group(1).rstrip(".").split(":")[0]
                        if path in PENDING_PR:
                            continue
                        if path in ALLOWED_MISSING:
                            if used is not None:
                                used.add(path)
                            continue
                        if path.startswith(GENERATED):
                            continue
                        if not os.path.exists(os.path.join(root, path)):
                            out.append(f"{rel_doc}:{n}: {path}")
            # An unclosed block would hide the rest of the doc from the check.
            if generated:
                out.append(f"{rel_doc}: a BEGIN GENERATED block is never closed")
    return out


def self_test() -> None:
    """Run the checker on a fixture tree before the real run: a clean result
    over a tree it never read would print the same "0 broken"."""
    import tempfile

    with tempfile.TemporaryDirectory() as tmp:
        os.makedirs(os.path.join(tmp, "docs"))
        os.makedirs(os.path.join(tmp, "backend/app"))
        open(os.path.join(tmp, "backend/app/real.py"), "w").close()
        with open(os.path.join(tmp, "docs/FEATURES.md"), "w", encoding="utf-8") as fh:
            fh.write(
                "`backend/app/real.py` and `backend/app/gone.py`\n"
                "`backend/app/example.py` doc-path-ok: an example\n"
                "<!-- BEGIN GENERATED: x -->\n`backend/app/inside.py`\n"
                "<!-- END GENERATED -->\n`frontend/.next/x.js`\n"
                "`backend/app/gone2.py::fn` `backend/app/real.py:12`\n"
                "`.ai/gone.md` `docs/MANUAL_TESTING.md`\n"
            )
        with open(os.path.join(tmp, "docs/TESTING.md"), "w", encoding="utf-8") as fh:
            fh.write("<!-- BEGIN GENERATED: y -->\n`backend/app/hidden.py`\n")
        got = broken(tmp)
    want = [
        "docs/FEATURES.md:1: backend/app/gone.py",
        "docs/FEATURES.md:7: backend/app/gone2.py",
        "docs/FEATURES.md:8: .ai/gone.md",
        "docs/TESTING.md: a BEGIN GENERATED block is never closed",
    ]
    if got != want:
        print(f"doc-paths self-test FAILED: {got!r} != {want!r} — run void")
        sys.exit(2)


if __name__ == "__main__":
    self_test()
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    used: set[str] = set()
    problems = broken(root, used)
    # An allowance no living doc uses any more is dead: drop it (the list
    # only shrinks, so a dead entry cannot sit there waiting for a new use).
    problems += [
        f"ALLOWED_MISSING entry no doc uses any more, remove it: {p}"
        for p in ALLOWED_MISSING
        if p not in used
    ]
    # An allowance whose file now exists is stale: drop it (the list shrinks).
    stale = [p for p in ALLOWED_MISSING if os.path.exists(os.path.join(root, p))]
    problems += [f"ALLOWED_MISSING entry now exists, remove it: {p}" for p in stale]
    for p in PENDING_PR:
        if os.path.exists(os.path.join(root, p)):
            print(f"::warning::PENDING_PR entry has landed, remove it: {p}")
    for p in problems:
        print(p)
    print(f"doc-paths: {len(problems)} broken", file=sys.stderr)
    sys.exit(1 if problems else 0)
