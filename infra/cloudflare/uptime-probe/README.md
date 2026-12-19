# uptime-probe Worker (Cloudflare cron)

The production uptime probe of `.github/workflows/uptime.yml`, run from
Cloudflare instead of a GitHub runner (MEH-2202, 15/12/2026). On 14-15/12,
8 GitHub ticks were cancelled while they waited behind the night's CI, and the
deep checks (Places, AI, WhatsApp, email, map tiles) went up to 1.5 h unrun.
A Cloudflare cron does not queue.

- **When:** at :15 and :45 every hour (`wrangler.jsonc`), between the
  workflow's ticks.
- **What:** GET `/`, `/api/health/readiness` (200), `/api/health/ai`,
  `/whatsapp`, `/email` (200 and `"status":"ok"`), one OSM tile (200 and no
  `x-blocked`). Each check gets 3 tries, 20 s each, 5 s apart. Unlike the
  workflow's `curl --retry 2`, a wrong answer is retried too, not only a
  network error.
- **Not Google Places:** its health route makes one billable Google call per
  hit, and the workflow already spends 48 a day on it. A second probe would
  double that for a check that needs no 30-minute answer.
- **Alert:** the issue `uptime: mehamakor.co.il core probes failing` (label
  `uptime`), with the workflow's two-ticks rule: the first failing tick creates
  it closed and marked `first-failure-pending`, the second reopens it, a green
  tick closes it. Each comment lists the failing checks.
- **Not here:** the user journey (`scripts/checks/smoke_production.py`) stays
  in the workflow, under the workflow's own issue title, so a green tick of one
  never closes the other's outage.

## Deploy (once)

1. GitHub → Settings → Developer settings → Fine-grained tokens → new token:
   repository `levismadar80-ship-it/FoodMamkor` only, permission **Issues:
   Read and write**, nothing else. Expiry: the longest offered; note the date.
2. Cloudflare dashboard → Workers & Pages → Create → Worker, name
   `uptime-probe` → edit code: paste `worker.js` → Deploy.
3. The Worker → Settings → Variables and Secrets: text `GITHUB_REPO` =
   `levismadar80-ship-it/FoodMamkor`, secret `GITHUB_TOKEN` = the token.
4. Settings → Trigger events → Cron: `15,45 * * * *`.
5. Settings → Observability: turn Workers Logs on (the dashboard does not
   read `wrangler.jsonc`, and the check below reads these logs).
6. Settings → Domains & Routes: turn the `workers.dev` route off (the Worker
   has no `fetch` handler, so it answers nothing anyway).

Or, with wrangler and an API token: `npx wrangler deploy` from this folder,
then `npx wrangler secret put GITHUB_TOKEN`.

## Check after a deploy

Workers & Pages → `uptime-probe` → Logs, after the next :15 or :45: one line
`{"outcome":"ok","failures":[]}`. Settings → Trigger events shows the cron
with its last run. A wrong or expired token shows as `GitHub GET … -> 401`
in the same log. The tick then stops, and no issue is written: nothing alerts
on a dead token, so its expiry is in `docs/ACCESS.md` (expiry register), and
`uptime.yml` keeps probing as the fallback. After the first tick, also read
its CPU time in the dashboard (the free plan allows 10 ms; the Worker mostly
waits on the network, which does not count).

Tests: `frontend/__tests__/UptimeProbeWorker.test.js` (fake fetch).
