#!/usr/bin/env bash
# Module:   system-map-hosts-guard.sh
# Purpose:  Fail a PR whose code names an outside address (a host the server calls, the browser may load, or a Worker fetches) that docs/SYSTEM_MAP.md «Outside addresses in the code» has no row for, and a row whose address the code no longer names.
# Touches:  nothing. Reads backend/app (string constants, docstrings left out),
#           the CSP and images.remotePatterns in frontend/next.config.js, and
#           infra/cloudflare/*/*.js.
# Does NOT: see a service reached only through an SDK with no address in our
#           code (Anthropic, Resend's client, Sentry's DSN from env), an address
#           built at run time (a business's own website), links in frontend
#           components (the browser can only call what the CSP lets it, and
#           the CSP is read here), or the preview-only Vercel toolbar hosts
#           (`vercelLive*` in next.config.js). Whether the row's words are true
#           is the rule-5a reviewer's.
# Related:  .claude/rules/system-map.md (when SYSTEM_MAP changes),
#           scripts/checks/access-register-guard.sh (the same idea for names).
# History:  MEH-4821 (creation, 01/01/2027: «an outside host in the code
#           without a row fails»).
#
# Usage:    system-map-hosts-guard.sh [--self-test]
# Exit:     0 every address has a row · 1 a missing or stale row (file:line) ·
#           2 the scan found no address at all (a dead probe must not pass).
set -uo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)" || exit 1

python3 - "${1:-}" <<'PY'
import ast
import pathlib
import re
import sys
import tempfile

HOST = re.compile(r"(?:https?|wss?)://((?:\*\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)")
OURS = re.compile(r"(^|\.)mehamakor\.(co\.il|online)$")
# Hosts that stand for no one: documentation examples and test values.
NOBODY = re.compile(r"(^|\.)(example\.(com|org|net)|invalid|localhost|test)$|^evil\.")
HEADING = "## Outside addresses in the code"


def docstrings(tree: ast.AST) -> set[int]:
    out = set()
    for node in ast.walk(tree):
        body = getattr(node, "body", None)
        if isinstance(body, list) and body and isinstance(body[0], ast.Expr) \
                and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
            out.add(id(body[0].value))
    return out


def add(found: dict, host: str, where: str) -> None:
    host = host.lower().rstrip(".")
    if not OURS.search(host) and not NOBODY.search(host):
        found.setdefault(host, where)


def scan(root: pathlib.Path) -> dict[str, str]:
    """host -> the first file:line that names it."""
    found: dict[str, str] = {}
    for py in sorted((root / "backend/app").rglob("*.py")):
        tree = ast.parse(py.read_text(encoding="utf-8"))
        skip = docstrings(tree)
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in skip:
                for h in HOST.findall(node.value):
                    add(found, h, f"{py.relative_to(root)}:{node.lineno}")
    conf = root / "frontend/next.config.js"
    if conf.is_file():
        for n, line in enumerate(conf.read_text(encoding="utf-8").splitlines(), 1):
            code = line.split("//", 1)[0] if line.lstrip().startswith("//") else line
            if re.search(r"-src |hostname:", code):
                for h in HOST.findall(code) + re.findall(r'hostname:\s*"([^"]+)"', code):
                    add(found, h, f"frontend/next.config.js:{n}")
    for js in sorted((root / "infra/cloudflare").glob("*/*.js")):
        for n, line in enumerate(js.read_text(encoding="utf-8").splitlines(), 1):
            if not line.lstrip().startswith(("//", "*")):
                for h in HOST.findall(line):
                    add(found, h, f"{js.relative_to(root)}:{n}")
    return found


def rows(doc: pathlib.Path) -> dict[str, int]:
    """address -> line, from the backticked first cell of the section's table."""
    out, on = {}, False
    for n, line in enumerate(doc.read_text(encoding="utf-8").splitlines(), 1):
        if line.startswith("## "):
            on = line.startswith(HEADING)
        elif on and line.startswith("| `"):
            for h in re.findall(r"`([^`]+)`", line.split("|")[1]):
                out[h.lower()] = n
    return out


def check(root: pathlib.Path) -> tuple[int, list[str]]:
    doc = root / "docs/SYSTEM_MAP.md"
    found, listed = scan(root), rows(doc)
    if not found:
        return 2, ["system-map-hosts: the scan found no outside address in the code; the probe is dead"]
    out = [
        f"{where}: SYSTEM_MAP MISSING: `{h}` has no row in docs/SYSTEM_MAP.md «Outside addresses in the code»"
        for h, where in sorted(found.items()) if h not in listed
    ]
    out += [
        f"docs/SYSTEM_MAP.md:{n}: SYSTEM_MAP STALE: `{h}` has a row and the code no longer names it"
        for h, n in sorted(listed.items()) if h not in found
    ]
    return (1 if out else 0), out + [f"system-map-hosts: {len(found)} outside addresses in the code, {len(out)} problems"]


def self_test() -> None:
    with tempfile.TemporaryDirectory() as d:
        root = pathlib.Path(d)
        (root / "backend/app").mkdir(parents=True)
        (root / "docs").mkdir()
        (root / "frontend").mkdir()
        (root / "backend/app/a.py").write_text(
            '"""Docs only: https://in-a-docstring.org"""\n'
            'URL = "https://api.called.org/v1"\nMINE = "https://img.mehamakor.co.il/x"\nEX = "https://x.example.com"\n',
            encoding="utf-8")
        (root / "frontend/next.config.js").write_text(
            '// img-src https://in-a-comment.org\n`connect-src \'self\' https://*.csp-host.io`,\n{ hostname: "pics.cdn.org" },\n',
            encoding="utf-8")
        table = f"{HEADING}\n\n| Address | Why |\n|---|---|\n| `api.called.org` | x |\n| `*.csp-host.io` | x |\n"
        (root / "docs/SYSTEM_MAP.md").write_text(table + "| `gone.org` | x |\n\n## Next\n", encoding="utf-8")
        code, out = check(root)
        text = "\n".join(out)
        for want in ("MISSING: `pics.cdn.org`", "STALE: `gone.org`"):
            if want not in text:
                sys.exit(f"self-test FAIL: no «{want}» in:\n{text}")
        for wrong in ("in-a-docstring", "in-a-comment", "mehamakor", "example.com"):
            if wrong in text.split("system-map-hosts:")[0]:
                sys.exit(f"self-test FAIL: «{wrong}» counted:\n{text}")
        if code != 1:
            sys.exit(f"self-test FAIL: exit {code} on a planted miss")
        (root / "docs/SYSTEM_MAP.md").write_text(table + "| `pics.cdn.org` | x |\n", encoding="utf-8")
        if check(root)[0] != 0:
            sys.exit("self-test FAIL: a recorded repo went red:\n" + "\n".join(check(root)[1]))
    print("system-map-hosts-guard self-test PASS")


self_test()
if sys.argv[1] == "--self-test":
    sys.exit(0)
code, out = check(pathlib.Path("."))
print("\n".join(out))
if code == 1:
    print("Add a row (the address in backticks, who calls it or why it is only named) in docs/SYSTEM_MAP.md «Outside addresses in the code»; a stale row goes.")
sys.exit(code)
PY
