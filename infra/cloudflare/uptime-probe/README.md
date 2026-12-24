# uptime-probe Worker (Cloudflare cron)

The production uptime probe of `.github/workflows/uptime.yml`, run from
Cloudflare instead of a GitHub runner (MEH-2202, 15/12/2026). On 14-15/12,
8 GitHub ticks were cancelled while they waited behind the night's CI, and the
deep checks (Places, AI, WhatsApp, email, map tiles) went up to 1.5 h unrun.
A Cloudflare cron does not queue.

- **When:** at :15 and :45 every hour (`wrangler.jsonc`), between the
  workflow's ticks.
- **What:** GET `/`, `/api/health/readiness` (200), `/api/health/ai`,
  `/whatsapp`, `/email` (200 and `"status":"ok"`), one of our map tiles on
  `img.mehamakor.co.il` (200 and no `x-blocked`; `uptime.yml` checks the OSM
  fallback tile). Each check gets 3 tries, 20 s each, 5 s apart. Unlike the
  workflow's `curl --retry 2`, a wrong answer is retried too, not only a
  network error.
- **Not Google Places:** its health route makes one billable Google call per
  hit, and the workflow already spends 48 a day on it. A second probe would
  double that for a check that needs no 30-minute answer.
- **Alert:** the issue `uptime: mehamakor.co.il core probes failing` (label
  `uptime`), with the workflow's two-ticks rule: the first failing tick creates
  it closed and marked `first-failure-pending`, the second reopens it, a green
  tick closes it. Each comment lists the failing checks.
- **Status page:** `status.mehamakor.co.il` (Hebrew) and `/en`, served by the
  same Worker, so it still answers when the site, Vercel or Railway do not.
  It shows six parts in plain words, when they were last checked, and the
  problems of the last 90 days. One failing tick reads «בודקים שוב», two read
  «תקלה», and a result older than 75 minutes reads «לא ידוע», never «בסדר».
  After a gap of more than 75 minutes the watch starts again, so nothing is said
  about hours nobody checked. The error text itself is not shown. State: one KV
  key, `status`; if it is ever unreadable (`"page":"not saved: …"` in every log
  line), delete the key and the next tick starts a new one.
- **Cost:** nothing on the free plan. 48 KV writes a day of 1,000, one KV read
  a view of 100,000. The 100,000 requests a day are shared by every Worker in
  the account, `image-cache` included, so a flood of views here could also stop
  site images until midnight UTC. If the Workers metrics ever show one, add a
  rate-limiting rule on `status.` in Cloudflare → Security → WAF.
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
6. Storage & Databases → KV → Create namespace `uptime-status`. Then the
   Worker → Settings → Bindings → Add → KV namespace: variable `STATUS`,
   namespace `uptime-status`.
7. Settings → Domains & Routes: turn the `workers.dev` route off, then Add →
   Custom domain → `status.mehamakor.co.il` (Cloudflare adds the DNS record).

Or, with wrangler and an API token: `npx wrangler kv namespace create
uptime-status`, put its id in `wrangler.jsonc`, `npx wrangler deploy` from this
folder, then `npx wrangler secret put GITHUB_TOKEN`.

## Check after a deploy

Workers & Pages → `uptime-probe` → Logs, after the next :15 or :45: one line
`{"outcome":"ok","failures":[],"page":"saved"}`; `"page":"no-kv"` means step 6
is missing. Until that first tick `status.mehamakor.co.il` says «אין כרגע מידע
עדכני». Settings → Trigger events shows the cron
with its last run. A wrong or expired token shows as `GitHub GET … -> 401`
in the same log. The tick then stops, and no issue is written: nothing alerts
on a dead token, so its expiry is in `docs/ACCESS.md` (expiry register), and
`uptime.yml` keeps probing as the fallback. After the first tick, also read
its CPU time in the dashboard (the free plan allows 10 ms; the Worker mostly
waits on the network, which does not count).

Tests: `frontend/__tests__/UptimeProbeWorker.test.js` (fake fetch).
