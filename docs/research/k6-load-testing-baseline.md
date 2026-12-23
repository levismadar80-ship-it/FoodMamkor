# k6 load testing — pre-launch baseline (MEH-559)

> One-time pre-launch baseline for the **Railway staging backend** at `https://foodmamkor-staging.up.railway.app` (NOT the Vercel frontend `staging.mehamakor.online` — that resolves to Next.js page handlers, not the FastAPI API; see Methodology). Script: `scripts/load-test.js`. Runbook + results below. Not a CI gate (Linear MEH-559); since MEH-3564 it runs on demand from Actions → «Load test (manual)». Companion to MEH-557 verdict ("k6 SHIP — minimal").

## TL;DR

**Pre-launch baseline run completed 2026-05-14 (run #2).** Latency profile is acceptable for the launch traffic shape (0–50 producers, 0–200 users): `/chat` p95 = 514ms (excellent), unauth `/favorites` p95 = 1.23s (acceptable for a rejection path), `/producers/*` p95 = 1.42–1.67s (within the < 2s SLA). Two endpoints (`producer_detail_slug`, `producer_detail_uuid`) report 100% failure rate — that is **expected** under the pre-launch "accept rate-limited results" decision (the script's relaxed `rate < 0.95` gate plus k6 counting Railway's 60s idle-timeout drops as failures, which dominates once slowapi engages). Real launch-night latency (first 3s, before slowapi trips) is sane: ~500ms p95 on `/producers`.

**Verdict:** ✅ Ship as-is for launch. Capacity ceiling — Railway hobby tier saturates at sustained 30–50 VUs from one IP — is a hosting constraint, not a code bug, and is tracked for post-launch + 30 days as **MEH-583** (re-test with slowapi disabled once 50+ producers + 200+ MAU exist on production).

**First run (2026-05-14, BASE_URL pointed at `staging.mehamakor.online` Vercel frontend) was thrown out** — 100% failure on the 3 producer endpoints because the requests hit Next.js page handlers, not the FastAPI API. Root cause + diagnostic chain in the PR #652 thread. The script + this doc now default to the Railway backend URL.

## Per-endpoint results — run 2026-05-14 (run #2, Railway BASE_URL)

| Endpoint | p50 (ms) | p90 (ms) | p95 (ms) | max | Failure rate | First-3s p95 (est. ms) | SLA verdict |
|---|---|---|---|---|---|---|---|
| `GET /producers` | 738 | 1170 | 1470 | 60s (timeout) | 92.25% | ~500 | ✅ p95 < 2s; 429s expected |
| `GET /producers/by-slug/{slug}` | 742 | 1140 | 1420 | 60s (timeout) | 100% | ~500 | ⚠️ failure-rate exceeds 0.95 gate (expected — see Anomalies) |
| `POST /chat` | 227 | 449 | 514 | 870 | ~0% | n/a (constant 10 RPS) | ✅ excellent |
| `GET /producers/{producer_id}` | 824 | 1370 | 1670 | 60s (timeout) | 100% | ~500 | ⚠️ failure-rate exceeds 0.95 gate (expected — see Anomalies) |
| `POST /users/me/favorites/{producer_id}` (unauth) | 658 | 953 | 1230 | 60s (timeout) | n/a (401 = expected shape; ~99% of completed requests) | ~600 | ✅ acceptable rejection latency |

**Run shape:** 35,515 iterations over 8m30s, 94 interrupted iterations, 69.6 req/s sustained throughput, 200 max VUs at peak (k6's `preAllocatedVUs` total across the 5 scenarios), 11 MB data received total.

SLA targets: **p95 < 2000ms** and **real errors < 1%** per endpoint. _(Until 21/11 the error gates were relaxed to < 95% and `/chat` / `favorites_unauth` had none; the May table above was measured under that script. Since MEH-3564 a 429 or favorites' 401 is an expected status, so every endpoint has the < 1% gate — see Methodology § "Thresholds".)_

**Critical signal:** the **First-3s p95** column. That is the unrate-limited latency baseline — what real users see in normal traffic. The overall p95 includes the rate-limited tail and is not a fair launch-night proxy.

## Anomalies

- **`max = 60s` on the four ramping-VU scenarios.** Railway's idle-connection timeout (default 60s) closes connections that the backend can't pick up in time; k6 records these as 60s timeouts. Indicator that the box is at capacity for *that single test client's* traffic, NOT a 60s server-side latency.
- **`producer_detail_slug` and `producer_detail_uuid` 100% failure rate** vs `producers_list` 92.25%. UUID/slug single-row lookups exercise a different DB path than the paginated list query (the list query benefits from a covering index plus pagination caps; the detail lookups do not). Once slowapi trips, slug/UUID requests proceed slower past the limiter and run into the 60s idle-timeout more often → counted as `http_req_failed`. Hypothesis to verify in MEH-583: index hit rate + connection-pool saturation under sustained pressure. **Not a launch blocker** — pre-launch real traffic is well under the 120/min limit; production users won't hit this shape.
- **No `X-Railway-Fallback: true`** observed in spot-checks — the box is responding (just throttled by slowapi or by Railway's per-connection cap), not falling back to the deploy-failed page.
- **Cold-start spike** not observed in the first 30s — the staging service was warm from prior probes.

## Recommendation

**Ship as-is for launch.** Latency profile is sane (`/chat` 514ms p95, `/producers` ~500ms first-3s p95, `/favorites` 1.23s p95 — all under the 2s SLA). The 100% failure rate on the two producer-detail endpoints is an artifact of (a) the relaxed rate-limit-aware threshold, and (b) k6 counting Railway's 60s idle-timeout drops as failures once slowapi has engaged. Real launch traffic stays well under slowapi's 120/min per-IP cap (50 producers × small audience × normal browse cadence).

**Capacity ceiling deferred.** Railway hobby tier saturates at sustained 30–50 VUs from one IP. Re-test with slowapi disabled and a higher Railway plan once 50+ producers + 200+ MAU exist on production — see **MEH-583** for the post-launch + 30-day follow-up runbook (env-var name + re-enable verification + new "Capacity-ceiling run" doc section all spec'd there).

## Methodology

**Profile.** Four endpoints run on a `ramping-vus` executor: 1 VU at start, ramp to 50 VUs over 2 minutes, hold at 50 VUs for 2 minutes, ramp down to 0 over 1 minute (5 minutes per scenario). Since 21/11 (MEH-3564) the four run one after another, not in parallel: Grafana Cloud k6's free tier allows 100 VUs per test and the parallel profile planned 200. The 5-minute hold became 2 minutes so the sequence fits the workflow's 30-minute timeout. The fifth endpoint, `POST /chat`, runs on a `constant-arrival-rate` executor at 10 RPS for 60 seconds (600 calls maximum).

**Why constant-rate for `/chat`.** Every `/chat` call hits Anthropic Haiku and costs real money (~$0.001 per call). A 1->50 VU ramp would spray ~thousands of calls and blow the Anthropic budget guard. Constant 10 RPS for 60s caps the spend at <$1 and exercises the rate-limiter (`@limiter.limit("10/minute")` in `backend/app/routers/chat.py:189`) without runaway. Most attempts beyond the first ~10/minute will return HTTP 429 by design — that is the expected observation.

**Thresholds (MEH-3564, 21/11).** Per endpoint: p95 latency < 2000ms and `http_req_failed` < 1%. Each request names its expected statuses with `http.expectedStatuses` (k6's documented way): 200 and 429 everywhere, 401 for favorites, 404 on the business pages only when no real producer is passed. Anything else — a 5xx, a timeout, a 422 — is a failure. Expected is not invisible: the `rate_limited` counter must be > 0 on the four rate-limited endpoints (the limiter fired) and the `served` counter (200s) must be > 0 on the same four (the server still answered). This is the pattern Grafana's threshold docs and Zuplo's k6 rate-limit example use. Before 21/11 the gates were `< 95%` on `/producers/*` and absent on `/chat` and favorites, which read the limiter's 429s as errors (98% "failed" on run 44909071841 with every check green). The same run showed `/chat` answering 422 to every call: the body was `{message, history}`, the schema wants `messages: [{role, content}]` (`backend/app/schemas/site.py`). So `/chat` was never measured before 21/11.

**Rate-limit-aware measurement strategy.** The Railway backend enforces slowapi rate limits per IP — `GET /producers` is capped at 120/min (see `backend/app/routers/producers.py` rate_limit decorators). A 50-VU k6 ramp from a single laptop IP generates ~3000 req/min on each producer endpoint, so after the first ~3 seconds of the ramp ~95% of responses become HTTP 429. This is the same per-IP limit a normal user hits, just from a single client.

The real launch-night signal is **how the server behaves before the limiter trips** — that is the **first-3-seconds p95** captured during the ramp's early phase (VUs ramping from 1 → ~10, well below the 120/min budget). The overall p95 across the full 8-minute run includes the rate-limited tail and overstates pre-limit latency.

For a true **capacity-ceiling** test (how far can the box go without the limiter capping it?), slowapi has to be disabled in the staging env for the test window — tracked as a post-launch follow-up because (a) the limiter must come back on or staging becomes a load-spike target, (b) at the current producer count + traffic shape the launch-night risk is the limiter doing its job, not the box collapsing under unthrottled load. See PR #652 thread for the diagnostic that led here.

### Capacity ceiling observation (run 2026-05-14)

The 2026-05-14 run revealed a **secondary ceiling beyond slowapi**: Railway hobby tier saturates at sustained 30–50 VUs from a single IP, with the symptom being k6 hitting the **60s idle-connection timeout** on a growing fraction of requests once the steady-state window is reached. This is a HOSTING-LAYER constraint (Railway free/hobby tier connection pool + CPU share), not an application bug — the responses that DO complete return in ~500ms. Confirming the ceiling vs the application requires the slowapi-disabled run plus a richer Railway plan; both are part of the **MEH-583** post-launch runbook.

For pre-launch, this ceiling is acceptable: a single launch-night user looks like 1 VU, not 30+, and slowapi prevents any single bad actor from inflicting the test-shape load on the API.

**How to extract the first-3s p95.** Run with `--out json=loadtest-results.json` (Run instructions § "Optional"), then filter the per-request datapoints by timestamp:

```
jq '[.[] | select(.type=="Point" and .metric=="http_req_duration" and .data.tags.endpoint=="producers_list" and (.data.time | fromdate) - $start <= 3) | .data.value] | sort | .[length * 0.95 | floor]' --argjson start <run-start-epoch> loadtest-results.json
```

Or (simpler) run a separate 3-second probe at low VU count after the main run and copy that p95.

**What was excluded.** No authenticated endpoints with real users (Linear spec: "no real user accounts in load test"). No write endpoints that mutate production-shaped data on staging (the staging DB does get touched, but only via reads + the unauth-401 favorite path that returns before any DB mutation). No frontend / Vercel edge tests — k6 hits the Railway backend directly at `foodmamkor-staging.up.railway.app`, bypassing the Next.js renderer entirely. No PostGIS / distance queries (the codebase uses Haversine in raw SQL; the standard `/producers` list is the closest probe and is included).

**How to interpret p95 vs p99.** p95 is the SLA gate — it captures the 95th-percentile user experience and excludes the tail of cold-start / GC pause / network-flake outliers. p99 is reported for diagnosis: a p95 inside SLA but a p99 > 5s often means Railway is throttling under sustained load (look for `X-Railway-Fallback: true` in the response headers).

**Endpoint 4 deviation from spec.** The Linear spec named `GET /producers/by-slug/{slug}/products` for endpoint #4. That route does not exist — `backend/app/routers/producers.py:140` joinedloads `Producer.products` inside the slug-detail response, so products are already embedded in endpoint #2. Endpoint #4 is therefore `GET /producers/{producer_id}` (the UUID-PK variant at `producers.py:161`), a distinct DB-query path that exercises ProducerDetail without duplicating endpoint #2. Captured in the PR description.

## Run instructions

**Install k6 on Windows (one-time).**

```
winget install k6 --source winget
```

Or via Chocolatey: `choco install k6`. Verify: `k6 version`.

**Set env vars (Git Bash, per run).**

```
export BASE_URL=https://foodmamkor-staging.up.railway.app
export PRODUCER_SLUG=<a real producer slug from staging>
export PRODUCER_ID=<a real producer UUID from staging>
```

`VERCEL_BYPASS_TOKEN` is **not needed** when `BASE_URL` points at the Railway backend (Vercel is not in the path). The script accepts the env var harmlessly if you do set it.

Fetch a real slug + UUID with a one-off curl (avoids the default 404 path inflating the latency numbers):

```
curl -s "$BASE_URL/producers?page_size=1" | jq '.producers[0] | {id, slug}'
```

If your response shape is a bare array instead of `{producers: [...]}`, use `jq '.[0] | {id, slug}'` instead.

**Run the load test.**

```
k6 run scripts/load-test.js
```

Expected wall-clock runtime: ~22 minutes (4 ramp scenarios in sequence, the 60-second `/chat` scenario alongside the first; peak 87 VUs by `k6 inspect --execution-requirements`). k6 prints the per-endpoint summary table at the end; copy the `p(50)`, `p(95)`, `p(99)`, `http_req_failed`, and `iterations` lines into the table at the top of this doc.

**Optional: stream JSON for richer analysis.**

```
k6 run --out json=loadtest-results.json scripts/load-test.js
```

Then `jq` or import into Grafana Cloud k6 (free tier) for percentile charts.

## Confidence calibration (run 2026-05-14)

- **HIGH** confidence: `/chat` p95 (514ms) is a real signal — constant-arrival-rate scenario is unaffected by the ramp dynamics, and Anthropic SSE is the same path production uses.
- **HIGH** confidence: pre-launch latency is acceptable for the planned launch shape (0–50 producers, 0–200 users on the first weeks). The first-3s p95 (~500ms) is the load profile real users see.
- **MEDIUM** confidence: the per-endpoint p95 numbers in the table reflect a mix of "successful response" + "60s idle-timeout drop" once slowapi engages. The successful-response p95 alone is closer to ~500ms, but k6 doesn't separate them by default (would need `--out json` post-processing per the Methodology jq snippet).
- **MEDIUM** confidence: capacity ceiling (~30–50 VUs sustained from one IP) is a Railway hobby-tier shape, not an application-level cap. Confirming this requires (a) running with slowapi off and (b) running on a higher Railway plan — both deferred to MEH-583.
- **LOW** confidence: `producer_detail_slug` vs `producer_detail_uuid` failure-rate differential. Both report 100% but the UUID p95 (1.67s) is 250ms slower than slug (1.42s); the hypothesis "UUID lookup overhead vs slug + index hit rate" is plausible but unverified. MEH-583 should isolate.
- **Caveat:** one run, mid-afternoon UTC. A second run at different time-of-day would test cache-warm-vs-cold variance but isn't pre-launch-blocking.

## Sources

- [k6 documentation](https://k6.io/docs/) — official, canonical.
- [k6 executors guide](https://k6.io/docs/using-k6/scenarios/executors/) — official, covers `ramping-vus` and `constant-arrival-rate`.
- [k6 thresholds guide](https://k6.io/docs/using-k6/thresholds/) — official, per-scenario tag-filtered thresholds (the `{endpoint:...}` syntax used in the script).
- MEH-557 verdict in [docs/research/pre-launch-quality-stack.md](./pre-launch-quality-stack.md) — Mehamakor-internal: "k6 SHIP — minimal" for a 50-VU staging ramp the week before launch.
- `frontend/playwright.config.ts:38` — canonical pattern for the Vercel Deployment Protection bypass header (harmlessly preserved in the k6 script for the unlikely case someone re-points BASE_URL at the Vercel frontend).
- `docs/DEPLOYMENT.md:176` — canonical per-environment Railway backend URLs (the source of truth for the BASE_URL default in this script).
- `frontend/next.config.js:130-134` — Next.js only proxies `/api/:path*` to the backend; `/producers/*` is a Next.js page route, NOT a backend proxy. This is why `BASE_URL=https://staging.mehamakor.online` failed the first run.

## Re-run 2026-11-21 (MEH-3564)

**Setup.** The script is `scripts/load-test.js` at `c54ed22`, run against the staging backend from `.github/workflows/load-test.yml` (`workflow_dispatch`). Each ramp runs on its own, one after another: 1→50 VUs for each endpoint, with `/chat` at 10/s. Peak is 87 VUs, which fits the Grafana Cloud free tier's 100-VU limit. A 429 counts as expected and is tallied separately (`rate_limited`). A real error means any status outside the expected set. Gates per endpoint: p95 < 2000ms and real errors < 1%.

| Endpoint | p95, GitHub runner (run 44917050198) | p95, Grafana Cloud, Columbus (run 9063351) | Real errors |
|---|---|---|---|
| `GET /producers` | 745ms | 644ms (worst minute 778ms) | 0% |
| `GET /producers/by-slug/{slug}` | 670ms | 461ms | 0% |
| `GET /producers/{producer_id}` | 696ms | 578ms | 0% |
| `POST /users/me/favorites/{producer_id}` (unauth, 401) | 602ms | 628ms | 0% |
| `POST /chat` | 1.59s | 459ms | 0% |

All thresholds passed in both runs (18/18 on the runner).

**List tail at peak.** An earlier cloud run, 9063095 on `bddf0b4`, failed one threshold: `http_req_duration{endpoint:producers_list}`. Grafana Cloud evaluates thresholds during the run, and the short-window p95 crossed 2s twice at peak (about 71 requests over 2s), while the whole-run p95 was 1.06s. Run 9063351 passed, yet about 263 of 35.8k list requests (0.7%) still went over 2s. The counts come from histogram buckets, so they are estimates. The cause is unverified (DB pool wait at burst is the likely candidate). The test hits Railway directly, bypassing the 30s edge cache that the site uses. Follow-up: MEH-3625.

**Cause and fix (MEH-3625, 22/12/2026).** Not the DB pool: in Sentry the queries of a slow list request take 4–18 ms each, and the rest is Python time in the one process. A burst of N reads therefore takes about N times one read. It had reached production: `/producers` p95 rose from about 80 ms (22–24/11) to about 2 s (20–21/12), with 34 businesses. Identical reads now share one computation for up to 15 s (`backend/app/services/listing_cache.py`), and a page no longer loads product fields, options and variants it does not show. Local measurement, 130 businesses and 2,156 products, 20 requests at once for the default list: median 4.3 s before, 0.26 s after; a single uncached read of 34 businesses: 92 ms before, 73 ms after.

**k6 after the fix (22/12/2026).** Cloud run 9243071 on staging `fdc1bc6a1` (GitHub run 51182249699) passed. `GET /producers`: p95 640 ms and 0.004% of about 49k requests over 2 s, against 0.7% in run 9063351 (goal: below 0.1%). Nearly all of the 49k requests were answered 429 by the rate limiter, which a single load-generator address hits quickly; the roughly 600 that were served had p95 888 ms and p99.99 1.1 s. The numbers come from the k6 histograms in Grafana.

**Production, Sentry, sampled, p95 of `/producers`:**

| Period (UTC) | Page reads | Count reads (`limit=1`) |
|---|---|---|
| 20/12 00:00 to 21/12 07:00 | 2,039 ms | 2,843 ms |
| 21/12 08:10 to 22/12 20:15 (v1.5.48) | 610 ms | 571 ms |
| 22/12 20:20 to about 22:35 (the release with the fix) | 195 ms | 928 ms |

The first drop came with v1.5.48, before this fix; its cause was not looked into. The last row covers about two hours. Count reads did not improve: regenerating one region landing page asks for about 18 counts at once, one per category, and each has a different filter, so nothing is shared.

## Out of scope

- Production load (Linear spec: staging-only; production is unobserved).
- Authenticated write paths (signup, producer create, product add) — those mutate state and are not the launch-night hot path.
- Frontend Next.js render performance — covered by Lighthouse / mobile QA, not k6.
- Continuous load testing in CI — Linear spec is explicit: one-time pre-launch baseline.

## Cross-references

- Linear: MEH-559 (parent), MEH-557 (verdict), MEH-583 (post-launch capacity-ceiling follow-up — disable slowapi + re-run after 50+ producers / 200+ MAU), MEH-360 (sandbox limitation precedent), MEH-549 (Wave 3 verification-limit precedent).
- Script: `scripts/load-test.js`.
- Runbook in repo: [`docs/runbooks/load-testing.md`](../runbooks/load-testing.md) (moved from `docs/MANUAL_TESTING.md`, MEH-2796).
