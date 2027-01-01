#!/usr/bin/env python3
"""
Module:   button_destinations
Purpose:  Two buttons that lead to the same page say the same words. Lists every
          link that looks like a button, grouped by where it leads, and fails
          when one destination has more labels than button-destinations.tsv
          gives a reason for.
Touches:  nothing.
Does NOT: see a label or an address built in code, a text link, a button that
          only runs a function, or the admin screens. Two words for one action
          are action_words.py.
Related:  frontend/eslint-rules/design-system.mjs (how a button looks).
History:  MEH-4821 (creation; Sapir 1/1/2027: «איך אף בדיקה לא תפסה את זה»).
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

CHECKS = Path(__file__).resolve().parents[1]
FRONTEND = CHECKS.parents[1] / "frontend"
REASONS = CHECKS / "button-destinations.tsv"

NAMESPACE = re.compile(r'(\w+)\s*=\s*(?:await )?(?:useTranslations|getTranslations)\(\s*(?:"([^"]*)"|\{[^}]*?namespace:\s*"([^"]*)"[^}]*\})?\s*\)')
HREF = r'(?:"(/[^"]*)"|\{\s*["`](/[^"`]*)["`]\s*\})'
TAG = re.compile(r"<(Link|a|Button|LinkButton)\b([^<]*?)(?<!=)>(.*?)</\1>", re.S)
BUTTON = re.compile(r"buttonLook|<Button|<LinkButton")
CALL = re.compile(r'\b(\w+)\(\s*"([\w.]+)"')
# A button described as props or as an object: ctaHref + ctaLabel, exit={{ href, label }}.
# A list of { href, label } is navigation (the footer, breadcrumbs), not buttons.
PROPS = re.compile(r'ctaHref=' + HREF + r'[^<]*?ctaLabel=\{([^}]*)\}|ctaLabel=\{([^}]*)\}[^<]*?ctaHref=' + HREF, re.S)
OBJECT = re.compile(r'(?:=\{|\b(?:action|cta|primary|secondary|exit):)\s*\{[^{}]*?\bhref:\s*["`](/[^"`]*)["`][^{}]*?\}', re.S)
LABEL = re.compile(r"\blabel:\s*([^,}]*)")


def message(messages: dict, key: str) -> str | None:
    node: object = messages
    for part in key.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node if isinstance(node, str) else None


def labels(code: str, spaces: dict[str, str], messages: dict) -> list[str]:
    found = []
    for name, key in CALL.findall(code):
        if name in spaces:
            text = message(messages, f"{spaces[name]}.{key}" if spaces[name] else key)
            if text:
                found.append(text)
    return found


def buttons(source: str, messages: dict) -> list[tuple[str, str]]:
    """(destination, label) of every button-looking link in one file."""
    spaces = {m[1]: m[2] or m[3] or "" for m in NAMESPACE.finditer(source)}
    pairs: list[tuple[str, str]] = []

    def add(href: str, code: str) -> None:
        page = re.split(r"[?]", href)[0].rstrip("/") or "/"
        if "${" not in page:
            pairs.extend((page, text) for text in labels(code, spaces, messages))

    for tag in TAG.finditer(source):
        href = re.search(r"\bhref=" + HREF, tag[2])
        if href and BUTTON.search(f"<{tag[1]} {tag[2]}"):
            add(href[1] or href[2], tag[3])
    for prop in PROPS.finditer(source):
        add(prop[1] or prop[2] or prop[5] or prop[6], prop[3] or prop[4])
    for item in OBJECT.finditer(source):
        label = LABEL.search(item[0])
        if label:
            add(item[1], label[1])
    return pairs


def self_test() -> None:
    messages = {"a": {"go": "לחנויות", "see": "גלו חנויות"}}
    use = 'const t = useTranslations("a");\n'
    cases = {
        'link': ('<Link href="/p" className={buttonLook("primary")}>{t("go")}</Link>', [("/p", "לחנויות")]),
        'Button, template address, a query': ('<Button variant="x" href={`/p?x=1`}>{t("see")}</Button>', [("/p", "גלו חנויות")]),
        'props': ('<Empty ctaLabel={t("go")} ctaHref="/p" />', [("/p", "לחנויות")]),
        'object': ('<StatusPage exit={{ href: "/p", label: t("see") }} />', [("/p", "גלו חנויות")]),
        'an arrow function in the tag': ('<Link href="/p" onClick={() => go()} className={buttonLook()}>{t("go")}</Link>', [("/p", "לחנויות")]),
        'a list of links is navigation': ('const LINKS = [\n  { href: "/p", label: t("see") },\n];', []),
        'a text link is not a button': ('<Link href="/p" className="text-link">{t("go")}</Link>', []),
        'an address with an id is one page each': ('<Button href={`/p/${id}`}>{t("go")}</Button>', []),
    }
    for name, (code, want) in cases.items():
        got = buttons(use + code, messages)
        if got != want:
            sys.exit(f"button-destinations self-test «{name}»: {got} instead of {want}")


def allowed() -> dict[tuple[str, str], str]:
    rows = [line.split("\t") for line in REASONS.read_text(encoding="utf-8").splitlines() if line and not line.startswith("#")]
    return {(page, label): reason for page, label, reason in rows}


def main() -> int:
    self_test()
    messages = json.loads((FRONTEND / "messages" / "he.json").read_text(encoding="utf-8"))
    seen: dict[str, dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))
    for folder in ("app", "components"):
        for path in sorted((FRONTEND / folder).rglob("*.js*")):
            name = path.relative_to(FRONTEND).as_posix()
            if path.is_file() and path.suffix in (".js", ".jsx") and "/admin/" not in name and "/dev/" not in name:
                for page, label in buttons(path.read_text(encoding="utf-8"), messages):
                    seen[page][label].add(name)
    total = sum(len(files) for by_label in seen.values() for files in by_label.values())
    if total < 30:
        sys.exit(f"button-destinations: found only {total} buttons, so a green here would mean nothing")
    if "--list" in sys.argv:
        for page, by_label in sorted(seen.items()):
            print(page)
            for label, files in by_label.items():
                print(f"    {label}  ({', '.join(sorted(files))})")
        return 0
    reasons, bad = allowed(), False
    for page, by_label in sorted(seen.items()):
        main_labels = [label for label in by_label if (page, label) not in reasons]
        if len(main_labels) > 1:
            bad = True
            print(f"{page} is called by {len(main_labels)} names:")
            for label in main_labels:
                print(f"    {label}  ({', '.join(sorted(by_label[label]))})")
    for page, label in reasons:
        if label not in seen.get(page, {}):
            bad = True
            print(f"button-destinations.tsv: no button says «{label}» to {page} any more, so drop the line")
    if bad:
        print("Use the same label for the same page, or give the other one a reason in scripts/checks/button-destinations.tsv.")
        return 1
    print(f"button-destinations: {total} buttons, {len(seen)} pages, one label for each")
    return 0


if __name__ == "__main__":
    sys.exit(main())
