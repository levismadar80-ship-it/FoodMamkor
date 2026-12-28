"""
Module:   ai_golden/run
Purpose:  Run the AI readers' golden set (cases.json: real owner texts with
          the right answers) against the real model, and fail on any field
          that comes back different. MEH-4554, 10/12: the number-words bug
          shipped because every test fed the guard a model answer we wrote,
          never a real text through the real model.
          It also asks the site's chat a few questions and looks for the
          facts in the answer (MEH-4407; staging mode only, the chat reads
          the database).
Touches:  Anthropic (local mode) or staging's own AI routes (staging mode).
Does NOT: run in PR CI. Staging mode runs weekly in
          .github/workflows/recurring-checks.yml (job ai_golden, Sundays).
Exit:     0 all right · 1 an answer was wrong · 2 no answer came back
          (login, HTTP, rate limit, a missing secret), so the weekly issue
          says which.
Usage:    local, from the repo root, with a key:
            ANTHROPIC_API_KEY=... PYTHONPATH=backend backend/.venv/bin/python scripts/ai_golden/run.py
          staging, with the demo owner (env "sapir domains"):
            python3 scripts/ai_golden/run.py --staging
          Staging mode sends 10/hour per IP at most to the owner routes.
History:  MEH-4554 (creation); MEH-4407 (the chat's questions);
          26/12 (the dashboard assistant's questions, on what the guides say)
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

CASES = Path(__file__).with_name("cases.json")
STAGING = "https://staging.mehamakor.co.il"


def _local(kind: str, case: dict[str, Any]) -> dict[str, Any] | None:
    if kind == "form_fill":
        from app.services import form_filler

        return form_filler.fill(case["form"], case["text"], {})
    from app.services import page_filler

    draft = page_filler.read_page(case["text"], [])
    return None if draft is None else draft.model_dump()


class _Staging:
    """The demo owner's session on staging. The bypass header goes to the
    staging host only, never to a redirect elsewhere (testing.md, MEH-3607)."""

    def __init__(self) -> None:
        import requests

        self.http = requests.Session()
        self.http.headers["User-Agent"] = "mehamakor-ai-golden"
        missing = []
        if not os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET"):
            missing.append("VERCEL_AUTOMATION_BYPASS_SECRET")
        if not os.environ.get("DEMO_OWNER_PASSWORD"):
            missing.append("DEMO_OWNER_PASSWORD")
        if missing:
            raise NoAnswer(f"secret not set: {', '.join(missing)}")
        secret = os.environ["VERCEL_AUTOMATION_BYPASS_SECRET"]
        r = self.http.get(
            f"{STAGING}/he",
            headers={
                "x-vercel-protection-bypass": secret,
                "x-vercel-set-bypass-cookie": "true",
            },
            allow_redirects=False,
            timeout=TIMEOUT_S,
        )
        r.raise_for_status()
        login = self.http.post(
            f"{STAGING}/api/auth/login",
            json={
                "email": "demo-owner@example.com",
                "password": os.environ["DEMO_OWNER_PASSWORD"],
            },
            timeout=TIMEOUT_S,
        )
        login.raise_for_status()
        # The API reads the JWT from the Authorization header, not a cookie
        # (the SPA keeps it in localStorage, global-setup.ts does the same).
        # The fingerprint cookie the login set stays in this session.
        self.http.headers["Authorization"] = f"Bearer {login.json()['access_token']}"

    def ask(self, kind: str, case: dict[str, Any]) -> dict[str, Any] | None:
        path = (
            f"/api/producers/me/ai-fill/{case['form']}"
            if kind == "form_fill"
            else "/api/producers/me/page-fill/read"
        )
        r = self.http.post(
            f"{STAGING}{path}", json={"text": case["text"]}, timeout=TIMEOUT_S
        )
        if r.status_code != 200:
            print(f"  HTTP {r.status_code} {r.text[:200]}")
            return None
        body: dict[str, Any] = r.json()
        return body.get("draft", body)

    def chat(self, question: str) -> str | None:
        """What a visitor who is not signed in gets."""
        r = self.http.post(
            f"{STAGING}/api/chat",
            json={"messages": [{"role": "user", "content": question}]},
            headers={"Authorization": None},
            timeout=TIMEOUT_S,
        )
        if r.status_code != 200:
            print(f"  HTTP {r.status_code} {r.text[:200]}")
            return None
        return str(r.json()["reply"])

    def owner_chat(self, question: str) -> str | None:
        """What the demo owner gets from the dashboard assistant. Nothing is
        saved: a change waits for POST /chat/owner/confirm, never sent here."""
        r = self.http.post(
            f"{STAGING}/api/chat/owner",
            json={"messages": [{"role": "user", "content": question}]},
            timeout=TIMEOUT_S,
        )
        if r.status_code != 200:
            print(f"  HTTP {r.status_code} {r.text[:200]}")
            return None
        return str(r.json()["reply"])


TIMEOUT_S = 60
# The chat's own limit is 10 questions a minute.
CHAT_PAUSE_S = 7
# The chat's two «try again later» replies: no answer, not a wrong one.
CHAT_IS_DOWN = ("העוזרת לא זמינה כרגע", "משהו השתבש בצד שלי")


class NoAnswer(Exception):
    """Staging gave no answer to check (setup, login, HTTP): exit 2."""


def _claims(words: str, reply: str) -> bool:
    """Whether the answer says the words as a claim. «לא שאנחנו מפקחים» denies
    them: a right answer was marked wrong on 28/12/2026 (issue 8200).
    «לא שאנחנו מפקחים רק על X, אלא גם על Y» claims them, so a sentence that
    goes on with one of these words is a finding, denied or not."""
    for m in re.finditer(re.escape(words) + r"(?=([^.!?\n]*))", reply):
        denied = re.search(r"\bלא ש$", reply[: m.start()])
        if not denied or re.search(r"\b(רק|אלא|גם)\b", m[1]):
            return True
    return False


def chat_problems(case: dict[str, Any], reply: str) -> list[str]:
    """What is missing from an answer, and what must not be in it."""
    return [
        f"does not say {' / '.join(words)}"
        for words in case["says"]
        if not any(w in reply for w in words)
    ] + [f"says «{w}»" for w in case["never"] if _claims(w, reply)]


def ask_chat(
    cases: list[dict[str, Any]], chat: Callable[[str], str | None], pause: float
) -> tuple[int, int, int]:
    """(asked, wrong, of these with no answer at all)."""
    failed = no_answer = 0
    for i, case in enumerate(cases):
        if i:
            time.sleep(pause)
        reply = chat(case["question"])
        if reply is None or any(down in reply for down in CHAT_IS_DOWN):
            failed += 1
            no_answer += 1
            print(f"FAIL {case['id']}: no answer (HTTP, ceiling or the robot check)")
            continue
        problems = chat_problems(case, reply)
        failed += bool(problems)
        print(f"{'FAIL' if problems else 'ok  '} {case['id']}")
        if problems:
            print(
                f"     {'; '.join(problems)}\n     asked: {case['question']}\n     got: {reply}"
            )
    return len(cases), failed, no_answer


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--staging", action="store_true")
    ap.add_argument("--only", help="run the case with this id")
    ap.add_argument(
        "--chat", action="store_true", help="only the questions to the two chats"
    )
    args = ap.parse_args()
    if args.chat and not args.staging:
        ap.error("--chat needs --staging")
    data = json.loads(CASES.read_text("utf-8"))
    if args.staging:
        import requests

        try:
            staging = _Staging()
            ask = staging.ask
        except (NoAnswer, requests.RequestException) as exc:
            print(f"NO ANSWER: staging setup failed: {exc}")
            return 2
    else:
        ask = _local
    ran = failed = no_answer = 0
    for kind in () if args.chat else ("form_fill", "page_fill"):
        for case in data[kind]:
            if args.only and case["id"] != args.only:
                continue
            ran += 1
            got = ask(kind, case)
            if got is None:
                failed += 1
                no_answer += 1
                print(f"FAIL {case['id']}: no answer (key, ceiling or HTTP)")
                continue
            bad = {
                k: (v, got.get(k)) for k, v in case["expect"].items() if got.get(k) != v
            }
            failed += bool(bad)
            print(
                f"{'FAIL' if bad else 'ok  '} {case['id']}"
                + "".join(
                    f"\n     {k}: expected {e!r}, got {g!r}"
                    for k, (e, g) in bad.items()
                )
            )
    if args.staging:
        for kind, chat in (("chat", staging.chat), ("owner_chat", staging.owner_chat)):
            questions = [c for c in data[kind] if args.only in (None, c["id"])]
            asked, wrong, silent = ask_chat(questions, chat, CHAT_PAUSE_S)
            ran, failed, no_answer = ran + asked, failed + wrong, no_answer + silent
    print(f"{ran - failed}/{ran} cases right")
    if not ran:
        return 2
    if failed and failed == no_answer:
        return 2
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
