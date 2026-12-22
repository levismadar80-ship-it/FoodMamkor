# FoodMamkor

[![Coverage](https://coverage-badge.samuelcolvin.workers.dev/show/levismadar80-ship-it/FoodMamkor.svg)](https://github.com/levismadar80-ship-it/FoodMamkor/actions/workflows/pr-checks.yml)

> במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.
>
> Find food from local businesses in Israel, near home, in one place.

[mehamakor.co.il](https://mehamakor.co.il) is a hand-curated Hebrew directory of
local food businesses: farms, bakeries, cheese makers, honey, olive oil,
home kitchens and more. Every business is approved by a person before
it appears. A basic page is free; money never buys ranking, a badge or
verification. Hebrew RTL throughout.

## For AI assistants (MCP)

A public, read-only [Model Context Protocol](https://modelcontextprotocol.io/)
server, no login:

```
https://mehamakor.co.il/api/mcp
```

Tools: search the businesses, read one business, list the categories, and find
their upcoming events, experiences and workshops, open group buys, surplus-food
rescue bags and recipes. Every answer carries the page URL on the site. Details:
[docs/MCP.md](./docs/MCP.md). Registry entry:
[docs/mcp/server.json](./docs/mcp/server.json) (`il.co.mehamakor/mehamakor`, domain-verified through `/.well-known/mcp-registry-auth`).

## Stack

| Layer | Tech |
|---|---|
| Frontend | Next.js 16 (App Router) + Tailwind + Framer Motion + Leaflet |
| Backend | FastAPI + SQLAlchemy + Pydantic v2 |
| DB | PostgreSQL on Railway — stock, no PostGIS (Haversine in SQL) |
| Hosting | Vercel (frontend) + Railway (backend + DB) |
| AI | Anthropic SDK — Opus for moderation, Haiku for the support chat widget |

## Where to start

- **[CLAUDE.md](./CLAUDE.md)** — one-page entry point for contributors and Claude Code sessions
- **[docs/FEATURES.md](./docs/FEATURES.md)** — what's shipped vs. what's planned, with code paths
- **[docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)** — branch strategy, Railway/Vercel setup, cold-start guide
- **[docs/](./docs/)** — full docs index

## Branch strategy

```
feature/your-thing  ──PR──▶  staging  ──PR──▶  main
                              │                 │
                              ▼                 ▼
                     staging environment       production
```

Always branch from `staging`, never from `main`. Both `staging` and `main` are
PR-only — no direct pushes. See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for
the full setup.

Commit messages that follow `type(MEH-NNN): description` (e.g. `feat(MEH-123): add producer search`) are
auto-detected by git-cliff and generate a `docs/CHANGELOG.md` entry on every push to `staging`.

## Local dev

See [docs/DEPLOYMENT.md → Dev workflow](./docs/DEPLOYMENT.md). TL;DR:

```bash
cp .env.example .env       # then fill in JWT_SECRET_KEY + ANTHROPIC_API_KEY
docker compose up --build  # frontend on :3000, backend on :8000
```

The frontend build reads `backend/openapi.json` through a second build context, so it needs Docker Compose 2.17 or newer (`docker compose version`).

## Pre-commit hooks (MEH-496)

Install once per clone — runs `ruff` + `ruff-format` on backend changes and
`eslint` on frontend changes before each commit, mirroring the CI lint gates.

```bash
# Mac/Linux:
pip install pre-commit && pre-commit install

# Windows + Git Bash:
py -m pip install pre-commit
py -m pre_commit install

# Skip for emergency:
git commit --no-verify
```

## License

© 2026 מהמקור. All rights reserved. The source is public to read; no licence to reuse it is granted.
