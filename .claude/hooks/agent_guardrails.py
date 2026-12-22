#!/usr/bin/env python3
"""
Module:   agent_guardrails (MEH-4377)
Purpose:  Runtime guardrails for Claude Code sessions, checked OUTSIDE the
          model on every matching tool call (the idea behind AWS Greenlight /
          AgentCore Policy, built on Claude Code hooks instead of AWS):
            gate        PreToolUse on outbound or destructive tools: Gmail
                        send/reply/forward, Metricool posts, Cloudinary
                        delete/move/rename, and in Chrome: typing, form fill or
                        script text on a messaging site, and opening a WhatsApp
                        chat. Blocks (exit 2) when the text breaks a message
                        rule, names an opted-out business, or is not approved
                        in the ledger.
            mark-skill  PostToolUse on Skill: records which skills this session
                        ran, so `approve` can require the writing skill.
            audit       PostToolUse on every tool: one redacted line per call.
            approve     CLI, run by the agent AFTER Sapir approved in words:
                        lints the full text, checks the writing skill ran in
                        this session, appends a ledger entry.
            lint        CLI: the message rules alone, for a draft.
Touches:  $AGENT_GUARD_DIR (default /mnt/project-files/agent-guardrails when
          that mount exists, else ~/.claude/agent-guardrails):
          approvals.jsonl, opt-outs.txt (read only), sessions/<id>.skills,
          sessions/<id>.tabs.json, audit/<YYYY-MM-DD>.jsonl. Never the repo
          (the repo is public).
Does NOT: stop a session that writes the ledger by hand. A hook bounds slips,
          not an adversary; the audit log is what makes a forged entry visible.
          It does not judge tone (the writing skill does), and does not bind an
          approval to a recipient: one approved text may go to anyone for 48 h.
Related:  .claude/rules/security.md «Runtime guardrails in threads» ·
          .claude/hooks/install_thread_settings.py · tests/test_agent_guardrails.py
History:  MEH-4377 (creation; rule-5a review round 1: browser_batch and
          form_input gated, exact match for whole messages, wa.me ?text=,
          refs bound to the operation, draftId sends refused, per-tab host;
          round 2: safe-host allowlist, every Gmail text field and the
          subject, bare forwards by id, Hebrew prefixes on opt-outs, JS
          editor sinks, short text linted, empty refs refused).
"""

from __future__ import annotations

import datetime as _dt
import hashlib
import html
import json
import os
import re
import sys
import urllib.parse
from pathlib import Path

APPROVAL_TTL_HOURS = 48
FRAGMENT_MIN_CHARS = 12  # shorter typing on a messaging site is a contact search
# Typing is NOT gated only on these hosts; every other site, and a tab whose
# site is unknown, counts as one that can send a message (a redirect from a
# short link, m.me, t.me, a site not listed yet). Round 2 of the rule-5a review.
SAFE_HOSTS = re.compile(
    r"(^|\.)(mehamakor\.co\.il|mehamakor\.online|localhost|127\.0\.0\.1|vercel\.app"
    r"|linear\.app|github\.com|docs\.google\.com|drive\.google\.com|cloudinary\.com"
    r"|railway\.app|claude\.ai|dash\.cloudflare\.com|script\.google\.com)$."
)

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


def _safe_id(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", s or "")[:80] or "unknown"


# ---------------------------------------------------------------------------
# Message rules (Sapir's standing rules + BRAND.md §7; the brand words mirror
# scripts/checks/brand-lexicon-guard.sh RULES ids yatzran / home-cooking /
# marketplace, which hold the same words for repo text)
# ---------------------------------------------------------------------------

_EMOJI = re.compile(
    "["
    "\U0001f000-\U0001faff"  # pictographs, emoticons, transport, symbols, flags
    "\u2600-\u27bf"  # misc symbols, dingbats (includes check marks)
    "\u2190-\u21ff"  # arrows
    "\u2300-\u23ff"  # misc technical (watch, hourglass, play buttons)
    "\u25a0-\u25ff"  # geometric shapes
    "\u203c\u2049"  # double exclamation, exclamation question
    "\u2b00-\u2bff"  # arrows, stars
    "\ufe0f\u20e3"  # emoji presentation selector, keycap (1️⃣)
    "]"
)

_BANNED = [
    (
        "yatzran",
        re.compile(r"יצרן|יצרנית|יצרנים|יצרניות"),
        re.compile(r"רישיון\s+יצרן"),
    ),
    ("home-cooking", re.compile(r"שכנות\s+מבשלות|מהמטבח\s+של\s+השכן"), None),
    ("marketplace", re.compile(r"marketplace|פלטפורמת\s+מסחר", re.IGNORECASE), None),
]

# The phrases a message to a business never carries, from the same file the CI
# guards read (scripts/checks/outreach-wording-guard.sh, fee-promise-guard.sh),
# so a phrase added there is enforced here too (Sapir 20/12/2026, after a
# message went out that no gate had checked against that list).
# AGENT_GUARD_PHRASES points a scratch copy of this hook at the repo's file.
_PHRASES_FILE = Path(
    os.environ.get("AGENT_GUARD_PHRASES")
    or Path(__file__).resolve().parents[2]
    / "scripts"
    / "checks"
    / "outreach-banned-phrases.txt"
)


def load_banned_phrases() -> list[tuple[str, re.Pattern]] | None:
    """(id, pattern) per line of the phrases file; None when it is missing or
    empty, which lint() reports as a problem (fails closed, like opt-outs)."""
    try:
        raw = _PHRASES_FILE.read_text(encoding="utf-8")
    except OSError:
        return None
    out = []
    for line in raw.splitlines():
        if not line.strip() or line.lstrip().startswith("#") or "\t" not in line:
            continue
        rule_id, pattern = line.split("\t", 1)
        out.append((rule_id.strip(), re.compile(pattern.strip(), re.IGNORECASE)))
    return out or None


_DRAFT_LINK = re.compile(
    r"mehamakor\.(?:co\.il|online)/(?:[a-z]{2}/)?v/", re.IGNORECASE
)
_CLAIM_LINK = re.compile(
    r"mehamakor\.(?:co\.il|online)/(?:[a-z]{2}/)?c/", re.IGNORECASE
)
_PHONE = re.compile(r"\+?\d[\d\s\-().]{7,}\d")
_LETTER = r"A-Za-z\u0590-\u05ff"


def strip_html(text: str) -> str:
    text = re.sub(r"<!--.*?-->", " ", text, flags=re.DOTALL)
    text = re.sub(r"<!DOCTYPE[^>]*>", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    return html.unescape(text)


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _phone_key(s: str) -> str:
    d = re.sub(r"\D", "", s)
    if d.startswith("972"):
        d = "0" + d[3:]
    return d


class OptOutsMissing(Exception):
    pass


def load_opt_outs() -> list[str]:
    p = guard_dir() / "opt-outs.txt"
    if not p.is_file():
        raise OptOutsMissing(str(p))
    out = []
    for raw in p.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if line:
            out.append(line)
    return out


def opt_out_hits(*fields: str) -> list[str]:
    hay = " ".join(f for f in fields if f)
    phones = {_phone_key(m.group(0)) for m in _PHONE.finditer(hay)}
    phones |= {_phone_key(m) for m in re.findall(r"\d{9,15}", hay)}
    hits = []
    for entry in load_opt_outs():
        if re.fullmatch(r"[\d\s+\-().]+", entry) and len(_phone_key(entry)) >= 9:
            if _phone_key(entry) in phones:
                hits.append(entry)
        elif re.search(  # one or two Hebrew prefix letters: «למשק», «ושהמשק»
            rf"(?<![{_LETTER}])[ושהבכלמ]{{0,2}}{re.escape(entry)}(?![{_LETTER}])",
            hay,
            re.IGNORECASE,
        ):
            hits.append(entry)
    return hits


# MEH-4467: the outreach skill's sequence rule (references/messages.md,
# «כלל הרצף»): one link per message. The first offer (nusach 1, or nusach 3
# after the business answered) carries only the draft link (/v/) and asks for
# «מאשרים»; the ownership link (/c/) goes in its own message (3ב) after they
# answer. The old rule here (/v/ needs /c/ in the same message) predated that
# and refused every approved first offer.
# DO NOT drop the «מאשרים» check: a /v/ link with no consent ask is not a
# wording Sapir approved.
_FIRST_OFFER_ASK = re.compile(r"«מאשרים»")


def _page_link_problems(plain: str) -> list[str]:
    has_draft = bool(_DRAFT_LINK.search(plain))
    if has_draft and _CLAIM_LINK.search(plain):
        return [
            (
                "a draft page link (/v/) and the ownership link (/c/) in one message:"
                " one link per message, /c/ goes only after the business answered"
                " (outreach skill, nusach 3ב)"
            )
        ]
    if has_draft and not _FIRST_OFFER_ASK.search(plain):
        return [
            (
                "a draft page link (/v/) in a message that does not ask for «מאשרים»"
                " (only the first offer, nusach 1 or 3, carries it)"
            )
        ]
    return []


def lint(text: str, *, whole_message: bool = True) -> list[str]:
    """Return the broken rules. `whole_message` False = a fragment being typed,
    so the rule that needs the full text (the page-link rule) is skipped."""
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
            m = rx.search(line)
            if m and not (exc and exc.search(line)):
                problems.append(f"brand word [{rule_id}]: {m.group(0)}")
                break
    phrases = load_banned_phrases()
    if phrases is None:
        problems.append(
            f"banned-phrase list missing or empty: {_PHRASES_FILE} (fails closed)"
        )
    else:
        for rule_id, rx in phrases:
            m = rx.search(plain)
            if m:
                problems.append(f"banned phrase [{rule_id}]: {m.group(0)}")
    if whole_message:
        problems += _page_link_problems(plain)
    hits = opt_out_hits(plain)
    if hits:
        problems.append("opted-out business (never contact again): " + ", ".join(hits))
    return problems


# ---------------------------------------------------------------------------
# Chrome: which site each tab is on (navigate is gated, so the gate sees it)
# ---------------------------------------------------------------------------


def _tabs_file(sid: str) -> Path:
    return guard_dir() / "sessions" / f"{_safe_id(sid)}.tabs.json"


def _remember_host(sid: str, tab, url: str) -> None:
    p = _tabs_file(sid)
    try:
        data = json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}
    except ValueError:
        data = {}
    if url and "://" not in url and url not in ("back", "forward"):
        url = "https://" + url
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    if host:
        data[str(tab)] = host
    else:  # back, forward, or no host: the site is unknown until the next navigate
        data.pop(str(tab), None)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data), encoding="utf-8")


def _on_messaging_site(sid: str, tab) -> bool:
    """Any site not in SAFE_HOSTS, and an unknown tab, can send (fail-closed)."""
    p = _tabs_file(sid)
    try:
        host = (
            json.loads(p.read_text(encoding="utf-8")).get(str(tab))
            if p.is_file()
            else None
        )
    except ValueError:
        host = None
    return not host or not SAFE_HOSTS.search(host)


# ---------------------------------------------------------------------------
# Which tool calls are gated, and what each one carries
# ---------------------------------------------------------------------------

SKILL_FOR_KIND = {
    "message": ("hebrew-human-comments",),
    "post": ("mehamakor-instagram-posts",),
}
_JS_SINK_LITERAL = re.compile(  # text handed to an editor, in any language
    r"""(?:insertText|setData|textContent|innerText|\.value)\b[^;]{0,120}?"""
    r"""(["'`])((?:(?!\1).){12,4000}?)\1""",
    re.DOTALL,
)
_HEBREW_LITERAL = re.compile(
    r"""(["'`])((?:(?!\1).){0,4000}?[\u0590-\u05FF](?:(?!\1).){0,4000}?)\1""", re.DOTALL
)


def _call(
    kind: str, texts=(), refs=(), fragment=False, recipients="", refuse=""
) -> dict:
    return {
        "kind": kind,
        "texts": [t for t in texts if t],
        "refs": list(refs),
        "fragment": fragment,
        "recipients": recipients,
        "refuse": refuse,
        "lint_only": [],
        "subject": "",
    }


def _classify_gmail(op: str, ti: dict) -> dict | None:
    if op not in ("send_message", "reply", "forward"):
        return None
    rcpt = " ".join(a for k in ("to", "cc", "bcc") for a in (ti.get(k) or []))
    if ti.get("draftId"):
        return _call(
            "message",
            recipients=rcpt,
            refuse="sending a saved draft by draftId hides its text from the checks; "
            "send the text itself (body) so it can be linted and matched",
        )
    # every text field the recipient can see is checked, not only the first one
    texts = [normalize(ti.get("body") or ""), normalize(ti.get("forwardText") or "")]
    if ti.get("htmlBody"):
        texts.append(normalize(strip_html(ti["htmlBody"])))
    texts = list(dict.fromkeys(t for t in texts if t))
    subject = normalize(ti.get("subject") or "")
    if not texts:
        if op != "forward":
            return _call(
                "message", recipients=rcpt, refuse="an email with no body text"
            )
        mid = ti.get("messageId") or ti.get("message_id") or ""
        if not mid:
            return _call(
                "message", recipients=rcpt, refuse="a forward with no message id"
            )
        return _call(  # a bare forward: the forwarded mail itself is approved by id
            "ref", refs=[f"forward:{mid}"], recipients=rcpt + " " + subject
        )
    call = _call("message", texts=texts, recipients=rcpt + " " + subject)
    call["subject"] = subject
    return call


def _classify_metricool(op: str, ti: dict) -> dict | None:
    if op not in ("createScheduledPost", "updateScheduledPost"):
        return None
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
    return _call("post", texts=texts, refs=[] if texts else [f"{op}:{ti.get('date')}"])


def _classify_cloudinary(op: str, ti: dict) -> dict | None:
    if op == "delete-asset":
        ref = f"delete-asset:{(ti.get('request') or {}).get('asset_id', '')}"
    elif op == "delete-folder":
        ref = f"delete-folder:{ti.get('folder', '')}"
    elif op == "asset-rename":
        rb = ti.get("RequestBody") or {}
        ref = (
            f"asset-rename:{rb.get('from_public_id', '')}->{rb.get('to_public_id', '')}"
        )
    elif op == "move-folder":
        to = (ti.get("move_folder_request") or {}).get("to_folder", "")
        ref = f"move-folder:{ti.get('folder', '')}->{to}"
    else:
        return None
    if ref.endswith((":", "->")) or ":->" in ref:
        return _call("ref", refuse=f"a {op} with no id or path")
    return _call("ref", refs=[ref])


def _classify_chrome(op: str, ti: dict, sid: str) -> dict | None:
    tab = ti.get("tabId")
    if op in ("navigate", "tabs_create_mcp"):
        url = ti.get("url") or ""
        if not url:
            return None
        if op == "navigate" and tab is not None:
            _remember_host(sid, tab, url)
        if re.search(r"web\.whatsapp\.com/send|wa\.me/|api\.whatsapp\.com/send", url):
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
            text = normalize(" ".join(q.get("text", [])))
            if text:  # a prefilled message: the next click sends it
                return _call("message", texts=[text], recipients=url)
            return _call("open-chat", recipients=url)
        return None
    if not _on_messaging_site(sid, tab):
        return None
    texts = []
    if op == "computer" and ti.get("action") == "type":
        texts = [normalize(ti.get("text") or "")]
    elif op == "form_input" and isinstance(ti.get("value"), str):
        texts = [normalize(ti["value"])]
    elif op == "javascript_tool":
        code = ti.get("text") or ti.get("code") or ""
        found = [m.group(2) for m in _HEBREW_LITERAL.finditer(code)]
        found += [m.group(2) for m in _JS_SINK_LITERAL.finditer(code)]
        texts = [normalize(t.replace("\\n", "\n")) for t in found]
    texts = [t for t in texts if t]
    long_texts = [t for t in texts if len(t) >= FRAGMENT_MIN_CHARS]
    if long_texts:
        return _call("message", texts=long_texts, fragment=True)
    if texts:  # short typing: a contact search, or a short reply
        call = _call("open-chat", recipients=" ".join(texts))
        call["lint_only"] = texts  # «תודה!» is short and still breaks the rules
        return call
    return None


def classify(tool: str, ti: dict, sid: str = "") -> list[dict]:
    """Return the gated calls in one tool call (browser_batch carries several)."""
    op = tool.split("__")[-1]
    if tool.startswith("mcp__claude-in-chrome__") and op == "browser_batch":
        out = []
        for item in ti.get("actions") or []:
            if isinstance(item, dict) and isinstance(item.get("input"), dict):
                out += classify(
                    "mcp__claude-in-chrome__" + str(item.get("name", "")),
                    item["input"],
                    sid,
                )
        return out
    if tool.startswith("mcp__Gmail__"):
        c = _classify_gmail(op, ti)
    elif tool.startswith("mcp__Metricool"):
        c = _classify_metricool(op, ti)
    elif tool.startswith("mcp__Cloudinary__"):
        c = _classify_cloudinary(op, ti)
    elif tool.startswith("mcp__claude-in-chrome__"):
        c = _classify_chrome(op, ti, sid)
    else:
        c = None
    return [c] if c else []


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


def unapproved(call: dict, ledger: list[dict]) -> list[str]:
    """What in the call has no approval (empty = all approved). A whole message
    must equal an approved text; a typed fragment must be part of one."""
    same_kind = [e for e in ledger if e.get("kind") == call["kind"]]
    approved_texts = [normalize(e.get("text", "")) for e in same_kind if e.get("text")]
    approved_refs = {r for e in same_kind for r in e.get("refs", [])}
    missing = []
    for t in call["texts"]:
        ok = (
            any(t in a for a in approved_texts)
            if call["fragment"]
            else t in approved_texts
        )
        if not ok:
            missing.append("text: " + (t[:80] + "…" if len(t) > 80 else t))
    missing += ["ref: " + r for r in call["refs"] if r not in approved_refs]
    if call.get("subject"):
        subjects = {normalize(e.get("subject", "")) for e in same_kind}
        if call["subject"] not in subjects:
            missing.append("subject: " + call["subject"][:80])
    return missing


def session_skills(session_id: str) -> set[str]:
    p = guard_dir() / "sessions" / f"{_safe_id(session_id)}.skills"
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


def _how_to_approve(call: dict) -> str:
    here = Path(__file__).resolve()
    base = f"  python3 {here} approve --kind {call['kind']} --approved-by <her message id> --quote '<her words>' "
    if call["refs"]:
        return (
            "\nAfter Sapir approves this action in words, record it:\n"
            + base
            + " ".join(f"--ref '{r}'" for r in call["refs"])
        )
    return (
        "\nAfter Sapir approves this exact text in words, record it (the full message, as it will be sent):\n"
        + base
        + "--text-file <file>"
        + (" --subject '<subject>'" if call.get("subject") else "")
    )


def _gate_one(payload: dict, call: dict) -> int:
    if call["refuse"]:
        _audit_line(payload, decision="block", reason="refused")
        return _block(call["refuse"] + ".")
    if call["kind"] in ("message", "post", "open-chat"):
        try:
            hits = opt_out_hits(call["recipients"], *call["texts"])
        except OptOutsMissing as missing:
            _audit_line(payload, decision="block", reason="opt-outs-missing")
            return _block(
                f"the opt-out list {missing} is missing, so no message can be checked (fail-closed)."
            )
        if hits:
            _audit_line(payload, decision="block", reason="opt-out")
            return _block(
                "this business asked to be removed: "
                + ", ".join(hits)
                + ". Do not contact it on any channel (opt-outs.txt in "
                + str(guard_dir())
                + ")."
            )
    problems = []
    for t in call["texts"]:
        problems += lint(t, whole_message=not call["fragment"])
    for t in call["lint_only"] + [call["subject"]]:
        problems += lint(t, whole_message=False)
    if problems:
        _audit_line(payload, decision="block", reason="lint")
        return _block(
            "the text breaks message rules:\n  - "
            + "\n  - ".join(dict.fromkeys(problems))
        )
    if call["kind"] == "open-chat":
        _audit_line(payload, decision="allow", reason="short-text")
        return 0
    missing = unapproved(call, read_ledger())
    if missing:
        _audit_line(payload, decision="block", reason="no-approval")
        return _block(
            "no approval in the ledger for:\n  - "
            + "\n  - ".join(missing)
            + _how_to_approve(call)
        )
    _audit_line(payload, decision="allow", reason="approved")
    return 0


def cmd_gate(payload: dict) -> int:
    ti = payload.get("tool_input")
    if not isinstance(ti, dict):
        raise TypeError("tool_input is not an object")
    for call in classify(
        payload.get("tool_name") or "", ti, payload.get("session_id") or ""
    ):
        rc = _gate_one(payload, call)
        if rc:
            return rc
    return 0


def cmd_mark_skill(payload: dict) -> int:
    ti = payload.get("tool_input") or {}
    skill = ti.get("skill") or ti.get("name") or ""
    sid = payload.get("session_id") or ""
    if skill and sid:
        d = guard_dir() / "sessions"
        d.mkdir(parents=True, exist_ok=True)
        with open(d / f"{_safe_id(sid)}.skills", "a", encoding="utf-8") as f:
            f.write(str(skill) + "\n")
    return 0


_SECRET = re.compile(
    r"gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9\-_]{16,}"
    r"|xox[abp]-[A-Za-z0-9\-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]+\.?[A-Za-z0-9_\-]*"
    r"|(?i:bearer|basic|token)\s+[A-Za-z0-9._\-+/=]{8,}"
    r"|(?i:x-[a-z\-]*(?:secret|token|bypass|key)[a-z\-]*)\s*[:=]\s*\S+"
    r"|(?i:\"?(?:password|passwd|secret|token|api[_-]?key)\"?\s*[=:]\s*)\"?[^\s\",}]+"
    r"|(?i:--(?:password|token|secret|api-key))[\s=]+\S+"
    r"|(?<=://)[^/\s:@]+:[^@\s/]+(?=@)"
)


def redact(s: str) -> str:
    return _SECRET.sub("[REDACTED]", s)


def _summary(tool: str, ti: dict) -> str:
    if tool == "Bash":
        return redact(str(ti.get("command", "")))[:300]
    for k in ("file_path", "url", "skill", "path", "pattern"):
        if ti.get(k):
            return redact(str(ti[k]))[:300]
    try:
        calls = classify(tool, ti, "")
    except Exception:  # noqa: BLE001 — a summary never fails the audit
        calls = []
    if calls:
        parts = [
            hashlib.sha256(t.encode()).hexdigest()[:12] + ":" + t[:60]
            for c in calls
            for t in c["texts"]
        ]
        return redact(" | ".join(parts + [r for c in calls for r in c["refs"]]))[:300]
    return (
        "keys: " + ",".join(sorted(map(str, ti)))[:200]
    )  # unknown tools: key names only


def _audit_line(payload: dict, decision: str, reason: str = "") -> None:
    try:
        d = guard_dir() / "audit"
        d.mkdir(parents=True, exist_ok=True)
        tool = payload.get("tool_name") or ""
        ti = payload.get("tool_input")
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
    ap.add_argument(
        "--subject", default="", help="the email subject, as it will be sent"
    )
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
        try:
            problems = lint(text, whole_message=True)
        except OptOutsMissing as missing:
            problems = [f"the opt-out list {missing} is missing"]
        if a.subject:
            problems += lint(a.subject, whole_message=False)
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
        "subject": normalize(a.subject),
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
            if not isinstance(payload, dict):
                raise TypeError("not an object")
        except (ValueError, TypeError):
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
