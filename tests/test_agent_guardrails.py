"""
Module:   test_agent_guardrails (MEH-4377)
Purpose:  Runs the real hook script (.claude/hooks/agent_guardrails.py) and the
          real installer as subprocesses with hook-shaped JSON, and asserts the
          exit code and what they wrote. Every rule has a red case and a green
          case built from the same input, so a rule that stopped firing goes red.
Touches:  a tmp AGENT_GUARD_DIR only (opt-outs are invented names and numbers).
Related:  .claude/hooks/agent_guardrails.py · .claude/hooks/install_thread_settings.py
"""

from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
# AGENT_GUARD_SCRIPT lets a session check a prepared hook patch from a scratch
# copy, because threads may not write .claude/hooks/** (MEH-4467).
GUARD = Path(
    os.environ.get("AGENT_GUARD_SCRIPT")
    or REPO / ".claude" / "hooks" / "agent_guardrails.py"
)
INSTALL = REPO / ".claude" / "hooks" / "install_thread_settings.py"
# The banned phrases the CI guards read; the gate must read the same file.
PHRASES = REPO / "scripts" / "checks" / "outreach-banned-phrases.txt"

CLEAN = (
    "שלום, ראיתי את העמוד שלכם ושמחה לספר שהכנו לכם עמוד במהמקור. אשמח לשמוע מה דעתכם."
)
SID = "session-test-1"
OPTED_NAME = "משק הדוגמה"
OPTED_PHONE = "050-111-2233"
# The approved first-offer wordings (outreach skill, references/messages.md):
# nusach 1 and nusach 3 carry the draft link (/v/) and ask for «מאשרים»; the
# ownership link (/c/) goes in a later message (3ב), after the business answered.
V_LINK = "https://mehamakor.co.il/v/abcdefghijkl"
C_LINK = "https://mehamakor.co.il/c/abcdefghijkl"
NUSACH_1 = (
    "היי דנה, אני ספיר, המייסדת של מהמקור (mehamakor.co.il), אתר שבו אנשים מוצאים"
    " אוכל מבתי עסק מקומיים קרוב לבית. ראיתי את הלחמים שלכם, והכנתי לכם עמוד לדוגמה"
    f" מתוך האינסטגרם שלכם: {V_LINK}\n"
    "העמוד עוד לא באתר. אם תרצו שיעלה, כתבו לי \"מאשרים\", ואם משהו לא מדויק, אתקן."
    " הלקוחות פונים אליכם ישירות.\n"
    'להסרה: כתבו "הסירו" או contact@mehamakor.co.il'
)
NUSACH_3 = (
    "היי דנה, כאן ספיר ממהמקור. הכנתי לכם עמוד באתר מתוך האינסטגרם שלכם, ככה הוא"
    f" ייראה: {V_LINK}\n"
    "העמוד עוד לא באתר, ורק מי שיש לו את הקישור רואה אותו. אם הכול נכון, כתבו לי"
    " \"מאשרים\" ואעלה אותו. אם משהו לא מדויק, אתקן."
)
NUSACH_3B = (
    "אם תרצו לערוך את העמוד בעצמכם ולקבל אותו לחשבון שלכם, זה הקישור לבעלות על"
    f" העמוד: {C_LINK}"
)
GMAIL_OPS = ("send_message", "reply", "forward")


@pytest.fixture
def guard(tmp_path: Path) -> Path:
    (tmp_path / "opt-outs.txt").write_text(
        f"# test list\n{OPTED_NAME}\n{OPTED_PHONE}  # same business\n",
        encoding="utf-8",
    )
    return tmp_path


def _env(tmp: Path, session: str = SID) -> dict:
    env = dict(os.environ)
    env["AGENT_GUARD_DIR"] = str(tmp)
    env["CLAUDE_CODE_SESSION_ID"] = session
    env.setdefault("AGENT_GUARD_PHRASES", str(PHRASES))
    return env


def run(
    tmp: Path, *args: str, stdin: str = "", session: str = SID
) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(GUARD), *args],
        input=stdin,
        capture_output=True,
        text=True,
        env=_env(tmp, session),
        check=False,
    )


def hook(
    tmp: Path, cmd: str, tool: str, tool_input, session: str = SID
) -> subprocess.CompletedProcess:
    payload = {
        "session_id": session,
        "hook_event_name": "PreToolUse",
        "tool_name": tool,
        "tool_input": tool_input,
    }
    return run(tmp, cmd, stdin=json.dumps(payload, ensure_ascii=False))


def gate(tmp: Path, tool: str, tool_input, session: str = SID) -> int:
    return hook(tmp, "gate", tool, tool_input, session).returncode


def mark(tmp: Path, skill: str = "hebrew-human-comments", session: str = SID) -> None:
    assert hook(tmp, "mark-skill", "Skill", {"skill": skill}, session).returncode == 0


def approve_text(
    tmp: Path, text: str, kind: str = "message", session: str = SID, subject: str = ""
) -> subprocess.CompletedProcess:
    f = tmp / "draft.txt"
    f.write_text(text, encoding="utf-8")
    extra = ["--subject", subject] if subject else []
    return run(
        tmp,
        "approve",
        "--kind",
        kind,
        "--approved-by",
        "cmsg_TEST1",
        "--quote",
        "מאשרת",
        "--text-file",
        str(f),
        *extra,
        session=session,
    )


def approve_ref(tmp: Path, *refs: str) -> subprocess.CompletedProcess:
    args = ["approve", "--kind", "ref", "--approved-by", "cmsg_TEST1", "--quote", "כן"]
    for r in refs:
        args += ["--ref", r]
    return run(tmp, *args)


def approved(tmp: Path, text: str = CLEAN, subject: str = "") -> None:
    mark(tmp)
    r = approve_text(tmp, text, subject=subject)
    assert r.returncode == 0, r.stderr


def open_tab(tmp: Path, tab: int, url: str) -> None:
    assert gate(tmp, "mcp__claude-in-chrome__navigate", {"tabId": tab, "url": url}) == 0


def gmail(op: str, body: str, **extra) -> tuple[str, dict]:
    ti = {"to": ["someone@example.com"], "body": body}
    if op == "forward":
        ti = {"to": ["someone@example.com"], "forwardText": body, "messageId": "m1"}
    ti.update(extra)
    return f"mcp__Gmail__{op}", ti


# ---------------------------------------------------------------------------
# lint
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "needle"),
    [
        (CLEAN + " 😊", "emoji"),
        ("1⃣ " + CLEAN, "emoji"),  # keycap digit, the WhatsApp list trick
        (CLEAN + "!", "exclamation"),
        ("אנחנו מחפשים יצרנים מקומיים לאתר שלנו", "yatzran"),
        ("כאן שכנות מבשלות לכם כל יום", "home-cooking"),
        ("זה marketplace לאוכל", "marketplace"),
        # a draft link in a message that asks nothing: not nusach 1 or 3
        (f"העמוד שלכם: {V_LINK}", "מאשרים"),
        # both links in one message: one link per message (כלל הרצף)
        (f"{NUSACH_3}\n{NUSACH_3B}", "one link per message"),
        # «מאשרים» only counts as the quoted ask, not the verb in nusach 3ג
        (f"לקוחות שולחים הזמנה, ואתם מאשרים ומקבלים את התשלום. {V_LINK}", "מאשרים"),
        (f"שלום {OPTED_NAME}, הכנו לכם עמוד", "opted-out"),
        ("שלום, המספר +972 50 111 2233 שלכם", "opted-out"),
    ],
)
def test_lint_flags_each_rule(guard: Path, text: str, needle: str) -> None:
    r = run(guard, "lint", stdin=text)
    assert r.returncode == 1
    assert needle in r.stdout


def _phrase_rows() -> list[tuple[str, str]]:
    rows = []
    for line in PHRASES.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#") and "\t" in line:
            rule_id, pattern = line.split("\t", 1)
            rows.append((rule_id.strip(), pattern.strip()))
    return rows


def _alternatives() -> list[tuple[str, str]]:
    # Every alternative of every row, as plain text a message could contain
    # (the rows use only top-level «|», an optional «s?» and «\b»).
    out = []
    for rule_id, pattern in _phrase_rows():
        for alt in pattern.split("|"):
            out.append((rule_id, alt.replace("?", "").replace("\\b", "")))
    return out


@pytest.mark.parametrize(("rule_id", "phrase"), _alternatives())
def test_lint_flags_every_phrase_the_ci_guards_ban(
    guard: Path, rule_id: str, phrase: str
) -> None:
    # Sapir 20/12/2026: the send gate checks the same list CI reads, so a
    # phrase added to the file is refused at send time with no code change.
    r = run(guard, "lint", stdin=f"היי דנה, {phrase} ושאר העמוד נשאר כמו שהוא")
    assert r.returncode == 1, (rule_id, r.stdout)
    assert f"banned phrase [{rule_id}]" in r.stdout


def _ci_guard(rule_id: str) -> str:
    return "fee-promise-guard.sh" if rule_id.startswith("fee-") else "outreach-wording-guard.sh"


@pytest.mark.parametrize(("rule_id", "phrase"), _alternatives())
def test_each_ci_guard_flags_every_phrase(
    tmp_path: Path, rule_id: str, phrase: str
) -> None:
    # The gate and CI must refuse the same text; a row the shell reads
    # differently from Python would pass one and block the other.
    msg = tmp_path / "msg.md"
    msg.write_text(f"> היי דנה, {phrase} ושאר העמוד נשאר\n", encoding="utf-8")
    sh = REPO / "scripts" / "checks" / _ci_guard(rule_id)
    r = subprocess.run(["bash", str(sh), str(msg)], capture_output=True, text=True)
    assert r.returncode == 1, (rule_id, phrase, r.stdout, r.stderr)


def _guard_copy(tmp_path: Path, guard_sh: str, phrases: bytes) -> Path:
    checks = tmp_path / "scripts" / "checks"
    checks.mkdir(parents=True)
    (checks / guard_sh).write_bytes((REPO / "scripts" / "checks" / guard_sh).read_bytes())
    (checks / "outreach-banned-phrases.txt").write_bytes(phrases)
    return checks / guard_sh


def test_ci_guards_read_crlf_and_indented_comments_like_the_gate(tmp_path: Path) -> None:
    # Review of #7010: awk kept the «\r» of a CRLF file, so the last
    # alternative («commission-free\r») stopped matching while Python
    # stripped it; an indented «#» line was read as a row.
    phrases = b"  # indented comment\twith a tab\r\nfee-x\tzero fees|commission-free\r\n"
    sh = _guard_copy(tmp_path, "fee-promise-guard.sh", phrases)
    msg = tmp_path / "msg.md"
    msg.write_text("Commission-free, always.\n", encoding="utf-8")
    r = subprocess.run(["bash", str(sh), str(msg)], capture_output=True, text=True)
    assert r.returncode == 1, r.stdout
    assert "Commission-free" in r.stdout


@pytest.mark.parametrize("guard_sh", ["outreach-wording-guard.sh", "fee-promise-guard.sh"])
def test_ci_guards_fail_closed_on_a_row_grep_cannot_compile(
    tmp_path: Path, guard_sh: str
) -> None:
    # grep -E exits 2 on «(unclosed», which «if grep -q» reads as no match;
    # the gate raises on the same row, so the guard must fail too.
    phrases = b"x\t(unclosed\nfee-x\t(unclosed\n"
    sh = _guard_copy(tmp_path, guard_sh, phrases)
    msg = tmp_path / "msg.md"
    msg.write_text("> nothing banned here\n", encoding="utf-8")
    r = subprocess.run(["bash", str(sh), str(msg)], capture_output=True, text=True)
    assert r.returncode == 1, r.stdout
    assert "not a valid ERE" in r.stdout


def test_the_phrase_list_feeds_both_ci_guards() -> None:
    ids = [rule_id for rule_id, _ in _phrase_rows()]
    assert any(i.startswith("fee-") for i in ids)  # fee-promise-guard.sh
    assert any(not i.startswith("fee-") for i in ids)  # outreach-wording-guard.sh
    for guard_sh in ("outreach-wording-guard.sh", "fee-promise-guard.sh"):
        assert "outreach-banned-phrases.txt" in (
            REPO / "scripts" / "checks" / guard_sh
        ).read_text(encoding="utf-8")


def test_missing_phrase_list_fails_closed(guard: Path) -> None:
    env = _env(guard)
    env["AGENT_GUARD_PHRASES"] = str(guard / "no-such-file.txt")
    r = subprocess.run(
        [sys.executable, str(GUARD), "lint"],
        input=CLEAN,
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    assert r.returncode == 1
    assert "banned-phrase list missing" in r.stdout


def test_lint_passes_clean_text_and_its_carve_outs(guard: Path) -> None:
    for text in (
        CLEAN,
        "יש לנו רישיון יצרן בתוקף",
        NUSACH_1,  # a first offer carries only the /v/ link (MEH-4467)
        NUSACH_3,
        NUSACH_3B,  # the ownership link alone, after the business answered
        "שלום, משק הדוגמהות הוא שם אחר",  # whole-word match only
    ):
        r = run(guard, "lint", stdin=text)
        assert r.returncode == 0, (text, r.stdout)


# ---------------------------------------------------------------------------
# approve: the writing skill, per session and per kind
# ---------------------------------------------------------------------------


def test_approve_requires_the_writing_skill_in_this_session(guard: Path) -> None:
    assert approve_text(guard, CLEAN).returncode == 2
    mark(guard)
    assert approve_text(guard, CLEAN).returncode == 0


def test_skill_from_another_session_does_not_count(guard: Path) -> None:
    mark(guard, session="other-session")
    assert approve_text(guard, CLEAN).returncode == 2


def test_post_needs_the_instagram_skill(guard: Path) -> None:
    mark(guard)  # the message skill is not enough for a post
    assert approve_text(guard, CLEAN, kind="post").returncode == 2
    mark(guard, "anthropic-skills:mehamakor-instagram-posts")
    assert approve_text(guard, CLEAN, kind="post").returncode == 0


def test_approve_refuses_text_that_breaks_rules(guard: Path) -> None:
    mark(guard)
    r = approve_text(guard, CLEAN + "!")
    assert r.returncode == 2
    assert not (guard / "approvals.jsonl").exists()


def test_mark_skill_sanitizes_the_session_id(guard: Path) -> None:
    mark(guard, session="../../evil")
    files = list((guard / "sessions").iterdir())
    assert [f.name for f in files] == ["______evil.skills"]


# ---------------------------------------------------------------------------
# Gmail
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("op", GMAIL_OPS)
def test_gmail_blocked_without_approval_then_allowed(guard: Path, op: str) -> None:
    tool, ti = gmail(op, CLEAN)
    assert gate(guard, tool, ti) == 2
    approved(guard)
    assert gate(guard, tool, ti) == 0


def test_gmail_needs_the_exact_text_not_a_part(guard: Path) -> None:
    approved(guard, CLEAN + " ועוד משפט שאושר.")
    assert gate(guard, *gmail("send_message", CLEAN)) == 2


def test_gmail_subject_must_be_approved_and_clean(guard: Path) -> None:
    approved(guard, subject="עמוד במהמקור")
    assert gate(guard, *gmail("send_message", CLEAN, subject="עמוד במהמקור")) == 0
    assert gate(guard, *gmail("send_message", CLEAN, subject="נושא אחר")) == 2
    assert gate(guard, *gmail("send_message", CLEAN, subject="עמוד במהמקור!")) == 2
    mark(guard)
    assert approve_text(guard, CLEAN, subject="שלום!").returncode == 2


def test_gmail_html_body_beside_an_approved_body_is_checked(guard: Path) -> None:
    approved(guard)
    ti = {"to": ["a@b.c"], "body": CLEAN, "htmlBody": "<p>טקסט אחר שלא אושר בכלל</p>"}
    assert gate(guard, "mcp__Gmail__send_message", ti) == 2
    assert (
        gate(guard, "mcp__Gmail__send_message", {**ti, "htmlBody": f"<p>{CLEAN}</p>"})
        == 0
    )


def test_bare_forward_needs_its_message_approved(guard: Path) -> None:
    ti = {"to": ["a@b.c"], "messageId": "m77"}
    assert gate(guard, "mcp__Gmail__forward", ti) == 2
    assert approve_ref(guard, "forward:m77").returncode == 0
    assert gate(guard, "mcp__Gmail__forward", ti) == 0
    assert gate(guard, "mcp__Gmail__forward", {**ti, "messageId": "m78"}) == 2


def test_gmail_draft_id_and_empty_body_are_refused(guard: Path) -> None:
    approved(guard)
    # refused even when the body beside it is approved: the draft's text is unseen
    with_body = {"draftId": "d1", "to": ["a@b.c"], "body": CLEAN}
    assert gate(guard, "mcp__Gmail__send_message", with_body) == 2
    assert gate(guard, "mcp__Gmail__send_message", {"to": ["a@b.c"], "body": ""}) == 2


def test_an_approved_post_does_not_approve_a_message(guard: Path) -> None:
    mark(guard, "mehamakor-instagram-posts")
    assert approve_text(guard, CLEAN, kind="post").returncode == 0
    assert gate(guard, *gmail("send_message", CLEAN)) == 2


def test_gate_lints_even_an_approved_text(guard: Path) -> None:
    approved(guard)
    ledger = guard / "approvals.jsonl"
    entry = json.loads(ledger.read_text(encoding="utf-8"))
    entry["text"] = CLEAN + " 😊"  # a hand-edited ledger still can't carry an emoji out
    ledger.write_text(json.dumps(entry, ensure_ascii=False) + "\n", encoding="utf-8")
    assert gate(guard, *gmail("send_message", CLEAN + " 😊")) == 2


def test_approval_expires(guard: Path) -> None:
    approved(guard)
    ledger = guard / "approvals.jsonl"
    entry = json.loads(ledger.read_text(encoding="utf-8"))
    old = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=49)
    entry["ts"] = old.isoformat(timespec="seconds")
    ledger.write_text(json.dumps(entry, ensure_ascii=False) + "\n", encoding="utf-8")
    assert gate(guard, *gmail("send_message", CLEAN)) == 2


# ---------------------------------------------------------------------------
# Chrome
# ---------------------------------------------------------------------------

TYPE = "mcp__claude-in-chrome__computer"


def test_typing_a_message_on_whatsapp_needs_approval(guard: Path) -> None:
    open_tab(guard, 7, "https://web.whatsapp.com/")
    ti = {"tabId": 7, "action": "type", "text": CLEAN}
    assert gate(guard, TYPE, ti) == 2
    approved(guard)
    assert gate(guard, TYPE, ti) == 0
    # a typed fragment of the approved text is fine, an unapproved one is not
    assert gate(guard, TYPE, {**ti, "text": CLEAN[:30]}) == 0
    assert gate(guard, TYPE, {**ti, "text": "טקסט אחר לגמרי שלא אושר"}) == 2


def test_an_approved_first_offer_can_be_typed_on_whatsapp(guard: Path) -> None:
    # MEH-4467: before, the /v/-needs-/c/ rule refused nusach 1 even when approved.
    open_tab(guard, 7, "https://web.whatsapp.com/")
    ti = {"tabId": 7, "action": "type", "text": NUSACH_1}
    assert gate(guard, TYPE, ti) == 2  # still needs Sapir's approval
    approved(guard, NUSACH_1)
    assert gate(guard, TYPE, ti) == 0
    # the opt-out check still runs on a first offer
    blocked = NUSACH_1.replace("דנה", OPTED_NAME)
    r = hook(guard, "gate", TYPE, {**ti, "text": blocked})
    assert r.returncode == 2
    assert "asked to be removed" in r.stderr  # the opt-out fired, not the ledger


def test_a_typed_fragment_with_a_draft_link_skips_the_page_link_rule(
    guard: Path,
) -> None:
    # a fragment is part of an approved whole; the rule needs the whole text
    open_tab(guard, 7, "https://web.whatsapp.com/")
    approved(guard, NUSACH_1)
    fragment = NUSACH_1[NUSACH_1.index("והכנתי") : NUSACH_1.index(V_LINK) + len(V_LINK)]
    assert gate(guard, TYPE, {"tabId": 7, "action": "type", "text": fragment}) == 0


def test_a_short_contact_search_is_not_a_message(guard: Path) -> None:
    open_tab(guard, 7, "https://web.whatsapp.com/")
    assert gate(guard, TYPE, {"tabId": 7, "action": "type", "text": "דני"}) == 0
    # short, but still a message that breaks the rules
    assert gate(guard, TYPE, {"tabId": 7, "action": "type", "text": "תודה!"}) == 2
    assert gate(guard, TYPE, {"tabId": 7, "action": "type", "text": "תודה ⏰"}) == 2


@pytest.mark.parametrize(
    "url",
    ["web.whatsapp.com", "https://m.me/someone", "https://bit.ly/x1", "back"],
    ids=["no-scheme", "m.me", "short-link", "back"],
)
def test_typing_after_any_unlisted_or_unknown_site_is_gated(
    guard: Path, url: str
) -> None:
    open_tab(guard, 7, "https://mehamakor.co.il/admin")
    open_tab(guard, 7, url)
    assert gate(guard, TYPE, {"tabId": 7, "action": "type", "text": CLEAN}) == 2


def test_admin_tab_is_not_gated_but_an_unknown_tab_is(guard: Path) -> None:
    open_tab(guard, 3, "https://mehamakor.co.il/admin/producers/x/edit")
    ti = {"tabId": 3, "action": "type", "text": CLEAN}
    assert gate(guard, TYPE, ti) == 0
    assert gate(guard, TYPE, {**ti, "tabId": 99}) == 2  # never navigated: fail-closed


def test_a_scheme_less_safe_url_is_still_safe(guard: Path) -> None:
    open_tab(guard, 3, "mehamakor.co.il/admin")
    assert gate(guard, TYPE, {"tabId": 3, "action": "type", "text": CLEAN}) == 0


def test_cloudflare_dashboard_is_safe_but_lookalikes_are_not(guard: Path) -> None:
    # MEH-4377 (Sapir 15/12): the uptime Worker is set up in the Cloudflare
    # dashboard. Only dash.cloudflare.com is safe; a host that merely contains
    # it is still a site that can send.
    open_tab(guard, 3, "https://dash.cloudflare.com/abc/workers-and-pages/create")
    assert gate(guard, TYPE, {"tabId": 3, "action": "type", "text": CLEAN}) == 0
    open_tab(guard, 4, "https://dash.cloudflare.com.evil.example/")
    assert gate(guard, TYPE, {"tabId": 4, "action": "type", "text": CLEAN}) == 2
    open_tab(guard, 5, "https://community.cloudflare.com/")
    assert gate(guard, TYPE, {"tabId": 5, "action": "type", "text": CLEAN}) == 2
    open_tab(guard, 6, "https://evildash.cloudflare.com/")
    assert gate(guard, TYPE, {"tabId": 6, "action": "type", "text": CLEAN}) == 2


def test_apps_script_editor_is_safe_but_lookalikes_are_not(guard: Path) -> None:
    # MEH-4776 (Sapir 22/12, decision card): the outreach-queue script is
    # pasted into the leads sheet's Apps Script editor through Chrome. Only
    # script.google.com is safe; a host that merely contains it is not.
    open_tab(guard, 3, "https://script.google.com/u/0/home/projects/abc/edit")
    assert gate(guard, TYPE, {"tabId": 3, "action": "type", "text": CLEAN}) == 0
    open_tab(guard, 4, "https://script.google.com.evil.example/")
    assert gate(guard, TYPE, {"tabId": 4, "action": "type", "text": CLEAN}) == 2
    open_tab(guard, 5, "https://evilscript.google.com/")
    assert gate(guard, TYPE, {"tabId": 5, "action": "type", "text": CLEAN}) == 2


def test_javascript_english_text_into_the_editor_is_gated(guard: Path) -> None:
    open_tab(guard, 7, "https://web.whatsapp.com/")
    js = {
        "tabId": 7,
        "text": "document.execCommand('insertText', false, 'Hello there, new page')",
    }
    assert gate(guard, "mcp__claude-in-chrome__javascript_tool", js) == 2
    plain = {
        "tabId": 7,
        "text": "document.querySelector('div[contenteditable]').focus()",
    }
    assert gate(guard, "mcp__claude-in-chrome__javascript_tool", plain) == 0


def test_form_input_and_javascript_are_gated(guard: Path) -> None:
    open_tab(guard, 7, "https://web.whatsapp.com/")
    fi = {"tabId": 7, "ref": "r1", "value": CLEAN}
    js = {"tabId": 7, "text": f"document.execCommand('insertText', false, '{CLEAN}')"}
    assert gate(guard, "mcp__claude-in-chrome__form_input", fi) == 2
    assert gate(guard, "mcp__claude-in-chrome__javascript_tool", js) == 2
    approved(guard)
    assert gate(guard, "mcp__claude-in-chrome__form_input", fi) == 0
    assert gate(guard, "mcp__claude-in-chrome__javascript_tool", js) == 0


def test_browser_batch_is_expanded(guard: Path) -> None:
    open_tab(guard, 7, "https://web.whatsapp.com/")
    batch = {
        "actions": [
            {"name": "computer", "input": {"tabId": 7, "action": "left_click"}},
            {
                "name": "computer",
                "input": {"tabId": 7, "action": "type", "text": CLEAN},
            },
        ]
    }
    assert gate(guard, "mcp__claude-in-chrome__browser_batch", batch) == 2
    approved(guard)
    assert gate(guard, "mcp__claude-in-chrome__browser_batch", batch) == 0


def test_wa_me_link_with_text_is_a_message(guard: Path) -> None:
    from urllib.parse import quote

    url = "https://wa.me/972500000000?text=" + quote(CLEAN)
    nav = {"tabId": 4, "url": url}
    assert gate(guard, "mcp__claude-in-chrome__navigate", nav) == 2
    approved(guard)
    assert gate(guard, "mcp__claude-in-chrome__navigate", nav) == 0


@pytest.mark.parametrize(
    ("tool", "ti"),
    [
        (
            "mcp__claude-in-chrome__navigate",
            {"tabId": 4, "url": "https://web.whatsapp.com/send?phone=972501112233"},
        ),
        ("mcp__Gmail__send_message", {"to": ["a@b.c"], "body": f"שלום {OPTED_NAME}"}),
        (TYPE, {"tabId": 7, "action": "type", "text": "משק הדוגמה"}),
    ],
    ids=["navigate-to-phone", "email-names-it", "contact-search"],
)
def test_opt_out_blocks_every_route(guard: Path, tool: str, ti: dict) -> None:
    open_tab(guard, 7, "https://web.whatsapp.com/")
    r = hook(guard, "gate", tool, ti)
    assert r.returncode == 2
    assert (
        "asked to be removed" in r.stderr
    )  # the opt-out fired, not a missing approval


def test_opt_out_name_with_a_hebrew_prefix_is_caught(guard: Path) -> None:
    text = "שלום, פנינו למשק הדוגמה בשבוע שעבר ושמחנו לשמוע מכם."
    assert run(guard, "lint", stdin=text).returncode == 1
    r = hook(guard, "gate", "mcp__Gmail__send_message", {"to": ["a@b.c"], "body": text})
    assert "asked to be removed" in r.stderr


def test_missing_opt_out_list_fails_closed(tmp_path: Path) -> None:
    nav = {"tabId": 4, "url": "https://web.whatsapp.com/send?phone=972500000000"}
    assert gate(tmp_path, "mcp__claude-in-chrome__navigate", nav) == 2
    (tmp_path / "opt-outs.txt").write_text("", encoding="utf-8")
    assert gate(tmp_path, "mcp__claude-in-chrome__navigate", nav) == 0


# ---------------------------------------------------------------------------
# Cloudinary, Metricool
# ---------------------------------------------------------------------------


def test_cloudinary_delete_is_bound_to_its_asset(guard: Path) -> None:
    tool = "mcp__Cloudinary__delete-asset"
    assert approve_ref(guard, "delete-asset:").returncode == 0  # even if recorded,
    assert gate(guard, tool, {"request": {}}) == 2  # an empty id is refused
    assert gate(guard, tool, {"request": {"asset_id": "a1"}}) == 2
    assert approve_ref(guard, "delete-asset:a1").returncode == 0
    assert gate(guard, tool, {"request": {"asset_id": "a1"}}) == 0
    assert gate(guard, tool, {"request": {"asset_id": "a2"}}) == 2


def test_cloudinary_move_and_rename_are_bound_to_both_ends(guard: Path) -> None:
    move = "mcp__Cloudinary__move-folder"
    mv = {"folder": "mehamakor/x", "move_folder_request": {"to_folder": "backup/x"}}
    assert approve_ref(guard, "move-folder:mehamakor/x->backup/x").returncode == 0
    assert gate(guard, move, mv) == 0
    other = {**mv, "move_folder_request": {"to_folder": "trash/x"}}
    assert gate(guard, move, other) == 2
    # approving the move does not approve deleting the moved folder
    assert gate(guard, "mcp__Cloudinary__delete-folder", {"folder": "backup/x"}) == 2
    ren = {"RequestBody": {"from_public_id": "p1", "to_public_id": "p2"}}
    assert gate(guard, "mcp__Cloudinary__asset-rename", ren) == 2
    assert approve_ref(guard, "asset-rename:p1->p2").returncode == 0
    assert gate(guard, "mcp__Cloudinary__asset-rename", ren) == 0


def test_metricool_post_text_is_gated(guard: Path) -> None:
    tool = "mcp__Metricool_Social_Media_Management__createScheduledPost"
    ti = {"info": json.dumps({"text": CLEAN}, ensure_ascii=False), "date": "x"}
    assert gate(guard, tool, ti) == 2
    mark(guard, "mehamakor-instagram-posts")
    assert approve_text(guard, CLEAN, kind="post").returncode == 0
    assert gate(guard, tool, ti) == 0


def test_ungated_tools_pass_and_bad_input_fails_closed(guard: Path) -> None:
    assert gate(guard, "Read", {"file_path": "/x"}) == 0
    assert gate(guard, "mcp__Gmail__search_threads", {"query": "x"}) == 0
    # a crash inside the gate must block, not allow
    assert gate(guard, "mcp__Gmail__send_message", ["not", "an", "object"]) == 2
    r = run(guard, "gate", stdin="not json")
    assert r.returncode == 2


# ---------------------------------------------------------------------------
# audit
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "secret",
    [
        "ghp_" + "a" * 30,
        "Authorization: Bearer abcdefgh12345678",
        "x-vercel-protection-bypass: s3cr3tvalue",
        '{"password": "hunter2hunter2"}',
        "https://user:pa55word@example.com/db",
    ],
)
def test_audit_redacts_secrets(guard: Path, secret: str) -> None:
    assert hook(guard, "audit", "Bash", {"command": f"echo {secret}"}).returncode == 0
    (log,) = (guard / "audit").iterdir()
    line = log.read_text(encoding="utf-8")
    assert "[REDACTED]" in line
    for part in (
        "aaaaaaaaaa",
        "abcdefgh12345678",
        "s3cr3tvalue",
        "hunter2",
        "pa55word",
    ):
        assert part not in line


def test_audit_logs_only_key_names_for_unknown_tools(guard: Path) -> None:
    ti = {"secret_payload": "תוכן פרטי מאוד", "id": 3}
    assert hook(guard, "audit", "mcp__Other__tool", ti).returncode == 0
    (log,) = (guard / "audit").iterdir()
    entry = json.loads(log.read_text(encoding="utf-8"))
    assert entry["summary"] == "keys: id,secret_payload"


# ---------------------------------------------------------------------------
# installer
# ---------------------------------------------------------------------------


def install(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(INSTALL), "--repo", str(REPO), *args],
        capture_output=True,
        text=True,
        check=False,
    )


def test_installer_against_the_real_repo_settings(tmp_path: Path) -> None:
    out = tmp_path / "home"
    assert install("--out-dir", str(out), "--check").returncode == 1
    r = install("--out-dir", str(out))
    assert r.returncode == 0, r.stderr
    data = json.loads((out / ".claude" / "settings.json").read_text(encoding="utf-8"))
    assert "Stop" not in data["hooks"]
    assert "allow" not in data["permissions"]
    text = json.dumps(data)
    assert "$CLAUDE_PROJECT_DIR" not in text
    assert "git rev-parse" not in text
    # The installer emits POSIX paths on every platform.
    assert REPO.as_posix() in text
    deny = data["permissions"]["deny"]
    repo_rules = [d for d in deny if "/**/backend/app/main.py" in d]
    assert repo_rules, "a repo-relative deny must be re-rooted"
    assert all(d.split("(", 1)[1].startswith(f"/{REPO.parent.as_posix()}/**/") for d in repo_rules)
    assert f"Edit(/{out.as_posix()}/.claude/settings.json)" in deny
    assert "Write(//mnt/project-files/agent-guardrails/**)" in deny
    assert install("--out-dir", str(out), "--check").returncode == 0


def test_installer_keeps_stop_on_request_and_never_overwrites_a_foreign_file(
    tmp_path: Path,
) -> None:
    out = tmp_path / "home"
    assert install("--out-dir", str(out), "--with-stop").returncode == 0
    data = json.loads((out / ".claude" / "settings.json").read_text(encoding="utf-8"))
    assert "Stop" in data["hooks"]
    foreign = tmp_path / "foreign"
    (foreign / ".claude").mkdir(parents=True)
    (foreign / ".claude" / "settings.json").write_text("{}", encoding="utf-8")
    assert install("--out-dir", str(foreign)).returncode == 2
    assert (foreign / ".claude" / "settings.json").read_text(encoding="utf-8") == "{}"
