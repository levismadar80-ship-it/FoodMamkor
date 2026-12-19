/**
 * Module:   uptime-probe worker (Cloudflare cron, no route)
 * Purpose:  Probe production every 30 minutes from Cloudflare, so the probe
 *           never waits in GitHub's runner queue, and keep one GitHub issue
 *           open while two ticks in a row fail.
 * Touches:  GitHub REST issues of env.GITHUB_REPO (label `uptime`), with the
 *           secret env.GITHUB_TOKEN (fine-grained, Issues read+write on that
 *           repo only). GET only on mehamakor.co.il and one OSM tile.
 * Does NOT: run the user-journey check (scripts/checks/smoke_production.py),
 *           which stays in .github/workflows/uptime.yml and keeps its own
 *           issue title there. Each source owns its issue, so a green tick of
 *           one can never close the other's outage.
 * History:  MEH-2202 (uptime probe); 15/12/2026 moved here after 8 GitHub
 *           ticks were cancelled while they waited behind the night's CI.
 */
export const TITLE = "uptime: mehamakor.co.il core probes failing";
export const LABEL = "uptime";
export const PENDING = "first-failure-pending";
const SITE = "https://mehamakor.co.il";
const UA = "mehamakor-uptime-probe/1.0 (+https://mehamakor.co.il)";

// [name, url, kind]. Google Places is left out on purpose: its health route
// makes one billable Google call per hit, and uptime.yml already spends 48 a
// day on it (MEH-2482). A dead key is not an outage that needs a 30-minute
// answer, so the workflow's ticks are enough for it. "ok" = 200 and a JSON body with "status":"ok" (a 200
// {"status":"disabled"} means the key is missing on the server, MEH-2482).
export const CHECKS = [
  ["home", `${SITE}/`, "200"],
  ["readiness", `${SITE}/api/health/readiness`, "200"],
  ["ai", `${SITE}/api/health/ai`, "ok"],
  ["whatsapp", `${SITE}/api/health/whatsapp`, "ok"],
  ["email", `${SITE}/api/health/email`, "ok"],
  // MEH-3356: OSM can block with 200 + x-blocked, so the header is checked.
  ["map tiles", "https://tile.openstreetmap.org/8/153/104.png", "tile"],
];

const TRIES = 3; // the workflow's curl --retry 2
const TIMEOUT_MS = 20000;
const RETRY_DELAY_MS = 5000;

async function once(fetchFn, url, kind) {
  const headers = { "User-Agent": UA };
  if (kind === "tile") headers.Referer = `${SITE}/`;
  const res = await fetchFn(url, { headers, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
  // Every path reads or cancels the body: an unread body holds one of the
  // Worker's 6 connections, and the checks run in parallel.
  if (kind === "ok" && res.status === 200) {
    const body = await res.text();
    return /"status"\s*:\s*"ok"/.test(body) ? null : `not ok: ${body.slice(0, 200)}`;
  }
  await res.body?.cancel();
  if (res.status !== 200) return `HTTP ${res.status}`;
  if (kind === "tile" && res.headers.get("x-blocked")) return `blocked (x-blocked: ${res.headers.get("x-blocked")})`;
  return null;
}

/** One check with retries. Returns null when healthy, else why it failed. */
export async function probe(fetchFn, sleep, url, kind) {
  let why = null;
  for (let i = 0; i < TRIES; i += 1) {
    if (i) await sleep(RETRY_DELAY_MS);
    try {
      why = await once(fetchFn, url, kind);
    } catch (e) {
      why = `error: ${e && e.name === "TimeoutError" ? "timeout" : String(e && e.message ? e.message : e)}`;
    }
    if (!why) return null;
  }
  return why;
}

export async function runChecks(fetchFn, sleep) {
  const results = await Promise.all(CHECKS.map(async ([name, url, kind]) => [name, url, await probe(fetchFn, sleep, url, kind)]));
  return results.filter(([, , why]) => why).map(([name, url, why]) => `${name} (${url}): ${why}`);
}

function gh(fetchFn, env) {
  return async (method, path, body) => {
    const res = await fetchFn(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": UA,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    // A failed read must stop the tick: read as "no issue" it would open a
    // duplicate on top of a live outage (same rule as uptime.yml).
    if (!res.ok) throw new Error(`GitHub ${method} ${path} -> ${res.status}`);
    return res.status === 204 ? null : res.json();
  };
}

// Newest issue of ours in a state. The list API, not search: search lags.
async function newest(api, state) {
  const list = await api("GET", `/issues?labels=${LABEL}&state=${state}&sort=created&direction=desc&per_page=50`);
  return list.find((i) => i.title === TITLE && !i.pull_request) || null;
}

/** The two-ticks rule of uptime.yml, kept byte for byte in its states. */
export async function updateIssue(fetchFn, env, failures, now) {
  const api = gh(fetchFn, env);
  const open = await newest(api, "open");
  const closed = open ? null : await newest(api, "closed");
  const pending = closed && (closed.body || "").split("\n")[0] === PENDING;
  const detail = failures.map((f) => `- ${f}`).join("\n");
  if (failures.length) {
    if (open) {
      await api("POST", `/issues/${open.number}/comments`, { body: `still failing at ${now}\n${detail}` });
      return "still-failing";
    }
    if (pending) {
      await api("PATCH", `/issues/${closed.number}`, {
        body: `OUTAGE OPENED ${now} (two consecutive probe failures, Cloudflare Worker uptime-probe)\n${detail}`,
        state: "open",
      });
      return "opened";
    }
    const created = await api("POST", "/issues", { title: TITLE, labels: [LABEL], body: PENDING });
    await api("POST", `/issues/${created.number}/comments`, {
      body: `first failure at ${now}, waiting for the next tick before alerting\n${detail}`,
    });
    await api("PATCH", `/issues/${created.number}`, { state: "closed" });
    return "first-failure";
  }
  if (open) {
    await api("POST", `/issues/${open.number}/comments`, { body: `recovered at ${now}` });
    await api("PATCH", `/issues/${open.number}`, { state: "closed" });
    return "recovered";
  }
  if (pending) {
    await api("PATCH", `/issues/${closed.number}`, { body: `single failure, recovered by the next tick at ${now}` });
    return "single-failure";
  }
  return "ok";
}

export async function tick(env, fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date()) {
  const failures = await runChecks(fetchFn, sleep);
  const stamp = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const outcome = await updateIssue(fetchFn, env, failures, stamp);
  console.log(JSON.stringify({ outcome, failures }));
  return { outcome, failures };
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(tick(env));
  },
};
