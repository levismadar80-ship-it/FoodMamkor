"""MEH-4234 — docs/env-registry.toml: one entry per environment variable.

docs/ENVIRONMENT.md (MEH-3598) says WHICH variables the code reads; this
registry says what each one is for, which service owns it, whether it is a
secret and where it is set. The test holds the two together:

  * every variable that runtime code reads — backend `Settings` and direct
    reads, the site's `process.env`, ops scripts (the backup cron), and
    `secrets.*` / `vars.*` in workflows — has an entry, and its status is
    `active`;
  * every `active` entry is read by something (otherwise it is `dead`);
  * a `dead` or `planned` entry is read by nothing;
  * `NEXT_PUBLIC_*` is never a secret: Next.js inlines it into the browser
    bundle (https://nextjs.org/docs/app/guides/environment-variables);
  * no runtime file reads a variable whose name is only known at run time.

Why: on 03/12 the images work nearly overwrote `R2_ACCESS_KEY_ID`, the DB
backup's key, because the scanner behind ENVIRONMENT.md did not see
scripts/backup_production_db.py and nothing said what the key was for.

Source-text by nature (it documents the code, testing.md MEH-3531). The
registry holds names only; `set_in` is a dated snapshot, not live state.
"""

from __future__ import annotations

import re
import tomllib
from pathlib import Path

from tests.test_meh3598_env_map import (
    backend_reads,
    frontend_reads,
    ops_reads,
    settings_rows,
    workflow_reads,
)

REPO = Path(__file__).resolve().parents[1]
REGISTRY = REPO / "docs" / "env-registry.toml"

OWNERS = {"api", "worker", "backup-cron", "site", "ci", "ops", "platform"}
STATUSES = {"active", "dead", "planned"}
_SET_IN = re.compile(
    r"^(railway:(api|worker|backup-cron):(production|staging)"
    r"|vercel:(all|production|preview|production\+preview|preview-staging)"
    r"|github:(secret|variable))$"
)
_KEYS = {"owner", "integration", "secret", "status", "set_in", "purpose"}


def _add(reads: dict[str, set[str]], found: dict[str, list[str]], prefix: str) -> None:
    for name, files in found.items():
        reads.setdefault(name, set()).update(prefix + f for f in files)


def runtime_reads() -> tuple[dict[str, list[str]], list[str]]:
    """({NAME: [where it is read]}, [files with a runtime-named read])."""
    reads: dict[str, set[str]] = {}
    _add(reads, {n: ["config.py"] for n, *_ in settings_rows()}, "backend/app/")
    literal, dynamic = backend_reads()
    _add(reads, literal, "backend/app/")
    site, _tooling = frontend_reads()
    _add(reads, site, "frontend/")
    ops, ops_dynamic = ops_reads()
    _add(reads, ops, "")
    workflows = {ref.split(".", 1)[1]: files for ref, files in workflow_reads().items()}
    _add(reads, workflows, ".github/workflows/")
    dyn = [f"backend/app/{f}" for f in dynamic] + list(ops_dynamic)
    return {k: sorted(v) for k, v in sorted(reads.items())}, dyn


def _shape_problems(name: str, e: dict) -> list[str]:
    """What is wrong with one entry on its own, before comparing with code."""
    if set(e) != _KEYS:
        return [f"{name}: keys must be exactly {sorted(_KEYS)}"]
    out = [
        f"{name}: set_in {p!r} is not a known place"
        for p in e["set_in"]
        if not _SET_IN.match(p)
    ]
    if e["owner"] not in OWNERS:
        out.append(f"{name}: owner {e['owner']!r} not in {sorted(OWNERS)}")
    if e["status"] not in STATUSES:
        out.append(f"{name}: status {e['status']!r} not in {sorted(STATUSES)}")
    if not isinstance(e["secret"], bool):
        out.append(f"{name}: secret must be true or false")
    if not str(e["purpose"]).strip():
        out.append(f"{name}: empty purpose")
    if name.startswith("NEXT_PUBLIC_") and e["secret"] is True:
        out.append(f"{name}: NEXT_PUBLIC_ ships to the browser, it cannot be secret")
    return out


def _status_problem(name: str, e: dict, reads: dict[str, list[str]]) -> list[str]:
    if e.get("status") == "active" and name not in reads:
        return [
            f"{name}: status active but no code reads it — mark it dead "
            "(and plan its removal from the platforms) or remove the entry"
        ]
    if e.get("status") != "active" and name in reads:
        where = ", ".join(reads[name][:3])
        return [
            f"{name}: status {e.get('status')} but read by {where} — set it to active"
        ]
    return []


def problems(
    registry: dict, reads: dict[str, list[str]], dynamic: list[str]
) -> list[str]:
    """Every way the registry and the code disagree, one line each."""
    entries: dict[str, dict] = registry.get("vars", {})
    out: list[str] = []
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(registry.get("snapshot", ""))):
        out.append("snapshot: missing or not YYYY-MM-DD")
    for name, e in sorted(entries.items()):
        out += _shape_problems(name, e) + _status_problem(name, e, reads)
    out += [
        f"{name}: read by {', '.join(where[:3])} but not in "
        "docs/env-registry.toml — add an entry (owner, purpose, secret, "
        "set_in) and list the variable for Sapir (regression rule 8)"
        for name, where in reads.items()
        if name not in entries
    ]
    out += [
        f"{f}: reads a variable whose name is only known at run time — "
        "keep the name in a constant named *ENV* so the scanner sees it"
        for f in dynamic
    ]
    return out


def _load() -> dict:
    return tomllib.loads(REGISTRY.read_text(encoding="utf-8"))


# --- tests -------------------------------------------------------------------


def _entry(**over) -> dict:
    e = {
        "owner": "api",
        "integration": "x",
        "secret": False,
        "status": "active",
        "set_in": ["railway:api:production"],
        "purpose": "p",
    }
    e.update(over)
    return e


def test_the_check_goes_red_for_each_kind_of_drift() -> None:
    """Shown failing first (testing.md MEH-1619): each case below is one way
    the registry and the code can disagree, and each must be reported."""
    reads = {
        "READ_AND_LISTED": ["a.py"],
        "READ_NOT_LISTED": ["b.py"],
        "READ_BUT_DEAD": ["c.py"],
    }
    reg = {
        "snapshot": "2026-12-03",
        "vars": {
            "READ_AND_LISTED": _entry(),
            "READ_BUT_DEAD": _entry(status="dead"),
            "LISTED_NOT_READ": _entry(),
            "PLANNED_NOT_READ": _entry(status="planned"),
            "NEXT_PUBLIC_LEAK": _entry(owner="site", secret=True, status="dead"),
            "BAD_PLACE": _entry(status="dead", set_in=["heroku:prod"]),
        },
    }
    got = problems(reg, reads, ["backend/app/x.py"])
    joined = "\n".join(got)
    assert "READ_NOT_LISTED: read by b.py but not in" in joined
    assert "LISTED_NOT_READ: status active but no code reads it" in joined
    assert "READ_BUT_DEAD: status dead but read by c.py" in joined
    assert "NEXT_PUBLIC_LEAK: NEXT_PUBLIC_ ships to the browser" in joined
    assert "BAD_PLACE: set_in 'heroku:prod'" in joined
    assert "backend/app/x.py: reads a variable whose name" in joined
    assert not any(line.startswith("READ_AND_LISTED") for line in got)
    assert not any(line.startswith("PLANNED_NOT_READ") for line in got)
    assert len(got) == 6


def test_runtime_reads_are_anchored_on_the_real_tree() -> None:
    reads, _ = runtime_reads()
    # The variable this card exists for, and the paths that hid it.
    assert "scripts/backup_production_db.py" in reads["R2_ACCESS_KEY_ID"]
    assert "backend/app/database.py" in reads["DB_POOL_SIZE"]
    assert any(w.startswith(".github/workflows/") for w in reads["VERCEL_TOKEN"])
    assert "frontend/next.config.js" in reads["BACKEND_URL"]
    # Test-runner knobs are tooling, not environment config.
    assert "UPDATE_ENV_MAP" not in reads
    assert "PW_WEBKIT" not in reads


def test_registry_matches_the_code() -> None:
    reads, dynamic = runtime_reads()
    found = problems(_load(), reads, dynamic)
    assert not found, "docs/env-registry.toml is out of step:\n  " + "\n  ".join(found)


_VALUE_PATTERNS = {
    "resend": r"re_[A-Za-z0-9]{20,}",
    "anthropic": r"sk-ant-[A-Za-z0-9_-]{10,}",
    "google": r"AIza[0-9A-Za-z_-]{30,}",
    "meta": r"EAA[A-Za-z0-9]{30,}",
    "db-url-with-password": r"postgres(ql)?://\S+@",
    "webhook": r"whsec_[A-Za-z0-9]{10,}",
    "r2-or-hex-key": r"\b[0-9a-f]{32,}\b",
    "jwt": r"eyJ[\w-]{10,}\.",
}


def _values_in(text: str) -> list[str]:
    return [k for k, p in _VALUE_PATTERNS.items() if re.search(p, text)]


def test_value_patterns_catch_each_kind_of_value() -> None:
    """Control first: every pattern is shown red on a synthetic value, so a
    green on the registry means «no value», not «a dead pattern»."""
    samples = {
        "resend": "re_" + "a" * 24,
        "anthropic": "sk-ant-" + "b" * 12,
        "google": "AIza" + "c" * 33,
        "meta": "EAA" + "D" * 32,
        "db-url-with-password": "postgresql://u:p@host/db",
        "webhook": "whsec_" + "e" * 12,
        "r2-or-hex-key": "0123456789abcdef" * 2,
        "jwt": "eyJhbGciOiJIUzI1NiJ9.e30.x",
    }
    assert set(samples) == set(_VALUE_PATTERNS)
    for kind, sample in samples.items():
        assert kind in _values_in(f'purpose = "{sample}"'), kind


def test_registry_never_holds_a_value() -> None:
    """Names only. Anything that looks like a credential, in any field, fails."""
    assert _values_in(REGISTRY.read_text(encoding="utf-8")) == []
