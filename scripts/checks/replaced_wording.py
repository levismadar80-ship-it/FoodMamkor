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
Also:     concepts.tsv names the things and facts the site repeats, each with
          all its names. A text that stops saying one, or a changed row, lists
          every text that says it in any of its names.
Reads:    the places left are looked for in the server's texts too: emails,
          WhatsApp, refusals, the assistant (lib/shown_texts.py, MEH-4821).
Does NOT: judge which wording is right, or see an idea that has no row there.

USAGE  python3 scripts/checks/replaced_wording.py <base-commit> [<head-commit>]
       (no head: the working tree). Prints one line per place; exit 0 always,
       2 when the base cannot be read.
"""
import difflib
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import shown_texts

CONCEPTS = "scripts/checks/concepts.tsv"
FILES = ("frontend/messages/he.json", "frontend/messages/en.json")
# A phrase in more places than this is ordinary language, not one wording.
COMMON = 12
# The same for a thing of concepts.tsv, all its names together.
FAMILIAR = 45
SHOWN = 15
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


def rows(text):
    """{id: (chosen, pattern of the chosen, pattern of the other names)}"""
    lines = [line.split("\t") for line in text.splitlines() if line and not line.startswith("#")]
    return {r[0]: (r[1], re.compile(r[2]), re.compile(r[3])) for r in lines}


def said_otherwise(before, after, concepts, old_concepts=None):
    """{id: [paths]} for a thing that an edited text renamed or stopped saying, or whose row changed."""
    old_concepts = concepts if old_concepts is None else old_concepts
    out = {}
    for name, (chosen, own, others) in concepts.items():
        old = old_concepts.get(name)
        moved = bool(old) and (old[0], old[1].pattern) != (chosen, own.pattern)
        settled = not moved  # every edited text ended with the chosen name
        edited = set()
        for path in before.keys() & after.keys():
            a, b = before[path], after[path]
            if a == b:
                continue
            had = {m.group(0) for p in (own, others) for m in p.finditer(a)}
            has = {m.group(0) for p in (own, others) for m in p.finditer(b)}
            # A name that stands beside another one, or grew a letter, was not replaced.
            if not had or had <= has or own.search(a) and own.search(b):
                continue
            if difflib.SequenceMatcher(None, words(a), words(b), autojunk=False).ratio() < 0.4:
                continue
            edited.add(path)
            settled = settled and bool(own.search(b))
        if not edited and not moved:
            continue
        # Once a text took the chosen name, only the other names are left to fix.
        places = [p for p, t in after.items() if p not in edited
                  and (others.search(own.sub("", t)) if settled or moved else own.search(t) or others.search(t))]
        # «בית עסק» leaves a sentence every day; only a changed row says it was renamed.
        if places and (moved or len(places) <= FAMILIAR):
            out[name] = sorted(places)
    return out


def show(commit, path):
    if commit is None:
        with open(path, encoding="utf-8") as f:
            return f.read()
    return subprocess.run(["git", "show", f"{commit}:{path}"], capture_output=True, check=True).stdout.decode("utf-8")


def read(commit, path):
    return flat(json.loads(show(commit, path)))


def server_texts():
    """{"file (n)": text} of the working tree, beside the keys of he.json."""
    return {f"{where} ({n})": text for n, (where, text) in enumerate(shown_texts.server())}


def main(args):
    base, head = args[0], args[1] if len(args) > 1 else None
    concepts = rows(show(head, CONCEPTS))
    try:
        old_concepts = rows(show(base, CONCEPTS))
    except subprocess.CalledProcessError:  # the list is newer than the base
        old_concepts = concepts
    for path in FILES:
        try:
            before, after = read(base, path), read(head, path)
        except (subprocess.CalledProcessError, ValueError, OSError):
            print(f"cannot read {path} at {base}", file=sys.stderr)
            return 2
        if path == shown_texts.HE:
            after |= server_texts()
        for phrase, places in sorted(left(before, after).items()):
            for place in places[:SHOWN]:
                print(f"{path}: «{phrase}» still in {place}: {after[place][:90]}")
        for name, places in said_otherwise(before, after, concepts, old_concepts).items():
            print(f"{path}: {name}, «{concepts[name][0]}» in concepts.tsv: {len(places)} more texts say it")
            for place in places[:SHOWN]:
                print(f"{path}: {name} in {place}: {after[place][:90]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
