# ADR-048: The access token stays in localStorage, bound to an HttpOnly cookie

**Status:** Accepted · Supersedes ADR-017
**Date:** 2026-12-23
**Deciders:** Sapir Levi
**Source:** MEH-1641

## Context
MEH-1641 asked to move the access token to an HttpOnly cookie because a script
that reads it could enter the account. ADR-017 says the same («remains
XSS-vulnerable»). Neither mentions MEH-327: since April 2026 the token carries
the hash of a random value that lives only in the HttpOnly `__Secure-Fgp`
cookie, and `_check_fingerprint` (`backend/app/auth.py`) refuses the token
without that cookie. Measured 23/12: a token copied from a login gets 401 from
`/auth/me` and `/auth/refresh`. It also expires after 15 minutes.

## Decision
Keep the access token in localStorage, bound to the cookie, and do not move it
to a cookie. The 14-day refresh token stays in its own HttpOnly cookie, as
ADR-017 recorded. `tests/test_meh1641_stolen_token.py` holds both halves: the
stolen token is refused, and every `create_access_token` call in `backend/app`
binds the token it mints.

## Consequences
**Positive:** no change to any sign-in path and nobody is signed out. Requests
keep needing an `Authorization` header, which another site cannot make the
browser send, so no CSRF token is needed. The one exception is
`POST /auth/refresh`, which reads its cookie and relies on SameSite=Lax.
**Negative:** the server and `middleware.js` still see every visitor as a guest,
so the dashboard shows its skeleton until `/auth/me` answers.
**Not solved by either option:** a script running inside her open page can act
as her while the page is open. An HttpOnly cookie does not stop that; keeping
scripts out does (escaping, CSP; `docs/SECURITY.md`, MEH-4280).

## Alternatives considered
- Session in an HttpOnly cookie: rejected for security reasons alone, since it
  adds little over the binding, touches every sign-in path, and makes every
  write route need CSRF protection. Reopen it if a page must be rendered on the
  server for a signed-in person.
- Refusing tokens with no fingerprint claim: not done. Only our own code can
  sign a token, and the test fails on an unbound `create_access_token` call. It
  does not see a token signed directly with `jose_jwt.encode`; none exists today.
