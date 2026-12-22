#!/usr/bin/env python3
"""Take secrets out of Playwright test output before anyone can download it.

Module:   redact_trace_secrets
Purpose:  A Playwright trace records every request header, cookie and body. The
          repo is public, so an uploaded trace is readable by any GitHub user.
          This rewrites the given files in place, replacing each secret with
          «[redacted]».
What counts as a secret:
          - the value of every environment variable whose name ends in SECRET,
            PASSWORD, TOKEN or KEY (6+ characters), also JSON- and URL-escaped;
          - every JWT. Vercel's `_vercel_jwt` cookie is one, and its payload
            holds the bypass secret itself (measured 22/12), so hiding the
            header alone would not be enough.
Does NOT: read pixels. A secret shown in a screenshot or video stays there.
Fail closed: a file that cannot be cleaned is deleted, and the exit code is 1.
Related:  frontend/e2e/_redact-reporter.ts (calls this as each test ends)
History:  MEH-3607 (creation)

Usage:    python3 scripts/ci/redact_trace_secrets.py <file> [<file> ...]
"""

import json
import os
import re
import sys
import tempfile
import zipfile
from collections.abc import Mapping
from pathlib import Path
from urllib.parse import quote, quote_plus

MASK = b"[redacted]"
SECRET_NAME = re.compile(r"(SECRET|PASSWORD|TOKEN|KEY)$")
MIN_LENGTH = 6
JWT = re.compile(rb"eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+")


def secret_forms(env: Mapping[str, str]) -> list[bytes]:
    """Every spelling of every secret in `env`, longest first."""
    forms: set[str] = set()
    for name, raw in env.items():
        value = raw.strip()
        if not SECRET_NAME.search(name) or len(value) < MIN_LENGTH:
            continue
        escaped = json.dumps(value)[1:-1]
        forms |= {
            value,
            escaped,
            # A JSON body stored as a string inside a JSON trace line.
            json.dumps(escaped)[1:-1],
            json.dumps(value, ensure_ascii=False)[1:-1],
            quote(value, safe=""),
            quote_plus(value),
        }
    return sorted((f.encode() for f in forms), key=len, reverse=True)


def redact(data: bytes, secrets: list[bytes]) -> bytes:
    for secret in secrets:
        data = data.replace(secret, MASK)
    return JWT.sub(MASK, data)


def _redact_zip(path: Path, out: Path, secrets: list[bytes]) -> None:
    with (
        zipfile.ZipFile(path) as src,
        zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst,
    ):
        for info in src.infolist():
            dst.writestr(info.filename, redact(src.read(info), secrets))


def redact_file(path: Path, secrets: list[bytes]) -> None:
    """Rewrite one file. Written beside it first, so a crash leaves no half file."""
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=".redact-")
    os.close(fd)
    tmp = Path(name)
    try:
        if zipfile.is_zipfile(path):
            _redact_zip(path, tmp, secrets)
        else:
            tmp.write_bytes(redact(path.read_bytes(), secrets))
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def main(paths: list[str], env: Mapping[str, str]) -> int:
    secrets = secret_forms(env)
    failed = 0
    for path in map(Path, paths):
        if not path.is_file():
            continue
        try:
            if path.suffix == ".zip" and not zipfile.is_zipfile(path):
                raise zipfile.BadZipFile("not a readable zip")
            redact_file(path, secrets)
        except Exception as exc:  # noqa: BLE001 - any failure must end with no readable secret
            path.unlink(missing_ok=True)
            failed += 1
            print(f"redact: deleted {path}, could not clean it: {type(exc).__name__}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ))
