#!/usr/bin/env bash
#
# Module:   secret-scan-guard.sh
# Purpose:  Fail when a change ADDS a line that has the exact format of a live
#           credential from a known provider (private key, cloud or API token, a database URL with a real
#           password). The repo is public: a pushed key is a leaked key.
# Touches:  nothing — reads `git diff`, prints findings as file:line with the
#           value cut to its first 6 characters.
# Does NOT: scan history or the whole tree (GitHub's own secret scanning and
#           push protection do that; Sapir switches them on in the repo's
#           settings), download a scanner (Repo guards run with no network,
#           README contract), or catch a secret with no fixed shape.
# Not the same as secrets-scan-guard.sh, and neither replaces the other: this
#           one knows the exact key formats of 16 providers; that one also
#           catches a password or token typed as a plain string.
# Related:  .claude/rules/security.md, docs/SECRETS.md, scripts/checks/README.md
# History:  20/12/2026 — the standards comparison found no secret scanner.
#
# Range: CI checks out the PR merge commit at depth 2, so HEAD^1 is the base and
# the diff is the whole PR. On a push to staging HEAD^1 is the squash parent.
# Locally: the merge-base with origin/staging.
#
# Escape hatch: `guard-ok: <reason>` on the line or ±1 (README; in a diff, the
# line or the one above). Placeholders
# (EXAMPLE, xxxx, dummy, fake, placeholder, your_…, <…>) are skipped.
#
#   bash scripts/checks/secret-scan-guard.sh              # the diff
#   bash scripts/checks/secret-scan-guard.sh --self-test  # the patterns
#   bash scripts/checks/secret-scan-guard.sh --tree       # every tracked file (audit)

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

PY='
import re, sys
PATTERNS = [
    ("private key", r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----"),
    ("AWS access key", r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    ("GitHub token", r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b"),
    ("GitHub fine-grained token", r"\bgithub_pat_[A-Za-z0-9_]{60,}"),
    ("Anthropic key", r"\bsk-ant-(?:api|admin|oat)\d{2}-[A-Za-z0-9_\-]{40,}"),
    ("OpenAI key", r"\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_\-]{40,}"),
    ("OpenAI legacy key", r"\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}\b"),
    ("Google API key", r"\bAIza[0-9A-Za-z_\-]{35}\b"),
    ("Stripe live key", r"\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b"),
    ("Slack token", r"\bxox[abprs]-[0-9A-Za-z\-]{10,}"),
    ("Slack webhook", r"hooks\.slack\.com/services/T[A-Z0-9]+/B[A-Z0-9]+/[A-Za-z0-9]{20,}"),
    ("Resend key", r"\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}\b"),
    ("Linear key", r"\blin_api_[A-Za-z0-9]{40}\b"),
    ("Sentry token", r"\bsntry[su]_[A-Za-z0-9+/=_]{40,}"),
    ("Cloudinary URL", r"cloudinary://\d{6,}:[A-Za-z0-9_\-]{20,}@"),
    ("database URL with a password",
     r"\b(?:postgres(?:ql)?|mysql|rediss?|mongodb(?:\+srv)?|amqps?)://[^:\s/@\x27\"]+:(?P<pw>[^@\s/\x27\"]{8,})@(?P<host>[^/\s:\x27\"]+)"),
]
PLACEHOLDER = re.compile(r"example|xxxx|dummy|fake|placeholder|your[_-]|changeme|<[^>]*>|\$\{|\$[A-Z_]", re.I)
LOCAL_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "db", "postgres", "redis", "host", "hostname"}
COMPILED = [(n, re.compile(p)) for n, p in PATTERNS]

def findings(text):
    out = []
    for name, rx in COMPILED:
        for m in rx.finditer(text):
            if PLACEHOLDER.search(m.group(0)):
                continue
            if "pw" in rx.groupindex:
                if m.group("host").lower() in LOCAL_HOSTS or PLACEHOLDER.search(m.group("pw")):
                    continue
            out.append((name, m.group(0)))
    return out

def self_test():
    j = "".join
    hit = {
        "private key": j(["-----BEGIN ", "RSA PRIVATE", " KEY-----"]),
        "AWS access key": j(["AKIA", "Q3EGRIYV2PLM7W5N"]),
        "GitHub token": j(["ghp_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"]),
        "Anthropic key": j(["sk-ant-", "api03-", "Zq9" * 30]),
        "OpenAI legacy key": j(["sk-", "Ab3dE6gH9jK2mN5pQ8sT", "T3Blbk", "FJ", "uV1wX4yZ7aB0cD3eF6gH"]),
        "Stripe live key": j(["sk_", "live_", "51HgT5kLmNqR8sV2wX4yZ6"]),
        "Resend key": j(["re_", "Ab12Cd34_", "Ef56Gh78Ij90Kl12Mn34"]),
        "database URL with a password": j(["postgresql://app:", "Tq8vLm2wXz9K", "@roundhouse.proxy.rlwy.net:5432/railway"]),
    }
    miss = {
        "placeholder": j(["AKIA", "IOSFODNN7EXAMPLE"]),
        "local db": "postgresql://postgres:postgres@localhost:5432/mehamakor_test",
        "env var": "postgresql://user:${DB_PASSWORD}@prod.example.net/db",
        "plain word": "the AKIA prefix marks an AWS key",
    }
    bad = 0
    for want, s in hit.items():
        got = [n for n, _ in findings(s)]
        if want not in got:
            print(f"SELF-TEST FAIL: missed {want}"); bad += 1
    for label, s in miss.items():
        if findings(s):
            print(f"SELF-TEST FAIL: flagged {label}: {findings(s)}"); bad += 1
    print(f"secret-scan-guard self-test: {len(hit)} hits, {len(miss)} clean, {bad} wrong")
    return bad

def suppressed(lines, i):
    return any("guard-ok:" in lines[k] and len(lines[k].split("guard-ok:", 1)[1].strip()) > 3
               for k in (i - 1, i, i + 1) if 0 <= k < len(lines))

mode = sys.argv[1]
if mode == "self-test":
    sys.exit(1 if self_test() else 0)
found = []
if mode == "diff":
    path, lineno, window = None, 0, []
    for raw in sys.stdin.read().splitlines():
        if raw.startswith("+++ "):
            path = raw[6:] if raw.startswith("+++ b/") else None
        elif raw.startswith("@@"):
            m = re.search(r"\+(\d+)", raw); lineno = int(m.group(1)) - 1 if m else 0
            window = []
        elif raw.startswith("+") and path:
            lineno += 1; window.append(raw[1:])
            for name, val in findings(raw[1:]):
                if not suppressed(window + [""], len(window) - 1):
                    found.append((path, lineno, name, val))
        elif raw.startswith(" "):
            lineno += 1; window.append(raw[1:])
else:
    for path in sys.argv[2:]:
        try:
            lines = open(path, encoding="utf-8", errors="ignore").read().splitlines()
        except OSError:
            continue
        for i, line in enumerate(lines):
            for name, val in findings(line):
                if not suppressed(lines, i):
                    found.append((path, i + 1, name, val))
for path, n, name, val in found:
    print(f"{path}:{n}: {name} ({val[:6]}…)")
sys.exit(1 if found else 0)
'

case "${1:-}" in
  --self-test) exec python3 -c "$PY" self-test ;;
  --tree)
    git -c core.quotePath=false ls-files -z | xargs -0 python3 -c "$PY" tree
    exit $? ;;
esac

python3 -c "$PY" self-test >/dev/null || { python3 -c "$PY" self-test; echo "secret-scan-guard FAILED — its own self-test failed, so a clean diff would mean nothing"; exit 1; }

BASE=""
if [ "$(git cat-file -p HEAD 2>/dev/null | grep -c '^parent ')" = "2" ] && [ -n "${GITHUB_BASE_REF:-}" ]; then
  BASE="$(git rev-parse --verify --quiet 'HEAD^1^{commit}' || true)"
elif [ "${GITHUB_EVENT_NAME:-}" = "push" ]; then
  BASE="$(git rev-parse --verify --quiet 'HEAD^1^{commit}' || true)"
fi
[ -z "$BASE" ] && BASE="$(git merge-base HEAD origin/staging 2>/dev/null || true)"
if [ -z "$BASE" ]; then
  echo "secret-scan-guard FAILED — no base commit to compare with (no PR merge parent, no merge-base with origin/staging); failing instead of passing."
  exit 1
fi

if git -c core.quotePath=false diff --no-color -U1 --diff-filter=AMR "$BASE" HEAD | python3 -c "$PY" diff; then
  echo "secret-scan-guard: OK — no added line looks like a credential (vs ${BASE:0:9})."
  exit 0
fi
echo "secret-scan-guard FAILED — the lines above look like live credentials. The repo is public:"
echo "  1. treat the key as leaked and rotate it at its provider now (deleting it from the PR is not enough),"
echo "  2. read it from an env var instead (docs/SECRETS.md),"
echo "  3. if it is not a secret (a fixture, a public browser key), add 'guard-ok: <reason>' on that line."
exit 1
