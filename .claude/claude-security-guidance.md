# Security guidance for Mehamakor

Read by the security-guidance plugin's model reviews (MEH-4695). The rules
come from `.claude/rules/security.md`, which stays the source of truth.

- Every PUT, PATCH and DELETE on a resource checks
  `resource.owner_id == current_user.id` or `current_user.role == "admin"`
  before it changes anything. A route without that check is an IDOR.
- Uploads (`backend/app/routers/upload.py`) validate the file's first bytes
  (magic bytes), not only the extension or the MIME header.
- `JWT_SECRET_KEY` comes from the environment. Never a default or a fallback
  value outside dev, and never a longer token lifetime than `config.py` sets.
- `get_current_user` keeps its scope, token-version, password-change and
  fingerprint checks. Do not skip or weaken one to make a test pass.
- Every non-admin write route has `@limiter.limit`, every list in a request
  body has `max_length`, and every table with a FK to `producers.id` has a cap
  in `backend/app/limits.py`.
- A missing `ANTHROPIC_API_KEY` degrades AI features only, never auth.
- Never log a token, a password, a phone number or an email at INFO or above.
- The frontend never renders user text with `dangerouslySetInnerHTML`.
- Secrets never go into the repo, a commit, a PR body or a log. The repo is
  public.
- Database schema changes go through Alembic only, never raw `DROP`,
  `TRUNCATE` or `DELETE` without `WHERE`.
