#!/usr/bin/env python3
"""Take secrets out of Playwright test output before anyone can download it.

Module:   redact_trace_secrets
Purpose:  A Playwright trace records every request header, cookie and body. The
          repo is public, so an uploaded trace is readable by any GitHub user.
          This rewrites the given files (or every file in a given directory) in
          place, replacing each secret with «[redacted]». It opens zips inside
          zips, and the zip that the html report embeds in index.html.
What counts as a secret:
          - the value of every environment variable whose name ends in SECRET,
            PASSWORD, TOKEN or KEY (6+ characters), also JSON-, URL- and HTML-escaped;
          - every JWT. Vercel's `_vercel_jwt` cookie is one, and its payload
            holds the bypass secret itself (measured 22/12), so hiding the
            header alone would not be enough.
Does NOT: read pixels. A secret shown in a screenshot or video stays there.
Fail closed: a file that cannot be cleaned is deleted, and the exit code is 1.
Related:  frontend/e2e/_redact-reporter.ts (calls this)
History:  MEH-3607 (creation)

Usage:    python3 scripts/ci/redact_trace_secrets.py <file or directory> ...
"""

import base64
import html
import io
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
PIXELS = {".png", ".jpg", ".jpeg", ".webp", ".webm", ".mp4"}
EMBEDDED_ZIP = re.compile(rb"(data:application/zip;base64,)([A-Za-z0-9+/=]+)")
JWT = re.compile(rb"eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+")


def secret_forms(env: Mapping[str, str]) -> list[bytes]:
    """Every spelling of every secret in `env`, longest first."""
    forms: set[str] = set()
    for name, raw in env.items():
        value = raw.strip()
        if not SECRET_NAME.search(name) or len(value) < MIN_LENGTH:
            continue
        for start in (
            value,
            quote(value, safe=""),
            quote_plus(value),
            html.escape(value),
        ):
            # Escaped up to 3 times: a JSON body, inside a JSON trace line,
            # inside a report's own JSON.
            for ascii_only in (True, False):
                form = start
                for _ in range(4):
                    forms.add(form)
                    form = json.dumps(form, ensure_ascii=ascii_only)[1:-1]
    return sorted((f.encode() for f in forms), key=len, reverse=True)


def redact(data: bytes, secrets: list[bytes]) -> bytes:
    if data.startswith(b"PK\x03\x04"):
        return _redact_zip(data, secrets)

    def embedded(match: re.Match[bytes]) -> bytes:
        inner = redact(base64.b64decode(match[2]), secrets)
        return match[1] + base64.b64encode(inner)

    data = EMBEDDED_ZIP.sub(embedded, data)
    for secret in secrets:
        data = data.replace(secret, MASK)
    return JWT.sub(MASK, data)


def _redact_zip(data: bytes, secrets: list[bytes]) -> bytes:
    out = io.BytesIO()
    with (
        zipfile.ZipFile(io.BytesIO(data)) as src,
        zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst,
    ):
        for info in src.infolist():
            body = src.read(info)
            if Path(info.filename).suffix not in PIXELS:
                body = redact(body, secrets)
            dst.writestr(info.filename, body)
    return out.getvalue()


def redact_file(path: Path, secrets: list[bytes]) -> None:
    """Rewrite one file. Written beside it first, so a crash leaves no half file."""
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=".redact-")
    os.close(fd)
    tmp = Path(name)
    try:
        tmp.write_bytes(redact(path.read_bytes(), secrets))
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def _files(paths: list[str]) -> list[Path]:
    found: list[Path] = []
    for path in map(Path, paths):
        found += sorted(path.rglob("*")) if path.is_dir() else [path]
    return [f for f in found if f.is_file() and f.suffix not in PIXELS]


def main(paths: list[str], env: Mapping[str, str]) -> int:
    secrets = secret_forms(env)
    failed = 0
    for path in _files(paths):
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
