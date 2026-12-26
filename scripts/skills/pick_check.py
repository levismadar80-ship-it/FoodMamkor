#!/usr/bin/env python3
"""pick_check.py — does Claude pick the right skill from the descriptions alone?

Usage:
    python3 scripts/skills/pick_check.py [--base origin/staging] [--runs 3]

Why (24/12/2026): 86 skills, many alike; a changed description can move tasks to
the wrong one, and no unit test sees that. The tasks
are in pick_check_tasks.tsv (task, TAB, accepted skills): the first 10 come from
past PRs, the other 18 were written for this check. Add a row when a wrong skill
was picked in real work.

Copies only the skills (this checkout's, and --base's to compare) into empty
folders, so the repo's CLAUDE.md and its skills table can't give the answer away, and asks
`claude -p` once per run. Costs one model call per run and side; not run in CI.
Prints per run: hits / tasks, and each miss. Exit 1 if this checkout scores
below the base on average.
A skill of the same name from the claude.ai account or a plugin still shows in the
listing; picking it (`anthropic-skills:<name>`) counts as a miss.
Touches: a temp folder only. Does NOT test that a skill, once picked, works.
"""
import argparse
import re
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TASKS = [l.split("\t") for l in Path(__file__).with_name("pick_check_tasks.tsv").read_text("utf8").splitlines() if l]
PROMPT = (
    "Do not run any tool or skill. For each numbered task below, from the names and descriptions in your "
    "available-skills listing only, name the ONE skill you would load first. Reply with exactly one line per "
    'task: "<number> <skill-name>" and nothing else.\n' + "\n".join(f"{i}. {t}" for i, (t, _) in enumerate(TASKS, 1))
)


def ask(folder: Path) -> tuple[int, list[str]]:
    # Skill must stay allowed: without the tool there is no listing.
    r = subprocess.run(
        ["claude", "-p", PROMPT, "--model", "opus", "--strict-mcp-config", "--disallowedTools", "Bash Read"],
        cwd=folder, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=240,
    )
    got = dict(re.findall(r"^(\d+)[.:]?\s+`?([\w:-]+)", r.stdout, re.M))
    if len(got) < len(TASKS):
        raise SystemExit(f"no usable answer ({len(got)} of {len(TASKS)} lines): {r.stdout[:300]} {r.stderr[-300:]}")
    miss = [f"{i}: {got.get(str(i))} (want {want})" for i, (_, want) in enumerate(TASKS, 1)
            if got.get(str(i), "") not in want.split(",")]
    return len(TASKS) - len(miss), miss


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="origin/staging")
    ap.add_argument("--runs", type=int, default=3)
    a = ap.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        base, here = Path(tmp, "base"), Path(tmp, "here")
        for d in (base, here):
            (d / ".claude").mkdir(parents=True)
            subprocess.run(["git", "init", "-q", str(d)], check=True)
        tar = subprocess.run(["git", "-C", str(ROOT), "archive", a.base, ".agents/skills", ".claude/skills"],
                             check=True, capture_output=True).stdout
        subprocess.run(["tar", "-x", "-C", str(base)], input=tar, check=True)
        shutil.copytree(ROOT / ".agents/skills", here / ".agents/skills")
        shutil.copytree(ROOT / ".claude/skills", here / ".claude/skills", symlinks=True)
        jobs = [(n, d) for n, d in (("base", base), ("here", here)) for _ in range(a.runs)]
        with ThreadPoolExecutor(6) as ex:
            res = list(ex.map(lambda j: (j[0], *ask(j[1])), jobs))
    for name, hits, miss in res:
        print(f"{name}: {hits}/{len(TASKS)}" + "".join(f"\n    {m}" for m in miss))
    avg = {n: sum(h for m, h, _ in res if m == n) / a.runs for n in ("base", "here")}
    return int(avg["here"] < avg["base"])


if __name__ == "__main__":
    raise SystemExit(main())
