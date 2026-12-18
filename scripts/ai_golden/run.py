"""
Module:   ai_golden/run
Purpose:  Run the AI readers' golden set (cases.json: real owner texts with
          the right answers) against the real model, and fail on any field
          that comes back different. MEH-4554, 10/12: the number-words bug
          shipped because every test fed the guard a model answer we wrote,
          never a real text through the real model.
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
History:  MEH-4554 (creation)
"""

from __future__ import annotations

import argparse
import json
import os
import sys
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


TIMEOUT_S = 60


class NoAnswer(Exception):
    """Staging gave no answer to check (setup, login, HTTP): exit 2."""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--staging", action="store_true")
    ap.add_argument("--only", help="run the case with this id")
    args = ap.parse_args()
    data = json.loads(CASES.read_text("utf-8"))
    if args.staging:
        import requests

        try:
            ask = _Staging().ask
        except (NoAnswer, requests.RequestException) as exc:
            print(f"NO ANSWER: staging setup failed: {exc}")
            return 2
    else:
        ask = _local
    ran = failed = no_answer = 0
    for kind in ("form_fill", "page_fill"):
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
    print(f"{ran - failed}/{ran} cases right")
    if not ran:
        return 2
    if failed and failed == no_answer:
        return 2
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
