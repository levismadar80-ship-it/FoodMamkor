<!-- claude-projects-attribution: {"github_login":"sapirschnapp"} -->
_Requested by **many files are missing from the bladerfnios, devicesh pkt8** · [project thread](https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaJew8vJFtXRASkk2qk4xG67)_

## Summary

- The last 31 wrong-way imports of the server (28 kept in the list, 3 more it did not see) are gone: nothing outside the routes imports a route file, and no route imports another.
- Made by script, one commit per area: sign-in, passkey, phone code, owner invitation, photo upload, chat, routes that were called as functions, models, prices.
- Functions moved as they are. The new service files join the lists of files that owe a security review, a CVE check and the money review.

How proved: after every commit the routes, their guards and OpenAPI are identical to before. Every top-level function is the same after the move, except the import lines and the names at the call sites that the readers went through. FILL: tests, mypy, guards on the day.

## Type

- [ ] Feature
- [ ] Bug fix
- [ ] Docs / config only (skip mobile testing)
- [ ] Hotfix (direct to `main` — back-merge to `staging` immediately after)

## Reuse

Reuse: the moved functions themselves; every new file holds only what left a route file.

Business types: not relevant, no screen or answer changes.
Announced: no, nothing changes for a user.
Big sites: n/a — nothing on the screen changes
Real data: n/a — no answer changes
Existing solution: `scripts/checks/lib/import_direction.py` already holds the rule; its list goes down.
FAQ: n/a — no answer changes
Privacy: n/a — no data is read, kept or sent differently
Skills: FILL
Screenshots: no visual change

Reviewer: Opus, eight fresh readers, one per area (29/12, on the rehearsal). No change in who may do what, in a limit, in a cookie or in a price. They found seven places that kept looking at the old file (a test of the photo size cap, a test of sign-in tokens, two site tests of the chat's text, three guard lists); all fixed in this PR.
Security review: FILL, `/security-review` on the final diff
CVE check: 29/12, python-multipart 0.0.36, starlette 1.11.0, fastapi, joserfc, pyjwt, pillow, webauthn, cryptography. Starlette has two advisories fixed in 1.11.1 and 1.11.2 (a newline in a path; slow route patterns with several parameters in one part). None of our routes has such a pattern. The bump waits for hands: uv.lock is closed to Claude.

After this: the new files need lines in `backend/pyproject.toml` `[tool.mypy].files` (closed to Claude); until then mypy reads them through imports.
The count of raw Hebrew errors goes from 274 to 267 only because the counter does not follow a text imported from another file; no text was changed.

Refs MEH-4467
Remaining: the other parts of the card, each in its own PR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2b6oQCVahTg92Cz29j
