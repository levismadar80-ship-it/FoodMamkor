#!/usr/bin/env python3
"""
Module:   plain_quotes_shas
Purpose:  After plain_quotes.py, move the text pins of the site-claims ledger
          along: a pin is a sha of the Hebrew text, and only its marks changed.
Does NOT: touch a pin whose text changed in any other way. That one still
          fails SiteClaimsEnforced.test.js and needs its claims checked again.
Related:  frontend/__tests__/site-claims/, scripts/codemods/plain-quotes-all.sh.
History:  MEH-4467 (creation).
"""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

from plain_quotes import ROOT, leaves

HE = "frontend/messages/he.json"
CLAIMS = Path(ROOT) / "frontend/__tests__/site-claims"


def sha12(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:12]


def main() -> None:
    now = {".".join(p): t for p, t in leaves(json.loads((Path(ROOT) / HE).read_text(encoding="utf-8")))}
    moved: dict[tuple[str, str], str] = {}
    # The pin was taken on this branch or on staging: read the text from both.
    for ref in ("HEAD", "origin/staging"):
        run = subprocess.run(["git", "show", f"{ref}:{HE}"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
        if run.returncode:
            continue
        for path, old in leaves(json.loads(run.stdout)):
            key = ".".join(path)
            if key in now and old != now[key] and re.sub("[«»]", '"', old) == now[key]:
                moved[(key, sha12(old))] = sha12(now[key])
    count = 0
    for file in [CLAIMS / "unbacked.txt", *sorted(CLAIMS.glob("ledger*.js"))]:
        text = new = file.read_text(encoding="utf-8")
        for (key, old), sha in moved.items():
            if file.suffix == ".txt":
                new = new.replace(f"\n{key} {old}\n", f"\n{key} {sha}\n")
            elif f'"{key}"' in new:
                new = re.sub(rf'("{re.escape(key)}": \{{\s*sha: "){old}"', rf'\g<1>{sha}"', new)
        if new != text:
            count += sum(a != b for a, b in zip(text.split("\n"), new.split("\n"), strict=True))
            file.write_text(new, encoding="utf-8")
    print(f"moved {count} text pins")


if __name__ == "__main__":
    main()
