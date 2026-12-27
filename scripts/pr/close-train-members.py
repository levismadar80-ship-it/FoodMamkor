#!/usr/bin/env python3
"""close-train-members.py — when a merge train lands, close the PRs it carried.

Usage:
    python scripts/pr/close-train-members.py --list <pr>@<commit> ...  # lines for the train's body
    python scripts/pr/close-train-members.py <train-pr> [--dry]       # after the train merged
    python scripts/pr/close-train-members.py --check < body.md        # what the body still lacks
    python scripts/pr/close-train-members.py --self-test

Why (MEH-4440, Sapir 26/12/2026): trains 39-41 landed as squashes, so GitHub
did not mark their members merged. 212 finished PRs stayed open, and finding
out by hand that nothing of theirs was lost took an evening.

A train's body names each member with the commit it took, under «## Members»:
    - #7434 five more long explanations are short too @0f3c9a1b2d4e
The section ends at the next heading; write PRs left out of the train there.
A member is closed only when its head is still that commit. A member that
moved on, or a line with no commit, stays open and is printed as a warning.
.github/workflows/close-train-members.yml runs this when a train merges, and
scripts/checks/train-members-guard.sh fails a train whose lines lack a commit.

Does NOT: read diffs (landed-check.py does), delete branches, comment, or act
on a train that did not merge into staging. REST only.
"""

import json
import os
import re
import subprocess
import sys

REPO = os.environ.get("GITHUB_REPOSITORY") or "levismadar80-ship-it/FoodMamkor"
# One PR a line: «- #1, #2 title @commit» names no commit for either.
LINE = re.compile(
    r"^\s*[-*]\s+#(\d+)\b(?:(?!\s+(?:and\s+)?#\d)\s.*\s@([0-9a-f]{12,40})\s*$)?"
)


def members(body):
    """[(number, commit or None)] from the lines under «## Members»."""
    out, inside = [], False
    for line in re.sub(r"<!--.*?-->", "", body or "", flags=re.S).splitlines():
        if re.match(r"#{1,6}\s", line):
            inside = line.strip().lower() == "## members"
        elif inside and (m := LINE.match(line)):
            out.append((int(m[1]), m[2]))
    return out


def problems(body):
    """What is missing in a train's body for its members to be closed later."""
    found = members(body)
    if not found:
        return ["no member line («- #N title @commit») under «## Members»"]
    return [f"#{n} names no commit" for n, taken in found if not taken]


def decide(taken, pr):
    """What to do with one member: 'close', 'skip' (already closed) or a reason to leave it open."""
    if pr["state"] != "open":
        return "skip"
    if not taken:
        return "the train's line names no commit"
    if not pr["head"]["sha"].startswith(taken):
        return f"it moved on after the train took {taken[:9]}"
    return "close"


def api(path, *args):
    r = subprocess.run(
        ["gh", "api", f"repos/{REPO}/{path}", *args], capture_output=True, text=True
    )
    if r.returncode:
        raise RuntimeError(f"{path}: {r.stderr.strip()}")
    return json.loads(r.stdout)


def close_members(train, dry):
    t = api(f"pulls/{train}")
    if not t["merged"] or t["base"]["ref"] != "staging":
        print(f"#{train} did not merge into staging, nothing closed")
        return 0
    closed, failed = 0, 0
    for number, taken in members(t["body"]):
        try:
            what = decide(taken, api(f"pulls/{number}"))
            if what == "close":
                if not dry:
                    api(f"pulls/{number}", "-X", "PATCH", "-f", "state=closed")
                closed += 1
            elif what != "skip":
                print(f"::warning::#{number} stays open: {what}")
        except RuntimeError as e:
            failed += 1
            print(f"::warning::#{number}: {e}")
    print(f"#{train}: {closed} member(s) {'would be ' if dry else ''}closed")
    return 1 if failed else 0


def self_test():
    sha = "0f3c9a1b2d4e" + "0" * 28
    body = f"- #1 before @{sha}\n## Members\n- #2 a title @{sha[:12]}\n- #3 no commit\n- #4 mail me@site\ntext #5\n## Evidence\n- #6 after @{sha}\n"
    assert members(body) == [(2, sha[:12]), (3, None), (4, None)], members(body)
    assert members("## Members\r\n- #7 x @" + sha + "\r\n") == [(7, sha)]
    assert members(None) == []
    assert problems(body) == ["#3 names no commit", "#4 names no commit"]
    assert (
        problems("## Members\nnone\n")
        and problems("")
        and not problems(f"## Members\n- #7 x @{sha}\n")
    )
    assert members(f"## Members\n- #7 x @{sha}\n### Left out\n- #8 y @{sha}\n") == [
        (7, sha)
    ]
    assert members(
        f"## Members\n<!-- - #6 z @{sha}\n- #5 z @{sha} -->\n- #7 x @{sha}"
    ) == [(7, sha)]
    for two in ("#7, #8: x", "#7 #8 x", "#7 and #8 x"):
        assert members(f"## Members\n- {two} @{sha}") == [(7, None)], two
    pr = {"state": "open", "head": {"sha": sha}}
    assert decide(sha[:12], pr) == "close"
    assert decide(None, pr) not in ("close", "skip")
    assert decide("1" * 12, pr) not in ("close", "skip")
    assert decide(sha, {**pr, "state": "closed"}) == "skip"
    print("close-train-members --self-test: ok")
    return 0


def main(argv):
    if argv == ["--self-test"]:
        return self_test()
    if argv == ["--check"]:
        missing = problems(sys.stdin.read())
        print("\n".join(missing))
        return 1 if missing else 0
    if argv[:1] == ["--list"] and argv[1:]:
        # The commit is the caller's: today's head may already hold work the
        # train never took, and naming it would close that PR.
        for arg in argv[1:]:
            m = re.fullmatch(r"#?(\d+)@([0-9a-f]{12,40})", arg)
            if not m:
                print(
                    f"{arg}: write <pr>@<commit>, the commit the train took",
                    file=sys.stderr,
                )
                return 2
            print(f"- #{m[1]} {api(f'pulls/{m[1]}')['title']} @{m[2][:12]}")
        return 0
    if argv and argv[0].isdigit() and argv[1:] in ([], ["--dry"]):
        return close_members(argv[0], argv[1:] == ["--dry"])
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
