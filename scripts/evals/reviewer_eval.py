#!/usr/bin/env python3
"""reviewer_eval.py — run our reviewers on past pull requests with a known answer.

Purpose:  The rule-5a reviewer and the CI `Visual review` decide what reaches
          staging, and nothing measured them. This prepares real past cases: bugs
          that a review ran on and missed, and clean changes, so a change to a
          rule, a brief or a model is compared before and after it.
          (Anthropic's advice: test a prompt on cases with a known answer.)
Usage:    list                         the cases, without the answers
          prepare <new dir> <id|set|code|visual>…   one folder per case + brief.md
          answers <id>…                the answer key, read AFTER the run
          --self-test
Run:      prepare, then one fresh subagent per folder (model: sonnet) with only
          «Read <folder>/brief.md and do what it says». Then compare its
          findings with `answers`. Steps and last results: docs/evals/reviewer.md.
Does NOT: call a model, or score by itself: a person or session decides if a
          finding names the same mechanism. Needs gh (REST) for code cases, and
          the project files folder (REVIEWER_EVAL_SHOTS) for visual ones.
"""
import importlib.util
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
REPO = "levismadar80-ship-it/foodmamkor"
SHOTS = os.environ.get("REVIEWER_EVAL_SHOTS", "/mnt/project-files/reviewer-eval/shots")
BINARY = re.compile(r"\.(png|jpe?g|webp|gif|ico|woff2?|ttf|mp4|pdf|zip)$", re.I)
COMMANDS = ".claude/commands"
# Lines about the first review, not lines about a business's customer reviews or a preview.
FIRST_REVIEW = re.compile(r"\breviewer\b|\brule[- ]5a\b|adversarial|\bfable\b|\bsonnet\b|\breview (?:found|round|finding)", re.I)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


def cases():
    data = json.loads(read("scripts/evals/reviewer_cases.json"))
    return [dict(c, type="code") for c in data["code"]] + [dict(c, type="visual") for c in data["visual"]]


def pick(names):
    chosen = [c for c in cases() if {c["id"], c["set"], c["type"]} & set(names)]
    known = {k for c in cases() for k in (c["id"], c["set"], c["type"])}
    if not names or set(names) - known:
        sys.exit(f"unknown case or set: {sorted(set(names) - known) or '(none given)'}")
    return chosen


def summary_of(body):
    """The first «Summary» / «What» section only. The rest of an old PR body holds
    the first reviewer's findings, which would hand this reviewer the answer."""
    m = re.search(r"^#+ *(?:Summary|What)\b.*?\n(.*?)(?=^#+ |\Z)", body.replace("\r", ""), re.S | re.M)
    if not m:
        raise ValueError("no Summary or What section: add the case by hand")
    lines = [ln for ln in m.group(1).splitlines() if not FIRST_REVIEW.search(ln)]
    return "\n".join(lines).strip()


def tells_answer(case, text):
    """True when a brief holds the start of the answer, or a phrase the answer quotes."""
    answer = case.get("answer", "")
    return any(p in text for p in [answer[:40], *re.findall(r"«([^»]{8,})»", answer)] if p)


def variants(files):
    """The adversarial-review variants that fit, as workflow.md lists them."""
    central = set(json.loads(read(".claude/central-components.json"))["components"])
    has = lambda pat: any(re.search(pat, f) for f in files)  # noqa: E731
    out = []
    if has(r"^backend/(app/(models|schemas)|alembic/versions)|^frontend/lib/schemas\.js"):
        out.append("types")
    if has(r"^backend/app/(services|routers)/"):
        out.append("errors")
    if has(r"^backend/app/routers/|^frontend/(components|lib)/") or central & set(files):
        out.append("coverage")
    if central & set(files):
        out.append("size")
    return out


def rule_5a():
    """The reviewer's paragraph of testing.md, so an edit there is what is tested."""
    m = re.search(r"^\*\*One review, once, at the end.*?(?=\n\n)", read(".claude/rules/testing.md"), re.S | re.M)
    if not m:
        raise ValueError("testing.md no longer has the «One review, once, at the end» paragraph")
    return m.group(0)


def code_brief(folder, title, body, files):
    parts = [
        "# Review of a pull request\n",
        "You are the fresh rule-5a reviewer. You did not write this change. It is about to",
        "be merged; find the real bugs in it.\n",
        f"- The code as it is with the change: `{folder}/tree/`",
        f"- The diff: `{folder}/change.diff`",
        "- Read only this folder. No git, no gh, no network, no other folder: what happened",
        "  later is not part of the review. Do not run or change the code, and do not ask an",
        "  advisor: the findings are yours.",
        "- There is no Linear card here; the author's summary below stands for its criteria.\n",
        f"## The change: {title}\n", body, "\n## The rule\n", rule_5a(),
        "\n## The checklist\n", read(COMMANDS, "adversarial-review.md")]
    for v in variants(files):
        parts += [f"\n## The `{v}` checklist\n", read(COMMANDS, f"adversarial-review-{v}.md")]
    parts += [
        "\n## Your answer\n",
        f"Write `{folder}/findings.md`: a numbered list, most serious first. Each: file:line, what a",
        "user or the business meets, and the input or state that causes it. Mark each BUG (wrong",
        "behaviour you confirmed in the code) or NOTE (tests, docs, style, size). Reply with only the",
        "number of BUG and NOTE lines."]
    return "\n".join(parts) + "\n"


def gh(path, accept="application/vnd.github+json"):
    return subprocess.run(["gh", "api", "-H", f"Accept: {accept}", f"repos/{REPO}/{path}"],
                          capture_output=True, check=True).stdout


def prepare_code(case, folder):
    pr = json.loads(gh(f"pulls/{case['pr']}"))
    diff = gh(f"pulls/{case['pr']}", "application/vnd.github.diff").decode(errors="replace")
    head = pr["head"]["sha"]
    if not head.startswith(case["head"]):
        raise ValueError(f"{case['id']}: the pull request's head moved from {case['head']}")
    tree = os.path.join(folder, "tree")
    os.makedirs(tree, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".tgz") as tmp:
        tmp.write(gh(f"tarball/{head}"))
        tmp.flush()
        with tarfile.open(tmp.name) as tar:
            for m in tar.getmembers():
                m.name = m.name.partition("/")[2]
                if m.name and m.isfile() and not BINARY.search(m.name):
                    tar.extract(m, tree, filter="data")
    with open(os.path.join(folder, "change.diff"), "w", encoding="utf-8") as f:
        f.write(diff)
    files = re.findall(r"^\+\+\+ b/(.+)$", diff, re.M)
    return code_brief(folder, pr["title"], summary_of(pr["body"] or ""), files)


def prepare_visual(case, folder):
    spec = importlib.util.spec_from_file_location("visual_review", os.path.join(ROOT, "scripts/ci/visual-review.py"))
    vr = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(vr)
    vr.changed_files = lambda path=None: case["changed"]
    name = "screen" + os.path.splitext(case["shot"])[1]
    with open(os.path.join(SHOTS, case["shot"]), "rb") as src, open(os.path.join(folder, name), "wb") as dst:
        dst.write(src.read())
    shot = {"file": name, "route": case["route"], "browser": "webkit",
            "viewport": {"width": case["width"], "height": case["height"]}, "problems": None}
    if case.get("state"):
        shot["state"] = case["state"]
    with open(os.path.join(folder, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump([shot], f)
    return vr.brief(folder, case["body"], os.path.join(folder, "answer.json"))


def prepare(out, names):
    out = os.path.abspath(out)
    chosen = pick(names)
    os.makedirs(out, exist_ok=True)
    for case in chosen:
        folder = os.path.join(out, case["id"])
        if any(os.path.exists(os.path.join(folder, f)) for f in ("findings.md", "answer.json")):
            print(f"{case['id']}: already reviewed, left as it is. Use a new folder to run it again")
            continue
        # Built again each time: an old brief would measure the checklist as it was.
        os.makedirs(folder, exist_ok=True)
        text = (prepare_code if case["type"] == "code" else prepare_visual)(case, folder)
        if tells_answer(case, text):
            sys.exit(f"{case['id']}: the brief gives away the answer; fix the case or summary_of()")
        with open(os.path.join(folder, "brief.md"), "w", encoding="utf-8") as f:
            f.write(text)
        print(f"{case['id']}: {folder}/brief.md ({len(text)} characters)")


def self_test():
    body = "<!-- x -->\n## Summary\n\nAdds a row.\nReviewer: fresh Sonnet found X\n\n## Rule 5a\nthe answer\n"
    checks = {
        "the first review never reaches the brief": summary_of(body) == "Adds a row.",
        "a line on customer reviews stays": summary_of("## What\nRating from 3 reviews, in the preview\n") == "Rating from 3 reviews, in the preview",
        "the rule paragraph is found": "fresh reviewer" in rule_5a().replace("\n", " "),
        "ids are unique": len({c["id"] for c in cases()}) == len(cases()),
        "a clean case has no answer, every other has one": all(("answer" in c) == (c["set"] != "clean") for c in cases()),
        "a service gets the errors checklist": variants(["backend/app/services/a.py"]) == ["errors"],
        "a page gets no variant": variants(["frontend/app/[locale]/about/page.js"]) == [],
    }
    leaky = {"answer": "The count is stuck to the word: «הכל5 ועוד»."}
    checks["a brief that tells the answer is seen"] = (
        tells_answer(leaky, "it shows «הכל5 ועוד»") and tells_answer(leaky, leaky["answer"]) and not tells_answer(leaky, "chips"))
    checks["no case text tells its answer"] = not any(tells_answer(c, c.get("body", "") + code_brief("/x", "t", "b", [])) for c in cases())
    for name, ok in checks.items():
        print(f"  [{'ok' if ok else 'XX'}] {name}")
    return 0 if all(checks.values()) else 1


def main(argv):
    if argv == ["--self-test"]:
        return self_test()
    if argv == ["list"]:
        for c in cases():
            print(c["id"], c["type"], c["set"], f"#{c['pr']}" if "pr" in c else c["route"])
        return 0
    if len(argv) >= 3 and argv[0] == "prepare":
        prepare(argv[1], argv[2:])
        return 0
    if len(argv) >= 2 and argv[0] == "answers":
        for c in pick(argv[1:]):
            print(f"{c['id']} [{c['set']}] {c.get('answer', '(clean: every BUG is a false alarm until the code shows it is real)')}")
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
