> **Status: APPLIED, 20/12/2026.** Committed by the Chrome keeper with the web editor (aef2f363); the file matches the prepared sha256 byte for byte. Sapir approved it (20/12, «מאשרת», «את הכל»).

# `agent_guardrails.py`: the send gate checks the banned-phrase list CI reads

## Why
`lint()` checked emoji, «!», three brand words, opt-outs and the /v/ link rules,
but not the phrases `outreach-wording-guard.sh` and `fee-promise-guard.sh`
refuse in the skills («בתקופת ההשקה», «לא מחייב», «אם לא מתאים», «בלי עמלות»…).
A message could carry them and pass the gate. Since this PR the phrases live in
one file, `scripts/checks/outreach-banned-phrases.txt`, which both guards read;
this patch makes the gate read it too, failing closed when it is missing.

## How it is applied
`.claude/hooks/**` is Edit-denied (security.md), so the session prepared the
change and the Chrome keeper commits it with GitHub's web editor on the PR
branch `feature/meh-4377-send-gate-banned-phrases`. The session then checks
the committed file byte for byte.

- Full file: `/mnt/project-files/ci-patches/send-gate-banned-phrases/agent_guardrails.py`
- sha256: `28db0e7b20d9407a5586a5a8d0a9e9db7ef7d94f015db85b39b6d83b771f993b`
- Marker (patch-register): `def load_banned_phrases()`

## Verified before the commit
`AGENT_GUARD_SCRIPT=<the prepared copy> pytest --noconftest tests/test_agent_guardrails.py`:
71 passed. The same tests on the current hook: 10 failed (every phrase id, and
the missing-file case), so the tests are not green by accident.

## The diff
```diff
--- a/.claude/hooks/agent_guardrails.py	2026-12-20 06:45:13.972038209 +0000
+++ .claude/hooks/agent_guardrails.py	2026-12-20 22:14:58.385149034 +0000
@@ -112,6 +112,36 @@
     ("marketplace", re.compile(r"marketplace|פלטפורמת\s+מסחר", re.IGNORECASE), None),
 ]
 
+# The phrases a message to a business never carries, from the same file the CI
+# guards read (scripts/checks/outreach-wording-guard.sh, fee-promise-guard.sh),
+# so a phrase added there is enforced here too (Sapir 20/12/2026, after a
+# message went out that no gate had checked against that list).
+# AGENT_GUARD_PHRASES points a scratch copy of this hook at the repo's file.
+_PHRASES_FILE = Path(
+    os.environ.get("AGENT_GUARD_PHRASES")
+    or Path(__file__).resolve().parents[2]
+    / "scripts"
+    / "checks"
+    / "outreach-banned-phrases.txt"
+)
+
+
+def load_banned_phrases() -> list[tuple[str, re.Pattern]] | None:
+    """(id, pattern) per line of the phrases file; None when it is missing or
+    empty, which lint() reports as a problem (fails closed, like opt-outs)."""
+    try:
+        raw = _PHRASES_FILE.read_text(encoding="utf-8")
+    except OSError:
+        return None
+    out = []
+    for line in raw.splitlines():
+        if not line.strip() or line.lstrip().startswith("#") or "\t" not in line:
+            continue
+        rule_id, pattern = line.split("\t", 1)
+        out.append((rule_id.strip(), re.compile(pattern.strip(), re.IGNORECASE)))
+    return out or None
+
+
 _DRAFT_LINK = re.compile(
     r"mehamakor\.(?:co\.il|online)/(?:[a-z]{2}/)?v/", re.IGNORECASE
 )
@@ -225,6 +255,16 @@
             if m and not (exc and exc.search(line)):
                 problems.append(f"brand word [{rule_id}]: {m.group(0)}")
                 break
+    phrases = load_banned_phrases()
+    if phrases is None:
+        problems.append(
+            f"banned-phrase list missing or empty: {_PHRASES_FILE} (fails closed)"
+        )
+    else:
+        for rule_id, rx in phrases:
+            m = rx.search(plain)
+            if m:
+                problems.append(f"banned phrase [{rule_id}]: {m.group(0)}")
     if whole_message:
         problems += _page_link_problems(plain)
     hits = opt_out_hits(plain)
```
