"""MEH-4435 — every outside party that receives personal data is named on /privacy.

Two ledgers in docs/privacy/:
- recipients.tsv: who receives personal data, and the names that must appear in
  the «privacy» texts of frontend/messages/he.json.
- code-markers.tsv: every backend setting, every env var the code reads, and
  every runtime dependency and every outside host written in code (https://...),
  mapped to a recipient id or `none`.

Why: the column ledger (test_privacy_column_ledger.py, MEH-3643) asks what kind
of data a column holds. It passed the AI connector (#5760, #5768): its columns
were filed as `technical`, and /privacy did not say an AI assistant receives
data until #6053. A recipient is not a column. A new service shows up in code as
a key or an SDK, so that is where this ledger holds it (a RoPA kept beside the
code; same shape as the column ledger).
"""
from __future__ import annotations

import json
import re
import tomllib
from pathlib import Path

from app.config import Settings

ROOT = Path(__file__).resolve().parents[1]
RECIPIENTS = ROOT / "docs/privacy/recipients.tsv"
MARKERS = ROOT / "docs/privacy/code-markers.tsv"
HE_JSON = ROOT / "frontend/messages/he.json"
NONE = "none"
# Rows still waiting for approved copy on /privacy. Only shrinks: lower it when a
# pending recipient is named on the page; raising it hides a new gap.
PENDING_CEILING = 1

_PY_ENV = re.compile(
    r"os\.(?:getenv|environ\.get)\(\s*[\"']([A-Z][A-Z0-9_]+)[\"']|os\.environ\[\s*[\"']([A-Z][A-Z0-9_]+)[\"']"
)
_JS_ENV = re.compile(r"process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[\s*[\"']([A-Z][A-Z0-9_]+)[\"']")
_JS_EXT = {".js", ".jsx", ".ts", ".tsx", ".mjs"}
# An outside host written in code: a service called with no key or SDK
# (api.pwnedpasswords.com, nominatim) is invisible to the env and dependency scan.
_HOST = re.compile(r"https?://([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})")


def _rows(path: Path) -> list[list[str]]:
    lines = path.read_text(encoding="utf-8").splitlines()
    return [l.split("\t") for l in lines if l.strip() and not l.startswith("#")]


def privacy_text() -> str:
    return json.dumps(json.loads(HE_JSON.read_text(encoding="utf-8"))["privacy"], ensure_ascii=False)


def _source_files() -> list[tuple[Path, str]]:
    """Backend app code and frontend product code, tests excluded: (path, kind)."""
    out = [(p, "py") for p in (ROOT / "backend/app").rglob("*.py")]
    fe = ROOT / "frontend"
    js = [p for d in ("app", "components", "lib", "hooks") for p in (fe / d).rglob("*") if p.suffix in _JS_EXT]
    js += [p for p in fe.glob("*") if p.suffix in _JS_EXT]
    out += [(p, "js") for p in js if "__tests__" not in p.parts and ".test." not in p.name]
    return out


def code_markers() -> set[str]:
    found = {f"env:{name.upper()}" for name in Settings.model_fields}
    for p, kind in _source_files():
        text = p.read_text(encoding="utf-8")
        for m in (_PY_ENV if kind == "py" else _JS_ENV).finditer(text):
            found.add("env:" + (m.group(1) or m.group(2)))
        found |= {"host:" + h for h in _HOST.findall(text)}
    deps = tomllib.loads((ROOT / "backend/pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]
    found |= {"pip:" + re.split(r"[\[=<>~!; ]", d)[0].lower() for d in deps}
    pkg = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))
    found |= {"npm:" + d for d in pkg["dependencies"]}
    return found


def recipient_problems(recipients: list[list[str]], page: str) -> tuple[list[str], set[str], int]:
    problems: list[str] = []
    ids: set[str] = set()
    pending = 0
    for r in recipients:
        if len(r) != 4 or not all(x.strip() for x in r):
            problems.append(f"recipients.tsv row needs <id>\\t<status>\\t<names>\\t<what and why>: {r!r}")
            continue
        rid, status, names, _ = r
        if rid in ids:
            problems.append(f"{rid}: two rows in recipients.tsv")
        ids.add(rid)
        if status == "named":
            for name in names.split("|"):
                if name not in page:
                    problems.append(
                        f"{rid}: \"{name}\" is not in the privacy texts (frontend/messages/he.json → privacy). "
                        f"Name it on /privacy (copy approved by Sapir), or mark the row pending:<card>"
                    )
        elif re.fullmatch(r"(pending|off):MEH-\d+", status):
            # off = the code exists but production does not run it (Sapir 08/12: Apple
            # sign-in is not offered). Counted with pending, so the ceiling never loosens.
            pending += 1
        else:
            problems.append(f"{rid}: status {status!r} is not 'named', 'pending:MEH-<n>' or 'off:MEH-<n>'")
    return problems, ids, pending


def marker_problems(markers: set[str], rows: list[list[str]], ids: set[str]) -> list[str]:
    problems: list[str] = []
    seen: set[str] = set()
    for r in rows:
        if len(r) != 3 or not r[2].strip():
            problems.append(f"code-markers.tsv row needs <marker>\\t<recipient or none>\\t<what for>: {r!r}")
            continue
        marker, rid, _ = r
        if marker in seen:
            problems.append(f"{marker}: two rows in code-markers.tsv")
        seen.add(marker)
        if rid != NONE and rid not in ids:
            problems.append(f"{marker}: recipient {rid!r} has no row in recipients.tsv")
    for m in sorted(markers - seen):
        problems.append(
            f"{m}: new setting, env var, dependency or outside host with no row in docs/privacy/code-markers.tsv — "
            f"add '{m}\\t<recipient id or {NONE}>\\t<what it is for>'. If it sends personal data to a "
            f"new party, add that party to recipients.tsv and name it on /privacy"
        )
    for m in sorted(seen - markers):
        problems.append(f"{m}: row in code-markers.tsv for something no longer in the code — delete it")
    return problems


PAGE = "<b>Cloudinary</b> — photos. <b>Google</b> — sign-in."


def test_a_new_service_key_without_a_row_fails():
    got = marker_problems({"env:STRIPE_API_KEY"}, [], {"cloudinary"})
    assert len(got) == 1 and got[0].startswith("env:STRIPE_API_KEY: new setting")


def test_a_new_sdk_without_a_row_fails():
    got = marker_problems({"npm:openai", "pip:fastapi"}, [["pip:fastapi", NONE, "framework"]], set())
    assert len(got) == 1 and got[0].startswith("npm:openai: new setting")


def test_a_hard_coded_outside_host_without_a_row_fails():
    got = marker_problems({"host:api.stripe.com"}, [], set())
    assert len(got) == 1 and got[0].startswith("host:api.stripe.com: new setting")


def test_a_marker_pointing_at_an_unknown_recipient_fails():
    got = marker_problems({"env:X"}, [["env:X", "stripe", "payments"]], {"cloudinary"})
    assert got == ["env:X: recipient 'stripe' has no row in recipients.tsv"]


def test_a_stale_marker_row_fails():
    got = marker_problems(set(), [["env:GONE", NONE, "old flag"]], set())
    assert got == ["env:GONE: row in code-markers.tsv for something no longer in the code — delete it"]


def test_a_named_recipient_missing_from_the_page_fails():
    got, _, _ = recipient_problems([["openai", "named", "OpenAI", "assistant"]], PAGE)
    assert len(got) == 1 and got[0].startswith("openai: \"OpenAI\" is not in the privacy texts")


def test_every_name_of_a_recipient_must_appear():
    got, _, _ = recipient_problems([["infra", "named", "Cloudinary|Railway", "hosting"]], PAGE)
    assert len(got) == 1 and "\"Railway\"" in got[0]


def test_a_pending_recipient_needs_a_card_and_is_counted():
    got, ids, pending = recipient_problems(
        [["apple", "off:MEH-1", "Apple", "sign-in"], ["yt", "pending:MEH-2", "YouTube", "embeds"],
         ["x", "pending", "X", "y"], ["z", "off", "Z", "y"]], PAGE
    )
    assert pending == 2 and ids == {"apple", "yt", "x", "z"}
    assert got == [
        "x: status 'pending' is not 'named', 'pending:MEH-<n>' or 'off:MEH-<n>'",
        "z: status 'off' is not 'named', 'pending:MEH-<n>' or 'off:MEH-<n>'",
    ]


def test_the_real_page_text_is_read():
    # Anchored to the real file: a broken extraction would make every name fail.
    text = privacy_text()
    assert "Cloudinary" in text and "Resend" in text


def test_the_real_markers_are_found():
    # Anchored: a broken scan would report nothing and pass the ledger check.
    # One marker from each source: a Settings field, a backend os.getenv, a frontend
    # process.env, a pip and an npm dependency, and a host written in code.
    found = code_markers()
    assert {
        "env:GEMINI_API_KEY", "env:RAILWAY_GIT_COMMIT_SHA", "env:NEXT_PUBLIC_POSTHOG_KEY",
        "pip:anthropic", "npm:posthog-js", "host:api.pwnedpasswords.com",
    } <= found


def test_the_real_ledgers_hold():
    problems, ids, pending = recipient_problems(_rows(RECIPIENTS), privacy_text())
    problems += marker_problems(code_markers(), _rows(MARKERS), ids)
    assert problems == [], "\n".join(problems)
    assert pending <= PENDING_CEILING, (
        f"{pending} pending recipients, ceiling {PENDING_CEILING}: a new recipient is named on /privacy, "
        f"never parked as pending"
    )
