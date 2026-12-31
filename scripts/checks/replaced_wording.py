#!/usr/bin/env python3
"""
Module:   replaced_wording
Purpose:  When a sentence of the site changes, list the other sentences that
          still carry the words it lost, so a new wording reaches every place.
Why:      Sapir 31/12/2026: a list of AI assistants was replaced by «עוזרי AI»
          in one title on 26/12, and the admin menu and five more kept it.
          retired-wording-guard.sh reads only sentences somebody listed, and
          asked for a list only when a rule changed, not a text of the site.
Used by:  retired-wording-guard.sh, on a pull request that edits
          frontend/messages/he.json or en.json.
Does NOT: judge which wording is right, or see the same idea in other words.

USAGE  python3 scripts/checks/replaced_wording.py <base-commit> [<head-commit>]
       (no head: the working tree). Prints one line per place; exit 0 always,
       2 when the base cannot be read.
"""
import difflib
import json
import re
import subprocess
import sys

FILES = ("frontend/messages/he.json", "frontend/messages/en.json")
# A phrase in more places than this is ordinary language, not one wording.
COMMON = 12
WORD = re.compile(r"[\w'\"׳״₪%-]*\w[\w'\"׳״₪%-]*")
NAME = re.compile(r"[A-Z][A-Za-z]{3,}")


def flat(value, path=""):
    if isinstance(value, str):
        return {path: value}
    items = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()
    out = {}
    for key, inner in items:
        out.update(flat(inner, f"{path}.{key}" if path else str(key)))
    return out


def words(text):
    """The words a person reads: values and tags out, a sentence's end kept as a break."""
    text = re.sub(r"<[^>]+>|\{[^{}]*\}", " | ", text)
    return re.findall(WORD.pattern + r"|[.!?|:;]", text)


def lost(old, new):
    """Runs of two words or more that the sentence had and has no more, and lists of names."""
    a, b = words(old), words(new)
    # A sentence written anew says another thing; only an edit replaces a wording.
    matcher = difflib.SequenceMatcher(None, a, b, autojunk=False)
    if matcher.ratio() < 0.4:
        return set()
    phrases = set()
    for op, start, end, _, _ in matcher.get_opcodes():
        if op != "replace":
            continue
        if end - start == 1:  # one word changed: read it with the word before it
            start = max(0, start - 1)
        for size in (2, 3):
            for i in range(start, end - size + 1):
                run = a[i:i + size]
                if all(re.search(r"\w", w) for w in run):
                    phrases.add(" ".join(run))
    fresh = " ".join(b)
    return {p for p in phrases if p not in fresh and len(p) >= 7}


def left(before, after):
    """{phrase: [paths]} for phrases an edited sentence lost and others still say."""
    texts = {path: " ".join(words(text)) for path, text in after.items()}
    out = {}
    for path in before.keys() & after.keys():
        if before[path] == after[path]:
            continue
        for phrase in lost(before[path], after[path]):
            edge = re.compile(rf"(?<!\w){re.escape(phrase)}(?!\w)")
            places = [p for p, text in texts.items() if p != path and edge.search(text)]
            if 0 < len(places) <= COMMON:
                out.setdefault(phrase, set()).update(places)
        # A list of names (Claude, ChatGPT) that became one word.
        names = set(NAME.findall(before[path])) - set(NAME.findall(after[path]))
        if len(names) > 1:
            places = [p for p, text in after.items() if p != path and len(names & set(NAME.findall(text))) > 1]
            if places:
                out.setdefault(" + ".join(sorted(names)), set()).update(places)
    # The longest phrase says it; its parts repeat the same places.
    return {p: sorted(v) for p, v in out.items() if not any(p != q and p in q and out[p] <= out[q] for q in out)}


def read(commit, path):
    if commit is None:
        with open(path, encoding="utf-8") as f:
            return flat(json.load(f))
    done = subprocess.run(["git", "show", f"{commit}:{path}"], capture_output=True, check=True)
    return flat(json.loads(done.stdout))


def main(args):
    base, head = args[0], args[1] if len(args) > 1 else None
    for path in FILES:
        try:
            before, after = read(base, path), read(head, path)
        except (subprocess.CalledProcessError, ValueError, OSError):
            print(f"cannot read {path} at {base}", file=sys.stderr)
            return 2
        for phrase, places in sorted(left(before, after).items()):
            for place in places[:15]:
                print(f"{path}: «{phrase}» still in {place}: {after[place][:90]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
