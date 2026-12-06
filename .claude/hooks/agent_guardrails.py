#!/usr/bin/env python3
"""
Module:   agent_guardrails (MEH-4377)
Purpose:  Runtime guardrails for Claude Code sessions, checked OUTSIDE the
          model on every matching tool call (the idea behind AWS Greenlight /
          AgentCore Policy, built on Claude Code hooks instead of AWS):
            gate        PreToolUse on outbound or destructive tools (Gmail send,
                        Metricool posts, Cloudinary delete/move/rename, Chrome
                        typing or pasting a message, opening a WhatsApp chat).
                        Blocks (exit 2) when the text breaks a message rule,
                        names an opted-out business, or has no approval in
                        the ledger.
            mark-skill  PreToolUse on Skill: records which skills this
                        session ran, so `approve` can require the writing skill.
            audit       PostToolUse on every tool: one redacted line per call.
            approve     CLI, run by the agent AFTER Sapir approved in words:
                        lints the full text, checks the writing skill ran in
                        this session, appends a ledger entry.
            lint        CLI: the message rules alone, for a draft.
Touches:  $AGENT_GUARD_DIR (default /mnt/project-files/agent-guardrails when
          that mount exists, else ~/.claude/agent-guardrails):
          approvals.jsonl, opt-outs.txt (read only), sessions/<id>.skills,
          audit/<YYYY-MM-DD>.jsonl. Never the repo (the repo is public).
Does NOT: stop a session that writes the ledger by hand. A hook bounds slips,
          not an adversary; the audit log is what makes a forged entry visible.
          It does not judge tone; the writing skill does that.
Related:  .claude/rules/security.md «Runtime guardrails» ·
          .claude/hooks/install_thread_settings.py · tests/test_agent_guardrails.py
"""

from __future__ import annotations

import datetime as _dt
import functools
import hashlib
import html
import json
import operator
import os
import re
import sys
from pathlib import Path

APPROVAL_TTL_HOURS = 48

# ---------------------------------------------------------------------------
# Where state lives
# ---------------------------------------------------------------------------


def guard_dir() -> Path:
    env = os.environ.get("AGENT_GUARD_DIR")
    if env:
        return Path(env)
    shared = Path("/mnt/project-files")
    if shared.is_dir():
        return shared / "agent-guardrails"
    return Path.home() / ".claude" / "agent-guardrails"


def _now() -> _dt.datetime:
    return _dt.datetime.now(_dt.timezone.utc)


# ---------------------------------------------------------------------------
# Message rules (Sapir's standing rules + BRAND.md §7, as
# scripts/checks/brand-lexicon-guard.sh holds them for repo text)
# ---------------------------------------------------------------------------

_EMOJI = re.compile(
    "["
    "\U0001f000-\U0001faff"  # pictographs, emoticons, transport, symbols
    "\U0001f1e6-\U0001f1ff"  # flags
    "☀-➿"  # misc symbols, dingbats (includes check marks)
    "⬀-⯿"  # arrows, stars
    "️⃣"  # emoji presentation selector, keycap (1️⃣)
    "]"
)

_BANNED = [
    # (rule id, regex, exception regex or None) — same ids as brand-lexicon-guard
    (
        "yatzran",
        re.compile(r"יצרן|יצרנית|יצרנים|יצרניות"),
        re.compile(r"רישיון\s+יצרן"),
    ),
    ("home-cooking", re.compile(r"שכנות\s+מבשלות|מהמטבח\s+של\s+השכן"), None),
    ("marketplace", re.compile(r"marketplace|פלטפורמת\s+מסחר", re.IGNORECASE), None),
]

_DRAFT_LINK = re.compile(
    r"mehamakor\.(?:co\.il|online)/(?:[a-z]{2}/)?v/", re.IGNORECASE
)
_CLAIM_LINK = re.compile(
    r"mehamakor\.(?:co\.il|online)/(?:[a-z]{2}/)?c/", re.IGNORECASE
)


def strip_html(text: str) -> str:
    text = re.sub(r"<!--.*?-->", " ", text, flags=re.DOTALL)
    text = re.sub(r"<!DOCTYPE[^>]*>", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    return html.unescape(text)


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _digits(s: str) -> str:
    d = re.sub(r"\D", "", s)
    if d.startswith("972"):
        d = "0" + d[3:]
    return d


def load_opt_outs() -> list[str]:
    p = guard_dir() / "opt-outs.txt"
    if not p.is_file():
        return []
    out = []
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if line:
            out.append(line)
    return out


def opt_out_hits(*fields: str) -> list[str]:
    hay = " ".join(f for f in fields if f)
    hay_l = hay.lower()
    hay_digits = _digits(hay)
    hits = []
    for entry in load_opt_outs():
        d = _digits(entry)
        if (
            len(d) >= 9
            and d == _digits(entry.replace(" ", ""))
            and re.fullmatch(r"[\d\s+\-()]+", entry)
        ):
            if d in hay_digits:
                hits.append(entry)
        elif entry.lower() in hay_l:
            hits.append(entry)
    return hits


def lint(text: str, *, whole_message: bool = True) -> list[str]:
    """Return the broken rules. `whole_message` False = a fragment being typed,
    so rules that need the full text (the /v/ + /c/ pair) are skipped."""
    problems = []
    plain = text or ""
    emojis = sorted(set(_EMOJI.findall(plain)))
    if emojis:
        problems.append(
            "emoji: "
            + " ".join(emojis)
            + " (Sapir: no emojis in any message sent for her)"
        )
    if "!" in plain:
        problems.append("exclamation mark (Sapir: none in any message sent for her)")
    for rule_id, rx, exc in _BANNED:
        for line in plain.splitlines() or [plain]:
            if rx.search(line) and not (exc and exc.search(line)):
                problems.append(f"brand word [{rule_id}]: {rx.search(line).group(0)}")
                break
    if whole_message and _DRAFT_LINK.search(plain) and not _CLAIM_LINK.search(plain):
        problems.append(
            "a draft page link (/v/) without the ownership link (/c/) in the same message"
        )
    hits = opt_out_hits(plain)
    if hits:
        problems.append("opted-out business (never contact again): " + ", ".join(hits))
    return problems


# ---------------------------------------------------------------------------
# Which tool calls are gated, and what text each one carries
# ---------------------------------------------------------------------------

# kind: message = a message to a person (writing skill required at approve);
#       post = a public social post; ref = an id-only action (delete, move)
SKILL_FOR_KIND = {
    "message": ("hebrew-human-comments",),
    "post": ("mehamakor-instagram-posts",),
}

_MSG_MIN_CHARS = 25  # typing shorter than this is a search box, not a message
_HEBREW_LITERAL = re.compile(
    r"""(["'`])((?:(?!\1).){0,4000}?[֐-׿](?:(?!\1).){0,4000}?)\1""", re.DOTALL
)
_PASTE_SIGNS = re.compile(r"ClipboardEvent|insertText|execCommand|DataTransfer")


def classify(tool: str, ti: dict) -> dict | None:
    """Return {kind, texts, refs, fragment, recipients} for a gated call, else None."""
    if tool.startswith("mcp__Gmail__") and tool.split("__")[-1] in (
        "send_message",
        "reply",
        "forward",
    ):
        texts = [ti.get("subject") or "", ti.get("body") or ti.get("forwardText") or ""]
        if ti.get("htmlBody"):
            texts.append(strip_html(ti["htmlBody"]))
        body = normalize("\n".join(t for t in texts if t))
        refs = [ti["draftId"]] if ti.get("draftId") else []
        rcpt = " ".join(
            functools.reduce(
                operator.iadd, [ti.get(k) or [] for k in ("to", "cc", "bcc")], []
            )
        )
        return {
            "kind": "message",
            "texts": [body] if body else [],
            "refs": refs,
            "fragment": False,
            "recipients": rcpt,
        }
    if tool.startswith("mcp__Metricool") and tool.split("__")[-1] in (
        "createScheduledPost",
        "updateScheduledPost",
    ):
        info = ti.get("info") or ""
        try:
            data = json.loads(info) if isinstance(info, str) else dict(info)
        except (ValueError, TypeError):
            data = {"text": str(info)}
        texts = [data.get("text") or "", data.get("firstCommentText") or ""]
        texts += [
            d.get("text") or ""
            for d in data.get("descendants") or []
            if isinstance(d, dict)
        ]
        texts = [normalize(t) for t in texts if normalize(t)]
        return {
            "kind": "post",
            "texts": texts,
            "refs": [] if texts else [str(ti.get("date"))],
            "fragment": False,
            "recipients": "",
        }
    if tool.startswith("mcp__Cloudinary__"):
        op = tool.split("__")[-1]
        if op in (
            "delete-asset",
            "delete-folder",
            "delete-derived-assets",
            "asset-rename",
            "move-folder",
            "delete-collection",
            "delete-asset-relations",
        ):
            req = ti.get("request") if isinstance(ti.get("request"), dict) else ti
            refs = []
            for k in (
                "asset_id",
                "asset_ids",
                "folder",
                "from_public_id",
                "public_id",
                "collection_id",
            ):
                v = req.get(k) if isinstance(req, dict) else None
                if isinstance(v, list):
                    refs += [str(x) for x in v]
                elif v:
                    refs.append(str(v))
            return {
                "kind": "ref",
                "texts": [],
                "refs": refs or [json.dumps(ti, sort_keys=True)],
                "fragment": False,
                "recipients": "",
            }
        return None
    if tool.startswith("mcp__claude-in-chrome__"):
        op = tool.split("__")[-1]
        if op == "computer" and ti.get("action") == "type":
            text = normalize(ti.get("text") or "")
            if len(text) >= _MSG_MIN_CHARS:
                return {
                    "kind": "message",
                    "texts": [text],
                    "refs": [],
                    "fragment": True,
                    "recipients": "",
                }
        if op == "javascript_tool":
            code = ti.get("text") or ti.get("code") or ""
            if _PASTE_SIGNS.search(code):
                lits = [
                    normalize(m.group(2).replace("\\n", "\n"))
                    for m in _HEBREW_LITERAL.finditer(code)
                ]
                lits = [t for t in lits if len(t) >= _MSG_MIN_CHARS]
                if lits:
                    return {
                        "kind": "message",
                        "texts": lits,
                        "refs": [],
                        "fragment": True,
                        "recipients": "",
                    }
        if op == "navigate":
            url = ti.get("url") or ""
            if re.search(
                r"web\.whatsapp\.com/send|wa\.me/|api\.whatsapp\.com/send", url
            ):
                # opening a chat is not a send: only the opt-out list applies
                return {
                    "kind": "open-chat",
                    "texts": [],
                    "refs": [],
                    "fragment": True,
                    "recipients": url,
                }
    return None


# ---------------------------------------------------------------------------
# Ledger
# ---------------------------------------------------------------------------


def _ledger() -> Path:
    return guard_dir() / "approvals.jsonl"


def read_ledger() -> list[dict]:
    p = _ledger()
    if not p.is_file():
        return []
    out = []
    cutoff = _now() - _dt.timedelta(hours=APPROVAL_TTL_HOURS)
    for line in p.read_text(encoding="utf-8").splitlines():
        try:
            e = json.loads(line)
            if _dt.datetime.fromisoformat(e["ts"]) >= cutoff:
                out.append(e)
        except (ValueError, KeyError, TypeError):
            continue
    return out


def covered(call: dict, ledger: list[dict]) -> list[str]:
    """Return what in the call has no approval (empty = all approved)."""
    missing = []
    approved_texts = [normalize(e.get("text", "")) for e in ledger if e.get("text")]
    approved_refs = {r for e in ledger for r in e.get("refs", [])}
    for t in call["texts"]:
        if not any(t and t in a for a in approved_texts):
            missing.append("text: " + (t[:80] + "…" if len(t) > 80 else t))
    for r in call["refs"]:
        if r not in approved_refs:
            missing.append("ref: " + r)
    return missing


def session_skills(session_id: str) -> set[str]:
    p = guard_dir() / "sessions" / f"{session_id}.skills"
    if not p.is_file():
        return set()
    return {s.strip() for s in p.read_text(encoding="utf-8").splitlines() if s.strip()}


def _skill_ran(required: tuple[str, ...], ran: set[str]) -> bool:
    short = {s.split(":")[-1] for s in ran}
    return any(r in short for r in required)


# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------


def _block(msg: str) -> int:
    print("Blocked by agent guardrails (MEH-4377): " + msg, file=sys.stderr)
    return 2


def cmd_gate(payload: dict) -> int:
    tool = payload.get("tool_name") or ""
    ti = payload.get("tool_input") or {}
    call = classify(tool, ti)
    if call is None:
        return 0
    hits = opt_out_hits(call["recipients"], *call["texts"])
    if hits:
        _audit_line(payload, decision="block", reason="opt-out")
        return _block(
            "this business asked to be removed: "
            + ", ".join(hits)
            + ". Do not contact it on any channel (see opt-outs.txt in "
            + str(guard_dir())
            + ")."
        )
    if call["kind"] == "open-chat":
        return 0
    problems = []
    for t in call["texts"]:
        problems += lint(t, whole_message=not call["fragment"])
    if problems:
        _audit_line(payload, decision="block", reason="lint")
        return _block(
            "the text breaks message rules:\n  - "
            + "\n  - ".join(dict.fromkeys(problems))
        )
    missing = covered(call, read_ledger())
    if missing:
        _audit_line(payload, decision="block", reason="no-approval")
        here = Path(__file__).resolve()
        return _block(
            "no approval in the ledger for:\n  - "
            + "\n  - ".join(missing)
            + "\nAfter Sapir approves this exact text in words, record it:\n"
            + f"  python3 {here} approve --kind {call['kind'] if call['kind'] != 'ref' else 'ref'} "
            + "--approved-by <her message id> --quote '<her words>' "
            + (
                "--ref <id> "
                if call["refs"]
                else "--text-file <file with the full text>"
            )
        )
    _audit_line(payload, decision="allow", reason="approved")
    return 0


def cmd_mark_skill(payload: dict) -> int:
    ti = payload.get("tool_input") or {}
    skill = ti.get("skill") or ti.get("name") or ""
    sid = payload.get("session_id") or ""
    if skill and sid:
        d = guard_dir() / "sessions"
        d.mkdir(parents=True, exist_ok=True)
        with open(d / f"{sid}.skills", "a", encoding="utf-8") as f:
            f.write(skill + "\n")
    return 0


_SECRET = re.compile(
    r"(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9\-_]{16,}"
    r"|xox[abp]-[A-Za-z0-9\-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]+\.?[A-Za-z0-9_\-]*"
    r"|(?i:bearer)\s+[A-Za-z0-9._\-]{12,}"
    r"|(?i:(?:password|passwd|secret|token|api[_-]?key)\s*[=:]\s*)\S+)"
)


def redact(s: str) -> str:
    return _SECRET.sub("[REDACTED]", s)


def _summary(tool: str, ti: dict) -> str:
    if tool == "Bash":
        return redact(str(ti.get("command", "")))[:300]
    for k in ("file_path", "url", "skill", "path", "pattern", "query"):
        if ti.get(k):
            return redact(str(ti[k]))[:300]
    call = classify(tool, ti) if isinstance(ti, dict) else None
    if call:
        parts = [
            hashlib.sha256(t.encode()).hexdigest()[:12] + ":" + t[:60]
            for t in call["texts"]
        ]
        return redact(" | ".join(parts + call["refs"]))[:300]
    return redact(json.dumps(ti, ensure_ascii=False, sort_keys=True))[:160]


def _audit_line(payload: dict, decision: str, reason: str = "") -> None:
    try:
        d = guard_dir() / "audit"
        d.mkdir(parents=True, exist_ok=True)
        tool = payload.get("tool_name") or ""
        ti = payload.get("tool_input") or {}
        line = {
            "ts": _now().isoformat(timespec="seconds"),
            "session": payload.get("session_id", ""),
            "event": payload.get("hook_event_name", ""),
            "tool": tool,
            "decision": decision,
            "reason": reason,
            "summary": _summary(tool, ti if isinstance(ti, dict) else {}),
        }
        with open(
            d / (_now().strftime("%Y-%m-%d") + ".jsonl"), "a", encoding="utf-8"
        ) as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")
    except OSError:
        pass  # the audit log never blocks work


def cmd_audit(payload: dict) -> int:
    _audit_line(payload, decision="ran")
    return 0


def cmd_approve(argv: list[str]) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="agent_guardrails.py approve")
    ap.add_argument("--kind", required=True, choices=["message", "post", "ref"])
    ap.add_argument(
        "--approved-by",
        required=True,
        help="id of Sapir's message that approves (cmsg_…)",
    )
    ap.add_argument("--quote", required=True, help="her approving words, verbatim")
    ap.add_argument("--text-file")
    ap.add_argument("--ref", action="append", default=[])
    a = ap.parse_args(argv)

    if not re.match(r"^cmsg_[A-Za-z0-9]+$", a.approved_by):
        print(
            "--approved-by must be the id of Sapir's message (cmsg_…)", file=sys.stderr
        )
        return 2
    text = ""
    if a.kind in ("message", "post"):
        if not a.text_file:
            print("--text-file is required for a message or a post", file=sys.stderr)
            return 2
        text = Path(a.text_file).read_text(encoding="utf-8")
        problems = lint(text, whole_message=True)
        if problems:
            print(
                "Not recorded, the text breaks message rules:\n  - "
                + "\n  - ".join(problems),
                file=sys.stderr,
            )
            return 2
        sid = os.environ.get("CLAUDE_CODE_SESSION_ID", "")
        need = SKILL_FOR_KIND[a.kind]
        if not _skill_ran(need, session_skills(sid)):
            print(
                f"Not recorded: run the {' or '.join(need)} skill on this text in this session first "
                "(Sapir 06/12/2026: every message goes through the writing skill).",
                file=sys.stderr,
            )
            return 2
    elif not a.ref:
        print("--ref is required for kind ref", file=sys.stderr)
        return 2
    entry = {
        "ts": _now().isoformat(timespec="seconds"),
        "kind": a.kind,
        "text": normalize(text),
        "sha256": hashlib.sha256(normalize(text).encode()).hexdigest() if text else "",
        "refs": a.ref,
        "approved_by": a.approved_by,
        "quote": a.quote,
        "session": os.environ.get("CLAUDE_CODE_SESSION_ID", ""),
    }
    p = _ledger()
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    print(f"Recorded approval in {p} (valid {APPROVAL_TTL_HOURS} h).")
    return 0


def cmd_lint(argv: list[str]) -> int:
    text = Path(argv[0]).read_text(encoding="utf-8") if argv else sys.stdin.read()
    problems = lint(text)
    if problems:
        print("\n".join("- " + p for p in problems))
        return 1
    print("ok")
    return 0


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    cmd, rest = argv[0], argv[1:]
    if cmd in ("gate", "mark-skill", "audit"):
        raw = sys.stdin.read()
        try:
            payload = json.loads(raw)
        except ValueError:
            if cmd == "gate":
                return _block(
                    "could not read the hook input (fail-closed for outbound actions)."
                )
            return 0
        try:
            return {"gate": cmd_gate, "mark-skill": cmd_mark_skill, "audit": cmd_audit}[
                cmd
            ](payload)
        except Exception as exc:  # noqa: BLE001 — a crash must not open the gate
            if cmd == "gate":
                return _block(
                    f"guardrail error ({type(exc).__name__}: {exc}); fail-closed."
                )
            return 0
    if cmd == "approve":
        return cmd_approve(rest)
    if cmd == "lint":
        return cmd_lint(rest)
    print(f"unknown command {cmd}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
