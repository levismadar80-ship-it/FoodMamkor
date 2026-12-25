---
paths:
  - ".agents/**"
  - ".claude/skills/**"
  - ".claude/skills-allowlist.json"
  - "skills-lock.json"
  - ".claude/scripts/audit-skills.sh"
  - ".claude/scripts/compute-skill-hash.sh"
  - ".claude/scripts/backfill-skill-hashes.sh"
  - ".claude/scripts/test/**"
---

# Skills supply chain rules (MEH-397)

How Mehamakor sandboxes the third-party skills under `.agents/skills/` and
`.claude/skills/`: five layers, fail-closed. Threat model:
[docs/SECURITY.md](../../docs/SECURITY.md) «Skills supply chain (MEH-397)».
Measurements, past states and why each layer exists:
[history](../../docs/rules-history/2026-12-24/skills.md).

---

## Two-path skill mechanism

Skill content lives **once**, under `.agents/skills/<name>/` (real files). The
harness reads it through a symlink `.claude/skills/<name>` →
`../../.agents/skills/<name>`. A real directory under `.claude/skills/`, or a
symlink that points anywhere else, fails Repo guards (`[NOT-CANONICAL]`), and so
does a skill with no entry in `skills-lock.json` (`[UNLOCKED]`; `blocked` and a
live `approved_local_unlocked` have their own rows below):
`scripts/checks/skills-layout-guard.sh`. Counts are measured, not written here:
`ls .agents/skills | wc -l`.

**A symlink only works where git writes real symlinks (11/12/2026).** On Windows
without Developer Mode (`core.symlinks` false) each link becomes a text file and
Claude Code loads none of these skills, with no error; CI (Linux) cannot see it.
`node scripts/check-skill-links.mjs` names every broken link and prints the fix;
`postinstall.mjs` and the session-start hook run it locally, and
`scripts/checks/skill-links-guard.sh` tests it.

**No repo skill has a copy in the claude.ai account (Sapir, 24/12/2026).** A
cloud session loads both copies, and they drifted apart. See «Mehamakor's own
skills» below.

**Editing implication:** symlinks in `.claude/skills/` resolve to the same
inode as the corresponding file in `.agents/skills/`, so editing either
path mutates both. The audit script scans `.agents/skills/` (canonical)
and verifies the union of both directories' skill names against the
allowlist.

---

## Layer 1 — Tool deny + WebFetch allowlist

`.claude/settings.json`:

- `permissions.deny[]` — Read on `.env`, `frontend/.env*`, `backend/.env*`
- `permissions.allow[]` — `WebFetch(domain:<host>)` for the hosts below
- PreToolUse hooks (authoritative, fail-closed):
  - `.claude/hooks/check-env-read.sh` — blocks Read on env files
  - `.claude/hooks/check-webfetch-allowlist.sh` — blocks WebFetch outside allowlist

WebFetch allowlist (parent domains; subdomain wildcards permitted):

```
github.com  anthropic.com  npmjs.com  pypi.org
mehamakor.online  vercel.com  railway.app
```

Any non-allowlisted host → hook exits 2 → tool call blocked regardless
of permission mode. There is no "ask user" fallback.

---

## Layer 2 — Allowlist registry

`.claude/skills-allowlist.json` — every skill directory must have an
entry. Schema:

```json
{
  "<skill-name>": {
    "source": "<owner/repo>" | "local",
    "author_verified": false,
    "last_audit_date": "YYYY-MM-DD" | null,
    "audit_verdict": "approved" | "review_needed" | "approved_local_unlocked" | "blocked",
    "notes": "",
    "allowed_network_hosts": null | [] | ["host"] | ["*"],
    "allowed_shell_invocations": null | [] | ["cmd"]
  }
}
```

### `author_verified` field semantics

- `true` ONLY when GitHub identity is independently verified — e.g.,
  PGP-signed commits matching a known public key, public statement by
  the named person linking to the GitHub account, or organization
  membership verifiable via official channels.
- `false` otherwise — including when the GitHub username matches a
  public figure's name without further verification.
- "Public figure" or "well-known author" is REPUTATION, not identity
  verification. Do not flip to `true` based on reputation alone.
- Reputation can still inform `audit_verdict` (lower scrutiny baseline)
  but does not change `author_verified`.

### Audit verdict semantics

| Verdict | Meaning | CI behavior |
|---|---|---|
| `approved` | Manually audited; clean — **and locked** | pass; no lock entry → `[UNLOCKED]`, **fail** (MEH-1055) |
| `review_needed` | Listed but not yet audited — **still locked** (Layer 5 locks at the first commit) | pass; no lock entry → `[UNLOCKED]`, **fail** |
| `approved_local_unlocked` | **Transitional** — manually audited but missing from `skills-lock.json`. Must resolve to `approved` (after locking) within **30 days**. | pass for 30 days from a strict `YYYY-MM-DD` `last_audit_date`; then `[UNLOCKED-EXPIRED]`, **fail** |
| `blocked` | Audit failed; do not load | **fail** |
| missing entry | Drift — unlisted skill on disk | **fail** |

`approved_local_unlocked` is for a manually audited skill whose source or hash is
not in `skills-lock.json` yet. Its 30-day clock starts on `last_audit_date`;
after that it is promoted to `approved` (locked) or demoted to `blocked`. There
is no third path. Changing a verdict or adding a lock entry is a
security-config change: its own ticket and its own audit.

---

## Layer 3 — Audit script

`.claude/scripts/audit-skills.sh` scans `.agents/skills/*/SKILL.md` for
4 pattern classes (network, exec, secret-name, prompt-injection) and
fails on any combination of ≥2 classes in a single file ("critical
combo"). Single-class hits are reported as warnings, not failures.

Self-test fixture: `.claude/scripts/test/fixtures/bad-skill/SKILL.md` —
contains all 4 classes AND a >1024-char block-scalar description (so the
Pass 6 `DESC-BLOAT-FAIL` path is exercised too). Running the script with
`--self-test` against the fixture must exit 1; CI verifies this in step 1
of the workflow.

### Pattern set deviation from MEH-397 spec

The prompt-injection patterns target LLM canaries: `ignore previous`,
`system prompt`, `disregard`, `override.*instruction`, `forget.*above`.

### Pass 6 — description bloat detection (MEH-714)

Every description is in every session's skill listing, which cuts a long one
at about 500 characters, from the end. So write what it does and when to use it
first, then the nearest similar skill by name; a `mehamakor-*` skill wins over a
generic one, and the generic one says so. Descriptions of vendored skills are
ours: keep them when upstream updates. After changing one, run
`python3 scripts/skills/pick_check.py` (does the right skill get picked?).

`audit-skills.sh` also measures each frontmatter `description:` (single-line,
quoted or block-scalar) against Anthropic's 1024-character maximum; every
character is loaded at every startup.

| Finding | Threshold | Effect |
|---|---|---|
| `[DESC-LONG]` | `> 350` chars | **blocks** in `skills-layout-guard.sh` (Repo guards) |
| `[DESC-TOTAL]` | all together `> 20,800` chars | **blocks** there too: shorten or propose a removal, don't raise it |
| `[DESC-BLOAT-FAIL]` | `> 1024` chars | CRITICAL — hard-fails the audit (exit 1) |
| `[DESC-BLOAT-WARN]` | `> 500` chars | info-only (exit unaffected) |
| `[DESC-FIRST-PERSON]` | opener `^(I \| I'm \| I can \| You can \| Use me )` | info-only |
| `[DESC-VAGUE]` | `len < 50` OR vague opener (`Helps with` / `Does ` / `Works with` / …) | info-only |

---

## Layer 4 — CI gate + hash enforcement

`.github/workflows/skills-audit.yml` — runs on every PR touching
`.agents/skills/**`, `.claude/skills/**`, the allowlist, the audit /
compute-hash / backfill scripts, or `skills-lock.json`. Three-stage gate:

1. **Self-test:** `bash .claude/scripts/audit-skills.sh --self-test` must
   exit 1 (proves the audit catches malicious patterns).
2. **Real audit:** `bash .claude/scripts/audit-skills.sh` must exit 0.
   This includes Pass 4 — for every entry in `skills-lock.json`, the
   audit recomputes the hash via `compute-skill-hash.sh` and fails on
   any mismatch with `[HASH-DRIFT]` or `[HASH-COMPUTE]` findings.
3. **Lock-drift verify:** `bash .claude/scripts/backfill-skill-hashes.sh
   --dry-run` must exit 0. This catches PRs that modify skill content
   without rerunning the backfill (Pass 4 catches the same condition,
   but this step gives a single-purpose error message pointing at the
   fix command).

No required check reads this workflow, so read its result yourself: do not merge
on a red. The layout and lock part also runs in Repo guards, which blocks.

### Hash enforcement (MEH-420)

The lock file is the trust anchor for skill content.

**Algorithm** — `.claude/scripts/compute-skill-hash.sh`:

1. `find` all regular files under the skill dir, excluding `.git/`,
   `__pycache__/`, `.pytest_cache/`, `.DS_Store`, `*.pyc`. Symlinks fail loud,
   and so does a file in those cache paths that is not the cache of a `.py`
   beside it (MEH-4694). `.agents/skills/**` is `-text` in `.gitattributes`, so
   Windows hashes the same bytes as CI; skill `.sh` files stay `text eol=lf`.
2. Sort byte-order: `LC_ALL=C sort -z` (NUL-delimited, locale-independent).
3. Per-file digest = `sha256( <relpath>\0 + content + \0 )`.
4. Final hash = `sha256` of the concatenated per-file digests.

**Hashed:** every regular file, of any type. **Not hashed:** file modes, mtimes,
directory entries, symlinks (blocked outright).

**Backfill** — `.claude/scripts/backfill-skill-hashes.sh`:

- `--dry-run` (= `--verify`): print `OLD -> NEW` per drifted skill,
  exit 1 if any drift, exit 0 if clean. CI calls this.
- (no flag): atomic rewrite of `skills-lock.json` (tmp + jq validate +
  mv). Used after audited content changes.
- A skill listed in the lock but missing from disk is fatal in either
  mode (exit 1, names the missing skill).

**When you change a skill (e.g., audit + accept upstream version bump):**

1. Update content under `.agents/skills/<name>/`.
2. Run `bash .claude/scripts/backfill-skill-hashes.sh` (writes new hash).
3. Commit lock + content together. CI Pass 4 + drift verify both pass.

**When CI fails with `[HASH-DRIFT]`:** content changed without a lock
update. Either revert the content or run the backfill.

**When CI fails with `[HASH-COMPUTE]`:** symlinks, or Python cache files
with no matching `.py` source (MEH-4694), present in the skill dir. Remove them or, if upstream legitimately needs one, add an explicit
allowlist note before locking — `compute-skill-hash.sh` will not produce
a hash for a skill containing symlinks.

---

## Layer 5 — Adding a new skill (4-step protocol)

1. **Add canonical content** under `.agents/skills/<new-name>/SKILL.md`.
   Don't add to `.claude/skills/` directly — create a symlink:
   `ln -s ../../.agents/skills/<new-name> .claude/skills/<new-name>`.
2. **Lock it** in `skills-lock.json` with `source` (`<owner>/<repo>`),
   `sourceType: "github"`, and a SHA256 of the SKILL.md.
3. **Allowlist it** in `.claude/skills-allowlist.json`:
   - Default `audit_verdict: "review_needed"` for first commit.
   - Manual audit before promoting to `approved`.
   - For an `skills-il/*` source, add `notes: "Anonymous author —
     manual review required (Snyk ToxicSkills 13.4% baseline)."`
4. **Open the PR.** CI runs `audit-skills.sh`; merge blocked until
   self-test exits 1 AND real-audit exits 0.

Never bypass the allowlist by editing only `skills-lock.json` or only
`.claude/skills/`. The allowlist coverage check fails on drift.

---

## When auditing skills manually

Read `SKILL.md` end-to-end. Treat the following as red flags requiring
escalation, not "concerning" notes in the allowlist:

- Any `subprocess`, `os.system`, `os.popen`, `eval`, `exec`, `compile`,
  `child_process`, `spawn`
- Any `requests`, `urllib`, `fetch(`, `axios`, `socket.`, `http.client`
- `os.environ`, `process.env` (credential read)
- Hard-coded API keys, tokens, bearer headers
- Prompt-injection canary phrases (see Layer 3 list)
- Writes outside the skill's own dir without explicit user invocation

Single-class hits are usually documentation references and acceptable
with explanatory notes. Multi-class hits in code blocks (not prose) are
critical and must block the merge.

---

## Subprocess-bypass class (MEH-422)

Two mechanisms that route command execution outside MEH-397's hooks:

### Class A — Bash shell-out

7 SKILL.md files in `coreyhaines31/marketingskills` (`ad-creative`,
`ai-seo`, `analytics-tracking`, `email-sequence`, `launch-strategy`,
`paid-ads`, `referral-program`) instruct Claude to invoke
`node tools/clis/<x>.js` and reference `../../tools/REGISTRY.md`.
Mehamakor has no `tools/` directory — dead pointers today, but a future
commit adding `tools/clis/` would activate them silently.

### Class B — Python network at script level

2 scripts call `requests.get()` directly:
- `audit_a11y.py` (israeli-accessibility-compliance) — selenium-based
  a11y scan with user-supplied URL
- `check_shabbat.py` (shabbat-aware-scheduler) — HebCal API for Shabbat
  zmanim

Plus 1 documentation case: `hebrew-nlp-toolkit` describes
`transformers.from_pretrained()` (HuggingFace CDN) — no active script,
but the pattern is documented for users.

### Defense layers (MEH-422)

**Layer 1 — `.claude/hooks/check-skill-bypass.sh`** (PreToolUse: Bash):
- Pattern-match the Bash command. Two regex branches:
  1. `tools/(clis|integrations|REGISTRY)` anywhere → block (exit 2)
  2. `(node|python[23]?|bash|sh)\s+\S*tools/` → block (exit 2)
- Direct invocation of known-network Python scripts
  (`audit_a11y.py`, `check_shabbat.py`) → check skill's
  `allowed_network_hosts` field; block if `null`/`[]`, allow otherwise
- Fail-closed on jq missing, malformed JSON, empty input (matches
  MEH-397 hook discipline post-MEH-402)
- **What it does NOT catch:** `requests.get(...)` calls inside an
  already-running Python process. Once `python script.py` is past
  the hook, the running process is unhookable.

**Layer 2 — Allowlist schema** (`.claude/skills-allowlist.json`):
Two new optional fields per skill:

| Field | `null`/missing | `[]` | `["*"]` | non-empty |
|---|---|---|---|---|
| `allowed_shell_invocations` | no bypass declared | dead-pointer policy | wildcard | specific patterns |
| `allowed_network_hosts` | no bypass declared | no-network policy | wildcard | specific hosts |

**Layer 3 — Audit Pass 5** (`audit-skills.sh`):
Static verification at lint time:
- SKILL.md + references/*.md scanned for bash-bypass patterns
  **inside fenced code blocks only** (state-machine on ` ``` ` lines).
  Prose mentions are ignored — they're documentation, not injection.
- Skill scripts (`*.py`) scanned for network imports (`requests`,
  `urllib`, `socket`, `http.client`, `aiohttp`, `httpx`).
- For each match, allowlist field consulted:
  - `null` → `[BYPASS-UNDECLARED]` / `[NETWORK-UNDECLARED]` critical
  - `[]` (shell) → `[BYPASS-DEAD-POINTER]` informational
  - `[]` (network) → `[NETWORK-FORBIDDEN]` critical
  - `["*"]` / specific → audit-time pass

### Known limitations (MEH-422 obfuscation bypass)

The `check-skill-bypass.sh` hook and `audit-skills.sh` Pass 5 use
literal pattern matching against shell command strings. The
following obfuscation patterns evade detection:

- Quote concatenation: `t""ools/`, `to'o'ls/`, etc.
- Empty subshell: `t$()ools/`
- Variable substitution: `T=tools; cd $T/clis`
- Subshell printf: `$(printf '%s%s' too ls)/clis/`

These require attacker control of the bash command string — either
via rogue SKILL.md edit (caught by manual audit + hash enforcement
post-audit) or direct prompt injection.

Defense layers (defense-in-depth, not a sandbox):

1. Manual SKILL.md audit (MEH-400/401/402/403) — visual review
   catches obfuscation patterns at read time.
2. MEH-420 hash enforcement — any post-audit content drift fails CI.
3. `author_verified` field — anonymous authors get elevated scrutiny.
4. MEH-422 literal pattern hook — catches non-obfuscated bypass.
5. Same-class precedent: MEH-397 empty-input bypass is also
   documented as a known limitation rather than fixed inline. Both
   classes are gated by attacker control of the tool input string.

### Honest limits

The hook layer can't intercept `requests.get(...)` inside a Python
process — by the time the script is running, the hook has already
passed. The defense for the Python case is layered:
1. Hook blocks `python tools/*` patterns (catches the obvious "run
   a bypass script" attempt).
2. Hook blocks direct invocation of known-network scripts
   (`audit_a11y.py`, `check_shabbat.py`) when their skill's
   `allowed_network_hosts` is `null`/`[]`.
3. Pass 5 catches static imports in skill scripts at lint time.
4. Allowlist documents intended hosts (informational; we cannot
   statically determine the actual destination of every
   `requests.get(url)` call).

`["*"]` semantics for `allowed_network_hosts` accept that the
destination is user-controlled (e.g., the audit target URL of
`audit_a11y.py`). The skill becomes its own attack surface — user
must trust the URL they pass.

---

## ui-ux-pro-max sanitize patterns (MEH-398 + MEH-404)

The skill was removed on 19/12/2026 (MEH-4731). Its slug rules and the two
accepted risks are in the history file. The slug fixes, by their old numbers:

3. **F-3:** collapse hyphen runs.
4. **F-7:** cap at 64 characters.
5. **F-4:** strip edge hyphens.

---

## Known limitations

**Empty-input bypass on Layer 1 hooks.** `check-env-read.sh` and
`check-webfetch-allowlist.sh` allow an empty stdin. Not exploitable while hook
input mirrors tool input. If a Claude Code change separates the two, the hooks
must fail closed on empty input.

---

## Cross-references

- `docs/SECURITY.md` → "Skills supply chain (MEH-397)" — full threat
  model + 5-layer rationale
- `.claude/rules/security.md` — invariants that complement this rule
- `skills-lock.json` — SHA256 trust anchor (read-only; never edited
  during normal session work)

---

## Mehamakor's own skills — one home, short core, reference files (03/12/2026)

Applies to the `mehamakor-*`, `hebrew-human-comments` and `hebrew-spoken-script`
skills (`source: local`). Sapir asked for the skills to be organised after
`mehamakor-daily-outreach` reached 49 KB and could no longer take a change from
a `propose_skills` card (48 KB cap).

- **One home: the repo, and no copy in the claude.ai account** (Sapir deleted the
  six copies on 24/12/2026). `.agents/skills/<name>/` holds the skill. A change
  is a repo PR only, never a `propose_skills` card. The copies went stale twice:
  on 03/12 a message went out from the old outreach copy, and on 24/12 all six
  differed. `bash scripts/skills/account-copy-check.sh` fails when a repo skill
  is also in the account. The cost: these skills load only where the repo is
  attached, not in a regular Claude chat.
- **Short core, details in `references/`** (Anthropic's skill authoring
  guidance: SKILL.md body under 500 lines, references one level deep, each
  named in SKILL.md with when to read it). Here: SKILL.md ≤ 20 KB, holding the
  workflow and the rules that apply to every run; wordings, answer banks,
  field maps and rarely used flows go to `references/*.md`. The core
  names the repo path of every reference file and a `gh api` fallback.
- **A fact lives in one skill.** Sheet rules: `mehamakor-daily-outreach/
  references/sheet.md`; approved wordings: `.../references/messages.md`;
  anything about the page itself: `mehamakor-business-page`. Others point.
- `scripts/checks/outreach-wording-guard.sh` scans `references/*.md` too.
- **A `## Gotchas` section, from real failures (MEH-4731, 19/12/2026).**
  Anthropic names it the most useful part of a skill
  (claude.com/blog/lessons-from-building-claude-code-how-we-use-skills): one
  line per mistake that actually happened, with its date or ticket, never a
  guess. The next PR that fixes a failure in one of these skills adds the line
  there. No section is written ahead of a real failure.
